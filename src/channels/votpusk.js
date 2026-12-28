// votpusk.ru hotel reviews (plain HTTP). Hotel page /hotels/<country>/<city>/<slug> embeds the first 5 reviews and a
// "load more" button (data-id = votpusk hotel id, data-pages). Next pages: GET /hotels-ajax/get-hotel-reviews?hotelId=<id>&page=N
// -> {"html": "..."} (5 rows, newest first). Score /10, sub-scores /10. Content comes from the ETG (Ostrovok) pool.
import { makeReview } from '../schema.js';
import { BlockedError } from '../http.js';
import { pageLoop } from './_paging.js';
import { parseRuDate } from '../dates.js';

export const id = 'votpusk';
const BASE = 'https://www.votpusk.ru';

export function parseTarget(input) {
    const s = String(input ?? '').trim();
    let m = /^votpusk:((?:[a-z0-9-]+\/){2}[a-z0-9_-]+)$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1].toLowerCase(), extra: {} };
    let u; try { u = new URL(s); } catch { return null; }
    if (!/(^|\.)votpusk\.ru$/i.test(u.hostname)) return null;
    m = /^\/hotels\/([a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9_-]+)\/?$/i.exec(u.pathname);
    return m ? { channel: id, hotelId: m[1].toLowerCase(), extra: { url: `${BASE}/hotels/${m[1]}` } } : null;
}

