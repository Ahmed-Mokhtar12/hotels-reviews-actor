// Google reviews of a hotel, read through Google Travel (google.com/travel/hotels). Residential proxy + TLS
// impersonation (owner-approved 15 Dec 2026, "relax light"); nothing is solved. The reviews tab of a hotel page calls
// batchexecute rpc "ocp93e" (HotelService.GetHotelReviews); we call it the same way, Google source only, newest first.
// Rows: source 'google'. Rating scale 1–5. Google shows only relative dates ("3 weeks ago"), so reviewDate is an
// estimate computed from them at run time (to the unit Google shows: minute, hour, day, week, month or year).
import { makeReview } from '../schema.js';
import { pageLoop } from './_paging.js';

export const id = 'google';
export const transport = 'resi';
export const PER_PAGE = 100;
const ORIGIN = 'https://www.google.com';
const CONSENT = 'SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg; CONSENT=YES+';
const SUBRATING = { 1: 'rooms', 4: 'service', 5: 'location' };

// ---- ids: Maps feature id (0x..:0x<cid>) / cid -> Google Travel entity token (protobuf {1:{1:cid}},2:1} base64url)
const varint = (n) => { let v = BigInt(n); const out = []; do { let b = Number(v & 0x7fn); v >>= 7n; if (v) b |= 0x80; out.push(b); } while (v); return out; };
export function entityFromCid(cid) {
    const inner = [0x08, ...varint(BigInt(cid))];
    return Buffer.from([0x0a, inner.length, ...inner, 0x10, 0x01]).toString('base64url');
}
export function cidFromEntity(tok) {
    try {
        const b = Buffer.from(tok, 'base64url');
        if (b[0] !== 0x0a || b[2] !== 0x08) return null;
        let v = 0n; let s = 0n; let i = 3;
        for (;;) { const c = b[i++]; v |= BigInt(c & 0x7f) << s; s += 7n; if (c < 0x80) break; if (i > b.length) return null; }
        return v.toString();
    } catch { return null; }
}

const isGoogleHost = (h) => /(^|\.)google\.[a-z.]+$/i.test(h);
export function parseTarget(input) {
    const s = String(input ?? '').trim();
    let m = /^google:(\d{5,25})$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1], extra: {} };
    m = /^google:(C[A-Za-z0-9_-]{10,})$/.exec(s);
    if (m) return { channel: id, hotelId: cidFromEntity(m[1]) || m[1], extra: {} };
    let u; try { u = new URL(s); } catch { return null; }
    if (/^(maps\.app\.goo\.gl|goo\.gl)$/i.test(u.hostname)) return { channel: id, hotelId: `goo:${u.pathname.replace(/^\/+/, '')}`, extra: { shortUrl: s, url: s } };
    if (!isGoogleHost(u.hostname)) return null;
    m = /\/travel\/hotels\/(?:[^/]+\/)?entity\/(C[A-Za-z0-9_-]{10,})/.exec(u.pathname);
    if (m) return { channel: id, hotelId: cidFromEntity(m[1]) || m[1], extra: { url: s } };
    const dec = decodeURIComponent(s);
    m = /0x[0-9a-f]{6,16}:0x([0-9a-f]{1,16})/i.exec(dec);
    const cid = m ? BigInt(`0x${m[1]}`).toString() : (u.searchParams.get('cid') || u.searchParams.get('ludocid'));
    if (!cid || !/^\d+$/.test(cid)) return null;
    const nm = /\/maps\/place\/([^/@]+)/.exec(u.pathname);
    return { channel: id, hotelId: cid, extra: { url: s, hotelName: nm ? decodeURIComponent(nm[1].replace(/\+/g, ' ')) : null } };
}

// "21 minutes ago", "Edited 5 hours ago", "a day ago", "3 weeks ago", "2 months ago", "a year ago" -> ISO (estimate)
const UNIT = { second: 1e3, minute: 60e3, hour: 3600e3, day: 86400e3, week: 7 * 86400e3, month: 30.44 * 86400e3, year: 365.25 * 86400e3 };
export function relDate(s, now = Date.now()) {
    const m = /(\d+|an?|one)\s+(second|minute|hour|day|week|month|year)s?\s+ago/i.exec(String(s || ''));
    if (!m) return null;
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : 1;
    return new Date(now - n * UNIT[m[2].toLowerCase()]).toISOString();
}
const exactDay = (s) => /\b(?:second|minute|hour|day)s?\s+ago/i.test(String(s || ''));

export function buildFreq(entity, token, size = PER_PAGE) {
    // GetHotelReviews request: 4 page size, 5 sort (2 = most recent), 6 sources ([-1] = Google), 9 entity, 10 page token
    const args = [null, null, null, size, 2, [-1], null, null, entity];
    if (token) args.push(token);
    return `f.req=${encodeURIComponent(JSON.stringify([[['ocp93e', JSON.stringify(args), null, 'generic']]]))}&`;
}

export function parseBatch(text) {
    const lines = String(text || '').split('\n');
    for (const l of lines) {
        if (!l.startsWith('[["wrb.fr"')) continue;
        const env = JSON.parse(l)[0];
        if (env[1] !== 'ocp93e') continue;
        if (!env[2]) throw new Error(`google: rpc error ${JSON.stringify(env[5] ?? null)}`);
        const root = JSON.parse(env[2])?.[0] || [];
        return { items: root[0] || [], next: root[5] || null };
    }
    throw new Error('google: unexpected batchexecute response');
}

