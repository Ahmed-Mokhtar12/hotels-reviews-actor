// Agoda channel: reviews from Agoda (provider 332) and Booking.com via Agoda (provider 3038).
// Plain HTTP via ctx.http (src/http.js). Datacenter rotation ONLY for Agoda empty-200 pages (owner-approved, max 2 of 24 tries).
import { makeReview } from '../schema.js';
import { cutoffOf, stopRule } from './_paging.js';

export const id = 'agoda';

export const BASE = 'https://www.agoda.com';
export const REVIEWS_URL = `${BASE}/api/cronos/property/review/ReviewComments`;
export const SUGGEST_URL = `${BASE}/api/cronos/search/GetUnifiedSuggestResult/3/16/1/0/en-us/`;
export const PAGE_SIZE = 50;            // 100 returns empty
export const SORT_MOST_RECENT = 1;      // reviewsSortOptions: 1 "Most recent", 2/3 rating, 7 helpful
export const MAX_EXTRA_TRIES = 2;       // bounded re-ask for empty-200 pages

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
    if (Number(pick(it, 'ObjectTypeId', 'objectTypeId')) === 32) return true;
    if (/property/i.test(String(it?.DisplayNames?.CategoryName || ''))) return true;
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
        if (!out.length) Object.defineProperty(out, 'raw', { value: it, configurable: true }); // for our own tests (tape.js)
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

