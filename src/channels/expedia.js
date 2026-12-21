// Expedia group reviews (Expedia, Hotels.com, Orbitz, Travelocity, Wotif, ebookers share one review base).
// Residential proxy + TLS impersonation (owner-approved 15 Dec 2026). Read through euro.expedia.net, the one Expedia
// host that answered residential traffic without a bot challenge in the 15 Dec probe; nothing is solved.
// Rows: source 'expedia'. Rating scale 1–10. Newest first, 50 per page.
import crypto from 'node:crypto';
import { makeReview } from '../schema.js';
import { pageLoop } from './_paging.js';

export const id = 'expedia';
export const transport = 'resi';
export const PER_PAGE = 50;
const HOST = 'https://euro.expedia.net';

const QUERY = 'query PropertyFilteredReviewsQuery($context: ContextInput!, $propertyId: String!, $searchCriteria: PropertySearchCriteriaInput!) { propertyInfo(context: $context, propertyId: $propertyId) { id summary { name } reviewInfo(searchCriteria: $searchCriteria) { summary { totalCount { raw } averageOverallRating { raw } cleanliness { raw } serviceAndStaff { raw } amenityScore { raw } hotelCondition { raw } roomComfort { raw } neighborhoodSatisfaction { raw } } reviews { id locale title submissionTimeLocalized text reviewScoreWithDescription { label value } reviewAuthorAttribution { text } managementResponses { id header { text } response } travelers stayDuration themes { label } photos { url } } } } }';

const EXP_HOST = /(^|\.)(expedia\.[a-z.]+|hotels\.com|orbitz\.com|travelocity\.(com|ca)|wotif\.(com|com\.au|co\.nz)|ebookers\.[a-z.]+|cheaptickets\.com|lastminute\.com\.au|expedia\.net)$/i;

export function parseTarget(input) {
    const s = String(input ?? '').trim();
    let m = /^(?:expedia|hotelscom|hotels\.com):(\d+)$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1], extra: {} };
    let u; try { u = new URL(s); } catch { return null; }
    if (!EXP_HOST.test(u.hostname)) return null;
    m = /(?:^|[./-])h(\d{3,})\.Hotel-(?:Information|Reviews)/i.exec(u.pathname);
    // On Hotels.com, ?hotelId= / ?selected= can be the Hotels.com id (not Expedia's): only expediaPropertyId is safe there.
    const isHc = /(^|\.)hotels\.com$/i.test(u.hostname);
    const q = u.searchParams.get('expediaPropertyId') || (isHc ? null : u.searchParams.get('selected') || u.searchParams.get('hotelId'));
    const hid = m ? m[1] : (q && /^\d+$/.test(q) ? q : null);
    if (!hid) return null;
    const site = inputSiteOf(u.hostname);
    return { channel: id, hotelId: hid, extra: { url: s, ...(site ? { inputSite: site } : {}) } };
}

// Brand of a sister-site link (null for Expedia itself): orbitz.com, wotif.com.au, hotels.com ...
export function inputSiteOf(hostname) {
    const h = String(hostname || '').toLowerCase().replace(/^(www|euro|[a-z]{2})\./, '');
    if (/(^|\.)expedia\.[a-z.]+$|expedia\.net$/.test(h) || /^expedia\./.test(h)) return null;
    return h || null;
}

