// Hostelworld reviews via the public apigee legacy API. Rows: source 'hostelworld'.
import { makeReview } from '../schema.js';
import { BlockedError } from '../http.js';

export const id = 'hostelworld';

const API_BASE = 'https://prod.apigee.hostelworld.com/legacy-hwapi-service/2.2/properties';
export const PER_PAGE = 50;
const MAX_PAGES = 1000;
const HEADERS = { accept: 'application/json' };

const titleFromSlug = (slug) => (slug ? decodeURIComponent(slug).split(/[-_]+/).filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : null);

export function parseTarget(input) {
    if (input == null) return null;
    const s = String(input).trim();
    let m = /^hostelworld:(\d+)$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1], extra: {} };
    let u;
    try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
    const host = u.hostname.toLowerCase();
    if (!(host === 'hostelworld.com' || host.endsWith('.hostelworld.com'))) return null;
    m = /\/(?:hostels|pwa\/hostels)\/p\/(\d+)(?:\/([^/?#]+))?/i.exec(u.pathname);
    if (m) return { channel: id, hotelId: m[1], extra: { url: s, slug: m[2] || null } };
    m = /\/hosteldetails\.php\/([^/]+)\/[^/]+\/(\d+)/i.exec(u.pathname) || /\/hosteldetails\.php\/(?:([^/]+)\/)?(?:.*\/)?(\d+)/i.exec(u.pathname);
    if (m) return { channel: id, hotelId: m[2], extra: { url: s, slug: m[1] || null } };
    const q = u.searchParams.get('propertyId') || u.searchParams.get('id');
    if (q && /^\d+$/.test(q)) return { channel: id, hotelId: q, extra: { url: s } };
    return null;
}

export const reviewsUrl = (hotelId, page, perPage = PER_PAGE) =>
    `${API_BASE}/${hotelId}/reviews/?page=${page}&sort=newest&allLanguages=true&monthCount=72&per-page=${perPage}`;

const isPaginationError = (err) => !(err instanceof BlockedError) && /HTTP 400/.test(err?.message || '')
    && (/2051/.test(err.message) || /wrong pagination/i.test(err.message));

const GROUP_TYPES = {
    MALE: 'solo', FEMALE: 'solo', SOLO: 'solo', COUPLE: 'couple', FAMILY: 'family',
    ALLMALEGROUP: 'group', ALLFEMALEGROUP: 'group', MIXEDGROUP: 'group', GROUP: 'group',
};
const sub10 = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Math.round(Number(v)) / 10);

function replyOf(oc) {
    if (!oc) return { text: null, date: null };
    if (typeof oc === 'string') return { text: oc, date: null };
    return { text: oc.notes || oc.comment || oc.text || oc.content || null, date: oc.date || oc.createdDate || null };
}

export function mapReview(r, target, opts = {}) {
    const rt = r.rating || {};
    const subKeys = ['safety', 'location', 'staff', 'atmosphere', 'cleanliness', 'facilities', 'value'];
    const subRatings = {};
    for (const k of subKeys) if (k !== 'value' && rt[k] != null) subRatings[k] = sub10(rt[k]);
    const gt = r.groupInformation?.groupTypeCode;
    const reply = replyOf(r.ownerComment);
    const mt = !!r.isMachineTranslated;
    const original = r.originalNotes || r.notesOriginal || null;
    const t = target.hotelName;
    return makeReview({
        source: 'hostelworld', hotelId: target.hotelId, hotelName: t || null,
        hotelUrl: target.hotelUrl, reviewId: r.id, reviewUrl: null,
        rating: rt.overall ?? rt.value, ratingScale: 100,
        title: null,
        text: r.notes || original, textTranslated: null,
        positives: r.liked, negatives: r.disliked,
        language: r.languageCode || null,
        reviewDate: r.date, stayDate: null,
        travelerType: gt ? (GROUP_TYPES[String(gt).toUpperCase()] || String(gt).toLowerCase()) : null,
        roomType: null,
        reviewerName: r.user?.nickname, reviewerCountry: r.user?.nationality?.name,
        hotelReply: reply.text, hotelReplyDate: reply.date,
        subRatings: Object.keys(subRatings).length ? subRatings : null,
        helpfulVotes: null,
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

const cutoffOf = (opts) => {
    const ds = [opts.sinceDate, opts.stopAtDate].filter(Boolean).map((d) => new Date(d).getTime()).filter((n) => !Number.isNaN(n));
    return ds.length ? Math.max(...ds) : null;
};

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const log = ctx.log || { info() {}, warning() {}, debug() {} };
    const maxReviews = opts.maxReviews ?? Infinity;
    const knownIds = opts.knownIds || new Set();
    const cutoff = cutoffOf(opts);
    const hotelUrl = target.extra?.url || `https://www.hostelworld.com/hostels/p/${target.hotelId}/`;
    const t = { ...target, hotelName: target.hotelName || titleFromSlug(target.extra?.slug), hotelUrl };
    ctx.hotelMeta = { hotelName: t.hotelName, totalReviews: null, avgRating10: null, url: hotelUrl };
    if (maxReviews <= 0) return;

    let perPage = PER_PAGE;
    let yielded = 0;
    let totalPages = Infinity;
    const seen = new Set();

    for (let page = 1; page <= Math.min(totalPages, MAX_PAGES); page++) {
        let res;
        try {
            res = await ctx.http.request(reviewsUrl(t.hotelId, page, perPage), { headers: HEADERS });
        } catch (err) {
            if (!isPaginationError(err)) {
                if (page === 1 || err instanceof BlockedError) throw err;
                ctx.partial = true; ctx.partialReason = `api_error_page_${page}`;
                log.warning?.(`hostelworld: page ${page} failed: ${err.message}`);
                return;
            }
            if (page > 1) break; // 2051 past the last page = end
            // 2051 on page 1: fewer reviews than per-page. Probe total with per-page=1, then refetch with per-page=total.
            let probe;
            try { probe = await ctx.http.request(reviewsUrl(t.hotelId, 1, 1), { headers: HEADERS }); } catch (e2) {
                if (isPaginationError(e2)) { ctx.hotelMeta.totalReviews = 0; return; } // no reviews
                throw e2;
            }
            const total = Number(probe.data?.pagination?.totalNumberOfItems ?? 0);
            if (!total) { ctx.hotelMeta.totalReviews = 0; return; }
            if (total === 1) { res = probe; perPage = 1; } else {
                perPage = Math.min(total, PER_PAGE);
                try { res = await ctx.http.request(reviewsUrl(t.hotelId, 1, perPage), { headers: HEADERS }); } catch (e3) {
                    if (!isPaginationError(e3)) throw e3;
                    res = probe; perPage = 1; // fall back to 1-per-page paging
                }
            }
        }
        const d = res.data || {};
        if (page === 1 || ctx.hotelMeta.totalReviews == null) {
            const pg = d.pagination || {};
            const total = pg.totalNumberOfItems ?? null;
            ctx.hotelMeta.totalReviews = total != null ? Number(total) : null;
            if (pg.numberOfPages != null && perPage === PER_PAGE) totalPages = Number(pg.numberOfPages);
            else if (total != null) totalPages = Math.max(1, Math.ceil(Number(total) / perPage));
            const avg = d.reviewStatistics?.averageRating ?? d.reviewStatistics?.overall ?? d.property?.rating?.overall;
            if (avg != null) ctx.hotelMeta.avgRating10 = sub10(avg);
            const nm = d.property?.name || d.propertyName;
            if (nm) { t.hotelName = nm; ctx.hotelMeta.hotelName = nm; }
        }
        const list = d.reviews || [];
        if (!list.length) break;
        for (const r of list) {
            const rid = String(r.id);
            if (seen.has(rid)) continue;
            seen.add(rid);
            if (knownIds.has(rid)) return;
            const ts = r.date ? Date.parse(r.date) : NaN;
            if (cutoff != null && !Number.isNaN(ts) && ts < cutoff) return;
            yield mapReview(r, t, opts);
            if (++yielded >= maxReviews) return;
        }
        if (!d.pagination?.next && d.pagination) break;
    }
}