// Agoda's language filter. 0 = every language, answered live; an empty filter gives the same list from a cache that was 4 days
// and more behind (30 Dec 2026: newest 8 Dec instead of 25 Dec, 828 instead of 830 reviews, the same in every try).
export const ALL = [0];
const ENGLISH = [1];
export function buildBody(hotelId, page, providerId, mixed = false, languages = ALL) {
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
        filters: { language: languages, room: [] },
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
// Agoda answers more than half of all calls with an empty page. Without cookies that is a coin toss for every call (30 Dec 2026: 290
// calls), so asking again soon is enough; the pause between two calls to Agoda stays the same (hostDelays in main.js). Sometimes it
// lasts for a minute or two (22 Dec): the later attempts wait longer. 24 attempts over about 1.5 minutes, two of the last via datacenter proxy.
export const MAX_TRIES = 24;
// Failed connections in a row, over all pages of the hotel: Agoda takes no more calls from this address. Going on would only cost time
// (30 Dec 2026: 800 failed calls, 15 minutes for one review), so the reading ends there and the hotel is marked partial.
export const REFUSED_AFTER = 20;
const PROXY_FROM = 20; // through the datacenter proxy a call often hangs (35 s each, 30 Dec 2026): last resort only, with a short time limit

const served = new WeakMap(); // reading of one hotel (its stats object) -> list -> page -> review ids
/** True when this is another page of the same list once more, or the whole list in place of the language asked for. */
function isRepeat(stats, languages, page, raw, totals) {
    if (!stats) return false;
    if (!served.has(stats)) served.set(stats, new Map());
    const lists = served.get(stats); const list = String(languages);
    if (!lists.has(list)) lists.set(list, new Map());
    const ids = raw.map((c) => `${c.providerId}:${c.hotelReviewId}`);
    const like = (other) => other && ids.filter((x) => other.has(x)).length > 0.8 * Math.max(ids.length, other.size);
    const front = !languages.includes(0) && !languages.includes(1) ? lists.get(String(ALL))?.get(1) : null; // the whole list starts with the English one
    // Translated English reviews can fill a language's first page too; then Agoda's totals are those of the language, not of the whole list.
    if ((front?.totals === totals && like(front)) || [...lists.get(list)].some(([p, other]) => p !== page && like(other))) return true;
    lists.get(list).set(page, Object.assign(new Set(ids), { totals }));
    return false;
}

/** For the call log: totals, and the languages in the order of Agoda's own reviews with the date each block starts and ends. */
function outline(data, raw) {
    const blocks = [];
    for (const c of raw) if (Number(c.providerId) === PROVIDERS.agoda.providerId) {
        const day = String(c.reviewDate).slice(2, 10); const b = blocks.at(-1);
        if (b && b.lang === c.translateSource) { b.n++; b.to = day; } else blocks.push({ lang: c.translateSource, n: 1, from: day, to: day });
    }
    return `totals ${(data?.providerList || []).map((x) => x.totalIndex)} ${blocks.length > 8 ? `${blocks.length} blocks ${blocks[0].from}..${blocks.at(-1).to}` : blocks.map((b) => `${b.lang}:${b.n}:${b.from}..${b.to}`).join(' ')}`;
}

/** want = provider ids the caller needs, known = their totals so far. Fetch one mixed page (Agoda returns ~50 per provider per page regardless of providerIds). */
async function fetchMixedPage(ctx, hotelId, page, stats, languages = ALL, { gone = () => false, tries = MAX_TRIES, want = [], known = {} } = {}) {
    const sleep = ctx.sleep || realSleep;
    let data = null; let hidden = 0; let half = null; let halves = 0; let repeats = 0;
    for (let attempt = 1; attempt <= tries; attempt++) {
        if (attempt > 1) await sleep((attempt <= 14 ? 400 : 4000) + Math.floor(Math.random() * 1000)); // 13 quick ones, then 4 s apart
        if (gone() || stats?.refused >= REFUSED_AFTER) break;
        let res; const t0 = Date.now();
        try {
            res = await ctx.http.request(REVIEWS_URL, {
                method: 'POST', headers: API_HEADERS, json: buildBody(hotelId, page, PROVIDERS.agoda.providerId, true, languages), cookies: false,
                ...(attempt >= PROXY_FROM && attempt < PROXY_FROM + MAX_EXTRA_TRIES ? { rotate: true, timeoutMs: 8000 } : { rotate: false }),
            });
        } catch (e) {
            if (e?.name === 'BlockedError') throw e; // never retry a block
            const direct = attempt < PROXY_FROM || attempt >= PROXY_FROM + MAX_EXTRA_TRIES;
            if (stats) { stats.calls++; stats.netErrors = (stats.netErrors || 0) + 1; if (direct) stats.refused = (stats.refused || 0) + 1; }
            ctx.trace?.(`agoda ${hotelId} page ${page} try ${attempt}: failed after ${Date.now() - t0} ms, ${e?.cause?.code || e?.message}`);
            continue; // transient network error counts as one attempt
        }
        if (stats) { stats.calls++; if (stats.refused < REFUSED_AFTER) stats.refused = 0; }
        data = res?.data || null;
        const raw = Array.isArray(data?.comments) ? data.comments : [];
        ctx.trace?.(`agoda ${hotelId} [${languages.length > 4 ? `${languages.slice(0, 3)}..${languages.length}` : languages}] page ${page} try ${attempt}: ${raw.length || '-'} ${Date.now() - t0} ms, ${outline(data, raw)}`);
        // After some 250 calls from one address (30 Dec 2026) Agoda answers every later page with page 1, for at least 5 minutes; page 1 of
        // any list stays right. Taken for real, that hides all reviews behind page 1. So: ask slower, and do without later pages.
        if (raw.length && isRepeat(stats, languages, page, raw, String((data.providerList || []).map((x) => `${x.id}:${x.totalIndex}`).sort()))) {
            if (stats) stats.repeats = (stats.repeats || 0) + 1;
            ctx.http.slower?.(new URL(REVIEWS_URL).hostname, 1000);
            if (++repeats >= 3) return { comments: [], data, empty: true, limited: true };
            continue;
        }
        const lacking = raw.length && data.providerList?.length ? want.filter((id) => {
            const total = totalFor(data, id) || (languages === ALL ? known[id] : undefined) || 0;
            return !raw.some((c) => Number(c.providerId) === id) && (total ? (page - 1) * PAGE_SIZE < total : known[id] !== 0);
        }) : [];
        if (raw.length && !lacking.length) return { comments: raw, data, empty: false };
        // One source is missing although it should have reviews here: ask again, and believe it only when it is said again and again (Agoda's own total speaks against it), or twice when there is no total.
        if (raw.length) { half = { comments: raw, data, empty: false }; if (++halves >= (lacking.some((id) => totalFor(data, id) || known[id]) ? 6 : 2)) return half; continue; }
        // A failed answer has no totals at all. Totals without reviews, again and again: Agoda counts them but does not show them.
        if (languages !== ALL && data?.providerList?.length && ++hidden >= 6) return { comments: raw, data, empty: false };
        if (stats) stats.empty++;
    }
    return (tries === MAX_TRIES && half) || { comments: [], data, empty: true };
}

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const hotelId = String(target.hotelId);
    const includeReviewerNames = opts.includeReviewerNames !== false;
    const max = Number(opts.maxReviews) > 0 ? Number(opts.maxReviews) : Infinity;
    const providers = [...new Set((opts.providers && opts.providers.length ? opts.providers : ['agoda', 'booking'])
        .map((p) => PROVIDERS[String(p).toLowerCase()]).filter(Boolean))];
    if (!providers.length) return;

    const seen = new Set();
    const meta = { hotelName: null, totalReviews: null, avgRating10: null, url: target.extra?.url || null, totals: {} };
    ctx.hotelMeta = meta;
    const stats = { calls: 0, empty: 0 };
    ctx.stats = stats;
    if (opts.agodaWarmup === true) {
        // Normal page visit first (sets regular site cookies), like a browser opening the hotel's review page.
        try { await ctx.http.request(meta.url || `${BASE}/`, { headers: { accept: 'text/html' } }); } catch { /* ignore */ }
    }
    if (!opts.oldWay && (cutoffOf(opts) != null || opts.onlyNew)) {
        yield* newestFirst({ hotelId, providers, opts, ctx, meta, stats, max, includeReviewerNames });
        if (stats.refused >= REFUSED_AFTER) { ctx.partial = true; ctx.partialReason = 'agoda_stopped_answering'; }
        return;
    }
    // Per-provider quota: max is split evenly. Reviews above a provider's quota wait in `held` until the other provider is
    // finished; what it did not use is then filled from there.
    const st = new Map(providers.map((p) => [p.providerId, { done: false, got: 0, held: [], rule: stopRule(opts) }]));
    let quota = max === Infinity ? Infinity : Math.ceil(max / providers.length);
    let emitted = 0; const missing = []; let deadStreak = 0;

    for (let page = 1; ; page++) {
        const active = providers.filter((p) => !st.get(p.providerId).done);
        if (!active.length || emitted >= max) break;
        const r = await fetchMixedPage(ctx, hotelId, page, stats, opts.oldWay ? [] : ALL, { want: active.map((p) => p.providerId), known: meta.totals });
        const data = r.data || {};
        if (data.reviewPageUrl && !meta.url) meta.url = `${BASE}${data.reviewPageUrl}`;
        if (Array.isArray(data.providerList) && data.providerList.length) {
            for (const p of data.providerList) meta.totals[p.id] = Number(p.totalIndex) || 0;
            meta.totalReviews = providers.reduce((s, p) => s + (meta.totals[p.providerId] || 0), 0);
        }
        if (r.empty) {
            const remaining = active.filter((p) => { const t = meta.totals[p.providerId]; return t === undefined || (page - 1) * PAGE_SIZE < t; });
            if (!remaining.length) break;
            // Some pages stay empty on Agoda's side (seen on the same page across runs): skip it, keep going.
            missing.push(page); deadStreak++;
            ctx.partial = true; ctx.partialReason = `agoda_pages_missing:${missing.join(',')}`;
            ctx.log?.warning?.(`agoda ${hotelId}: page ${page} empty after ${MAX_TRIES} tries; skipping`);
            // Page 1 holds the newest reviews: without it, page 2 would pass old reviews off as the latest. Stop and say so.
            if (page === 1) { ctx.partialReason = 'agoda_no_response'; break; }
            if (deadStreak >= 2) break;
            continue;
        }
        deadStreak = 0;
        for (const prov of active) {
            const s = st.get(prov.providerId);
            const cs = r.comments.filter((c) => Number(c.providerId) === prov.providerId);
            for (const c of cs) {
                const row = mapComment(c, { hotelId, hotelUrl: meta.url, hotelName: meta.hotelName, includeReviewerNames });
                if (seen.has(row.reviewId)) continue;
                seen.add(row.reviewId);
                if (!s.rule.take(row.reviewId, row.reviewDate)) continue;
                if (s.got >= quota) { if (s.got + s.held.length < max) s.held.push(row); continue; }
                yield row; emitted++; s.got++;
                if (emitted >= max) return;
            }
            const t = meta.totals[prov.providerId];
            if (s.rule.pageEnd() || cs.length === 0 || (t !== undefined && page * PAGE_SIZE >= t) || (t === undefined && cs.length < PAGE_SIZE)) s.done = true;
        }
        // A provider that used its quota waits only while another one can still use its own.
        const waiting = providers.map((p) => st.get(p.providerId)).filter((s) => !s.done && s.got < quota);
        if (!waiting.length) {
            quota = Infinity;
            for (const s of st.values()) while (s.held.length) { yield s.held.shift(); s.got++; if (++emitted >= max) return; }
        }
    }
    for (const s of st.values()) while (s.held.length && emitted < max) { yield s.held.shift(); emitted++; }
}

