// Hotel Reviews Scraper (DigitLab) — Agoda, Booking.com (direct or via Agoda), Trip.com, Hostelworld, Airbnb, HolidayCheck (+ TripAdvisor when enabled).
// Plain HTTP for most channels. Booking direct / HolidayCheck / TripAdvisor use residential proxy + TLS impersonation (owner-approved 15 Dec 2026).
// Never: CAPTCHA or JS-challenge solving. A blocked channel returns a free error row.
import { Actor, log } from 'apify';
import { createHttp, BlockedError } from './http.js';
import { createResiHttp, BudgetError } from './httpResi.js';
import { makeSummary, makeError, makeHotelFound, makeMatch } from './schema.js';
import { resolveInput, CHANNELS, InputError, TRIPADVISOR_ENABLED, isNameInput } from './resolve.js';
import { autoMatch } from './match.js';
import { makeFilter } from './filters.js';
import { openState, loadState, saveState, resetState, setStateKey, cutoffFor, recheckFrom, signature, changesOf } from './state.js';
import { openLedger } from './ledger.js';
import { fillLanguage } from './langdetect.js';
import { createDigest, sendDigest } from './digest.js';
import { createSummarizer } from './aisummary.js';
import { discoverHotels } from './channels/bookingdirect.js';
import { loadOffer } from './offer.js';
import { applyFix, createPages, oneSiteNote, pageRows } from './pages.js';
import { openLinks } from './links.js';
import { openLookups } from './freelookups.js';
import { checkLine, checkSettings, hotelLines, maxReviewsOf, readDate, splitCode, suggest, LABEL } from './inputcheck.js';
import { createStatus } from './status.js';
import { createHealth } from './health.js';
import { createTape } from './tape.js';

await Actor.init();
const input = (await Actor.getInput()) || {};
const hotels = hotelLines(input.hotels);
const pages = new Map(pageRows(input.hotelPages).map((p) => [p.raw, p])); // a hotel's link + its city
const searchLocations = [...new Set([input.searchLocation, ...(Array.isArray(input.searchLocations) ? input.searchLocations : [])].map((x) => String(x || '').trim()).filter(Boolean))];
const hints = new Map(); // discovered hotel line -> its Booking.com hotel (skips a second Booking search)
export const DEFAULT_CHANNELS = ['agoda', 'booking', 'tripcom', 'hostelworld', 'airbnb', 'holidaycheck', 'rakuten', 'naver', 'expedia', 'yanolja', 'ostrovok', 'google', 'jalan', 'vrbo', 'traveloka', 'hrs', 'tophotels', 'votpusk', ...(TRIPADVISOR_ENABLED ? ['tripadvisor'] : [])];
const channels = new Set((input.channels?.length ? input.channels : DEFAULT_CHANNELS).map((c) => String(c).toLowerCase()));
const maxReviews = Number(input.maxReviewsPerHotel) > 0 ? Number(input.maxReviewsPerHotel) : 100;
const settings = checkSettings(input);
const sinceDate = readDate(input.sinceDate) ? new Date(input.sinceDate) : null;
const onlyNew = !!input.onlyNew;
const includeUpdates = onlyNew && input.includeUpdates === true;
const includeReviewerNames = input.includeReviewerNames !== false;
const concurrency = Math.min(Math.max(Number(input.maxConcurrency) || 3, 1), 5);
const channelConcurrency = Math.min(Math.max(Number(input.channelConcurrency) || 4, 1), 8);
const autoMatchOn = input.autoMatch !== false;
const matchOnly = input.matchOnly === true; // which hotel each site has for every line, free, no reviews
const MATCH_ONLY_MAX = input.recordAnswers ? 250 : 25; // we pay for the searches
// Switch back per site, without new code: the way of reading before v0.20, for "agoda" (one cached list) and "tripcom" (folded reviews hidden).
// For everyone: environment variable OLD_WAY of the Actor version ("agoda,tripcom"), then build again. For one run: hidden input oldWay.
const OLD_WAY = new Set([...String(process.env.OLD_WAY || '').split(','), ...[input.oldWay || []].flat()].map((x) => String(x).trim()).filter(Boolean));
const tape = input.recordAnswers ? createTape() : null;
const filter = makeFilter({ ...input, languages: settings.languages, language: undefined });
const alertBelow = input.alertBelowRating != null && input.alertBelowRating !== '' ? Number(input.alertBelowRating) : null;
const digest = createDigest({ alertBelowRating: alertBelow });
const summarize = input.aiSummary ? createSummarizer({ apiKey: input.anthropicApiKey, log }) : null;
if (input.aiSummary && !summarize) log.warning('aiSummary is on but no anthropicApiKey was given, so no AI summary is made.');
const forSummary = new Map(); // input -> rows (for AI summary)
const maxTotal = Number(input.maxReviewsTotal) > 0 ? Number(input.maxReviewsTotal) : Infinity;
if (filter.active) log.info(`Filters on: ${filter.describe}. Each channel scans up to ${maxReviews * filter.scanFactor} reviews per hotel to find ${maxReviews} that match.`);

