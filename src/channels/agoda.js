// Agoda channel: reviews from Agoda (provider 332) and Booking.com via Agoda (provider 3038).
// Plain HTTP via ctx.http (src/http.js). Datacenter rotation ONLY for Agoda empty-200 pages (owner-approved, max 4 extra tries).
import { makeReview } from '../schema.js';

export const id = 'agoda';

export const BASE = 'https://www.agoda.com';
export const REVIEWS_URL = `${BASE}/api/cronos/property/review/ReviewComments`;
export const SUGGEST_URL = `${BASE}/api/cronos/search/GetUnifiedSuggestResult/3/16/1/0/en-us/`;
export const PAGE_SIZE = 50;            // 100 returns empty
export const SORT_MOST_RECENT = 1;      // reviewsSortOptions: 1 "Most recent", 2/3 rating, 7 helpful
export const MAX_EXTRA_TRIES = 4;       // bounded re-ask for empty-200 pages

export const PROVIDERS = {
    agoda: { providerId: 332, source: 'agoda', via: 'agoda' },
    booking: { providerId: 3038, source: 'booking', via: 'agoda' },
};
const PROVIDER_BY_ID = Object.fromEntries(Object.values(PROVIDERS).map((p) => [p.providerId, p]));

const API_HEADERS = { origin: BASE, referer: `${BASE}/`, accept: 'application/json' };
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- targets ----------

export function parseTarget(str, hint) {
    if (str === null || str === undefined) return null;
    const s = String(str).trim();
    if (!s) return null;
    let m = s.match(/^agoda:(\d+)$/i);
    if (m) return { channel: id, hotelId: m[1], extra: {} };
    if (/^\d+$/.test(s)) return hint === id ? { channel: id, hotelId: s, extra: {} } : null;
    let u;
    try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
    if (!/(^|\.)agoda\.com$/i.test(u.hostname)) return null;
    for (const k of ['hotel_id', 'hotelId', 'hotelid', 'propertyId', 'hid']) {
        const v = u.searchParams.get(k);
        if (v && /^\d+$/.test(v)) return { channel: id, hotelId: v, extra: { url: u.href } };
    }
    // /hotel/<id> style paths
    m = u.pathname.match(/\/hotel\/(\d+)(?:\/|$|\.)/i);
    if (m) return { channel: id, hotelId: m[1], extra: { url: u.href } };
    return null; // slug-only URL: caller may use resolveAgodaUrl()
}

/** GET the hotel page HTML and extract the numeric hotel id. Returns string id or null. */
export async function resolveAgodaUrl(url, http) {
    const direct = parseTarget(url);
    if (direct) return direct.hotelId;
    const res = await http.request(url, { headers: { accept: 'text/html,application/xhtml+xml' } });
    return extractHotelIdFromHtml(res.text || '');
}

