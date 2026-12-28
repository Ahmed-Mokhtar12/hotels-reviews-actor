// Booking.com direct (residential + impit, owner-approved 15 Dec 2026). Rows: source 'booking', via 'booking'.
// Input: booking:<id>, a URL with ?hotel_id=, or a normal hotel URL (booking.com/hotel/<cc>/<slug>.html). Hotel pages sit
// behind an AWS WAF JS challenge, but Booking's own GraphQL (same endpoint as the reviews) answers searches: a slug is
// turned into the hotel id with the search box query (v0.10, 18 Dec 2026). Only if that fails does the Agoda pool serve it.
import { makeReview } from '../schema.js';
import { pageLoop } from './_paging.js';

export const id = 'booking';
export const transport = 'resi';
export const PER_PAGE = 25;
const API = 'https://www.booking.com/dml/graphql?lang=en-gb';
export const QUERY = 'query ReviewList($input: ReviewListFrontendInput!) { reviewListFrontend(input: $input) { ... on ReviewListFrontendResult { ratingScores { name translation value } reviewCard { reviewUrl guestDetails { username countryName countryCode guestTypeTranslation __typename } bookingDetails { customerType roomType { name __typename } numNights checkinDate checkoutDate stayStatus __typename } reviewedDate helpfulVotesCount reviewScore textDetails { title positiveText negativeText lang __typename } isApproved partnerReply { reply __typename } photos { id urls { size url } kind } __typename } reviewsCount __typename } ... on ReviewsFrontendError { statusCode message __typename } __typename } }';
const HEADERS = { accept: '*/*', origin: 'https://www.booking.com', referer: 'https://www.booking.com/' };
const SEARCH_Q = 'query S($input: SearchQueryInput!) { searchQueries { search(input: $input) { __typename ... on SearchQueryOutput { pagination { nbResultsTotal } results { basicPropertyData { id pageName accommodationTypeId starRating { value } location { countryCode city address latitude longitude } reviewScore: reviews { score: totalScore reviewsCount } } displayName { text } } } } } }';
// Booking accommodation type ids: hotel-like stays vs rentals (201 apartments, 213 villas, 220 holiday homes, ...).
export const HOTEL_TYPES = new Set([203, 204, 205, 206, 208, 216, 219, 221, 222, 225, 226, 228]);
const AC_Q = 'query A($input: AutoCompleteRequestInput!) { autoCompleteSuggestions(input: $input) { results { destination { destId destType } displayInfo { title subTitle } } } }';
const SUB = { hotel_staff: 'staff', hotel_services: 'facilities', hotel_clean: 'cleanliness', hotel_comfort: 'comfort', hotel_value: 'value', hotel_location: 'location', hotel_free_wifi: 'wifi' };

async function gql(http, operationName, query, variables) {
    const res = await http.request(API, { method: 'POST', headers: HEADERS, json: { operationName, query, variables, extensions: {} } });
    if (res.data?.errors?.length && !res.data?.data) throw new Error(`booking ${operationName}: ${res.data.errors[0].message}`);
    return res.data?.data;
}
const searchInput = (location, rows = 25, offset = 0) => ({ input: { location, nbRooms: 1, nbAdults: 2, nbChildren: 0, pagination: { rowsPerPage: rows, offset } } });
export function mapSearchResult(r) {
    const b = r.basicPropertyData || {}; const l = b.location || {};
    return { id: String(b.id), name: r.displayName?.text || null, pageName: b.pageName || null, cc: l.countryCode || null, city: l.city || '',
        address: l.address || null, lat: l.latitude ?? null, lng: l.longitude ?? null, score: b.reviewScore?.score ?? null, reviews: b.reviewScore?.reviewsCount ?? null,
        typeId: b.accommodationTypeId ?? null, stars: b.starRating?.value ?? null,
        url: b.pageName && l.countryCode ? `https://www.booking.com/hotel/${l.countryCode}/${b.pageName}.html` : null };
}
async function search(http, location, rows) {
    const d = await gql(http, 'S', SEARCH_Q, searchInput(location, rows));
    return (d?.searchQueries?.search?.results || []).map(mapSearchResult);
}
// v0.10 discovery: every property Booking lists for a place ("Dubai Marina", "Paris 7th arrondissement"), in Booking's
// popularity order. onlyHotels drops rentals (apartments, villas, holiday homes); minReviews drops properties with few reviews.
export async function discoverHotels(http, place, { maxHotels = 20, onlyHotels = true, minReviews = 0, log } = {}) {
    const out = []; const seen = new Set(); let total = null;
    for (let offset = 0; out.length < maxHotels && offset < 3000; offset += 100) {
        const d = await gql(http, 'S', SEARCH_Q, searchInput({ searchString: place }, 100, offset));
        const res = d?.searchQueries?.search;
        if (total == null) total = res?.pagination?.nbResultsTotal ?? null;
        const rows = (res?.results || []).map(mapSearchResult);
        if (!rows.length) break;
        for (const h of rows) {
            if (seen.has(h.id)) continue; seen.add(h.id);
            if (onlyHotels && h.typeId != null && !HOTEL_TYPES.has(h.typeId)) continue;
            if ((h.reviews || 0) < minReviews) continue;
            out.push(h);
            if (out.length >= maxHotels) break;
        }
        if (total != null && offset + 100 >= total) break;
    }
    log?.info?.(`Discovery "${place}": Booking.com lists ${total ?? '?'} properties; using ${out.length}.`);
    return out;
}

