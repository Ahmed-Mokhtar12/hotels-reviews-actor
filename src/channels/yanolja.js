// Yanolja / NOL (Korea) domestic stay reviews (plain HTTP, the public JSON API behind nol.yanolja.com review pages).
// Rows: source 'yanolja'. Rating scale 1–5. sort=HOST_CHOICE = newest first, but page 1 pins up to 3 "best" reviews on top.
import { makeReview } from '../schema.js';
import { pageLoop, cutoffOf } from './_paging.js';

export const id = 'yanolja';
const API = 'https://nol.yanolja.com/api/v2/reviews/page/domestic';

export function parseTarget(input) {
    const s = String(input ?? '').trim();
    let m = /^(?:yanolja|nol):(\d+)$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1], extra: {} };
    let u; try { u = new URL(s); } catch { return null; }
    if (!/(^|\.)yanolja\.com$/i.test(u.hostname)) return null;
    m = /\/(?:stay|reviews)\/domestic\/(\d+)/.exec(u.pathname) || /\/(?:hotel|motel|pension|guesthouse|place)\/(\d+)/.exec(u.pathname);
    return m ? { channel: id, hotelId: m[1], extra: {} } : null;
}

export const pageUrl = (hid, page) => `${API}/${hid}?page=${page}&sort=HOST_CHOICE`;

// "2026.12.05", "2일 전", "3시간 전", "어제", "오늘" -> ISO date (KST)
export function yaDate(s, now = new Date()) {
    const t = String(s || '').trim();
    let m = /^(\d{4})\.(\d{1,2})\.(\d{1,2})/.exec(t);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}T00:00:00+09:00`;
    let days = null;
    if ((m = /^(\d+)\s*일\s*전/.exec(t))) days = Number(m[1]);
    else if (/^(\d+)\s*(시간|분|초)\s*전|^오늘|^방금/.test(t)) days = 0;
    else if (/^어제/.test(t)) days = 1;
    else if ((m = /^(\d+)\s*주\s*전/.exec(t))) days = Number(m[1]) * 7;
    if (days == null) return null;
    const d = new Date(now.getTime() + 9 * 3600e3 - days * 86400e3);
    return `${d.toISOString().slice(0, 10)}T00:00:00+09:00`;
}

const COMPANION = { '연인과 함께': 'couple', '가족과 함께': 'family', '친구와 함께': 'group', '혼자': 'solo', '출장': 'business', '아이와 함께': 'family', '반려동물과 함께': 'pets' };

export function parsePage(json) {
    const body = json?.data?.body || {};
    return {
        hotelName: json?.data?.header?.nav?.productName || null,
        total: json?.meta?.totalItems ?? null,
        isLast: json?.meta?.isLast ?? true,
        items: body.reviewListSection?.filteredReviewList || [],
    };
}

export function mapReview(r, t, opts = {}, now = new Date()) {
    const h = r.header || {}; const c = r.content || {};
    const comp = String(h.firstAdditionalInfo || '').split('|').map((x) => x.trim())[1] || null;
    return makeReview({
        source: 'yanolja', hotelId: t.hotelId, hotelName: t.hotelName, hotelUrl: t.hotelUrl,
        reviewId: String(r.reviewId), rating: c.score != null ? Number(c.score) : (h.stars || []).filter((x) => x === 'on').length || null, ratingScale: 5,
        title: null, text: c.text ? c.text.replace(/\r\n/g, '\n').trim() : null, language: 'ko',
        reviewDate: yaDate(h.createdAt, now), travelerType: COMPANION[comp] || null, roomType: h.secondAdditionalInfo || null,
        reviewerName: h.reviewerInfo || null, hotelReply: c.comment?.text || null, hotelReplyDate: yaDate(c.comment?.createdAt, now),
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const t = { ...target, hotelUrl: `https://nol.yanolja.com/stay/domestic/${target.hotelId}` };
    ctx.hotelMeta = { hotelName: t.hotelName || null, totalReviews: null, avgRating10: null, url: t.hotelUrl };
    const cutoff = cutoffOf(opts);
    yield* pageLoop({
        name: 'yanolja', opts, ctx, sortedNewestFirst: false, maxPages: 2000,
        fetchPage: async (p) => {
            const res = await ctx.http.request(pageUrl(t.hotelId, p + 1), { headers: { accept: 'application/json', referer: `https://nol.yanolja.com/reviews/domestic/${t.hotelId}` } });
            const pg = parsePage(res.data ?? JSON.parse(res.text));
            if (p === 0) {
                if (pg.hotelName) { t.hotelName = t.hotelName || pg.hotelName; ctx.hotelMeta.hotelName = t.hotelName; }
                ctx.hotelMeta.totalReviews = pg.total;
            }
            // page 1 pins a few older "best" reviews; from page 2 on, a page entirely older than the cutoff ends the run
            // pinned "best" reviews go last so onlyNew / cutoff stops see the newest reviews first
            if (p === 0) pg.items = [...pg.items.filter((x) => !x.header?.isBest), ...pg.items.filter((x) => x.header?.isBest)];
            const allOld = p > 0 && cutoff != null && pg.items.length
                && pg.items.every((x) => { const d = yaDate(x.header?.createdAt); return d && Date.parse(d) < cutoff; });
            return { items: allOld ? [] : pg.items, done: pg.isLast || allOld };
        },
        toRow: (r) => mapReview(r, t, opts),
    });
}
