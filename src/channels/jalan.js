// Jalan (じゃらんnet, Japan; plain HTTP, public server-rendered review pages, Shift_JIS). Rows: source 'jalan'. Rating scale 1–5.
// Two lists, both newest first, 30 per page: /yad<id>/kuchikomi/ (last 12 months) then /yad<id>/kuchikomi/archive/ (older).
import { makeReview } from '../schema.js';
import { pageLoop } from './_paging.js';

export const id = 'jalan';
const ROOT = 'https://www.jalan.net';

export function parseTarget(input) {
    const s = String(input ?? '').trim();
    let m = /^jalan:(\d+)$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1], extra: {} };
    let u; try { u = new URL(s); } catch { return null; }
    if (!/(^|\.)jalan\.net$/i.test(u.hostname)) return null;
    m = /\/yad(\d+)(?:\/|$)/i.exec(u.pathname);
    const q = u.searchParams.get('yadNo') || u.searchParams.get('hotelId');
    const hid = m ? m[1] : (q && /^\d+$/.test(q) ? q : null);
    if (hid) return { channel: id, hotelId: hid, extra: {} };
    // English hotel pages (/en/japan_hotels_ryokan/.../<slug>/) carry the id inside the page: resolved on first fetch.
    if (/\/(en|cn|tn|kr|th|id|my)\/japan_hotels_ryokan\/.+\/[^/]+\/?$/i.test(u.pathname)) return { channel: id, hotelId: null, extra: { pageUrl: `${u.origin}${u.pathname}` } };
    return null;
}

export const pageUrl = (hotelId, archive, page) => `${ROOT}/yad${hotelId}/kuchikomi/${archive ? 'archive/' : ''}${page > 1 ? `${page}.HTML?idx=${(page - 1) * 30}` : ''}`;