// "Springfield, Ohio, United States"
const subTitle = (s) => { const p = String(s || '').split(',').map((x) => x.trim()).filter(Boolean); return { city: p[0] || '', ...(p.length > 1 ? { country: p[p.length - 1] } : {}), ...(p.length > 2 ? { state: p[p.length - 2] } : {}) }; };
// Name search, as Booking's search box does it: hotel suggestions + the result list of the free text.
export async function searchBooking(http, text) {
    const out = new Map();
    const ac = await gql(http, 'A', AC_Q, { input: { prefixQuery: text, nbSuggestions: 10 } }).catch(() => null);
    for (const x of ac?.autoCompleteSuggestions?.results || []) {
        if (x.destination?.destType !== 'HOTEL') continue;
        const id = String(x.destination.destId);
        out.set(id, { id, name: x.displayInfo?.title || '', ...subTitle(x.displayInfo?.subTitle), via: 'autocomplete' });
    }
    for (const h of await search(http, { searchString: text }, 25).catch(() => [])) {
        const ac0 = out.get(h.id); // the suggestion has no coordinates or address: take them from the list
        out.set(h.id, ac0 ? { ...h, ...ac0, name: ac0.name || h.name, city: ac0.city || h.city, via: 'autocomplete' } : { ...h, via: 'search' });
    }
    return [...out.values()];
}
// Hotel details by id (name, URL, city, score): a search for the hotel puts it first.
export async function hotelInfo(http, hotelId) {
    const rows = await search(http, { searchString: '', destType: 'HOTEL', destId: Number(hotelId) }, 3);
    return rows.find((r) => r.id === String(hotelId)) || null;
}
// booking.com/hotel/<cc>/<slug>.html -> hotel id.
export async function resolveSlug(http, pageName, cc) {
    const words = pageName.replace(/-/g, ' ');
    const hit = (rows) => rows.find((r) => r.pageName === pageName && (!cc || r.cc === cc));
    let h = hit(await search(http, { searchString: words }, 25).catch(() => []));
    if (h) return h;
    const ac = await gql(http, 'A', AC_Q, { input: { prefixQuery: words, nbSuggestions: 10 } }).catch(() => null);
    const ids = (ac?.autoCompleteSuggestions?.results || []).filter((x) => x.destination?.destType === 'HOTEL').map((x) => x.destination.destId).slice(0, 4);
    for (const id of ids) { const info = await hotelInfo(http, id).catch(() => null); if (info && hit([info])) return info; }
    return null;
}
export function slugOf(u) {
    const m = u.pathname.match(/^\/hotel\/([a-z]{2})\/([^/.]+)(?:\.[a-z-]+)?\.html/i);
    return m ? { cc: m[1].toLowerCase(), pageName: m[2] } : null;
}

export function parseTarget(input) {
    const s = String(input ?? '').trim();
    let m = /^booking:(\d+)$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1], extra: {} };
    let u; try { u = new URL(s); } catch { return null; }
    if (!/(^|\.)booking\.com$/i.test(u.hostname)) return null;
    const hid = u.searchParams.get('hotel_id') || u.searchParams.get('hotelId');
    if (hid && /^\d+$/.test(hid)) return { channel: id, hotelId: hid, extra: { url: `${u.origin}${u.pathname}` } };
    const sl = slugOf(u);
    if (sl) return { channel: id, hotelId: null, extra: { ...sl, url: `https://www.booking.com/hotel/${sl.cc}/${sl.pageName}.html` } };
    return null;
}