/**
 * Agoda's "Most recent" list is newest first inside each language only: all English reviews, then all French ones, and so on
 * (30 Dec 2026: 535 English ones in front of 295 others). "Newer than a date" therefore means: the front of the English part,
 * then everything behind it. Where the English part ends comes from Agoda's own count for that language.
 * With a date to stop at, reviews are handed out page by page, and a full limit ends the reading (the next onlyNew run goes on).
 * Without one (first onlyNew run) all are collected first: the newest over all languages are the starting point.
 */
// While one page of the other languages waits for an answer, pages further on are asked too, four at most. The pause between two calls to
// Agoda stays the same for the whole run (hostDelays in main.js); only the waiting after an empty answer is shared.
// Each language is one block, newest first (30 Dec 2026: 25 blocks in 830 reviews). So when a page ends with an old review and a page
// further on starts with an older one of the same language, everything between them is old too and is not read.
export const TAIL_AHEAD = 4;
const NEAR = [1, 2, 3, 4]; const FAR = [3, 8, 20];
// These two tags stand for two blocks each (Hong Kong and Taiwan; English at the front and again at the end): never jump over them.
const TWO_BLOCKS = new Set(['en', 'zh-TW']);
export const MAX_TAIL_PAGES = 60; // other languages: at most 3,000 reviews per run and hotel; more is said in partialReason
// Each language can also be asked for alone (checked on a hotel with 7,000 reviews, 30 Dec 2026): newest first, with its own total. For a
// hotel with many pages of other languages that takes one or two pages per language instead of all of them.
export const LANGUAGES_FROM = 12; // pages of other languages; below that, reading them in order is cheaper
const OFTEN = [7, 20, 6, 9, 8, 22, 24, 26, 23, 2, 3, 4, 5, 12, 13, 16, 11, 39]; // Agoda's numbers: Chinese x3, Japanese, Korean, Thai, ...
const SELDOM = Array.from({ length: 88 }, (_, i) => i + 2).filter((n) => !OFTEN.includes(n));
/**
 * Reads the other languages one by one. keep(comments) stores rows and returns Map source -> { old }.
 * Returns false when this way does not fit (nothing answered, or most lists hold more than a page of new reviews): then the pages are read in order.
 * A language without reviews gets the same empty answer as a failed call. So the silent ones are asked again together with a
 * language that has reviews: if the total does not grow, there is nothing there. In small groups: the longer the list of languages,
 * the more often Agoda fails (70 at once: never an answer in 5 tries).
 */
