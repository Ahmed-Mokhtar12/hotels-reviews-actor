// HRS (hrs.de) guest reviews (plain HTTP). The public hotel page (Next.js) carries the latest reviews in its RSC flight
// data as `hotelRatings` (sorted LatestRatingFirst). One page per hotel = everything HRS shows publicly (about the last
// 2 years). No review id on HRS -> stable hash of date + author + text. Rating scale /10 (`ratio`), sub-scores 1–10 (0 = none).
import { createHash } from 'node:crypto';
import { makeReview } from '../schema.js';

export const id = 'hrs';
const BASE = 'https://www.hrs.de';

export function parseTarget(input) {
    const s = String(input ?? '').trim();
    let m = /^hrs:(\d+)$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1], extra: {} };
    let u; try { u = new URL(s); } catch { return null; }
    if (!/(^|\.)hrs\.(de|com|at|ch|it|fr|es|nl|pl|cz)$/i.test(u.hostname)) return null;
    m = /\/hotel\/(?:[^/]*?[-_])?(\d{2,})(?:[/?#.]|$)/i.exec(u.pathname + '/') || /[?&]hotelnumber=(\d+)/i.exec(u.search);
    return m ? { channel: id, hotelId: m[1], extra: { url: s } } : null;
}

// All self.__next_f.push([1,"..."]) strings joined = the RSC flight text.
export function flightText(html) {
    let out = '';
    for (const m of String(html || '').matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
        try { out += JSON.parse(m[1]); } catch { /* skip broken chunk */ }
    }
    return out;
}

// JSON value that follows "key": in text (string-aware bracket match). null if not found / not JSON.
export function grabJson(text, key) {
    const i = text.indexOf(`"${key}":`);
    if (i < 0) return null;
    let j = i + key.length + 3;
    while (text[j] === ' ') j++;
    const open = text[j]; const close = open === '[' ? ']' : open === '{' ? '}' : null;
    if (!close) return null;
    let depth = 0; let inStr = false;
    for (let k = j; k < text.length; k++) {
        const c = text[k];
        if (inStr) { if (c === '\\') k++; else if (c === '"') inStr = false; continue; }
        if (c === '"') inStr = true;
        else if (c === open) depth++;
        else if (c === close && --depth === 0) { try { return JSON.parse(text.slice(j, k + 1)); } catch { return null; } }
    }
    return null;
}

const VOTE_KEYS = {
    hotelTidiness: 'cleanliness', pricePerformanceRatio: 'value', hotelAmbiance: 'ambiance', friendlinessOfReception: 'reception',
    serviceOfHotelEmployees: 'staff', breakfastService: 'breakfast', restaurantService: 'restaurant', wellnessRanking: 'wellness',
    roomSize: 'roomSize', roomConfiguration: 'roomFurnishing', qualityOfBeds: 'beds', sanitaryFacilities: 'bathroom',
};
const TRAVELER = { PRIVATE: 'leisure', BUSINESS: 'business', COMPANY: 'business' };
const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

export function parsePage(html) {
    const flight = flightText(html);
    const ratings = grabJson(flight, 'hotelRatings') || [];
    const details = grabJson(flight, 'hotelRatingsDetails');
    const ld = /"aggregateRating":\{[^}]*"ratingValue":([\d.]+)/.exec(html);
    const ldCount = /"aggregateRating":\{[^}]*"ratingCount":(\d+)/.exec(html);
    const shown = /numberOfRatings[^>]*>\((\d+)\)/.exec(html);
    const h1 = /HotelBasics_hotelName[^>]*>\s*<h1[^>]*>([^<]+)</.exec(html);
    const title = /<title>([^<]+?)\s+bei HRS/i.exec(html);
    const subRatings = {};
    for (const [k, v] of Object.entries(details?.valuesByCategory?.ALLHRS || {})) if (VOTE_KEYS[k] && v > 0) subRatings[VOTE_KEYS[k]] = v;
    return {
        items: Array.isArray(ratings) ? ratings.filter((r) => r && !r.filtered) : [],
        hotelName: decode(h1?.[1] || title?.[1] || '').trim() || null,
        avgRating10: ld ? Number(ld[1]) : null,
        total: shown ? Number(shown[1]) : (Array.isArray(ratings) ? ratings.length : null),
        ratingCount: ldCount ? Number(ldCount[1]) : null,
        subRatings: Object.keys(subRatings).length ? subRatings : null,
    };
}

export function reviewIdOf(r) {
    const key = [r.date, r.travellerName, r.ratio, r.guestPositiveComment, r.guestNegativeComment].map((x) => String(x ?? '')).join('|');
    return 'hrs_' + createHash('sha1').update(key).digest('hex').slice(0, 16);
}

export function mapReview(r, t, opts = {}) {
    const pos = String(r.guestPositiveComment || '').trim() || null;
    const neg = String(r.guestNegativeComment || '').trim() || null;
    const reply = [r.hotelPositiveComment, r.hotelNegativeComment].map((x) => String(x || '').trim()).filter(Boolean).join('\n\n') || null;
    const subRatings = {};
    for (const v of r.votes || []) if (VOTE_KEYS[v?.type] && v.vote > 0) subRatings[VOTE_KEYS[v.type]] = v.vote;
    return makeReview({
        source: 'hrs', hotelId: t.hotelId, hotelName: t.hotelName, hotelUrl: t.hotelUrl,
        reviewId: reviewIdOf(r), rating: r.ratio ?? null, ratingScale: 10,
        text: [pos, neg].filter(Boolean).join('\n') || null, positives: pos, negatives: neg,
        language: r.locale || null, reviewDate: r.date || null,
        travelerType: TRAVELER[r.travellerType] || (r.travellerType ? String(r.travellerType).toLowerCase() : null),
        reviewerName: r.travellerName || null, hotelReply: reply,
        subRatings: Object.keys(subRatings).length ? subRatings : null,
        recommend: typeof r.hotelRecommendation === 'boolean' ? r.hotelRecommendation : null,
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const hotelUrl = `${BASE}/de/hotel/${target.hotelId}`;
    const t = { ...target, hotelUrl };
    ctx.hotelMeta = { hotelName: t.hotelName || null, totalReviews: null, avgRating10: null, url: hotelUrl };
    const res = await ctx.http.request(hotelUrl, { headers: { accept: 'text/html,application/xhtml+xml', 'accept-language': 'de-DE,de;q=0.9,en;q=0.8' } });
    const pg = parsePage(res.text);
    if (!pg.hotelName && !pg.items.length && !/hrs/i.test(res.text.slice(0, 5000))) throw new Error('hrs: hotel page not recognised');
    t.hotelName = t.hotelName || pg.hotelName;
    Object.assign(ctx.hotelMeta, { hotelName: t.hotelName, totalReviews: pg.total, avgRating10: pg.avgRating10, subRatings: pg.subRatings });
    const maxReviews = opts.maxReviews ?? Infinity;
    const known = opts.knownIds || new Set();
    const cutoffs = [opts.sinceDate, opts.stopAtDate].filter(Boolean).map((d) => new Date(d).getTime()).filter((n) => !Number.isNaN(n));
    const cutoff = cutoffs.length ? Math.max(...cutoffs) : null;
    const items = [...pg.items].sort((a, b) => Date.parse(b.date || 0) - Date.parse(a.date || 0));
    let n = 0;
    for (const r of items) {
        if (n >= maxReviews) return;
        const row = mapReview(r, t, opts);
        if (known.has(row.reviewId)) return;
        if (cutoff != null && row.reviewDate && Date.parse(row.reviewDate) < cutoff) return;
        yield row; n++;
    }
}
