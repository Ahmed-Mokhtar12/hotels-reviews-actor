// HolidayCheck (residential DE + impit, owner-approved 15 Dec 2026). Rows: source 'holidaycheck'. Rating scale 1–6.
import { makeReview } from '../schema.js';
import { pageLoop } from './_paging.js';

export const id = 'holidaycheck';
export const transport = 'resi';
export const PER_PAGE = 50;
const UUID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
const SELECT = 'id,entryDate,travelDate,title,texts,ratings,recommendation,originalLocale';

export function parseTarget(input) {
    const s = String(input ?? '').trim();
    let m = /^holidaycheck:([0-9a-f-]{36})$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1].toLowerCase(), extra: {} };
    let u; try { u = new URL(s); } catch { return null; }
    if (!/(^|\.)holidaycheck\.(de|at|ch|com)$/i.test(u.hostname)) return null;
    m = UUID.exec(u.pathname);
    if (!m) return null;
    const slug = u.pathname.split('/').filter(Boolean)[1];
    const name = slug && slug.length > 2 && !UUID.test(slug) ? slug.replace(/-/g, ' ') : null;
    return { channel: id, hotelId: m[1].toLowerCase(), extra: { url: s, hotelName: name } };
}

export const reviewsUrl = (uuid, offset, limit = PER_PAGE) =>
    `https://www.holidaycheck.de/svc/api-hotelreview/v3/hotelreview?select=${SELECT}&filter=hotel.id:${uuid}&sort=entryDate:desc&limit=${limit}&offset=${offset}`;

const sixToTen = (v) => (v == null ? null : Math.round((Number(v) / 6) * 1000) / 100);
const SECTION_ORDER = ['GENERAL', 'HOTEL', 'ROOM', 'SERVICE', 'LOCATION', 'FOOD', 'SPORT'];

export function mapReview(r, t, opts = {}) {
    const texts = r.texts || {};
    const keys = [...SECTION_ORDER.filter((k) => texts[k]), ...Object.keys(texts).filter((k) => !SECTION_ORDER.includes(k) && texts[k])];
    const text = keys.map((k) => (k === 'GENERAL' ? texts[k] : `${k[0]}${k.slice(1).toLowerCase()}: ${texts[k]}`)).join('\n\n') || null;
    const sub = {};
    for (const [k, v] of Object.entries(r.ratings || {})) {
        if (k === 'GENERAL' || !v) continue;
        const vals = v.GENERAL != null ? [v.GENERAL] : Object.values(v).filter((x) => typeof x === 'number');
        if (vals.length) sub[k.toLowerCase()] = sixToTen(vals.reduce((a, b) => a + b, 0) / vals.length);
    }
    return makeReview({
        source: 'holidaycheck', hotelId: t.hotelId, hotelName: t.hotelName, hotelUrl: t.hotelUrl,
        reviewId: r.id, reviewUrl: null,
        rating: r.ratings?.GENERAL?.GENERAL ?? r.ratings?.HOTEL?.GENERAL, ratingScale: 6,
        title: r.title, text, language: r.originalLocale,
        reviewDate: r.entryDate ? new Date(r.entryDate).toISOString() : null,
        stayDate: r.travelDate ? new Date(r.travelDate).toISOString() : null,
        subRatings: Object.keys(sub).length ? sub : null,
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const hotelUrl = target.extra?.url || `https://www.holidaycheck.de/hi/x/${target.hotelId}`;
    const t = { ...target, hotelName: target.hotelName || target.extra?.hotelName || null, hotelUrl };
    ctx.hotelMeta = { hotelName: t.hotelName, totalReviews: null, avgRating10: null, url: hotelUrl };
    const http = ctx.resi.client({ country: 'DE' });
    yield* pageLoop({
        name: 'holidaycheck', opts, ctx,
        fetchPage: async (p) => {
            const res = await http.request(reviewsUrl(t.hotelId, p * PER_PAGE), { headers: { accept: 'application/json', referer: hotelUrl } });
            const d = res.data || {};
            if (ctx.hotelMeta.totalReviews == null) ctx.hotelMeta.totalReviews = d.total ?? null;
            return { items: d.items || [], done: (d.items || []).length < PER_PAGE };
        },
        toRow: (r) => mapReview(r, t, opts),
    });
}