setStateKey(input.stateKey);
const runId = process.env.ACTOR_RUN_ID || process.env.APIFY_ACTOR_RUN_ID || null;
// What an earlier start of this same run has already done (Apify may move a run to another server and start it again).
const NOT_READ = new Set(['BLOCKED', 'FETCH_FAILED', 'MATCH_FAILED', 'PROXY_BUDGET_REACHED', 'CHANNEL_BLOCKED_THIS_RUN', 'NOT_READ_LIMIT_REACHED']);
const addForSummary = (row, line) => { if (!summarize) return; const a = forSummary.get(line) || []; if (a.length < 200) a.push(row); forSummary.set(line, a); };
const status = createStatus({ set: (m) => Actor.setStatusMessage(m), log });
const health = createHealth(input.healthCheck);
const ledger = await openLedger({
    onReview: (row) => { status.review(row.input); health?.add(row); digest.add(row, row.input); addForSummary(row, row.input); },
    onUpdate: (row) => digest.update(row, row.input),
    onInfo: (row) => {
        status.info(row); health?.info(row);
        if (NOT_READ.has(row.errorCode)) digest.missed(row.input, row.source, row.message);
        else if (row.partial && !/_gave_\d+_of_/.test(row.partialReason || '')) digest.missed(row.input, row.source, row.partialReason);
    },
});
const { pushInfo } = ledger;
// A setting that would give a wrong or a dearer run: say what to change and stop, before anything is read or charged.
if (settings.stop.length) {
    for (const message of settings.stop) log.error(message);
    await pushInfo(makeError({ input: 'settings', code: 'INVALID_INPUT', message: settings.stop.join(' ') }));
    await Actor.exit(`Nothing was read and nothing was charged. ${settings.stop.join(' ')}`.slice(0, 490), { exitCode: 1 });
}
for (const message of settings.notes) log.warning(message);
if (ledger.restarted) log.info(`This run was started again: ${ledger.count} reviews are already saved and are not charged twice.`);
const runState = (await Actor.getValue('RUN_STATE')) || {};
const markRun = async (k) => { runState[k] = true; await Actor.setValue('RUN_STATE', runState); };
if (input.resetState && !runState.resetDone) { await resetState(); await markRun('resetDone'); }
await openState();
// Invited accounts (free offer): active = reviews are not charged; ended or used up = charged like everyone else.
const offer = await loadOffer({ userId: process.env.APIFY_USER_ID, runId, openStore: (n) => Actor.openKeyValueStore(n), log });
const free = offer?.status === 'active' ? offer : null;
if (free) log.info(`Free offer: reviews in this run are not charged (${free.used} of ${free.maxReviews} used, until ${free.until}).`);
else if (offer) log.warning(`Your free offer has ${offer.status === 'ended' ? `ended (${offer.until})` : `been used up (${offer.maxReviews} reviews)`}. Reviews in this run are charged at the normal price.`);
let offerFull = false;
const http = await createHttp({ useDatacenterProxy: input.useDatacenterProxy !== false, minDelayMs: 350, hostDelays: { 'www.agoda.com': Number(input.agodaDelayMs) || 500, 'www.hrs.de': 1500, 'tophotels.ru': 2000, 'www.votpusk.ru': 1500 } });

let resi = null;
const getResi = async () => (resi ||= await createResiHttp({ maxProxyMB: Number(input.maxProxyMB) > 0 ? Number(input.maxProxyMB) : 300 }));
// Finding a hotel is free, so it has a daily limit per customer; proven links are kept, so later runs do not search.
const openStore = (n) => Actor.openKeyValueStore(n);
const lookups = (pages.size || matchOnly) && !input.recordAnswers ? await openLookups({ openStore, runId, log }) : { max: Infinity, take: async () => true, paid: async () => {} };
const links = pages.size ? await openLinks({ openStore, log, forget: input.forgetSavedLinks === true }) : null;
const resolvePage = pages.size ? createPages({ channels, http, getResi, links, lookups, log, tape: tape?.of('hotelPages') }) : null;
// Run-level circuit breaker for residential channels: after 3+ hotels, >50% blocked => skip that channel for the rest of the run.
const breaker = {};
const tripped = (ch) => { const b = breaker[ch]; return b && b.tried >= 3 && b.blocked / b.tried > 0.5; };
const noteResult = (ch, blocked) => { const b = (breaker[ch] ||= { tried: 0, blocked: 0 }); b.tried++; if (blocked) b.blocked++; };
let budgetHit = false;