const clean = (h) => (h == null ? null : String(h).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim() || null);

export function mapReview(r, t, opts = {}, now = Date.now()) {
    const src = r?.[0] || []; const b = r?.[1];
    if (!b || src[4] !== -1) return null; // Google reviews only (others come from their own channel)
    const body = b[3]?.[0]?.[0];
    // Google shows "(Translated by Google) <en> (Original) <text>": keep the original as text, English as textTranslated.
    const full = clean(body?.[1]);
    let text = full; let textTranslated = null;
    const om = full ? /^\(Translated by Google\)\s*([\s\S]*?)\s*\(Original\)\s*([\s\S]*)$/.exec(full) : null;
    if (om) { textTranslated = om[1].trim() || null; text = om[2].trim() || null; }
    const tags = (b.find((x) => Array.isArray(x) && typeof x[0] === 'string' && /highlights/i.test(x[0]) && Array.isArray(x[1])) || [])[1] || null;
    const subs = {};
    for (const s of b[7] || []) if (SUBRATING[s?.[0]] && s[1]?.[1]) subs[SUBRATING[s[0]]] = Math.round((s[1][0] / s[1][1]) * 100) / 10;
    const reply = b[5];
    const contrib = b[0]?.[1] || null;
    return makeReview({
        source: 'google', hotelId: t.hotelId, hotelName: t.hotelName, hotelUrl: t.hotelUrl,
        reviewId: b[8], reviewUrl: contrib,
        rating: b[2]?.[0], ratingScale: b[2]?.[1] || 5,
        text, textTranslated, tags,
        reviewDate: relDate(b[1], now), datePrecision: exactDay(b[1]) ? 'day' : 'estimated',
        reviewerName: b[0]?.[0] || null,
        hotelReply: reply ? clean((reply[0] || []).join('\n')) : null,
        hotelReplyDate: reply ? relDate(reply[1], now) : null,
        subRatings: Object.keys(subs).length ? subs : null,
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

export function parseHotelPage(html) {
    const out = {};
    const nm = /<title>([^<]+?)\s+-\s+Google hotels<\/title>/i.exec(html || '');
    if (nm) out.hotelName = nm[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'");
    const r = /aria-label="([\d.]+) out of 5 stars from ([\d,]+) reviews\.\s*[A-Za-z][A-Za-z .]*"/.exec(html || '');
    if (r) { out.avgRating10 = Math.round(Number(r[1]) * 20) / 10; out.totalReviews = Number(r[2].replace(/,/g, '')); }
    return out;
}

const pageHeaders = { 'accept-language': 'en-US,en;q=0.9', cookie: CONSENT };

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const http = ctx.resi.client({ country: 'US' });
    const t = { ...target };
    if (String(t.hotelId).startsWith('goo:')) {
        const r = await http.request(t.extra.shortUrl, { headers: pageHeaders });
        const fid = /0x[0-9a-f]{6,16}(?::|%3A)0x([0-9a-f]{1,16})/i.exec(r.text || '');
        const p = fid ? parseTarget(`google:${BigInt(`0x${fid[1]}`)}`) : null;
        if (!p?.hotelId) throw new Error('google: could not read the place from this short link; use the full Google Maps URL');
        t.hotelId = p.hotelId;
    }
    const entity = /^\d+$/.test(t.hotelId) ? entityFromCid(t.hotelId) : t.hotelId;
    t.hotelUrl = `${ORIGIN}/travel/hotels/entity/${entity}/reviews`;
    ctx.hotelMeta = { hotelName: t.hotelName || null, totalReviews: null, avgRating10: null, url: t.hotelUrl };
    // Hotel page: name, Google's total review count and average (first "N out of 5 stars from M reviews. <word>" label).
    try {
        const pg = await http.request(`${t.hotelUrl}?hl=en&gl=us`, { headers: { ...pageHeaders, accept: 'text/html' } });
        Object.assign(ctx.hotelMeta, parseHotelPage(pg.text));
        if (!t.hotelName && ctx.hotelMeta.hotelName) t.hotelName = ctx.hotelMeta.hotelName;
        ctx.hotelMeta.hotelName = t.hotelName || ctx.hotelMeta.hotelName;
    } catch (e) { if (e?.name === 'BudgetError') throw e; ctx.log?.warning?.(`google: hotel page not read (${e.message})`); }
    const url = `${ORIGIN}/_/TravelFrontendUi/data/batchexecute?rpcids=ocp93e&source-path=${encodeURIComponent(`/travel/hotels/entity/${entity}/reviews`)}&hl=en&gl=us&rt=c&soc-app=162&soc-platform=1&soc-device=1`;
    const headers = { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8', accept: '*/*', 'accept-language': 'en-US,en;q=0.9',
        origin: ORIGIN, referer: t.hotelUrl, 'x-same-domain': '1', cookie: CONSENT };
    let token = null;
    const now = Date.now();
    yield* pageLoop({
        name: 'google', opts, ctx, maxPages: 1000,
        fetchPage: async (p) => {
            if (p > 0 && !token) return { items: [], done: true };
            const res = await http.request(url, { method: 'POST', headers, body: buildFreq(entity, token) });
            const pg = parseBatch(res.text);
            token = pg.next;
            return { items: pg.items, done: !pg.next };
        },
        toRow: (r) => mapReview(r, t, opts, now),
    });
}
