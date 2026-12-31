// Trip.com reviews, read through the Ctrip comment API (m.ctrip.com). Rows: source 'tripcom', via 'ctrip'.
// Fallback (API error on page 1): Trip.com SSR review page JSON-LD, via 'tripcom_ssr', partial.
import { makeReview } from '../schema.js';
import { BlockedError } from '../http.js';
import { stopRule } from './_paging.js';

export const id = 'tripcom';

const API_URL = 'https://m.ctrip.com/restapi/soa2/33278/getHotelCommentList';
const API_HEADERS = { origin: 'https://hotels.ctrip.com', referer: 'https://hotels.ctrip.com/', accept: 'application/json' };
// orderBy 1 = verified working (default "recommended" order, NOT strictly newest-first: new reviews sat as deep as position 45),
// so reading ends only after two full pages of old reviews. orderBy 2 ("newest" on hotels.ctrip.com) was not verified.
export const DEFAULT_ORDER_BY = 1;
export const DEFAULT_PAGE_SIZE = 50; // verified live 14 Dec (50 ok)
const MAX_PAGES = 2000;
export const EMPTY_TRIES = 4;
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CN_OFFSET_MS = 8 * 3600 * 1000;

const ZERO_WIDTH = /[\u200B-\u200F\u2028-\u202F\u2060-\u206F\uFEFF\u00AD]/g;
export const cleanName = (s) => (s == null ? null : String(s).replace(ZERO_WIDTH, '').replace(/\s+/g, ' ').trim() || null);

const TRAVEL_TYPES = {
    家庭亲子: 'family', 情侣出游: 'couple', 朋友出游: 'friends', 独自旅行: 'solo', 商务出差: 'business', 其他: 'other',
    // English labels (en-US locale)
    Family: 'family', Couple: 'couple', Couples: 'couple', Friends: 'friends', Solo: 'solo', Business: 'business', Other: 'other',
};

// 'YYYY-MM-DD HH:mm:ss' in China time (UTC+8) -> Date (UTC)
export function chinaTimeToDate(s) {
    if (!s) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(String(s));
    if (!m) { const d = new Date(s); return Number.isNaN(d.getTime()) ? null : d; }
    const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) - CN_OFFSET_MS;
    return new Date(utc);
}
// Midnight in China means "only the day is known": keep that day.
const dayOrTime = (s) => (/^\d{4}-\d{2}-\d{2}(?:[T ]00:00(?::00)?)?$/.test(String(s || '')) ? String(s).slice(0, 10) : chinaTimeToDate(s));
const dateOnly = (s) => (s ? (/^(\d{4}-\d{2}-\d{2})/.exec(String(s)) || [])[1] || null : null);

const titleFromSlug = (slug) => (slug ? decodeURIComponent(slug).split(/[-_]+/).filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : null);