// Reviews are saved in batches (one storage call per batch, not per review): a big hotel is read many times faster.
const BATCH = 50; const BATCH_MS = 3000;
let charged = ledger.count; let stop = charged >= maxTotal;
// Saves and charges the rows; returns the ones really saved (fewer when the customer's max charge is reached).
async function saveReviews(rows) {
    let batch = stop ? [] : rows.slice(0, Math.max(0, maxTotal - charged));
    if (free) {
        batch = batch.slice(0, free.take(batch.length));
        if (free.full && !offerFull) { offerFull = true; stop = true; log.warning(`Free offer used up (${free.maxReviews} reviews). Stopping here; nothing in this run is charged.`); }
    }
    if (!batch.length) { stop = true; return []; }
    const res = free ? await Actor.pushData(batch) : await Actor.pushData(batch, 'review');
    if (free) await free.commit(batch.length);
    const saved = res?.eventChargeLimitReached && res.chargedCount < batch.length ? batch.slice(0, res.chargedCount) : batch;
    charged += saved.length;
    if (res?.eventChargeLimitReached && !stop) { stop = true; log.warning('Max charge reached, stopping cleanly.'); }
    if (charged >= maxTotal && !stop) { stop = true; log.info(`maxReviewsTotal (${maxTotal}) reached, stopping cleanly.`); }
    return saved;
}
// One batch at a time: parallel sites never pass maxReviewsTotal or the customer's max charge together.
let saving = Promise.resolve();
const pushReviews = (rows) => { const p = saving.then(() => saveReviews(rows)); saving = p.catch(() => {}); return p; };

async function runLimited(fns, limit) {
    const q = [...fns];
    await Promise.all(Array.from({ length: Math.min(limit, q.length) }, async () => { while (q.length) await q.shift()(); }));
}

const notRead = (raw, target) => makeError({ input: raw, source: target?.channel, hotelId: target?.hotelId, code: 'NOT_READ_LIMIT_REACHED', message: 'Not read: the review limit or the maximum charge of this run was reached first. Not charged. Raise the limit, or run this hotel again.' });

// A row of "hotelPages": the hotel's own website, a hotel picked from our list, or one page of a review site.
async function processPage(p) {
    const { raw } = p;
    if (stop) { if (!ledger.wasRead(raw)) await pushInfo(notRead(raw)); return; }
    if (p.kind === 'bad') { log.warning(`${raw}: ${p.message}`); await pushInfo(makeError({ input: raw, code: p.code, message: p.message })); return; }
    if (p.kind === 'name') { await processHotel(raw, p.line, p.fix); return; }
    if (p.kind === 'site') {
        log.info(`${raw}: ${oneSiteNote(p)}`);
        await pushInfo(makeError({ input: raw, source: p.site, code: 'ONE_SITE_ONLY', message: oneSiteNote(p) }));
        await processHotel(raw, p.line, p.fix); return;
    }
    let r; let targets;
    try {
        r = await resolvePage(p);
        if (r.answer) { log.warning(`${raw}: ${r.answer.message}`); await pushInfo({ ...makeError({ input: raw, code: r.answer.code, message: r.answer.message }), suggestions: r.answer.suggestions }); return; }
        targets = await applyFix(r.targets, p.fix, (line) => resolveInput(line, http, { getResi, channels }));
    } catch (e) {
        if (e instanceof BudgetError) budgetHit = true;
        await pushInfo(makeError({ input: raw, code: e instanceof BudgetError ? 'PROXY_BUDGET_REACHED' : 'COULD_NOT_CHECK', message: `The hotel could not be checked now (${e.message}). This does not mean that the hotel does not exist. Nothing was read or charged. Run it again in a few minutes.` }));
        return;
    }
    log.info(`${raw}: ${r.hotel.name}, ${r.hotel.address || 'address unknown'} (${r.saved ? 'saved link' : `proof: ${r.proof}`}), on ${targets.map((t) => `${t.channel}=${t.hotelId}`).join(', ') || 'no selected site'}`);
    await pushInfo(makeHotelFound({ input: raw, hotelName: r.hotel.name, address: r.hotel.address, website: r.hotel.site, entity: r.hotel.entity, saved: r.saved, proof: r.proof }));
    for (const x of r.report) if (x.status !== 'matched' && x.status !== 'no_name_search') await pushInfo(makeError({ input: raw, source: x.channel, code: { not_found: 'NOT_FOUND_ON_CHANNEL', low_confidence: 'LOW_MATCH_CONFIDENCE', error: 'MATCH_FAILED' }[x.status] || 'NOT_MATCHED', message: x.message }));
    const direct = targets.some((t) => t.channel === 'booking') || p.fix?.has('booking');
    await readTargets(raw, targets.map((t) => ({ ...t, input: raw, ...(t.channel === 'agoda' && direct ? { providersOnly: ['agoda'] } : {}) })));
}

