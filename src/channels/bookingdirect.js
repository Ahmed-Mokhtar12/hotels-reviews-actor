// Booking.com direct (residential + impit, owner-approved 15 Dec 2026). Rows: source 'booking', via 'booking'.
// Needs the numeric Booking hotel id (booking:<id> or a URL with ?hotel_id=). Booking hotel pages sit behind an
// AWS WAF JS challenge, so a slug-only URL cannot be turned into an id; those still go through the Agoda pool.
import { makeReview } from '../schema.js';
import { pageLoop } from './_paging.js';

export const id = 'booking';
export const transport = 'resi';
export const PER_PAGE = 25;
const API = 'https://www.booking.com/dml/graphql?lang=en-gb';
export const QUERY = 'query ReviewList($input: ReviewListFrontendInput!) { reviewListFrontend(input: $input) { ... on ReviewListFrontendResult { reviewCard { reviewUrl guestDetails { username countryName guestTypeTranslation __typename } bookingDetails { customerType roomType { name __typename } numNights __typename } reviewedDate helpfulVotesCount reviewScore textDetails { title positiveText negativeText lang __typename } isApproved partnerReply { reply __typename } __typename } reviewsCount __typename } ... on ReviewsFrontendError { statusCode message __typename } __typename } }';

export function parseTarget(input) {
    const s = String(input ?? '').trim();
    let m = /^booking:(\d+)$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1], extra: {} };
    let u; try { u = new URL(s); } catch { return null; }
    if (!/(^|\.)booking\.com$/i.test(u.hostname)) return null;
    const hid = u.searchParams.get('hotel_id') || u.searchParams.get('hotelId');
    if (hid && /^\d+$/.test(hid)) return { channel: id, hotelId: hid, extra: { url: `${u.origin}${u.pathname}` } };
    return null; // slug-only URL: resolve.js falls back to the Agoda pool
}

export const body = (hotelId, skip, limit = PER_PAGE) => ({
    operationName: 'ReviewList', extensions: {}, query: QUERY,
    variables: { input: { hotelId: Number(hotelId), ufi: 0, hotelCountryCode: '', sorter: 'NEWEST_FIRST', filters: { text: '' }, skip, limit, upsortReviewUrl: '', searchFeatures: { destId: 0, destType: 'CITY' } } },
});

const TRAVELER = { SOLO_TRAVELLERS: 'solo', COUPLES: 'couple', FAMILIES: 'family', GROUP_OF_FRIENDS: 'group', BUSINESS_TRAVELLERS: 'business', GROUPS: 'group' };

export function mapReview(c, t, opts = {}) {
    const td = c.textDetails || {}; const g = c.guestDetails || {}; const b = c.bookingDetails || {};
    return makeReview({
        source: 'booking', via: 'booking', hotelId: t.hotelId, hotelName: t.hotelName, hotelUrl: t.hotelUrl,
        reviewId: c.reviewUrl, reviewUrl: null,
        rating: c.reviewScore, ratingScale: 10,
        title: td.title, text: [td.positiveText, td.negativeText].filter(Boolean).join('\n') || null,
        positives: td.positiveText, negatives: td.negativeText,
        language: td.lang && td.lang !== 'xu' ? td.lang : null,
        reviewDate: c.reviewedDate ? new Date(c.reviewedDate * 1000).toISOString() : null,
        travelerType: TRAVELER[b.customerType] || (b.customerType ? String(b.customerType).toLowerCase() : null),
        roomType: b.roomType?.name, reviewerName: g.username, reviewerCountry: g.countryName,
        hotelReply: c.partnerReply?.reply, helpfulVotes: c.helpfulVotesCount,
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const t = { ...target, hotelUrl: target.extra?.url || target.hotelUrl || null };
    ctx.hotelMeta = { hotelName: t.hotelName || null, totalReviews: null, avgRating10: null, url: t.hotelUrl };
    const http = ctx.resi.client({ country: 'US' });
    const headers = { accept: '*/*', origin: 'https://www.booking.com', referer: 'https://www.booking.com/' };
    yield* pageLoop({
        name: 'booking', opts, ctx,
        fetchPage: async (p) => {
            const res = await http.request(API, { method: 'POST', headers, json: body(t.hotelId, p * PER_PAGE) });
            const r = res.data?.data?.reviewListFrontend;
            if (!r || r.message) throw new Error(`booking: ${r?.message || res.data?.errors?.[0]?.message || 'no data'}`);
            if (ctx.hotelMeta.totalReviews == null) ctx.hotelMeta.totalReviews = r.reviewsCount ?? null;
            return { items: r.reviewCard || [], done: (r.reviewCard || []).length < PER_PAGE };
        },
        toRow: (c) => mapReview(c, t, opts),
    });
}
