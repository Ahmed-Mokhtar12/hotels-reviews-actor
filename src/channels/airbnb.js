// Airbnb (plain HTTP, public web API v3 + the site's public web API key). Rows: source 'airbnb'. Rating scale 1–5.
// The persisted-query hash rotates; on PersistedQueryNotFound we read the current one from the listing page's JS bundles.
import { makeReview } from '../schema.js';
import { pageLoop } from './_paging.js';

export const id = 'airbnb';
export const PER_PAGE = 24;
const API_KEY = 'd306zoyjsyarp7ifhu67rjxn52tv0t20';
let HASH = 'cfdc3ffbe997a618795fc5a8f9a9b484054ce9be68c8788cd2ffda999934c5ae';

export function parseTarget(input) {
    const s = String(input ?? '').trim();
    let m = /^airbnb:(\d+)$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1], extra: {} };
    let u; try { u = new URL(s); } catch { return null; }
    if (!/(^|\.)airbnb\.[a-z.]+$/i.test(u.hostname)) return null;
    m = /\/rooms\/(?:plus\/)?(\d+)/i.exec(u.pathname);
    return m ? { channel: id, hotelId: m[1], extra: { url: `https://www.airbnb.com/rooms/${m[1]}` } } : null;
}

export function reviewsUrl(listingId, offset, hash = HASH) {
    const variables = { id: Buffer.from(`StayListing:${listingId}`).toString('base64'), pdpReviewsRequest: {
        fieldSelector: 'for_p3_translation_only', forPreview: false, limit: PER_PAGE, offset: String(offset), showingTranslationButton: false,
        first: PER_PAGE, sortingPreference: 'MOST_RECENT', numberOfAdults: '1', numberOfChildren: '0', numberOfInfants: '0', numberOfPets: '0', after: null } };
    const ext = { persistedQuery: { version: 1, sha256Hash: hash } };
    return `https://www.airbnb.com/api/v3/StaysPdpReviewsQuery/${hash}?operationName=StaysPdpReviewsQuery&locale=en&currency=USD&variables=${encodeURIComponent(JSON.stringify(variables))}&extensions=${encodeURIComponent(JSON.stringify(ext))}`;
}
const HEADERS = { accept: 'application/json', 'content-type': 'application/json', 'x-airbnb-api-key': API_KEY, 'x-airbnb-operation-id': 'StaysPdpReviewsQuery' };

export function findHash(js) {
    const m = /StaysPdpReviewsQuery['"]?\s*,\s*type\s*:\s*['"]query['"]\s*,\s*operationId\s*:\s*['"]([a-f0-9]{64})/.exec(js)
        || /operationId\s*:\s*['"]([a-f0-9]{64})['"][^}]{0,120}StaysPdpReviewsQuery/.exec(js)
        || /StaysPdpReviewsQuery[^]{0,200}?([a-f0-9]{64})/.exec(js);
    return m ? m[1] : null;
}

async function refreshHash(http, listingUrl) {
    const page = await http.request(listingUrl, { headers: { accept: 'text/html' } });
    const srcs = [...page.text.matchAll(/<script[^>]+src="(https:\/\/a0\.muscache\.com\/[^"]+\.js)"/g)].map((x) => x[1]);
    const direct = findHash(page.text); if (direct) return direct;
    for (const src of srcs.filter((s) => /pdp|Reviews|StaysPdp/i.test(s)).concat(srcs).slice(0, 25)) {
        const js = await http.request(src, { headers: { accept: '*/*' } }).catch(() => null);
        const h = js && findHash(js.text);
        if (h) return h;
    }
    return null;
}

export function mapReview(r, t, opts = {}) {
    return makeReview({
        source: 'airbnb', hotelId: t.hotelId, hotelName: t.hotelName, hotelUrl: t.hotelUrl,
        reviewId: r.id, rating: r.rating, ratingScale: 5,
        text: r.comments, textTranslated: r.localizedReview?.comments || null, language: r.language,
        reviewDate: r.createdAt, reviewerName: r.reviewer?.firstName,
        hotelReply: r.response || null, hotelReplyDate: null,
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const hotelUrl = target.extra?.url || `https://www.airbnb.com/rooms/${target.hotelId}`;
    const t = { ...target, hotelUrl };
    ctx.hotelMeta = { hotelName: t.hotelName || null, totalReviews: null, avgRating10: null, url: hotelUrl };
    let refreshed = false;
    const get = async (offset) => {
        try { return await ctx.http.request(reviewsUrl(t.hotelId, offset), { headers: HEADERS }); } catch (e) {
            if (refreshed || !/HTTP 400|PersistedQueryNotFound/i.test(e.message)) throw e;
            refreshed = true;
            const h = await refreshHash(ctx.http, hotelUrl);
            if (!h) throw new Error('airbnb: reviews query id changed and the new one was not found');
            HASH = h; ctx.log?.info?.(`airbnb: new query hash ${h.slice(0, 10)}…`);
            return ctx.http.request(reviewsUrl(t.hotelId, offset), { headers: HEADERS });
        }
    };
    yield* pageLoop({
        name: 'airbnb', opts, ctx,
        fetchPage: async (p) => {
            const res = await get(p * PER_PAGE);
            if (res.data?.errors?.length && !res.data?.data) throw new Error(`airbnb HTTP 400: ${res.data.errors[0].message}`);
            const rv = res.data?.data?.presentation?.stayProductDetailPage?.reviews;
            if (ctx.hotelMeta.totalReviews == null) ctx.hotelMeta.totalReviews = rv?.metadata?.reviewsCount ?? null;
            const items = rv?.reviews || [];
            return { items, done: items.length < PER_PAGE };
        },
        toRow: (r) => mapReview(r, t, opts),
    });
}