async function processHotel(raw, typed = raw, fix = null) {
    if (pages.has(raw) && typed === raw && !hotels.includes(raw)) { await processPage(pages.get(raw)); return; }
    if (stop) { if (!ledger.wasRead(raw)) await pushInfo(notRead(raw)); return; }
    const line = checkLine(typed); // typed line -> what is really looked up; rows keep the typed line as `input`
    if (line.error) { log.warning(`${raw}: ${line.error.message}`); await pushInfo(makeError({ input: raw, code: line.error.code, message: line.error.message })); return; }
    const wanted = line.value;
    let targets;
    const hint = hints.get(raw);
    const bookingHint = hint && channels.has('booking') ? { channel: 'booking', hotelId: hint.booking.id, input: raw, hotelName: hint.booking.name, hotelUrl: hint.booking.url,
        matchedHotelName: hint.booking.name, matchConfidence: 1, matchVia: 'discovery', extra: { url: hint.booking.url } } : null;
    try {
        if (hint && !autoMatchOn) targets = bookingHint ? [bookingHint] : [];
        else if (autoMatchOn && isNameInput(wanted)) {
            if (matchOnly && !await lookups.take(raw)) { await pushInfo(makeError({ input: raw, code: 'DAILY_LOOKUPS_USED_UP', message: `Not looked up: ${lookups.max} free hotel searches a day are used up. Put this hotel in a run tomorrow, or read its reviews now with "matchOnly" off.` })); return; }
            const m = await autoMatch(wanted, { channels: bookingHint ? new Set([...channels].filter((c) => c !== 'booking')) : channels, http, getResi, log, tape: tape?.of(wanted) });
            if (bookingHint) { m.targets.push(bookingHint); m.report.push({ channel: 'booking', status: 'matched' }); }
            if (!m.targets.length) { // one clear answer instead of one note per site
                const failed = m.report.filter((r) => r.status === 'error').map((r) => r.channel);
                const like = suggest(wanted, m.offered || []);
                if (m.ask) await pushInfo({ ...makeError({ input: raw, code: 'SEVERAL_HOTELS_FIT', message: `More than one hotel fits "${wanted}", so none was read. ${m.ask.length === 1 ? `If you mean "${m.ask[0]}", put that line in the list; if not, add the state or country to the name.` : m.ask.length ? `Put the right one in the list: ${m.ask.slice(0, 5).map((x) => `"${x}"`).join(' or ')}.` : 'Add the city, and the state or country, or paste the hotel link.'}` }), suggestions: m.ask.length ? m.ask.slice(0, 5) : null });
                else if (m.hubError && failed.length) await pushInfo(makeError({ input: raw, code: 'MATCH_FAILED', message: `The search for "${raw}" did not answer on ${failed.join(', ')}. Not charged. Run this hotel again in a few minutes, or paste its link.` }));
                else {
                    const hint = like.length ? `Did you mean ${like.map((x) => `"${x}"`).join(' or ')}? If so, put that name in the list.`
                        : /\s/.test(wanted) ? 'Check the spelling, add the city, or paste the hotel link.' : 'Add the city to the name (e.g. "Hilton Dubai Creek"), or paste the hotel link.';
                    await pushInfo({ ...makeError({ input: raw, code: 'HOTEL_NOT_FOUND', message: `No site lists "${raw}" clearly enough to be sure. ${hint}` }), suggestions: like.length ? like : null });
                }
                return;
            }
            for (const r of m.report) {
                if (r.status === 'matched' || r.status === 'no_name_search') continue; // no name search: noted in the log
                await pushInfo(makeError({ input: raw, source: r.channel, code: { not_found: 'NOT_FOUND_ON_CHANNEL', low_confidence: 'LOW_MATCH_CONFIDENCE', no_name_search: 'NAME_SEARCH_NOT_AVAILABLE', error: 'MATCH_FAILED' }[r.status] || 'NOT_MATCHED', message: r.message }));
            }
            log.info(`${raw}: matched on ${m.targets.length} channel(s): ${m.targets.map((t) => `${t.channel}=${t.hotelId} (${t.matchConfidence})`).join(', ') || 'none'}`);
            const noSearch = m.report.filter((r) => r.status === 'no_name_search').map((r) => r.channel);
            if (noSearch.length) log.info(`${raw}: ${noSearch.join(', ')} need a hotel URL or channel:id (no name search).`);
            const hasBookingDirect = m.targets.some((t) => t.channel === 'booking');
            for (const t of m.targets) if (t.channel === 'agoda' && hasBookingDirect) t.providersOnly = ['agoda'];
            targets = m.targets;
        } else targets = [{ ...await resolveInput(wanted, http, { getResi, channels }), input: raw }];
        targets = await applyFix(targets, fix, async (x) => ({ ...await resolveInput(x, http, { getResi, channels }), input: raw }));
    } catch (e) {
        const blocked = e instanceof BlockedError;
        if (e instanceof BudgetError) budgetHit = true;
        await pushInfo(makeError({ input: raw, code: e instanceof BudgetError ? 'PROXY_BUDGET_REACHED' : blocked ? 'BLOCKED' : e.code || 'RESOLVE_FAILED', message: e.message, supported: blocked ? true : e.supported }));
        return;
    }
    await readTargets(raw, targets);
}