export function extractHotelIdFromHtml(html) {
    const patterns = [
        /"hotelId"\s*:\s*"?(\d{3,})/i,
        /"propertyId"\s*:\s*"?(\d{3,})/i,
        /"hotel_id"\s*:\s*"?(\d{3,})/i,
        /[?&]hotel_id=(\d{3,})/i,
        /\bhotelId\s*[=:]\s*["']?(\d{3,})/i,
        /\bpropertyId\s*[=:]\s*["']?(\d{3,})/i,
    ];
    for (const re of patterns) { const m = html.match(re); if (m) return m[1]; }
    return null;
}

// ---------- search ----------

const pick = (o, ...keys) => { for (const k of keys) if (o && o[k] !== undefined && o[k] !== null && o[k] !== '') return o[k]; return undefined; };

function isPropertyItem(it) {
    const t = String(pick(it, 'ResultType', 'resultType', 'SearchType', 'searchType', 'ObjectType', 'objectType', 'Type', 'type') ?? '').toLowerCase();
    if (/hotel|property|accommodation/.test(t)) return true;
    if (/city|area|region|country|landmark|airport|poi/.test(t)) return false;
    if (pick(it, 'HotelId', 'hotelId', 'PropertyId', 'propertyId') !== undefined) return true;
    const pt = Number(pick(it, 'PageTypeId', 'pageTypeId'));
    return pt === 7; // 7 = hotel page type on Agoda
}

export async function searchAgoda(name, http) {
    const q = new URLSearchParams({ searchText: String(name || ''), origin: 'US', cid: '-1', pageTypeId: '1', isHotelLandSearch: 'true' });
    const res = await http.request(`${SUGGEST_URL}?${q}`, { headers: API_HEADERS });
    const data = res.data || {};
    const list = pick(data, 'ViewModelList', 'viewModelList') || [];
    const out = [];
    for (const it of Array.isArray(list) ? list : []) {
        if (!isPropertyItem(it)) continue;
        const hid = pick(it, 'HotelId', 'hotelId', 'PropertyId', 'propertyId', 'ObjectId', 'ObjectID', 'objectId', 'Id', 'id');
        if (hid === undefined || !/^\d+$/.test(String(hid))) continue;
        out.push({
            hotelId: String(hid),
            name: pick(it, 'Name', 'name', 'DisplayName', 'displayName', 'HotelName', 'hotelName') ?? pick(it.DisplayNames || it.displayNames, 'Name', 'name') ?? null,
            city: pick(it, 'CityName', 'cityName', 'City', 'city') ?? null,
            country: pick(it, 'CountryName', 'countryName', 'Country', 'country') ?? null,
        });
    }
    return out;
}

// ---------- reviews ----------

export function buildBody(hotelId, page, providerId, mixed = false) {
    return {
        hotelId: Number(hotelId),
        ...(mixed ? {} : { providerId }),
        demographicId: 0,
        page,
        pageSize: PAGE_SIZE,
        sorting: SORT_MOST_RECENT,
        providerIds: mixed ? [] : [providerId],
        isReviewPage: false,
        isCrawlablePage: true,
        filters: { language: [], room: [] },
        searchKeyword: '',
        searchFilters: [],
    };
}

// Provider total from providerList. Missing from a non-empty list => 0; no list => unknown (null).
const totalFor = (data, providerId) => {
    const list = Array.isArray(data?.providerList) ? data.providerList : [];
    if (!list.length) return null;
    const p = list.find((x) => Number(x.id) === providerId);
    return p ? Number(p.totalIndex) || 0 : 0;
};

const toDate = (d) => { if (!d) return null; const t = new Date(d); return Number.isNaN(t.getTime()) ? null : t; };

export function mapComment(c, { hotelId, hotelUrl, hotelName, includeReviewerNames }) {
    const prov = PROVIDER_BY_ID[Number(c.providerId)] || PROVIDERS.agoda;
    const ri = c.reviewerInfo || {};
    const hasOrig = !!(c.originalComment && String(c.originalComment).trim());
    return makeReview({
        source: prov.source,
        via: prov.via,
        hotelId,
        hotelName,
        hotelUrl,
        reviewId: `${prov.source}:${c.hotelReviewId}`,
        reviewUrl: hotelUrl,
        rating: c.rating,
        ratingScale: 10,
        title: (c.originalTitle && String(c.originalTitle).trim()) ? c.originalTitle : c.reviewTitle,
        text: hasOrig ? c.originalComment : c.reviewComments,
        textTranslated: hasOrig ? c.reviewComments : null,
        positives: c.reviewPositives,
        negatives: c.reviewNegatives,
        language: c.translateSource || null,
        reviewDate: c.reviewDate,
        stayDate: c.checkInDate || null,
        travelerType: ri.reviewGroupName,
        roomType: ri.roomTypeName,
        reviewerName: ri.displayMemberName,
        reviewerCountry: ri.countryName,
        hotelReply: c.responseText || null,
        hotelReplyDate: c.responseText ? (c.responseDate || null) : null,
        subRatings: null,
        helpfulVotes: c.helpfulVotes,
    }, { includeReviewerNames });
}

/**
 * Fetch one page for one provider with bounded re-ask on empty-200.
 * Returns { comments (only of this provider), data, empty:boolean, total }.
 */
async function fetchPage(ctx, hotelId, page, providerId, state, knownTotal) {
    const sleep = ctx.sleep || realSleep;
    let data = null; let comments = [];
    for (let attempt = 1; attempt <= 1 + MAX_EXTRA_TRIES; attempt++) {
        if (attempt > 1) await sleep(2000 + Math.floor(Math.random() * 3000));
        const res = await ctx.http.request(REVIEWS_URL, {
            method: 'POST', headers: API_HEADERS, json: buildBody(hotelId, page, providerId, state.mixed), rotate: attempt > 1,
        });
        data = res?.data || null;
        const raw = Array.isArray(data?.comments) ? data.comments : [];
        comments = raw.filter((c) => Number(c.providerId) === providerId);
        if (comments.length) return { comments, data, empty: false };
        // Per-provider request answered with other providers only -> server ignores providerIds; switch to mixed mode.
        if (!state.mixed && raw.length && raw.every((c) => Number(c.providerId) !== providerId)) {
            state.mixed = true;
            ctx.log?.info?.(`agoda: providerIds filter ignored for ${providerId}, falling back to mixed paging`);
            attempt--; // a mode switch is not a re-ask
            continue;
        }
        const total = totalFor(data, providerId) ?? knownTotal;
        if (total !== null && total !== undefined && (page - 1) * PAGE_SIZE >= total) return { comments: [], data, empty: false, end: true };
        ctx.log?.debug?.(`agoda: empty page ${page} provider ${providerId} (try ${attempt})`);
    }
    return { comments: [], data, empty: true };
}

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const hotelId = String(target.hotelId);
    const includeReviewerNames = opts.includeReviewerNames !== false;
    const max = Number(opts.maxReviews) > 0 ? Number(opts.maxReviews) : Infinity;
    const cutoffs = [opts.sinceDate, opts.stopAtDate].map(toDate).filter(Boolean);
    const cutoff = cutoffs.length ? new Date(Math.max(...cutoffs.map((d) => d.getTime()))) : null;
    const knownIds = opts.knownIds instanceof Set ? opts.knownIds : new Set(opts.knownIds || []);
    const wanted = (opts.providers && opts.providers.length ? opts.providers : ['agoda', 'booking'])
        .map((p) => PROVIDERS[String(p).toLowerCase()]).filter(Boolean);
    const providers = [...new Set(wanted)];

    const seen = new Set();
    const state = { mixed: false };
    const meta = { hotelName: null, totalReviews: null, avgRating10: null, url: target.extra?.url || null, totals: {} };
    ctx.hotelMeta = meta;
    let hotelUrl = meta.url;
    let emitted = 0;

    for (let pi = 0; pi < providers.length; pi++) {
        if (emitted >= max) break;
        const prov = providers[pi];
        const quota = max === Infinity ? Infinity : Math.ceil((max - emitted) / (providers.length - pi));
        let got = 0; let total = null;

        for (let page = 1; ; page++) {
            const r = await fetchPage(ctx, hotelId, page, prov.providerId, state, total);
            const data = r.data || {};
            if (data.reviewPageUrl && !meta.url) { meta.url = `${BASE}${data.reviewPageUrl}`; hotelUrl = meta.url; }
            if (!hotelUrl) hotelUrl = meta.url;
            if (Array.isArray(data.providerList)) {
                for (const p of data.providerList) meta.totals[p.id] = Number(p.totalIndex) || 0;
                meta.totalReviews = providers.reduce((s, p) => s + (meta.totals[p.providerId] || 0), 0);
            }
            const t = totalFor(data, prov.providerId);
            if (t !== null) total = t;
            if (r.end) break;
            if (r.empty) {
                if (total === 0 || (total !== null && (page - 1) * PAGE_SIZE >= total)) break;
                ctx.partial = true;
                ctx.partialReason = 'agoda_empty_pages';
                ctx.log?.warning?.(`agoda: page ${page} provider ${prov.providerId} still empty after ${MAX_EXTRA_TRIES} re-asks; marking partial`);
                break;
            }

            let stop = false; let allOld = true;
            for (const c of r.comments) {
                const row = mapComment(c, { hotelId, hotelUrl, hotelName: meta.hotelName, includeReviewerNames });
                if (seen.has(row.reviewId)) continue;
                seen.add(row.reviewId);
                if (knownIds.has(row.reviewId)) { stop = true; continue; }
                const d = toDate(row.reviewDate);
                if (cutoff && d && d < cutoff) continue; // order is "mostly" newest-first; skip, decide at page end
                allOld = false;
                yield row;
                emitted++; got++;
                if (got >= quota || emitted >= max) { stop = true; break; }
            }
            if (stop) break;
            if (cutoff && allOld) break;
            if (total === null ? r.comments.length < PAGE_SIZE : page * PAGE_SIZE >= total) break;
        }
    }
}
