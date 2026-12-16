// Traveloka hotel reviews (residential proxy + TLS impersonation, owner-approved 16 Dec 2026).
// Same public JSON API the Traveloka website calls: first POST /api/v2/user/context/web (the site sets its session
// cookies tvl/tvs/tvo there), then POST /api/v2/hotel/getHotelReviews, newest first, 50 per page. Nothing is solved.
// Rows: source 'traveloka'. Rating scale 0–10. Text = original review; textTranslated = Traveloka's English version.
import { makeReview } from '../schema.js';
import { pageLoop } from './_paging.js';

export const id = 'traveloka';
export const transport = 'resi';
export const PER_PAGE = 50;
const HOST = 'https://www.traveloka.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36';
const LANG = { ENGLISH: 'en', INDONESIAN: 'id', MALAY: 'ms', THAI: 'th', VIETNAMESE: 'vi', JAPANESE: 'ja', KOREAN: 'ko', CHINESE: 'zh', TRADITIONAL_CHINESE: 'zh', SIMPLIFIED_CHINESE: 'zh', TAGALOG: 'tl', FILIPINO: 'tl' };

export function parseTarget(input) {
    const s = String(input ?? '').trim();
    let m = /^traveloka:(\d{6,})$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1], extra: {} };
    let u; try { u = new URL(s); } catch { return null; }
    if (!/(^|\.)traveloka\.com$/i.test(u.hostname)) return null;
    if (!/\/hotel\//i.test(u.pathname)) return null;
    m = /-(\d{9,})\/?$/.exec(u.pathname) || /^(\d{9,})$/.exec(u.searchParams.get('hotelId') || u.searchParams.get('id') || '');
    if (!m) return null;
    const slug = /\/hotel\/[^/]+\/([^/]+)-\d{9,}\/?$/i.exec(u.pathname);
    return { channel: id, hotelId: m[1], extra: { url: s, hotelName: slug ? slug[1].replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : null } };
}

export const reviewsBody = (hotelId, skip, top = PER_PAGE) => ({
    fields: [], clientInterface: 'desktop',
    data: {
        filterSortSpec: { travelTheme: null, travelType: null, sortType: null, tagIds: [] },
        hotelReviewFilterClientSpec: { hasPhotos: false }, hotelReviewSortClientSpec: { sortType: null },
        ascending: true, reviewLanguage: null, hotelId: String(hotelId), skip, top,
    },
});
export const contextBody = { clientInterface: 'desktop', data: { client: 'MOBILE_WEB', info: { 'User-Agent': UA }, query: {} }, context: {}, fields: [] };

const ms = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : new Date(Number(v)).toISOString());
const score = (v) => (v == null || v === '' || Number.isNaN(Number(v)) || Number(v) <= 0 ? null : Number(v));

export function mapReview(r, t, opts = {}) {
    const original = r.originalReviewText || r.reviewText || null;
    const translated = r.reviewText && r.originalReviewText && r.reviewText.trim() !== r.originalReviewText.trim() ? r.reviewText : null;
    const sub = {};
    for (const k of ['cleanliness', 'comfort', 'service', 'food', 'location']) { const v = score(r[`${k}Score`]); if (v != null) sub[k] = v; }
    const lang = LANG[String(r.language || '').toUpperCase()] || null;
    return makeReview({
        source: 'traveloka', hotelId: t.hotelId, hotelName: t.hotelName, hotelUrl: t.hotelUrl,
        reviewId: r.reviewId, reviewUrl: null,
        rating: score(r.overallScore), ratingScale: 10,
        text: original, textTranslated: translated,
        language: translated ? null : lang, // with a translation, Traveloka's language field is the shown (translated) one
        reviewDate: ms(r.timestamp),
        travelerType: r.travelPurpose?.travelPurposeText || r.travelTypeDisplayName || null,
        reviewerName: r.anonymous ? null : r.reviewerName,
        hotelReply: r.businessReply?.replyText || null, hotelReplyDate: ms(r.businessReply?.timestamp),
        subRatings: Object.keys(sub).length ? sub : null,
        helpfulVotes: r.reactionSummaries?.reactionSummaryMap?.LIKE?.reactionCount ?? null,
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const hotelUrl = target.extra?.url || `${HOST}/en-sg/hotel/detail?spec=${target.hotelId}`;
    const t = { ...target, hotelName: target.hotelName || target.extra?.hotelName || null, hotelUrl };
    ctx.hotelMeta = { hotelName: t.hotelName, totalReviews: null, avgRating10: null, url: hotelUrl };
    const headers = { accept: '*/*', origin: HOST, referer: `${HOST}/en-sg/`, 'x-route-prefix': 'en-sg', 'x-client-interface': 'desktop', 'user-agent': UA };
    const http = ctx.resi.client({ country: 'SG', warmup: { url: `${HOST}/api/v2/user/context/web`, method: 'POST', json: contextBody, headers: { ...headers, 'x-domain': 'user' } } });
    yield* pageLoop({
        name: 'traveloka', opts, ctx,
        fetchPage: async (p) => {
            const res = await http.request(`${HOST}/api/v2/hotel/getHotelReviews`, { method: 'POST', json: reviewsBody(t.hotelId, p * PER_PAGE), headers: { ...headers, 'x-domain': 'accomContent' } });
            const d = res.data?.data || {};
            if (ctx.hotelMeta.totalReviews == null) {
                const a = d.aggregateInfo || {};
                // numReviews = written reviews the API lists; numOfReviews also counts rating-only stays.
                ctx.hotelMeta.totalReviews = Number(d.numReviews) || Number(a.numOfReviews) || null;
                ctx.hotelMeta.avgRating10 = score(a.overallScore);
            }
            const items = d.reviewList || [];
            return { items, done: items.length < PER_PAGE };
        },
        toRow: (r) => mapReview(r, t, opts),
    });
}