async function readTargets(raw, targets) {
    if (matchOnly) {
        await pushInfo(targets.filter((t) => channels.has(t.channel)).map((t) => makeMatch({ ...t, source: t.channel, hotelId: t.hotelId ?? t.extra?.pageUrl, hotelUrl: t.hotelUrl || t.extra?.url, matchEvidence: t.proof, yourCode: splitCode(raw).code })));
        return;
    }
    await runLimited(targets.map((t) => async () => {
        try { await processTarget(t, raw); } catch (e) { // one site must not end the whole run
            log.exception(e, `${raw}: ${t.channel} stopped`);
            await pushInfo(makeError({ input: raw, source: t.channel, hotelId: t.hotelId, code: 'FETCH_FAILED', message: `Unexpected error: ${e.message}` }));
        }
    }), channelConcurrency);
    if (summarize && forSummary.get(raw)?.length && !ledger.hasInfo({ rowType: 'aiSummary', input: raw })) {
        const rows = forSummary.get(raw);
        try {
            const sum = await summarize(rows.find((r) => r.hotelName)?.hotelName || raw, rows);
            if (sum) await pushInfo({ rowType: 'aiSummary', input: raw, hotelName: rows.find((r) => r.hotelName)?.hotelName || null,
                sources: [...new Set(rows.map((r) => r.source))], ...sum, scrapedAt: new Date().toISOString() });
        } catch (e) { log.warning(`AI summary for ${raw} failed: ${e.status || ''} ${e.message} ${e.error ? JSON.stringify(e.error).slice(0, 500) : ''}`); await pushInfo(makeError({ input: raw, code: 'AI_SUMMARY_FAILED', message: e.message })); }
        forSummary.delete(raw);
    }
}

