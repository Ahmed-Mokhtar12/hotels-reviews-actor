// Hotel Reviews Scraper (DigitLab) — Agoda, Booking.com (via Agoda), Trip.com (via Ctrip), Hostelworld.
// HTTP only. No bot-wall bypass: blocked channels return a free error row ("not supported yet").
import { Actor, log } from 'apify';
import { createHttp, BlockedError } from './http.js';
import { makeSummary, makeError } from './schema.js';
import { resolveInput, CHANNELS, InputError } from './resolve.js';
import { openState, loadState, saveState, resetState } from './state.js';

await Actor.init();
const input = (await Actor.getInput()) || {};
const hotels = [...new Set((input.hotels || []).map((h) => String(h).trim()).filter(Boolean))];
const channels = new Set((input.channels?.length ? input.channels : ['agoda', 'booking', 'tripcom', 'hostelworld']).map((c) => String(c).toLowerCase()));
const maxReviews = Number(input.maxReviewsPerHotel) > 0 ? Number(input.maxReviewsPerHotel) : 100;
const sinceDate = input.sinceDate ? new Date(input.sinceDate) : null;
const onlyNew = !!input.onlyNew;
const includeReviewerNames = input.includeReviewerNames !== false;
const GRACE_MS = 3 * 24 * 3600 * 1000;
const concurrency = Math.min(Math.max(Number(input.maxConcurrency) || 3, 1), 5);

if (!hotels.length) { log.error('Input "hotels" is empty. Add hotel URLs, channel:id values or hotel names.'); await Actor.exit({ exitCode: 1 }); }
if (input.resetState) await resetState();
await openState();
const http = await createHttp({ useDatacenterProxy: input.useDatacenterProxy !== false, minDelayMs: 350, hostDelays: { 'www.agoda.com': Number(input.agodaDelayMs) || 1500 } });

let stop = false; let charged = 0;
async function pushReview(row) {
    const res = await Actor.pushData(row, 'review');
    charged++;
    if (res?.eventChargeLimitReached) { stop = true; log.warning('Max charge reached, stopping cleanly.'); }
}

async function processHotel(raw) {
    let target;
    try { target = await resolveInput(raw, http); } catch (e) {
        const blocked = e instanceof BlockedError;
        await Actor.pushData(makeError({ input: raw, code: blocked ? 'BLOCKED' : e.code || 'RESOLVE_FAILED', message: e.message, supported: blocked ? true : e.supported }));
        return;
    }
    const mod = CHANNELS[target.channel];
    const providers = target.channel === 'agoda' ? ['agoda', 'booking'].filter((p) => channels.has(p)) : null;
    if (target.channel !== 'agoda' && !channels.has(target.channel)) {
        await Actor.pushData(makeError({ input: raw, source: target.channel, hotelId: target.hotelId, code: 'CHANNEL_DISABLED', message: `Channel ${target.channel} not selected in "channels"` }));
        return;
    }
    if (providers && !providers.length) {
        await Actor.pushData(makeError({ input: raw, source: 'agoda', hotelId: target.hotelId, code: 'CHANNEL_DISABLED', message: 'Neither agoda nor booking selected in "channels"' }));
        return;
    }
    const state = onlyNew ? await loadState(target.channel, target.hotelId) : null;
    const ctx = { http, log, partial: false, partialReason: null, hotelMeta: null };
    const providersFor = target.bookingUrl ? providers.filter((p) => p === 'booking') : providers;
    if (target.bookingUrl && !providersFor.length) {
        await Actor.pushData(makeError({ input: raw, source: 'booking', code: 'CHANNEL_DISABLED', message: 'Booking.com URL given but "booking" is not selected in channels' }));
        return;
    }
    const newestVals = state ? Object.values(state.newest || {}).map((d) => Date.parse(d)).filter(Boolean) : [];
    const stopAtDate = newestVals.length ? new Date(Math.min(...newestVals) - GRACE_MS) : null;
    const opts = { maxReviews, sinceDate, stopAtDate, includeReviewerNames, knownIds: state?.ids || new Set(), providers: providersFor, language: input.language || null, agodaWarmup: input.agodaWarmup };
    const got = []; const perSource = {};
    try {
        for await (const row of mod.fetchReviews(target, opts, ctx)) {
            if (stop) break;
            if (state && state.ids.has(row.reviewId)) continue;
            // onlyNew = newer than the newest review returned last time for this source (3-day grace for late-published reviews)
            const last = state?.newest?.[row.source];
            if (last && row.reviewDate && Date.parse(row.reviewDate) < Date.parse(last) - GRACE_MS) continue;
            if (got.some((r) => r.reviewId === row.reviewId)) continue;
            if (target.bookingUrl && row.source === 'booking') row.hotelUrl = row.hotelUrl || target.bookingUrl;
            await pushReview(row);
            got.push(row); perSource[row.source] = (perSource[row.source] || 0) + 1;
        }
    } catch (e) {
        const blocked = e instanceof BlockedError;
        log.warning(`${raw}: ${e.message}`);
        const inactive = /not active|HTTP 404/i.test(e.message || '');
        await Actor.pushData(makeError({ input: raw, source: target.channel, hotelId: target.hotelId, code: blocked ? 'BLOCKED' : inactive ? 'HOTEL_NOT_FOUND_OR_INACTIVE' : 'FETCH_FAILED',
            message: blocked ? `${target.channel} blocked this request (${e.status}). Not supported right now; no retry.` : e.message }));
        if (got.length) { ctx.partial = true; ctx.partialReason = ctx.partialReason || 'fetch_failed_midway'; } else return;
    }
    if (target.bookingUrl && !got.length && !ctx.partial) {
        await Actor.pushData(makeError({ input: raw, source: 'booking', hotelId: target.hotelId, code: 'NO_BOOKING_REVIEWS_ON_AGODA',
            message: `Matched "${target.matchedHotelName}" on Agoda, but Agoda shows no Booking.com reviews for it. Booking.com direct is not supported yet.` }));
        return;
    }
    if (state && got.length) await saveState(target.channel, target.hotelId, state, got);
    const m = ctx.hotelMeta || {};
    const sources = target.channel === 'agoda' ? providersFor : [target.channel];
    for (const src of sources) {
        const rows = got.filter((r) => r.source === src);
        await Actor.pushData(makeSummary({ source: src, via: rows[0]?.via || (src === 'booking' ? 'agoda' : src === 'tripcom' ? 'ctrip' : src), hotelId: target.hotelId,
            hotelName: m.hotelName || target.hotelName || rows[0]?.hotelName, hotelUrl: m.url || target.hotelUrl, input: raw,
            matchedHotelName: target.matchedHotelName, matchConfidence: target.matchConfidence,
            totalReviews: m.totals?.[{ agoda: 332, booking: 3038 }[src]] ?? (sources.length === 1 ? m.totalReviews : null), avgRating10: m.avgRating10,
            reviewsReturned: rows.length, newestReviewDate: rows.map((r) => r.reviewDate).filter(Boolean).sort().pop(),
            partial: ctx.partial, partialReason: ctx.partialReason }));
    }
    log.info(`${raw}: ${got.length} reviews ${JSON.stringify(perSource)}${ctx.stats ? ` calls=${ctx.stats.calls} empty=${ctx.stats.empty}` : ''}${ctx.partial ? ` (partial: ${ctx.partialReason})` : ''}`);
}

const queue = [...hotels];
await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length && !stop) await processHotel(queue.shift());
}));
log.info(`Done. Review rows pushed: ${charged}.`);
await Actor.exit();