async function byLanguage({ ctx, meta, hotelId, stats, srcs, keep, full, lost, english = false }) {
    let stop = false; let limited = english; const often = english ? [1, ...OFTEN] : OFTEN;
    const get = (langs, page, tries) => fetchMixedPage(ctx, hotelId, page, stats, langs, { gone: () => stop, tries, want: srcs.map((s) => s.p.providerId), known: meta.totals });
    const total = (r, s) => totalFor(r.data, s.p.providerId) || 0;
    const pages = (r) => Math.max(...srcs.map((s) => Math.ceil(total(r, s) / PAGE_SIZE)));
    const pool = async (jobs, fn) => {
        const queue = [...jobs];
        try { await Promise.all(Array.from({ length: TAIL_AHEAD }, async () => { while (queue.length && !stop) await fn(queue.shift()); })); } catch (e) { stop = true; throw e; }
    };
    const more = (r, page, seenOn, whole) => srcs.some((s) => page * PAGE_SIZE < total(r, s) && (whole || !seenOn.get(s).old));
    const readList = async (langs, first) => {
        const whole = langs.length > 1; let last = first; let dead = 0; // several languages in one list: old reviews of one say nothing about the next
        for (let page = 1; page <= MAX_TAIL_PAGES && !full(); page++) {
            const r = page === 1 ? first : await get(langs, page);
            if (r.limited) { limited = true; if (!whole) lost(`language${langs[0]}/${page}+`); return 'limited'; }
            if (r.empty) { lost(`${langs.length > 1 ? 'mixed' : `language${langs[0]}`}/${page}`); if (++dead >= 2 || page * PAGE_SIZE >= Math.max(...srcs.map((s) => total(last, s)))) return; continue; }
            dead = 0; last = r;
            if (!more(r, page, keep(r.comments), whole)) return;
        }
    };
    const got = new Map();
    // The more calls fail at the moment, the more tries before silence counts for something.
    const silent = () => Math.min(0.85, Math.max(0.3, stats.empty / Math.max(1, stats.calls)));
    const patience = (miss) => Math.min(MAX_TRIES, Math.ceil(Math.log(miss) / Math.log(silent())));
    const single = (miss) => pool(often.filter((l) => !got.has(l)), async (l) => { const r = await get([l], 1, patience(miss)); if (!r.empty) got.set(l, r); });
    await single(0.25);
    // Most of them have reviews here: then the silent ones probably have too, and asking them once more is cheaper than the groups below.
    if (got.size >= often.length * 0.65) await single(0.1);
    // Agoda ignoring the filter would show as the same total for everything.
    const same = [...got.values()].filter((r) => srcs.every((s) => total(r, s) >= (meta.totals[s.p.providerId] ?? 0)));
    if (!got.size || (got.size > 1 && same.length === got.size && !limited)) return false;
    if ([...got.values()].filter((r) => more(r, 1, keep(r.comments), false)).length > OFTEN.length * 0.75 && !limited) return false;
    const [anchor, base] = [...got].sort(([, a], [, b]) => srcs.reduce((n, s) => n + total(a, s) - total(b, s), 0))[0];
    /** Returns the totals of anchor + langs per source, or null when Agoda did not answer. */
    const group = async (langs) => {
        const r = await get([anchor, ...langs], 1, langs.length > 1 ? 8 : MAX_TRIES);
        const sums = r.empty ? null : srcs.map((s) => total(r, s));
        const split = async () => {
            const half = langs.length >> 1; const left = await group(langs.slice(0, half));
            if (!sums || !left || left.some((n, k) => n < sums[k])) await group(langs.slice(half)); // otherwise all of it is in the first half
        };
        if (r.empty) { if (langs.length > 1) await split(); else lost(`language${langs[0]}/1`); return null; }
        if (srcs.every((s) => total(r, s) <= total(base, s))) return sums; // nothing there
        if (langs.length === 1 && pages(r) > 1) {
            const one = await get(langs, 1);
            if (one.empty) lost(`language${langs[0]}/1`); else await readList(langs, one);
        } else if (pages(r) > (limited ? 1 : pages(base) + 1) || await readList([anchor, ...langs], r) === 'limited') await split();
        return sums;
    };
    const quiet = often.filter((l) => !got.has(l)); const groups = [];
    for (const [langs, size] of [[quiet, 9], [SELDOM.filter((n) => n < 50), 8], [SELDOM.filter((n) => n >= 50), 40]]) for (let i = 0; i < langs.length; i += size) groups.push(langs.slice(i, i + size));
    await pool([...[...got].map(([l, r]) => () => readList([l], r)), ...groups.map((g) => () => group(g))], (job) => job());
    return true;
}