export const body = (hotelId, skip, limit = PER_PAGE) => ({
    operationName: 'ReviewList', extensions: {}, query: QUERY,
    variables: { input: { hotelId: Number(hotelId), ufi: 0, hotelCountryCode: '', sorter: 'NEWEST_FIRST', filters: { text: '' }, skip, limit, upsortReviewUrl: '', searchFeatures: { destId: 0, destType: 'CITY' } } },
});

const LANG = { xu: 'en', xb: 'pt', xt: 'zh', xa: 'es' }; // Booking's own codes: US English, Brazilian Portuguese, Traditional Chinese, Argentinian Spanish
const TRAVELER = { SOLO_TRAVELLERS: 'solo', COUPLES: 'couple', FAMILIES: 'family', GROUP_OF_FRIENDS: 'group', BUSINESS_TRAVELLERS: 'business', GROUPS: 'group' };

const photoUrls = (ps) => {
    const out = (ps || []).map((p) => { const us = (p.urls || []).filter((x) => x.url); return (us.find((x) => /max|large|1280|1024/i.test(x.size || '')) || us[us.length - 1])?.url; }).filter(Boolean);
    return out.length ? out : null;
};
export function mapReview(c, t, opts = {}) {
    const td = c.textDetails || {}; const g = c.guestDetails || {}; const b = c.bookingDetails || {};
    return makeReview({
        source: 'booking', via: 'booking', hotelId: t.hotelId, hotelName: t.hotelName, hotelUrl: t.hotelUrl,
        reviewId: c.reviewUrl, reviewUrl: null,
        rating: c.reviewScore, ratingScale: 10,
        title: td.title, text: [td.positiveText, td.negativeText].filter(Boolean).join('\n') || null,
        positives: td.positiveText, negatives: td.negativeText,
        language: LANG[td.lang] || td.lang || null,
        reviewDate: c.reviewedDate ? new Date(c.reviewedDate * 1000).toISOString() : null,
        travelerType: TRAVELER[b.customerType] || (b.customerType ? String(b.customerType).toLowerCase() : null),
        roomType: b.roomType?.name, reviewerName: g.username, reviewerCountry: g.countryName,
        stayDate: b.checkinDate || null, nights: b.numNights, photos: photoUrls(c.photos),
        hotelReply: c.partnerReply?.reply, helpfulVotes: c.helpfulVotesCount,
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const t = { ...target, hotelUrl: target.extra?.url || target.hotelUrl || null };
    ctx.hotelMeta = { hotelName: t.hotelName || null, totalReviews: null, avgRating10: null, url: t.hotelUrl, subRatings: null };
    const http = ctx.resi.client({ country: 'US', tries: 5, altCountry: 'GB' });
    const headers = HEADERS;
    const info = await hotelInfo(http, t.hotelId).catch(() => null); // name, URL, overall score (one small request)
    if (info) {
        t.hotelName = t.hotelName || info.name; t.hotelUrl = t.hotelUrl || info.url;
        Object.assign(ctx.hotelMeta, { hotelName: t.hotelName, url: t.hotelUrl, avgRating10: info.score ?? null });
    }
    yield* pageLoop({
        name: 'booking', opts, ctx,
        fetchPage: async (p) => {
            const res = await http.request(API, { method: 'POST', headers, json: body(t.hotelId, p * PER_PAGE) });
            const r = res.data?.data?.reviewListFrontend;
            if (!r || r.message) throw new Error(`booking: ${r?.message || res.data?.errors?.[0]?.message || 'no data'}`);
            if (ctx.hotelMeta.totalReviews == null) ctx.hotelMeta.totalReviews = r.reviewsCount ?? null;
            if (!ctx.hotelMeta.subRatings && r.ratingScores?.length) {
                ctx.hotelMeta.subRatings = Object.fromEntries(r.ratingScores.filter((x) => x.value != null).map((x) => [SUB[x.name] || x.name, Math.round(x.value * 100) / 100]));
            }
            return { items: r.reviewCard || [], done: (r.reviewCard || []).length < PER_PAGE };
        },
        toRow: (c) => mapReview(c, t, opts),
    });
}