const linked = (raw) => ['page', 'chosen'].includes(pages.get(raw)?.kind) && !hotels.includes(raw);
const followed = (raw, t) => linked(raw) && !pages.get(raw).fix?.has(t.channel);
async function processTarget(target, raw) {
    const mod = CHANNELS[target.channel];
    const providers = target.channel === 'agoda' ? (target.providersOnly || ['agoda', 'booking']).filter((p) => channels.has(p)) : null;
    if (target.channel !== 'agoda' && !channels.has(target.channel)) {
        await pushInfo(makeError({ input: raw, source: target.channel, hotelId: target.hotelId, code: 'CHANNEL_DISABLED', message: `Channel ${target.channel} not selected in "channels"` }));
        return;
    }
    if (providers && !providers.length) {
        await pushInfo(makeError({ input: raw, source: 'agoda', hotelId: target.hotelId, code: 'CHANNEL_DISABLED', message: 'Neither agoda nor booking selected in "channels"' }));
        return;
    }
    const isResi = mod.transport === 'resi';
    if (stop) { await pushInfo(notRead(raw, target)); return; }
    // Two input lines (a name and a link, or two spellings) can be the same hotel: it is read, and charged, once.
    const hid = target.hotelId ?? target.extra?.pageUrl ?? raw;
    const allSources = target.channel === 'agoda' ? (target.bookingUrl ? providers.filter((p) => p === 'booking') : providers) : [target.channel];
    const twins = allSources.map((src) => [src, ledger.claim(src, hid, raw)]).filter(([, by]) => by !== null);
    if (twins.length) await pushInfo(twins.map(([src, by]) => makeError({ input: raw, source: src, hotelId: hid, code: 'SAME_HOTEL_ALREADY_READ',
        message: `Same hotel on ${src} as "${by}" in this run. Its reviews are in the results once and charged once.` })));
    const sources = allSources.filter((src) => !twins.some(([x]) => x === src) && !ledger.isFinished(src, hid));
    if (allSources.length && !sources.length) return;
    if (isResi && (budgetHit || tripped(target.channel))) {
        await pushInfo(makeError({ input: raw, source: target.channel, hotelId: target.hotelId, code: budgetHit ? 'PROXY_BUDGET_REACHED' : 'CHANNEL_BLOCKED_THIS_RUN',
            message: budgetHit ? 'Proxy budget for this run is used up (input maxProxyMB). Not charged.' : `${target.channel} blocked most hotels in this run, so it was skipped. Try again later. Not charged.` }));
        return;
    }
    const state = onlyNew ? await loadState(target.channel, hid, runId) : null;
    const ctx = { http, trace: tape ? (m) => log.info(m) : null, resi: isResi ? await getResi() : null, log, partial: false, partialReason: null, hotelMeta: null };
    if (target.bookingUrl && !sources.length) {
        await pushInfo(makeError({ input: raw, source: 'booking', code: 'CHANNEL_DISABLED', message: 'Booking.com URL given but "booking" is not selected in channels' }));
        return;
    }
    // onlyNew: new = not delivered before and not older than what the last complete run had reached (see state.js).
    const cutoffs = state ? Object.fromEntries(sources.map((src) => [src, cutoffFor(state, src)])) : {};
    // includeUpdates: delivered reviews of the last weeks are read again and compared; changed ones come back, free of charge.
    const recheck = state && includeUpdates ? sources.map((src) => recheckFrom(state, src)) : [];
    const known = [...Object.values(cutoffs), ...recheck].filter((x) => x != null);
    const stopAtDate = known.length ? new Date(Math.min(...known)) : null;
    const earlier = sources.flatMap((src) => ledger.earlierReviews(src, hid));
    const opts = { recheck: includeUpdates, maxReviews: (filter.active ? maxReviews * filter.scanFactor : maxReviews) + (includeUpdates ? state.ids.size : 0), sinceDate, stopAtDate, includeReviewerNames, knownIds: state?.ids || new Set(), onlyNew, resume: earlier.length > 0 || sources.some((src) => state?.open[src]),
        providers: target.channel === 'agoda' ? sources : null, language: filter.languages[0] || null, agodaWarmup: input.agodaWarmup, oldWay: OLD_WAY.has(target.channel), tophotelsFullText: input.tophotelsFullText === true };
    const got = [...earlier]; const perSource = {}; const scanned = {}; const filteredOut = {};
    const takenPer = {}; let taken = earlier.length; let pending = []; let pendingSince = 0;
    for (const row of earlier) { takenPer[row.source] = (takenPer[row.source] || 0) + 1; perSource[row.source] = (perSource[row.source] || 0) + 1; }
    // cut = not read to the end; stopped = because the run's own limit came first
    let yielded = 0; let cut = false; let stopped = false; const cutSources = new Set();
    // With filters each site gets its own maxReviews (Agoda also carries Booking.com reviews); without, the hotel page does.
    const satisfied = () => (filter.active ? sources.every((src) => (takenPer[src] || 0) >= maxReviews) : taken >= maxReviews);
    // Until the end is reached the state says "unfinished", so a run that dies here loses nothing and repeats nothing.
    const sigs = new Map(); let changed = []; let updates = 0; // sigs: fingerprints of the reviews seen in this run
    const remember = async (complete) => { if (state && (got.length || Object.keys(state.open).length || sigs.size)) await saveState(target.channel, hid, state, got, { complete, runId, sources, sigs }); };
    const flushUpdates = async () => {
        const rows = changed; changed = [];
        if (!rows.length) return;
        await Actor.pushData(rows); // no charge: the review itself was paid for when it was new
        updates += rows.length;
        for (const row of rows) { sigs.set(row.reviewId, signature(row)); digest.update(row, raw); }
    };
    const flush = async () => {
        const rows = pending; pending = [];
        if (!rows.length) return;
        const saved = await pushReviews(rows);
        if (saved.length < rows.length) stopped = true;
        for (const row of saved) {
            status.review(raw); health?.add(row);
            digest.add(row, raw);
            addForSummary(row, raw);
            got.push(row); if (state) sigs.set(row.reviewId, signature(row)); perSource[row.source] = (perSource[row.source] || 0) + 1;
        }
        await remember(() => false);
    };
    const complete = (row) => {
        if (target.bookingUrl && row.source === 'booking') row.hotelUrl = row.hotelUrl || target.bookingUrl;
        if (!row.hotelName) row.hotelName = ctx.hotelMeta?.hotelName || target.hotelName || target.matchedHotelName || null;
        row.input = raw;
    };
    try {
        try {
        if (satisfied()) cut = true;
        else for await (const row of mod.fetchReviews(target, opts, ctx)) {
            if (stop) { stopped = true; break; }
            yielded++;
            scanned[row.source] = (scanned[row.source] || 0) + 1;
            fillLanguage(row);
            // Before the filters: a review that was delivered and no longer fits them has changed, too.
            if (state && state.ids.has(row.reviewId)) {
                if (!includeUpdates) continue;
                const now = signature(row); const what = changesOf(state.sigs.get(row.reviewId), now);
                if (!what.length) { sigs.set(row.reviewId, now); continue; }
                if (!ledger.addReview(row)) { sigs.set(row.reviewId, now); continue; } // an earlier start of this run gave it already
                complete(row); row.changeType = 'updated'; row.changedFields = what;
                changed.push(row);
                if (changed.length >= BATCH) await flushUpdates();
                continue;
            }
            if (filter.active) {
                if (!filter.pass(row)) { filteredOut[row.source] = (filteredOut[row.source] || 0) + 1; continue; }
                if ((takenPer[row.source] || 0) >= maxReviews) { cutSources.add(row.source); continue; }
            }
            if (cutoffs[row.source] != null && row.reviewDate && Date.parse(row.reviewDate) < cutoffs[row.source]) continue;
            if (!ledger.addReview(row)) continue;
            complete(row);
            if (onlyNew) row.changeType = 'new';
            taken++; takenPer[row.source] = (takenPer[row.source] || 0) + 1;
            if (!pending.length) pendingSince = Date.now();
            pending.push(row);
            if (pending.length >= BATCH || Date.now() - pendingSince > BATCH_MS || charged + pending.length >= maxTotal) await flush();
            if (satisfied()) { cut = true; break; }
        }
        } finally { await flush(); await flushUpdates(); } // rows read before an error are kept
    } catch (e) {
        cut = true;
        const blocked = e instanceof BlockedError;
        if (e instanceof BudgetError) budgetHit = true;
        if (isResi) noteResult(target.channel, blocked);
        log.warning(`${raw}: ${e.message}`);
        const inactive = /not active|HTTP 404/i.test(e.message || '');
        if (inactive && followed(raw, target)) await links.seen(pages.get(raw).url, pages.get(raw).city, target.channel, { gone: true });
        await pushInfo(makeError({ input: raw, source: target.channel, hotelId: target.hotelId, code: blocked ? 'BLOCKED' : inactive ? 'HOTEL_NOT_FOUND_OR_INACTIVE' : 'FETCH_FAILED',
            message: e instanceof BudgetError ? e.message : blocked ? `${target.channel} blocked this request (${e.status ?? 'challenge'})${isResi ? ` on ${target.channel === 'booking' ? 5 : 3} residential sessions` : ''}. Not charged; try again later.` : e.message }));
        if (got.length) { ctx.partial = true; ctx.partialReason = ctx.partialReason || 'fetch_failed_midway'; } else return;
    }
    if (yielded >= opts.maxReviews) cut = true;
    if (stopped) { cut = true; ctx.partial = true; ctx.partialReason = ctx.partialReason || 'run_limit_reached'; }
    if (target.bookingUrl && !got.length && !ctx.partial) {
        await pushInfo(makeError({ input: raw, source: 'booking', hotelId: target.hotelId, code: 'NO_BOOKING_REVIEWS_ON_AGODA',
            message: `Matched "${target.matchedHotelName}" on Agoda, but Agoda shows no Booking.com reviews for it. Try the full address of the hotel page on Booking.com, or booking:<hotel id>.` }));
        return;
    }
    if (isResi && !ctx.partial) noteResult(target.channel, false);
    await remember((src) => !cut && !ctx.partial && !cutSources.has(src));
    if (state) for (const src of sources) if (cutoffs[src] == null) digest.firstRun(raw, src);
    const m = ctx.hotelMeta || {};
    if (got.length) await lookups.paid(raw);
    if (followed(raw, target) && await links.seen(pages.get(raw).url, pages.get(raw).city, target.channel, { name: m.hotelName || got[0]?.hotelName })) log.warning(`${raw}: ${target.channel} now shows the name "${m.hotelName || got[0]?.hotelName}". The next run checks this link again.`);
    const summaries = [];
    for (const src of sources) {
        const rows = got.filter((r) => r.source === src);
        summaries.push(makeSummary({ source: src, via: rows[0]?.via || (src === 'booking' && target.channel === 'agoda' ? 'agoda' : src === 'tripcom' ? 'ctrip' : src), hotelId: hid,
            hotelName: m.hotelName || target.hotelName || rows[0]?.hotelName, hotelUrl: m.url || target.hotelUrl, input: raw,
            matchedHotelName: target.matchedHotelName, matchConfidence: target.matchConfidence, matchVia: target.matchVia,
            place: target.place, matchEvidence: target.proof, distanceKm: target.distanceKm, yourCode: splitCode(raw).code,
            scanned: scanned[src] || 0, filteredOut: filter.active ? filteredOut[src] || 0 : null,
            totalReviews: m.totals?.[{ agoda: 332, booking: 3038 }[src]] ?? (sources.length === 1 ? m.totalReviews : null), avgRating10: m.avgRating10,
            subRatings: sources.length === 1 ? m.subRatings : null,
            reviewsReturned: rows.length, avgRating10Returned: (() => { const v = rows.map((r) => r.rating10).filter((x) => typeof x === 'number'); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null; })(), newestReviewDate: rows.map((r) => r.reviewDate).filter(Boolean).sort().pop(),
            partial: ctx.partial, partialReason: ctx.partialReason }));
    }
    await pushInfo(summaries);
    log.info(`${raw}: ${got.length} reviews ${JSON.stringify(perSource)}${updates ? ` + ${updates} changed` : ''}${ctx.stats ? ` calls=${ctx.stats.calls} empty=${ctx.stats.empty}${ctx.stats.repeats ? ` limited=${ctx.stats.repeats}` : ''}` : ''}${ctx.partial ? ` (partial: ${ctx.partialReason})` : ''}`);
}