async function* newestFirst({ hotelId, providers, opts, ctx, meta, stats, max, includeReviewerNames }) {
    const cutoff = cutoffOf(opts);
    const st = new Map(providers.map((p) => [p.providerId, { p, seen: new Set(), rows: [], got: 0, tail: Infinity, end: Infinity, first: null, rule: stopRule(opts) }]));
    const all = [...st.values()];
    const missing = []; let dead = 0; let ended = false; let emitted = 0;
    const quota = Math.ceil(max / providers.length);
    // No total from Agoda: the list goes on until a page is not full.
    const pagesOf = (s) => { const t = meta.totals[s.p.providerId]; return t === undefined ? s.end : Math.ceil(t / PAGE_SIZE); };
    const isOld = (row) => cutoff != null && Date.parse(row.reviewDate || '') < cutoff;
    /** Reads a page for the given sources. Returns Map source -> all its rows on the page, or null when nothing came. */
    const early = new Map(); const settled = new Map(); let pos = 0; let read_ = 0; // pages asked ahead; those answered; the page we are at; how many were read
    const ask = (page) => {
        if (!early.has(page)) {
            const p = fetchMixedPage(ctx, hotelId, page, stats, ALL, { gone: () => page < pos, want: providers.map((p) => p.providerId), known: meta.totals });
            early.set(page, p);
            p.then((r) => { if (early.has(page)) settled.set(page, r); }, () => {});
        }
        return early.get(page);
    };
    const forget = (page) => { early.delete(page); settled.delete(page); };
    const edge = (r, s, at) => { const c = r.comments.filter((x) => Number(x.providerId) === s.p.providerId).at(at); return c && { lang: c.translateSource, date: Date.parse(c.reviewDate || '') }; };
    /** True when all reviews between the end of page a and the start of page b are surely old. */
    const jump = (from, r, to, r2) => cutoff != null && !r2.empty && all.every((s) => {
        if (s.tail === Infinity || from > pagesOf(s)) return true; // this source is finished
        if (from < s.tail || to > pagesOf(s)) return false;
        const a = edge(r, s, -1); const b = edge(r2, s, 0);
        return !!a?.lang && a.lang === b?.lang && !TWO_BLOCKS.has(a.lang) && a.date < cutoff && b.date <= a.date;
    });
    /** The next page to read after `page`: the furthest answered one that can be jumped to, otherwise the one behind it. */
    const nextAfter = async (page, r) => {
        const there = (p) => all.some((s) => meta.totals[s.p.providerId] !== undefined && s.tail <= p && p <= pagesOf(s)); // by Agoda's own total
        const more = (steps) => { for (const d of steps) if (read_ + d <= MAX_TAIL_PAGES && [...early.keys()].filter((p) => !settled.has(p)).length < TAIL_AHEAD && there(page + d)) ask(page + d); };
        // A page of one language only, all old at its end, is probably the middle of a long block: look further ahead first.
        const middle = r && !r.empty && all.every((s) => s.tail > page || page > pagesOf(s) || (edge(r, s, 0)?.lang === edge(r, s, -1)?.lang && edge(r, s, -1)?.date < cutoff && !TWO_BLOCKS.has(edge(r, s, 0)?.lang)));
        more(middle ? FAR : NEAR);
        for (;;) {
            let best = page + 1; let wall = !middle;
            if (r && !r.empty) for (const [p, r2] of settled) if (p > page + 1) { if (jump(page, r, p, r2)) best = Math.max(best, p); else wall = true; }
            if (best > page + 1 || settled.has(page + 1)) return best;
            if (wall) more(NEAR);
            const pending = [...early].filter(([p]) => p > page && !settled.has(p)).map(([, x]) => x);
            if (!pending.length) return best;
            await Promise.race(pending); // a blocked site ends the reading here, as it would on that page
        }
    };
    let lastPage = null; let limited = false; // limited = Agoda gives no later pages any more
    const read = async (page, active) => {
        const r = await ask(page); forget(page); lastPage = r;
        if (r.limited) { limited = true; return null; }
        const data = r.data || {};
        if (data.reviewPageUrl && !meta.url) meta.url = `${BASE}${data.reviewPageUrl}`;
        if (Array.isArray(data.providerList) && data.providerList.length) {
            for (const p of data.providerList) meta.totals[p.id] = Number(p.totalIndex) || 0;
            for (const p of providers) meta.totals[p.providerId] ??= 0; // not in the list = no reviews
            meta.totalReviews = providers.reduce((n, p) => n + meta.totals[p.providerId], 0);
        }
        if (r.empty) {
            if (!active.some((s) => meta.totals[s.p.providerId] === undefined || page <= pagesOf(s))) { ended = true; return null; }
            missing.push(page); dead++;
            ctx.partial = true; ctx.partialReason = page === 1 ? 'agoda_no_response' : `agoda_pages_missing:${missing.join(',')}`;
            ctx.log?.warning?.(`agoda ${hotelId}: page ${page} empty after ${MAX_TRIES} tries; skipping`);
            if (page === 1 || dead >= 2) ended = true;
            return null;
        }
        dead = 0;
        const per = new Map();
        for (const s of active) {
            const rows = r.comments.filter((c) => Number(c.providerId) === s.p.providerId).map((c) => mapComment(c, { hotelId, hotelUrl: meta.url, hotelName: meta.hotelName, includeReviewerNames }));
            if (rows.length < PAGE_SIZE) s.end = page;
            for (const row of rows) {
                if (s.seen.has(row.reviewId)) continue;
                s.seen.add(row.reviewId);
                if (cutoff == null || s.rule.take(row.reviewId, row.reviewDate)) s.rows.push(row);
            }
            per.set(s, rows);
        }
        return per;
    };
    // What can go out now: every source its share; what is above it waits for the end.
    function* ready() {
        if (cutoff == null) return;
        for (const s of all) while (s.rows.length && s.got < quota && emitted < max) { s.got++; emitted++; yield s.rows.shift(); }
    }
    const waiting = () => all.reduce((n, s) => n + s.rows.length, 0);
    const full = () => emitted + waiting() >= max;

    // 1. the front, until a page holds only old reviews
    let active = all;
    for (let page = 1; !ended && active.length; page++) {
        const per = await read(page, active);
        if (limited) { for (const s of active) s.tail = page; break; }
        if (page === 1 && per) for (const [s, rows] of per) s.first = rows.map((x) => x.reviewId);
        yield* ready();
        if (cutoff != null && full()) { yield* rest(); return; }
        for (const [s, rows] of per || []) if (!rows.length || rows.every(isOld) || (cutoff == null && s.rows.length >= max)) s.tail = page + 1;
        active = active.filter((s) => s.tail === Infinity && page < pagesOf(s));
    }
    // 2. the other languages
    const open = () => all.filter((s) => s.tail <= pagesOf(s));
    const keep = (comments) => new Map(open().map((s) => {
        const rows = comments.filter((c) => Number(c.providerId) === s.p.providerId).map((c) => mapComment(c, { hotelId, hotelUrl: meta.url, hotelName: meta.hotelName, includeReviewerNames }));
        for (const row of rows) {
            if (s.seen.has(row.reviewId)) continue;
            s.seen.add(row.reviewId);
            if (s.rule.take(row.reviewId, row.reviewDate)) s.rows.push(row);
        }
        return [s, { old: rows.slice(-5).every(isOld) }]; // newest first without exception in 33 lists of one language
    }));
    const lost = (what) => { missing.push(what); ctx.partial = true; ctx.partialReason = `agoda_pages_missing:${missing.join(',')}`; };
    if (!ended && !limited && open().length) {
        const en = await fetchMixedPage(ctx, hotelId, 1, stats, ENGLISH, { want: open().map((s) => s.p.providerId), known: meta.totals });
        for (const s of en.empty ? [] : open()) {
            const same = new Set(en.comments.filter((c) => Number(c.providerId) === s.p.providerId).map((c) => `${s.p.source}:${c.hotelReviewId}`));
            // Only if the whole list really starts with the English part; if not, every page is read.
            if (!s.first?.length || s.first.filter((x) => same.has(x)).length < Math.min(s.first.length, same.size) * 0.9) continue;
            const english = Number((en.data?.providerList || []).find((x) => Number(x.id) === s.p.providerId)?.totalIndex) || 0;
            s.tail = Math.max(s.tail, Math.floor(Math.max(0, english - 5) / PAGE_SIZE) + 1);
        }
        const behind = Math.max(0, ...open().map((s) => pagesOf(s) - s.tail + 1));
        if (cutoff != null && behind >= LANGUAGES_FROM && Number.isFinite(behind) && await byLanguage({ ctx, meta, hotelId, stats, srcs: open(), keep, full, lost })) ended = true;
        try {
            for (let page = Math.min(...open().map((s) => s.tail)); !ended;) {
                pos = page;
                for (const p of [...early.keys()]) if (p < page) forget(p);
                const left = open().filter((s) => page <= pagesOf(s));
                if (!left.length) break;
                const now = left.filter((s) => page >= s.tail);
                if (!now.length) { page++; continue; }
                if (++read_ > MAX_TAIL_PAGES) { ctx.partial = true; ctx.partialReason ||= `agoda_other_languages_read_to_page_${page - 1}`; break; }
                await read(page, now);
                yield* ready();
                if (limited) break;
                if (cutoff != null && full()) break;
                if (!ended) page = await nextAfter(page, lastPage);
            }
        } finally { pos = Infinity; } // nothing asked ahead goes on after this point
    }
    // Page 1 of every language is still right and holds the reviews of the last weeks; a list that needs more is named in partialReason.
    if (limited && !full() && !(cutoff != null && await byLanguage({ ctx, meta, hotelId, stats, srcs: open(), keep, full, lost, english: true }))) lost('later_pages');
    yield* rest();

    // 3. first run: newest first over all languages, the limit split evenly; then what one source leaves goes to the other
    function* rest() {
        if (cutoff == null) {
            const date = (r) => Date.parse(r.reviewDate || '') || 0;
            for (const s of all) s.rows = s.rows.sort((a, b) => date(b) - date(a)).filter((r) => s.rule.take(r.reviewId, r.reviewDate));
        }
        for (const s of all) for (const row of s.rows.splice(0, Math.max(0, quota - s.got))) { if (emitted >= max) return; emitted++; yield row; }
        for (const s of all) for (const row of s.rows) { if (emitted >= max) return; emitted++; yield row; }
    }
}