// Old Hotels.com links (/ho123456/) use a different id that cannot be mapped without the blocked site.
export const isLegacyHotelsCom = (s) => /hotels\.com\/ho\d+/i.test(String(s || ''));
// Hotel name words from a Hotels.com slug: /ho123456/hotel-adlon-kempinski-berlin-berlin-germany/ -> 'hotel adlon kempinski berlin berlin germany'
export function hotelsComSlugName(s) {
    let u; try { u = new URL(String(s || '').trim()); } catch { return null; }
    const m = /\/ho\d+\/([^/?#]+)/i.exec(u.pathname);
    if (!m) return null;
    let slug = m[1]; try { slug = decodeURIComponent(slug); } catch { /* keep */ }
    const name = slug.replace(/[-_]+/g, ' ').trim();
    return name.length >= 3 ? name : null;
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
export function expDate(s) {
    const m = /(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{4})/.exec(String(s || ''));
    if (!m) return null;
    const mo = MONTHS[m[2].toLowerCase()] || MONTHS[m[2].slice(0, 3).toLowerCase()];
    return mo ? `${m[3]}-${String(mo).padStart(2, '0')}-${m[1].padStart(2, '0')}T00:00:00Z` : null;
}

export function buildBody(hotelId, startIndex, size = PER_PAGE) {
    const context = { siteId: 70125, locale: 'en_IE', eapid: 0, tpid: 70125, currency: 'EUR', device: { type: 'DESKTOP' },
        identity: { duaid: crypto.randomUUID(), authState: 'ANONYMOUS' }, privacyTrackingState: 'CAN_TRACK', debugContext: { abacusOverrides: [] } };
    return [{ operationName: 'PropertyFilteredReviewsQuery', query: QUERY, variables: { context, propertyId: String(hotelId),
        searchCriteria: { primary: { dateRange: null, rooms: [{ adults: 2 }], destination: { regionId: null } },
            secondary: { booleans: [{ id: 'includeRecentReviews', value: true }, { id: 'includeRatingsOnlyReviews', value: true }, { id: 'overrideEmbargoForIndividualReviews', value: true }],
                counts: [{ id: 'startIndex', value: startIndex }, { id: 'size', value: size }],
                selections: [{ id: 'sortBy', value: 'NEWEST_TO_OLDEST' }, { id: 'searchTerm', value: '' }] } } } }];
}

export function parsePage(json) {
    const d = Array.isArray(json) ? json[0] : json;
    const pi = d?.data?.propertyInfo;
    if (!pi && d?.errors?.length) throw new Error(`expedia: ${d.errors[0].message}`);
    const ri = pi?.reviewInfo || {};
    const sm = ri.summary || {};
    const subs = {};
    for (const [k, name] of [['cleanliness', 'cleanliness'], ['serviceAndStaff', 'staff'], ['amenityScore', 'amenities'], ['hotelCondition', 'condition'], ['roomComfort', 'comfort'], ['neighborhoodSatisfaction', 'location']]) {
        const v = sm[k]?.raw; if (v > 0) subs[name] = Math.round(v * 20) / 10; // /5 -> /10
    }
    const avg = sm.averageOverallRating?.raw;
    return { hotelName: pi?.summary?.name || null, total: sm.totalCount?.raw ?? null, items: ri.reviews || [],
        avgRating10: avg > 0 ? Math.round(avg * 10) / 10 : null, subRatings: Object.keys(subs).length ? subs : null };
}

// "Stayed 2 nights in Dec 2026" -> { nights: 2, stayDate: 2026-12-01 }
export function parseStay(s) {
    const m = /(\d+)\s+nights?\s+in\s+([A-Za-z]{3,9})\.?\s+(\d{4})/i.exec(String(s || ''));
    if (!m) return { nights: null, stayDate: null };
    const mo = MONTHS[m[2].toLowerCase()] || MONTHS[m[2].slice(0, 3).toLowerCase()];
    return { nights: Number(m[1]), stayDate: mo ? `${m[3]}-${String(mo).padStart(2, '0')}-01T00:00:00Z` : null };
}
const bigPhoto = (u) => String(u).replace(/([?&])rw=\d+/, '$1rw=1200');

export function mapReview(r, t, opts = {}) {
    const stay = parseStay(r.stayDuration);
    const trav = (r.travelers || []).filter(Boolean).join(', ') || null;
    const score = Number(/^(\d+(?:\.\d+)?)\s*\/\s*10/.exec(r.reviewScoreWithDescription?.value || '')?.[1]);
    const resp = (r.managementResponses || [])[0];
    return makeReview({
        source: 'expedia', hotelId: t.hotelId, hotelName: t.hotelName, hotelUrl: t.hotelUrl, inputSite: t.extra?.inputSite || null,
        reviewId: r.id, rating: Number.isFinite(score) ? score : null, ratingScale: 10,
        title: r.title || null, text: r.text || null, language: r.locale ? r.locale.split('_')[0] : null,
        reviewDate: expDate(r.submissionTimeLocalized),
        reviewerName: r.reviewAuthorAttribution?.text || null,
        hotelReply: resp?.response || null, hotelReplyDate: expDate(resp?.header?.text),
        nights: stay.nights, stayDate: stay.stayDate, travelerType: trav,
        tags: (r.themes || []).map((x) => x?.label).filter(Boolean), photos: (r.photos || []).map((x) => x?.url && bigPhoto(x.url)).filter(Boolean),
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const hotelUrl = `https://www.expedia.com/h${target.hotelId}.Hotel-Information`;
    const t = { ...target, hotelUrl };
    ctx.hotelMeta = { hotelName: t.hotelName || null, totalReviews: null, avgRating10: null, url: hotelUrl };
    const http = ctx.resi.client({ country: 'IE' });
    const headers = { accept: '*/*', 'content-type': 'application/json', origin: HOST, referer: `${HOST}/h${t.hotelId}.Hotel-Information`,
        'client-info': 'shopping-pwa,unknown,unknown', 'x-page-id': 'page.Hotels.Infosite.Information,H,30' };
    yield* pageLoop({
        name: 'expedia', opts, ctx, maxPages: 400,
        fetchPage: async (p) => {
            const res = await http.request(`${HOST}/graphql`, { method: 'POST', headers, body: JSON.stringify(buildBody(t.hotelId, p * PER_PAGE)) });
            const pg = parsePage(res.data ?? JSON.parse(res.text));
            if (p === 0) {
                if (pg.hotelName) { t.hotelName = t.hotelName || pg.hotelName; ctx.hotelMeta.hotelName = t.hotelName; }
                ctx.hotelMeta.totalReviews = pg.total;
                ctx.hotelMeta.avgRating10 = pg.avgRating10; ctx.hotelMeta.subRatings = pg.subRatings;
            }
            return { items: pg.items, done: pg.items.length < PER_PAGE };
        },
        toRow: (r) => mapReview(r, t, opts),
    });
}
