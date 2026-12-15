// Naver Place (Korea) visitor reviews (plain HTTP, public GraphQL used by the place page). Rows: source 'naver'. Rating scale 1–5.
// Paging is cursor based: input.after = cursor of the last item. Newest first. 50 per page.
import { makeReview } from '../schema.js';
import { pageLoop } from './_paging.js';

export const id = 'naver';
const API = 'https://pcmap-api.place.naver.com/graphql';
const PAGE = 'https://pcmap.place.naver.com';
const SIZE = 50;

const QUERY = 'query getVisitorReviews($input: VisitorReviewsInput) { visitorReviews(input: $input) { items { id cursor rating author { nickname } body created visited representativeVisitDateTime originType language reply { body created } } total } }';

export function parseTarget(input) {
    const s = String(input ?? '').trim();
    let m = /^naver:(\d+)$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1], extra: {} };
    let u; try { u = new URL(s); } catch { return null; }
    if (!/(^|\.)(place\.naver\.com|map\.naver\.com)$/i.test(u.hostname)) return null;
    m = /\/place\/(\d+)/.exec(u.pathname) || /^\/(?:accommodation|hotel|place|restaurant|hairshop|hospital)\/(\d+)/.exec(u.pathname);
    return m ? { channel: id, hotelId: m[1], extra: {} } : null;
}

// "12.5.토" (this year) or "25.3.10.월" (YY.M.D) -> ISO date in KST
export function naverDate(s, now = new Date()) {
    const m = /^(?:(\d{2,4})\.)?(\d{1,2})\.(\d{1,2})\./.exec(String(s || '').trim());
    if (!m) return null;
    const kstNow = new Date(now.getTime() + 9 * 3600e3);
    let y = m[1] ? Number(m[1]) : kstNow.getUTCFullYear();
    if (y < 100) y += 2000;
    const mo = Number(m[2]); const d = Number(m[3]);
    if (!m[1]) { const cand = Date.UTC(y, mo - 1, d); if (cand > kstNow.getTime() + 86400e3) y -= 1; }
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}T00:00:00+09:00`;
}

export function buildBody(hotelId, after) {
    const input = { businessId: String(hotelId), businessType: 'accommodation', item: '0', page: 1, size: SIZE, isPhotoUsed: false, includeContent: true, getUserStats: false, includeReceiptPhotos: false, cidList: [], getReactions: false, getTrailer: false };
    if (after) input.after = after;
    return [{ operationName: 'getVisitorReviews', variables: { input }, query: QUERY }];
}

export function parsePage(json) {
    const d = Array.isArray(json) ? json[0] : json;
    if (d?.errors?.length) throw new Error(`naver: ${d.errors[0].message}`);
    const v = d?.data?.visitorReviews || {};
    return { total: v.total ?? null, items: v.items || [] };
}

export function mapReview(r, t, opts = {}, now = new Date()) {
    const stay = r.representativeVisitDateTime ? r.representativeVisitDateTime.slice(0, 10) + 'T00:00:00+09:00' : naverDate(r.visited, now);
    return makeReview({
        source: 'naver', hotelId: t.hotelId, hotelName: t.hotelName, hotelUrl: t.hotelUrl,
        reviewId: r.id, rating: r.rating ?? null, ratingScale: 5, title: null, text: r.body || null, language: r.language || 'ko',
        reviewDate: naverDate(r.created, now) || stay, stayDate: stay,
        reviewerName: r.author?.nickname || null, hotelReply: r.reply?.body || null, hotelReplyDate: naverDate(r.reply?.created, now),
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

const headers = (hid) => ({ accept: '*/*', 'content-type': 'application/json', origin: PAGE, referer: `${PAGE}/accommodation/${hid}/review/visitor`, 'accept-language': 'ko-KR,ko;q=0.9,en;q=0.8' });

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const t = { ...target, hotelUrl: `https://map.naver.com/p/entry/place/${target.hotelId}` };
    ctx.hotelMeta = { hotelName: t.hotelName || null, totalReviews: null, avgRating10: null, url: t.hotelUrl };
    if (!t.hotelName) {
        try {
            const res = await ctx.http.request(`${PAGE}/accommodation/${t.hotelId}/home`, { headers: { accept: 'text/html', 'accept-language': 'ko-KR,ko;q=0.9' } });
            const og = /property="og:title" content="([^"]+)"/.exec(res.text)?.[1];
            if (og) { t.hotelName = og.replace(/\s*[:|-]\s*네이버.*$/, '').trim() || null; ctx.hotelMeta.hotelName = t.hotelName; }
        } catch { /* name is optional */ }
    }
    let after = null;
    yield* pageLoop({
        name: 'naver', opts, ctx, sortedNewestFirst: true, maxPages: 400,
        fetchPage: async (p) => {
            const res = await ctx.http.request(API, { method: 'POST', headers: headers(t.hotelId), body: JSON.stringify(buildBody(t.hotelId, after)) });
            const pg = parsePage(res.data ?? JSON.parse(res.text));
            if (p === 0) ctx.hotelMeta.totalReviews = pg.total;
            after = pg.items.length ? pg.items[pg.items.length - 1].cursor : null;
            return { items: pg.items, done: !after || pg.items.length < SIZE };
        },
        toRow: (r) => mapReview(r, t, opts),
    });
}