// What this run can cost at most, said before the first review is read.
const pricing = Actor.getChargingManager().getPricingInfo();
const price = free ? 0 : pricing.perEventPrices?.review ?? 0.0015;
const pageCount = (kinds) => [...pages.values()].filter((p) => kinds.includes(p.kind)).length;
const costOf = (lines, places) => {
    if (matchOnly) return { maxReviews: 0, maxUsd: 0 };
    const reviews = maxReviewsOf({ lines: [...lines, ...[...pages.values()].filter((p) => p.line).map((p) => p.line)], pages: pageCount(['page', 'chosen']), places, maxHotels: Math.min(Math.max(Number(input.maxHotels) || 20, 1), 1000), channels, perHotel: maxReviews, total: maxTotal, filtered: filter.active, autoMatch: autoMatchOn });
    return { maxReviews: reviews, maxUsd: Math.min(reviews * price, pricing.maxTotalChargeUsd ?? Infinity) };
};
if (hotels.length > 50) log.warning(`${hotels.length} hotels in one run: up to 50 is what we test. For longer lists start several runs, so that one slow site does not hold up all of them.`);
const single = [...pages.values()].filter((p) => p.kind === 'site'); // said before anything is read
const note = single.length ? `${single.length === 1 ? 'One link is' : `${single.length} links are`} from a review site (${[...new Set(single.map((p) => LABEL[p.site]))].join(', ')}): only that site is read.` : null;
await status.begin({ hotels: hotels.length + pages.size, places: searchLocations, note, ...costOf(hotels, searchLocations.length) });