const ent = (s) => String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&quot;|&#34;/g, '"')
    .replace(/&#039;|&#39;/g, "'").replace(/&laquo;/g, '«').replace(/&raquo;/g, '»').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
const SUB = { 'чистота': 'cleanliness', 'расположение': 'location', 'цена-качество': 'value', 'номер': 'room', 'обслуживание': 'service',
    'питание': 'food', 'качество wi-fi': 'wifi', 'средства гигиены': 'toiletries' };
const NONE = /^(ничего|нет|-|—|\.|нету)$/i;

export function parseRows(html) {
    const out = [];
    const parts = String(html || '').split(/<div class="reviews-table__row">/).slice(1);
    for (const b of parts) {
        const rid = /data-id="(?:review|score)(\d+)"/.exec(b)?.[1];
        if (!rid) continue;
        const pick = (cls) => { const m = new RegExp(`class="reviews-table__${cls}"[^>]*>([\\s\\S]*?)</(?:dd|div)>`).exec(b); return m ? ent(m[1]) || null : null; };
        const subs = {};
        for (const m of b.matchAll(/review-user__label">([^<]+)<\/span>\s*<span class="review-user__value[^"]*">([\d.]*)<\/span>/g)) {
            const k = SUB[m[1].trim().toLowerCase()] || m[1].trim(); if (m[2]) subs[k] = Number(m[2]);
        }
        const plus = pick('plus'); const minus = pick('minus');
        const nights = /(\d+)\s*ноч/.exec(pick('days') || '')?.[1];
        out.push({
            id: rid, name: pick('name'), date: parseRuDate(pick('date') || ''),
            guests: pick('guests'), room: pick('type'), nights: nights ? Number(nights) : null,
            score: Number(/score__value">([\d.]+)</.exec(b)?.[1]) || null,
            subRatings: Object.keys(subs).length ? subs : null,
            positives: plus && !NONE.test(plus) ? plus : null, negatives: minus && !NONE.test(minus) ? minus : null,
        });
    }
    return out;
}

export function parseHotelPage(html) {
    const h = String(html || '');
    const btn = /id="load-reviews"[^>]*/.exec(h)?.[0] || '';
    const title = /<title>([^<(]+?)\s*\(/.exec(h)?.[1];
    const rv = /"ratingValue":"?([\d.]+)/.exec(h)?.[1]; const rc = /"reviewCount":"?(\d+)/.exec(h)?.[1];
    const shown = /Читать отзывы \((\d+)\)/.exec(h)?.[1];
    const firstBlock = /id="reviews-table"[\s\S]*?(?=id="load-reviews"|<\/main>|$)/.exec(h)?.[0] || '';
    return {
        vid: /data-id="(\d+)"/.exec(btn)?.[1] || null, pages: Number(/data-pages="(\d+)"/.exec(btn)?.[1]) || 1,
        hotelName: title ? ent(title) : null, avgRating10: rv ? Number(rv) : null,
        total: shown ? Number(shown) : rc ? Number(rc) : null, items: parseRows(firstBlock),
    };
}

export function mapReview(r, t, opts = {}) {
    return makeReview({
        source: 'votpusk', hotelId: t.hotelId, hotelName: t.hotelName, hotelUrl: t.hotelUrl,
        reviewId: r.id, rating: r.score, ratingScale: 10,
        text: [r.positives, r.negatives].filter(Boolean).join('\n') || null, positives: r.positives, negatives: r.negatives,
        reviewDate: r.date, nights: r.nights, roomType: r.room, tags: r.guests ? [r.guests] : null,
        reviewerName: r.name, subRatings: r.subRatings,
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

// What came instead of the hotel page, for the error row: its title, heading and size.
const describePage = (html) => `${String(html || '').length} characters, ${[...String(html || '').matchAll(/<title>([^<]{0,120})|<h1[^>]*>([^<]{0,120})/gi)].slice(0, 3).map((m) => `"${ent(m[1] || m[2] || m[0])}"`).join(', ') || 'no title'}`;

const isCheckPage = (html) => String(html || '').length < 5000 && /<title>\s*votpusk\.ru\s*</i.test(String(html || ''));

const HDR = { accept: 'text/html,application/xhtml+xml', 'accept-language': 'ru-RU,ru;q=0.9,en;q=0.8' };

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const hotelUrl = `${BASE}/hotels/${target.hotelId}`;
    const t = { ...target, hotelUrl };
    ctx.hotelMeta = { hotelName: t.hotelName || null, totalReviews: null, avgRating10: null, url: hotelUrl };
    let page0 = null;
    yield* pageLoop({
        name: 'votpusk', opts, ctx, maxPages: 2000,
        fetchPage: async (p) => {
            if (p === 0) {
                // Now and then the site sends a tiny check page instead (28 Dec 2026: 2 of 8 runs). It is not solved: we ask again later, twice.
                let text;
                for (const pause of [0, ...(opts.votpuskPauses || [6000, 15000]), null]) {
                    if (pause === null) throw new BlockedError(`votpusk: check page instead of the hotel (${describePage(text)})`, 200);
                    if (pause) await new Promise((ok) => { setTimeout(ok, pause); });
                    ({ text } = await ctx.http.request(hotelUrl, { headers: HDR }));
                    if (!isCheckPage(text)) break;
                }
                page0 = parseHotelPage(text);
                if (!page0.vid && !page0.items.length) {
                    if (!page0.hotelName) throw new Error(`votpusk: hotel page not recognised (${describePage(text)})`);
                    return { items: [], done: true };
                }
                t.hotelName = t.hotelName || page0.hotelName;
                Object.assign(ctx.hotelMeta, { hotelName: t.hotelName, totalReviews: page0.total, avgRating10: page0.avgRating10 });
                return { items: page0.items, done: !page0.vid || page0.pages <= 1 };
            }
            if (p >= page0.pages) return { items: [], done: true };
            const res = await ctx.http.request(`${BASE}/hotels-ajax/get-hotel-reviews?hotelId=${page0.vid}&page=${p + 1}`,
                { headers: { accept: 'application/json, text/javascript, */*; q=0.01', 'x-requested-with': 'XMLHttpRequest', referer: hotelUrl, 'accept-language': 'ru-RU,ru;q=0.9' } });
            const html = res.data?.html ?? (() => { try { return JSON.parse(res.text).html; } catch { return ''; } })();
            return { items: parseRows(html), done: p + 1 >= page0.pages };
        },
        toRow: (r) => mapReview(r, t, opts),
    });
}
