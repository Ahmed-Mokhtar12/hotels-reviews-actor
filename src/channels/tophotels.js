// TopHotels.ru reviews (plain HTTP, server-rendered HTML). List pages sorted newest first:
// /hotel/al<id>/reviews/list?sort=-date&per-page=100&page=N. Score /5, sub-scores (accommodation/service/food) /5.
// The list shows a cut text; with opts.tophotelsFullText each review page (/review/<id>) is read for the full text.
import { makeReview } from '../schema.js';
import { pageLoop } from './_paging.js';
import { parseNumericDate, parseRuDate, parseRuMonthYear } from '../dates.js';

export const id = 'tophotels';
const BASE = 'https://tophotels.ru';
const PER_PAGE = 50; // the site gives at most 50 per page (since Dec 2026)

export function parseTarget(input) {
    const s = String(input ?? '').trim();
    let m = /^tophotels:(?:al)?(\d+)$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1], extra: {} };
    let u; try { u = new URL(s); } catch { return null; }
    if (!/(^|\.)tophotels\.(ru|pro|by|com)$/i.test(u.hostname)) return null;
    m = /\/hotel\/al(\d+)/i.exec(u.pathname);
    return m ? { channel: id, hotelId: m[1], extra: { url: s } } : null;
}

const ent = (s) => String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&#34;|&quot;/g, '"')
    .replace(/&#39;|&#039;/g, "'").replace(/&laquo;/g, '«').replace(/&raquo;/g, '»').replace(/&mdash;/g, '—').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
const WHOM = { couple: 'couple', family: 'family', baby: 'family_young_children', friends: 'friends', business: 'business', alone: 'solo', solo: 'solo' };
const KIND = { 'корректный отзыв': 'review', 'претензия': 'claim', 'благодарность': 'thanks', 'оценка сервисов': 'serviceRating', 'мини отзыв': 'miniReview', 'мини оценка': 'miniRating' };
const SUB = { acomm: 'accommodation', serv: 'service', food: 'food' };

export function parseListPage(html) {
    const h = String(html || '');
    const name = /class="topline-hotel__cut">([^<]+)</.exec(h)?.[1] || /<title>([^(<]+?)\s*\(/.exec(h)?.[1] || null;
    const agg = /"@type":"AggregateRating","ratingValue":([\d.]+)[^}]*"reviewCount":(\d+)/.exec(h);
    const total = /Всего рецензий\s*-\s*(\d+(?:(?:&nbsp;|[\s\u00a0\u202f])\d{3})*)/.exec(h)?.[1]?.replace(/&nbsp;|\D/g, '');
    const items = [];
    const parts = h.split('<section class="js-review hreview');
    for (let i = 1; i < parts.length; i++) {
        const b = parts[i];
        const rid = /href="\/review\/(\d+)"/.exec(b)?.[1];
        if (!rid || !/hreview__user|hreview__chars/.test(b)) continue; // cut block (truncated page)
        const rate = /hreview__bb-rate">\s*<b[^>]*>([\d.]+)<\/b>/.exec(b)?.[1];
        const recHint = /hreview__rec[^>]*><\/i>\s*<span class="hint[^"]*">([^<]+)</.exec(b)?.[1]?.trim() || '';
        const subs = {};
        for (const m of b.matchAll(/hreview__bb-(acomm|serv|food)[^"]*">\s*<b[^>]*>(\d+(?:\.\d+)?)<\/b>/g)) subs[SUB[m[1]]] = Number(m[2]) * 2;
        const confirm = /hreview__confirm[^>]*>\s*<span class="hint[^"]*">\s*([^<]+)</.exec(b)?.[1]?.trim() || '';
        const yd = /hreview__year-date">\s*<span[^>]*>(\d{4})<\/span>\s*<div[^>]*>\s*<div>([^<]+)<\/div>\s*<span class="hint[^"]*">\s*([^<]*)</.exec(b);
        const whom = /hreview__bb-whom--([a-z]+)/.exec(b)?.[1];
        const whomText = /hreview__bb-whom[^"]*">\s*<span class="hint[^"]*">([^<]+)</.exec(b)?.[1]?.trim();
        const title = /class="content-min-16perc\s+bth__ttl-h1">([\s\S]*?)<\/a>/.exec(b)?.[1];
        const text = /class="content-min-16perc\s+bth__txt">([\s\S]*?)<\/a>/.exec(b)?.[1];
        // Date + review kind follow the pencil icon: "<span>14.07.2017</span> <span>Претензия</span>" (full) or
        // "<span>30.11.2026</span> <span> / </span> <span>Мини оценка</span>" (rating-only block).
        const after = /fa-pencil-alt"><\/i>([\s\S]{0,400}?)<\/a>/.exec(b)?.[1] || '';
        const spans = [...after.matchAll(/<span[^>]*>([^<]*)<\/span>/g)].map((x) => x[1].trim()).filter((x) => x && x !== '/');
        const typ = spans.length ? [null, spans.find((x) => /\d{2}\.\d{2}\.\d{4}/.test(x)) || '', spans.find((x) => !/\d{2}\.\d{2}\.\d{4}/.test(x)) || ''] : null;
        const useful = /<span>(\d+)<\/span>\s*<span class="hint[^"]*">Отметок "Полезный отзыв"/.exec(b)?.[1];
        let user = null; try { user = JSON.parse(ent(/data-user='([^']+)'/.exec(b)?.[1] || 'null')); } catch { /* none */ }
        const nameTxt = /js-author-info">([^<]+)</.exec(b)?.[1];
        items.push({
            id: rid, rating: rate ? Number(rate) : null,
            recommend: /^не рекомендую/i.test(recHint) ? false : /^рекомендую/i.test(recHint) ? true : null,
            subRatings: Object.keys(subs).length ? subs : null,
            stayVerified: /^не подтвержден/i.test(confirm) ? false : /подтвержден/i.test(confirm) ? true : null,
            tripMonth: yd ? parseRuMonthYear(yd[2].trim(), yd[1]) : null,
            stayDate: yd ? parseNumericDate(yd[3].split('-')[0]) : null,
            travelerType: WHOM[whom] || whomText || null,
            title: title ? ent(title) : null, text: text ? ent(text) : null, cut: !!text && /\.\.\.\s*$/.test(ent(text)),
            reviewDate: typ ? parseRuDate(typ[1]) : null, reviewKind: typ && typ[2] ? KIND[typ[2].toLowerCase()] || typ[2] : null,
            helpfulVotes: useful != null ? Number(useful) : null,
            reviewerName: user?.name || (nameTxt ? ent(nameTxt) : null), reviewerCity: user?.cityName || null,
        });
    }
    return { items, hotelName: name ? ent(name) : null, total: total ? Number(total) : agg ? Number(agg[2]) : null, avgRating10: agg && Number(agg[1]) > 0 ? Math.round(Number(agg[1]) * 2 * 100) / 100 : null };
}

// Full review page: text + pros/cons lists.
export function parseReviewPage(html) {
    const h = String(html || '');
    const text = /class="js-review-text"[^>]*>([\s\S]*?)<\/div>\s*<\/section>/.exec(h)?.[1];
    const list = (label) => { const m = new RegExp(`${label}</h2>\\s*<ul[^>]*>([\\s\\S]*?)</ul>`).exec(h); return m ? [...m[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((x) => ent(x[1])).filter(Boolean) : []; };
    return { text: text ? ent(text.replace(/<\/p>\s*<p[^>]*>/g, '\n')) : null, pros: list('Плюсы отеля'), cons: list('Минусы отеля') };
}

export function mapReview(r, t, opts = {}) {
    return makeReview({
        source: 'tophotels', hotelId: t.hotelId, hotelName: t.hotelName, hotelUrl: t.hotelUrl,
        reviewId: r.id, reviewUrl: `${BASE}/review/${r.id}`, rating: r.rating, ratingScale: 5,
        title: r.title, text: r.text, positives: r.positives || null, negatives: r.negatives || null, language: 'ru',
        reviewDate: r.reviewDate, stayDate: r.stayDate, travelerType: r.travelerType,
        reviewerName: r.reviewerName, subRatings: r.subRatings, helpfulVotes: r.helpfulVotes,
        recommend: r.recommend, stayVerified: r.stayVerified, tripMonth: r.tripMonth, reviewKind: r.reviewKind,
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

const HDR = { accept: 'text/html,application/xhtml+xml', 'accept-language': 'ru-RU,ru;q=0.9,en;q=0.8' };

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const hotelUrl = `${BASE}/hotel/al${target.hotelId}`;
    const t = { ...target, hotelUrl };
    ctx.hotelMeta = { hotelName: t.hotelName || null, totalReviews: null, avgRating10: null, url: hotelUrl };
    let pages = 1;
    const rows = pageLoop({
        name: 'tophotels', opts, ctx, sortedNewestFirst: true, maxPages: 200,
        fetchPage: async (p) => {
            if (p >= pages && p > 0) return { items: [] };
            const res = await ctx.http.request(`${hotelUrl}/reviews/list?sort=-date&per-page=${PER_PAGE}&page=${p + 1}`, { headers: HDR });
            const pg = parseListPage(res.text);
            if (p === 0) {
                t.hotelName = t.hotelName || pg.hotelName;
                Object.assign(ctx.hotelMeta, { hotelName: t.hotelName, totalReviews: pg.total, avgRating10: pg.avgRating10 });
                pages = pg.total ? Math.ceil(pg.total / PER_PAGE) : 1;
                if (!pg.items.length && !pg.hotelName) throw new Error('tophotels: hotel page not recognised');
            }
            return { items: pg.items, done: p + 1 >= pages };
        },
        toRow: (r) => mapReview(r, t, opts),
    });
    for await (const row of rows) {
        if (opts.tophotelsFullText && row.text && /\.\.\.\s*$/.test(row.text)) {
            try {
                const full = parseReviewPage((await ctx.http.request(row.reviewUrl, { headers: HDR })).text);
                if (full.text) row.text = full.text;
                if (full.pros.length) row.positives = full.pros.join('\n');
                if (full.cons.length) row.negatives = full.cons.join('\n');
            } catch (e) { if (e?.name === 'BlockedError') throw e; ctx.log?.warning?.(`tophotels: full text ${row.reviewId}: ${e.message}`); }
        }
        yield row;
    }
}