export function parseTarget(input) {
    if (input == null) return null;
    const s = String(input).trim();
    let m = /^tripcom:(\d+)$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1], extra: {} };
    let u;
    try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
    const host = u.hostname.toLowerCase();
    const isTrip = host === 'trip.com' || host.endsWith('.trip.com');
    const isCtrip = host === 'ctrip.com' || host.endsWith('.ctrip.com');
    if (!isTrip && !isCtrip) return null;
    const q = u.searchParams.get('hotelId') || u.searchParams.get('hotelid');
    if (isTrip) {
        m = /\/hotels\/([^/]+)-hotel-detail-(\d+)(?:\/([^/?#]+))?/i.exec(u.pathname);
        if (m) return { channel: id, hotelId: m[2], extra: { url: s, city: m[1], slug: m[3] && m[3] !== 'review.html' ? m[3] : null } };
        if (q && /^\d+$/.test(q)) return { channel: id, hotelId: q, extra: { url: s } };
        return null;
    }
    m = /\/hotels?\/(?:[a-z]+\/)?(\d+)\.html/i.exec(u.pathname) || /\/hotel\/(\d+)(?:[/?#]|$)/i.exec(u.pathname);
    if (m) return { channel: id, hotelId: m[1], extra: { url: s } };
    if (q && /^\d+$/.test(q)) return { channel: id, hotelId: q, extra: { url: s } };
    return null;
}

// repeatComment 1 hides what Ctrip folds away as "repeated": 150 of 292 reviews of one hotel, 87 of 762 of another, most of them
// real ones (30 Dec 2026). With 0 the list holds every review the site counts.
export function buildBody(hotelId, pageIndex, { pageSize = DEFAULT_PAGE_SIZE, orderBy = DEFAULT_ORDER_BY, locale = 'en-US', oldWay = false } = {}) {
    return {
        hotelId: Number(hotelId), pageIndex, pageSize, repeatComment: oldWay ? 1 : 0, needStaticInfo: false,
        functionOptions: ['integratedTopComment'], orderBy,
        head: { platform: 'PC', cver: '0', bu: 'HBU', group: 'ctrip', locale, timezone: '8', currency: 'USD', pageId: '102003', isSSR: false },
    };
}

function hotelUrlFor(target) {
    const u = target.extra?.url;
    if (u && /trip\.com/i.test(u)) return u;
    return `https://www.trip.com/hotels/detail/?hotelId=${target.hotelId}`;
}

export function mapComment(c, target, opts = {}) {
    const fb = (c.feedbackList || []).find((f) => f && (f.content || f.translateContent));
    const lang = c.language ? (String(c.language).toUpperCase() === 'CN' ? 'zh' : String(c.language).toLowerCase()) : null;
    const text = c.content ?? null;
    const tr = c.translatedContent && c.translatedContent !== text ? c.translatedContent : null;
    const tt = c.travelTypeText ? (TRAVEL_TYPES[c.travelTypeText] || c.travelTypeText) : null;
    return makeReview({
        source: 'tripcom', via: 'ctrip', hotelId: target.hotelId,
        hotelName: target.hotelName || null, hotelUrl: hotelUrlFor(target),
        reviewId: c.id, reviewUrl: null,
        rating: c.rating ?? c.ratingInfo?.ratingAll, ratingScale: c.ratingMax || c.ratingInfo?.ratingMax || 5,
        title: null, text, textTranslated: tr, language: lang,
        reviewDate: dayOrTime(c.createDate), stayDate: dateOnly(c.checkInDate),
        travelerType: tt, roomType: c.roomTypeName,
        reviewerName: cleanName(c.userInfo?.nickName), reviewerCountry: null,
        hotelReply: fb ? (fb.content || fb.translateContent) : null,
        hotelReplyDate: dayOrTime(fb?.createDate),
        subRatings: null, helpfulVotes: c.usefulCount,
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

// ---- SSR fallback ----
function extractJsonLd(html) {
    const out = [];
    const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(html))) { try { out.push(JSON.parse(m[1].trim())); } catch { /* skip */ } }
    const flat = [];
    const walk = (o) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { flat.push(o); if (o['@graph']) walk(o['@graph']); } };
    walk(out);
    return flat;
}
function hashId(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return `ssr_${h.toString(36)}`; }

export function parseSsr(html, target, opts = {}) {
    const objs = extractJsonLd(html);
    const hotel = objs.find((o) => /Hotel|LodgingBusiness/i.test([].concat(o['@type']).join(',')));
    const reviews = [];
    for (const o of objs) {
        if (/Review/i.test([].concat(o['@type']).join(',')) && !/Aggregate/i.test([].concat(o['@type']).join(','))) reviews.push(o);
        if (o.review) reviews.push(...[].concat(o.review));
    }
    const seen = new Set();
    const rows = [];
    const hotelName = hotel?.name || target.hotelName || null;
    for (const r of reviews) {
        const author = typeof r.author === 'string' ? r.author : r.author?.name;
        const body = r.reviewBody || r.description || null;
        const rid = r['@id'] || r.identifier || hashId(`${author}|${r.datePublished}|${body}`);
        if (seen.has(rid)) continue; seen.add(rid);
        rows.push(makeReview({
            source: 'tripcom', via: 'tripcom_ssr', hotelId: target.hotelId, hotelName, hotelUrl: hotelUrlFor(target),
            reviewId: rid, rating: r.reviewRating?.ratingValue, ratingScale: r.reviewRating?.bestRating || 5,
            title: r.name || null, text: body, language: r.inLanguage || null,
            reviewDate: r.datePublished || null, reviewerName: cleanName(author),
        }, { includeReviewerNames: opts.includeReviewerNames !== false }));
    }
    const ag = hotel?.aggregateRating;
    const meta = {
        hotelName,
        totalReviews: ag?.reviewCount != null ? Number(ag.reviewCount) : (ag?.ratingCount != null ? Number(ag.ratingCount) : null),
        avgRating10: ag?.ratingValue != null ? Math.round((Number(ag.ratingValue) / Number(ag.bestRating || 5)) * 1000) / 100 : null,
    };
    return { rows, meta };
}

function ssrUrl(target) {
    const e = target.extra || {};
    if (e.city && e.slug) return `https://www.trip.com/hotels/${e.city}-hotel-detail-${target.hotelId}/${e.slug}/review.html`;
    return `https://www.trip.com/hotels/detail/?hotelId=${target.hotelId}`;
}

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const log = ctx.log || { info() {}, warning() {}, debug() {} };
    const maxReviews = opts.maxReviews ?? Infinity;
    const rule = stopRule(opts, { oldPages: 2 });
    const pageSize = opts.pageSize || DEFAULT_PAGE_SIZE;
    const orderBy = opts.orderBy ?? DEFAULT_ORDER_BY;
    const locale = opts.ctripLocale || 'en-US';
    const t = { ...target, hotelName: target.hotelName || titleFromSlug(target.extra?.slug) };
    ctx.hotelMeta = { hotelName: t.hotelName, totalReviews: null, avgRating10: null, url: hotelUrlFor(t) };
    if (maxReviews <= 0) return;

    let yielded = 0;
    const seen = new Set();
    let totalPages = Infinity;

    for (let page = 1; page <= Math.min(totalPages, MAX_PAGES); page++) {
        let res;
        try {
            // Now and then the answer is "Success" with nothing in it, once even with "0 reviews" for a hotel that had 101 new ones in the
            // same minute (31 Dec 2026). So an empty answer is believed only when it comes again and again.
            for (let ask = 1; ; ask++) {
                res = await ctx.http.request(API_URL, { method: 'POST', headers: API_HEADERS, json: buildBody(t.hotelId, page, { pageSize, orderBy, locale, oldWay: opts.oldWay === true }) });
                const ack = res.data?.ResponseStatus?.Ack;
                if (!res.data || (ack && ack !== 'Success') || !res.data.data) throw new Error(`ctrip API Ack=${ack || 'none'}`);
                if (res.data.data.commentList?.length || ask >= EMPTY_TRIES) break;
                await (ctx.sleep || realSleep)(1500 * ask);
            }
        } catch (err) {
            if (page === 1) {
                log.warning?.(`tripcom: API failed (${err.message}); falling back to SSR first page`);
                yield* ssrFallback(t, opts, ctx, err);
                return;
            }
            if (err instanceof BlockedError) throw err;
            ctx.partial = true; ctx.partialReason = `api_error_page_${page}`;
            log.warning?.(`tripcom: page ${page} failed: ${err.message}`);
            return;
        }
        const d = res.data.data;
        if (page === 1) {
            const total = d.totalCount ?? d.allCommentCount ?? null;
            ctx.hotelMeta.totalReviews = total;
            const forPage = d.totalCountForPage ?? total;
            if (forPage != null) totalPages = Math.max(1, Math.ceil(forPage / pageSize));
        }
        const list = d.commentList || [];
        if (!list.length) {
            // Reviews are announced here, but none came in any try: say so.
            if (page === 1 ? ctx.hotelMeta.totalReviews > 0 : page < totalPages) { ctx.partial = true; ctx.partialReason = `tripcom_page_${page}_empty`; }
            break;
        }

        for (const c of list) {
            const rid = String(c.id);
            if (seen.has(rid)) continue;
            seen.add(rid);
            if (!rule.take(rid, chinaTimeToDate(c.createDate))) continue;
            yield mapComment(c, t, opts);
            if (++yielded >= maxReviews) return;
        }
        if (rule.pageEnd()) break;
    }
    // Trip.com often announces more reviews than its list hands out (score-only ones): say so instead of ending silently.
    const total = ctx.hotelMeta.totalReviews;
    if (total && !rule.active && seen.size < total * 0.9) { ctx.partial = true; ctx.partialReason = `tripcom_gave_${seen.size}_of_${total}`; }
}

async function* ssrFallback(t, opts, ctx, apiErr) {
    // The page has no review ids of the API, so onlyNew would deliver the same reviews again later: report the site as not read.
    if (opts.onlyNew) throw apiErr;
    let res;
    try {
        res = await ctx.http.request(ssrUrl(t), { headers: { accept: 'text/html' } });
    } catch (err) {
        if (err instanceof BlockedError) throw err;
        throw apiErr;
    }
    const { rows, meta } = parseSsr(res.text || '', t, opts);
    ctx.hotelMeta = {
        hotelName: meta.hotelName || ctx.hotelMeta?.hotelName || null,
        totalReviews: meta.totalReviews, avgRating10: meta.avgRating10, url: ctx.hotelMeta?.url || hotelUrlFor(t),
    };
    ctx.partial = true; ctx.partialReason = 'ssr_first_page_only';
    if (!rows.length) throw apiErr;
    const rule = stopRule(opts);
    const max = opts.maxReviews ?? Infinity;
    let n = 0;
    rows.sort((a, b) => (b.reviewDate || '').localeCompare(a.reviewDate || ''));
    for (const r of rows) {
        if (!rule.take(r.reviewId, r.reviewDate)) continue;
        yield r;
        if (++n >= max) return;
    }
}