// v0.10 discovery: a place -> its hotels (Booking.com's list), each then read on every selected channel like a typed name.
for (const place of searchLocations) {
    try {
        const rs = await getResi();
        const found = await discoverHotels(rs.client({ country: 'US' }), place, { maxHotels: Math.min(Math.max(Number(input.maxHotels) || 20, 1), 1000),
            onlyHotels: input.onlyHotels !== false, minReviews: Number(input.minHotelReviews) || 0, log });
        if (!found.length) await pushInfo(makeError({ input: place, code: 'NO_HOTELS_FOUND', message: `Booking.com lists no matching properties for "${place}"` }));
        for (const h of found) {
            const line = h.city && !h.name.toLowerCase().includes(h.city.toLowerCase()) ? `${h.name}, ${h.city}` : h.name;
            if (hotels.includes(line)) continue;
            hotels.push(line); hints.set(line, { booking: h, place });
        }
    } catch (e) {
        if (e instanceof BudgetError) budgetHit = true;
        await pushInfo(makeError({ input: place, code: e instanceof BudgetError ? 'PROXY_BUDGET_REACHED' : 'DISCOVERY_FAILED', message: e.message }));
    }
}
if (searchLocations.length) { log.info(`Hotels to read: ${hotels.length}.`); await status.begin({ hotels: hotels.length + pages.size, note, ...costOf(hotels, 0) }); }

const queue = [...new Set([...pages.keys(), ...hotels])]; const total = queue.length;
if (matchOnly && queue.length > MATCH_ONLY_MAX) for (const h of queue.splice(MATCH_ONLY_MAX)) await pushInfo(makeError({ input: h, code: 'NOT_CHECKED', message: `Only the first ${MATCH_ONLY_MAX} hotels are looked up in one free "matchOnly" run. Put this one in the next run.` }));
await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length) { const h = queue.shift(); await processHotel(h); status.done(h); }
}));
if (offerFull) await pushInfo(makeError({ input: [...pages.keys(), ...hotels].join(', ').slice(0, 300), code: 'FREE_OFFER_USED_UP', message: `The free offer of ${free.maxReviews} reviews is used up, so this run stopped early. Nothing in this run was charged. The next runs are charged at the normal price.` }));
if (tape) await Actor.setValue('SITE_ANSWERS', tape.names);
const dg = digest.build();
await Actor.setValue('DIGEST', dg);
if ((input.slackWebhookUrl || input.webhookUrl) && !runState.digestSent) {
    await sendDigest(dg, { slackWebhookUrl: input.slackWebhookUrl, webhookUrl: input.webhookUrl, log, onlyIfNew: input.notifyOnlyIfNew !== false });
    await markRun('digestSent');
}
log.info(`Done. Review rows pushed: ${charged}.${resi ? ` Residential: ${resi.stats.requests} requests, ~${(resi.stats.bytes / 1048576).toFixed(1)} MB, ${resi.stats.sessions} sessions, ${resi.stats.blocked} blocked responses.` : ''}`);
let outcome = matchOnly ? status.endMatch({ hotels: total }) : status.end({ reviews: charged, hotels: total });
if (health) {
    const h = health.result();
    await Actor.setValue('HEALTH', h);
    outcome = `${h.ok ? 'CHECK OK.' : `CHECK FAILED: ${h.broken.map((b) => `${b.what} (${b.problem})`).join(', ')}.`} ${outcome}`.slice(0, 490);
}
log.info(outcome);
await Actor.exit(free ? `${outcome} Free offer: ${charged} reviews, not charged. ${free.used} of ${free.maxReviews} used, until ${free.until.slice(0, 10)}.` : outcome);