const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#x27;': "'", '&nbsp;': ' ' };
const clean = (s) => (s == null ? null : s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&[#a-z0-9]+;/gi, (e) => ENT[e] ?? e).replace(/[ \t]+/g, ' ').replace(/\n\s+/g, '\n').trim() || null);
const pick = (html, re) => { const m = re.exec(html); return m ? m[1] : null; };
const slashDate = (s) => { const m = /(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(s || ''); return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}T00:00:00+09:00` : null; };
const stayDate = (s) => { const m = /(\d{4})年(\d{1,2})月/.exec(s || ''); return m ? `${m[1]}-${m[2].padStart(2, '0')}-01T00:00:00+09:00` : null; };
const TRAVELER = { 夫婦旅行: 'couple', カップル: 'couple', 家族旅行: 'family', 一人旅: 'solo', 友達同士: 'group', 友人: 'group', '友達・同僚': 'group', 仕事: 'business', ビジネス: 'business', '仕事・ビジネス': 'business', 出張: 'business' };
const SUB = { 部屋: 'room', 風呂: 'bath', '料理(朝食)': 'breakfast', '料理(夕食)': 'dinner', 料理: 'food', '接客・サービス': 'service', 清潔感: 'cleanliness' };

export function parsePage(html) {
    const title = clean(pick(html, /<title[^>]*>([\s\S]*?)<\/title>/i));
    const hotelName = title ? (title.split(/の(?:投稿から1年以上経過した)?クチコミ/)[0].trim() || null) : null;
    const total = Number(pick(html, /jlnpc-kuchikomi__sortNav__count">\s*<p>([\d,]+)/)?.replace(/,/g, '')) || null;
    const avg = Number(pick(html, /<span class="jlnpc-kuchikomi__point">([\d.]+)</)) || null;
    const items = [];
    for (const card of html.split(/<div class="jlnpc-kuchikomiCassette\s*">/).slice(1)) {
        const rid = pick(card, /openKuchikomiDetailed\('[^']*','(\d+)'/);
        if (!rid) continue;
        const labels = [...card.matchAll(/<span class="c-label">([\s\S]*?)<\/span>/g)].map((m) => clean(m[1])).filter(Boolean);
        const sub = {};
        const rl = pick(card, /jlnpc-kuchikomiCassette__rateList">([\s\S]*?)<\/dl>/) || '';
        for (const m of rl.matchAll(/<dt>([^<]+)<\/dt>\s*<dd>(\d(?:\.\d)?)<\/dd>/g)) { const k = SUB[m[1].trim()]; if (k) sub[k] = Number(m[2]) * 2; }
        const trav = labels.find((l) => TRAVELER[l] || /旅|出張|ビジネス/.test(l) && !/\//.test(l));
        const plan = pick(card, /planInfoList--plan">[\s\S]*?<dd>([\s\S]*?)<\/dd>/);
        items.push({
            id: rid,
            rating: Number(pick(card, /jlnpc-kuchikomiCassette__totalRate">([\d.]+)</)) || null,
            title: clean(pick(card, /jlnpc-kuchikomiCassette__lead">[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/)),
            text: clean(pick(card, /jlnpc-kuchikomiCassette__postBody">([\s\S]*?)<\/p>/)),
            date: slashDate(pick(card, /投稿日：([\d/]+)/)),
            stay: stayDate(pick(card, /<dt>時期<\/dt>\s*<dd>([^<]+)</)),
            nickname: clean(pick(card, /jlnpc-kuchikomiCassette__userName">\s*<a[^>]*>([\s\S]*?)<\/a>/)) || clean(pick(card, /jlnpc-kuchikomiCassette__userName">([\s\S]*?)<\/span>/)),
            traveler: trav ? (TRAVELER[trav] || trav) : null,
            reply: clean(pick(card, /jlnpc-kuchikomiCassette__replyMessage">([\s\S]*?)<\/p>/)),
            replyDate: slashDate(pick(card, /返信日：([\d/]+)/)),
            room: clean(pick(card, /c-label--room">([\s\S]*?)<\/span>/)) || clean(plan),
            sub: Object.keys(sub).length ? sub : null,
        });
    }
    const hasNext = /<a [^>]*class="next"/.test(html.split('class="pagerLink"')[1] || '');
    return { hotelName, total, avg, items, hasNext };
}

export function mapReview(r, t, opts = {}) {
    return makeReview({
        source: 'jalan', hotelId: t.hotelId, hotelName: t.hotelName, hotelUrl: t.hotelUrl,
        reviewId: r.id, reviewUrl: `${ROOT}/yad${t.hotelId}/kuchikomi/`, rating: r.rating, ratingScale: 5, title: r.title, text: r.text, language: 'ja',
        reviewDate: r.date, stayDate: r.stay, travelerType: r.traveler, roomType: r.room,
        reviewerName: r.nickname, hotelReply: r.reply, hotelReplyDate: r.replyDate, subRatings: r.sub,
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

export async function resolveHotelId(pageUrl, http) {
    const res = await http.request(pageUrl, { headers: { accept: 'text/html' } });
    return pick(res.text, /[?&]hotelId=(\d+)/) || pick(res.text, /yadNo%2B(\d+)/) || pick(res.text, /\/yad(\d+)\//);
}

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    let hid = target.hotelId;
    if (!hid && target.extra?.pageUrl) hid = await resolveHotelId(target.extra.pageUrl, ctx.http);
    if (!hid) throw new Error('jalan: could not find the hotel id on that page');
    const t = { ...target, hotelId: hid, hotelUrl: `${ROOT}/yad${hid}/` };
    ctx.hotelMeta = { hotelName: t.hotelName || null, totalReviews: null, avgRating10: null, url: t.hotelUrl };
    let archive = false; let page = 1;
    yield* pageLoop({
        name: 'jalan', opts, ctx, sortedNewestFirst: true, maxPages: 3000,
        fetchPage: async (p) => {
            // a hotel without (enough) reviews answers 404 on its review list: that is 0 reviews, not an error
            const get = async () => {
                try { return parsePage((await ctx.http.request(pageUrl(hid, archive, page), { headers: { accept: 'text/html', 'accept-language': 'ja,en;q=0.8' } })).text); } catch (e) {
                    if (page === 1 && /HTTP 404/.test(e.message)) return { hotelName: null, total: 0, avg: null, items: [], hasNext: false };
                    throw e;
                }
            };
            let pg = await get();
            // no review in the last 12 months (or none at all): the recent list is empty, read the archive straight away
            if (!pg.items.length && !archive) { archive = true; page = 1; pg = await get(); }
            if (p === 0) {
                if (pg.hotelName) { t.hotelName = pg.hotelName; ctx.hotelMeta.hotelName = pg.hotelName; }
                ctx.hotelMeta.totalReviews = pg.total;
                ctx.hotelMeta.avgRating10 = pg.avg ? Math.round(pg.avg * 200) / 100 : null;
            }
            let done = false;
            if (pg.hasNext) page++;
            else if (!archive) { archive = true; page = 1; } else done = true;
            return { items: pg.items, done };
        },
        toRow: (r) => mapReview(r, t, opts),
    });
}
