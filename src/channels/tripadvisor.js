// TripAdvisor (residential + impit). Rows: source 'tripadvisor'. Rating scale 1–5.
// Session start: one GET of the hotel page; we keep the cookies it sets (its status is ignored, nothing is solved, no JS runs),
// then call the public GraphQL reviews endpoint. Enabled only when the owner allows it (TRIPADVISOR_ENABLED).
import crypto from 'node:crypto';
import { makeReview } from '../schema.js';
import { pageLoop, isLast } from './_paging.js';

export const id = 'tripadvisor';
export const transport = 'resi';
export const PER_PAGE = 20;
export const QUERY_ID = '3b6e3b9a31d4be70';
const EN = { host: 'https://www.tripadvisor.com', locale: 'en-US' };
// The English site gives other languages in machine translation. The German one gives the same list, in the same order,
// with the guest's own words (31 Dec 2026: 12 pages of 3 hotels, all reviews matched by id). It is asked only for pages that need it.
const DE = { host: 'https://www.tripadvisor.de', locale: 'de-DE' };

export function parseTarget(input) {
    const s = String(input ?? '').trim();
    let m = /^tripadvisor:(\d+)$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1], extra: {} };
    let u; try { u = new URL(s); } catch { return null; }
    if (!/(^|\.)tripadvisor\.[a-z.]+$/i.test(u.hostname)) return null;
    m = /-g(\d+)-d(\d+)(?:-Reviews)?(?:-([^-]+(?:_[^-]+)*))?/i.exec(u.pathname);
    if (!m) return null;
    return { channel: id, hotelId: m[2], extra: { url: `https://www.tripadvisor.com${u.pathname}`, geoId: m[1], hotelName: m[3] ? m[3].replace(/_/g, ' ') : null } };
}

const isMachine = (r) => r?.translationInfo?.translationType === 'MACHINE';
const PARTY = { FAMILY: 'family', COUPLES: 'couple', SOLO: 'solo', BUSINESS: 'business', FRIENDS: 'group' };
const randAlnum = (n) => { const L = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'; return Array.from(crypto.randomBytes(n), (b) => L[b % L.length]).join(''); };

// original: the same review as the German site gives it, if that is in the guest's own words
export function mapReview(r, t, opts = {}, original = null) {
    const sv = r.tripInfo?.stayOrVisitDate;
    const sub = {};
    for (const a of r.additionalRatings || []) if (a?.ratingLabelLocalizedString && a.rating != null) sub[a.ratingLabelLocalizedString.toLowerCase().replace(/\s+/g, '_')] = a.rating * 2;
    const mt = isMachine(r);
    return makeReview({
        source: 'tripadvisor', hotelId: t.hotelId, hotelName: r.locationNode?.detail?.info?.localizedName || t.hotelName, hotelUrl: t.hotelUrl,
        reviewId: r.id, reviewUrl: r.reviewDetailRoute?.url ? `https://www.tripadvisor.com${r.reviewDetailRoute.url}` : null,
        rating: r.rating, ratingScale: 5, title: mt && original?.title ? original.title : r.title,
        // English page: TripAdvisor shows other languages in its own machine translation, not in the guest's words.
        text: mt ? (original?.text || null) : r.text, textTranslated: mt ? r.text : null, language: mt ? (r.translationInfo?.originalLanguage || r.language) : r.language,
        reviewDate: r.submittedDateTime || null,
        stayDate: sv?.year && sv?.month ? `${sv.year}-${String(sv.month).padStart(2, '0')}-01` : null,
        travelerType: PARTY[r.tripInfo?.partyType] || (r.tripInfo?.partyType ? String(r.tripInfo.partyType).toLowerCase() : null),
        reviewerName: r.userProfile?.displayName,
        reviewerCountry: r.userProfile?.hometown?.location?.additionalNames?.long || r.userProfile?.hometown?.fallbackString || r.userProfile?.hometown?.location?.name || null,
        photos: (r.photos || []).map((p) => { const d = p?.photo?.photoSizeDynamic; return d?.urlTemplate ? d.urlTemplate.replace('{width}', Math.min(d.maxWidth || 1200, 1200)).replace('{height}', Math.min(d.maxHeight || 1200, 1200)) : null; }).filter(Boolean),
        tags: r.reviewTip?.responseData?.text ? [`Room tip: ${r.reviewTip.responseData.text}`] : null,
        hotelReply: r.ownerResponse?.text, hotelReplyDate: r.ownerResponse?.submittedDateTime,
        subRatings: Object.keys(sub).length ? sub : null, helpfulVotes: r.helpfulVotes,
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const hotelUrl = target.extra?.url || `https://www.tripadvisor.com/Hotel_Review-d${target.hotelId}-Reviews.html`;
    const t = { ...target, hotelName: target.hotelName || target.extra?.hotelName || null, hotelUrl };
    ctx.hotelMeta = { hotelName: t.hotelName, totalReviews: null, avgRating10: null, url: hotelUrl };
    const reader = (site) => {
        const page = hotelUrl.replace(EN.host, site.host);
        const http = ctx.resi.client({ country: 'US', warmup: { url: page } });
        const reqBy = randAlnum(180);
        return async (p) => {
            const res = await http.request(`${site.host}/data/graphql/ids`, { method: 'POST',
                headers: { accept: '*/*', origin: site.host, referer: page, 'x-requested-by': reqBy },
                json: [{ variables: { clientId: 'HOTEL_DETAIL_LIST', locationId: Number(t.hotelId), sortBy: 'SERVER_DETERMINED', limit: PER_PAGE, offset: p * PER_PAGE, filterOptions: {}, locale: site.locale },
                    extensions: { preRegisteredQueryId: QUERY_ID } }] });
            const d = Array.isArray(res.data) ? res.data[0] : res.data;
            const r = d?.data?.ReviewsProxy_getPublishedReviewsForLocation?.[0];
            if (!r?.result) throw new Error(`tripadvisor: ${d?.errors?.[0]?.message || JSON.stringify(r?.error || 'no result').slice(0, 200)}`);
            return r.result;
        };
    };
    const read = reader(EN); let readOriginals = null; let failed = 0;
    const originals = new Map();
    yield* pageLoop({
        name: 'tripadvisor', opts, ctx,
        fetchPage: async (p) => {
            const result = await read(p);
            if (ctx.hotelMeta.totalReviews == null) ctx.listTotal = ctx.hotelMeta.totalReviews = result.totalCount ?? null;
            const items = result.reviews || [];
            const nm = items[0]?.locationNode?.detail?.info?.localizedName;
            if (nm) { t.hotelName = nm; ctx.hotelMeta.hotelName = nm; }
            // Missing originals never cost a review: the row then has the translation only, as before.
            if (failed < 2 && items.some(isMachine)) {
                try {
                    readOriginals ||= reader(DE);
                    for (const o of (await readOriginals(p)).reviews || []) if (!isMachine(o)) originals.set(o.id, o);
                } catch (e) { if (e?.name !== 'BudgetError') failed++; else failed = 2; ctx.log?.warning?.(`tripadvisor: original texts of page ${p + 1} not read (${e.message})`); }
            }
            return { items, done: isLast(items, PER_PAGE, p, ctx.listTotal) };
        },
        toRow: (r) => mapReview(r, t, opts, originals.get(r.id)),
    });
}
