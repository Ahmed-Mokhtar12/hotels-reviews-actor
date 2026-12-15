// Rakuten Travel (plain HTTP, public review pages, server-rendered HTML). Rows: source 'rakuten'. Rating scale 1–5.
// Page 1 is "newest first" with a few highlighted reviews mixed in; later pages are strictly newest first.
import { makeReview } from '../schema.js';
import { pageLoop } from './_paging.js';

export const id = 'rakuten';
const BASE = 'https://review.travel.rakuten.co.jp/hotel/voice';

export function parseTarget(input) {
    const s = String(input ?? '').trim();
    let m = /^rakuten:(\d+)$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1], extra: {} };
    let u; try { u = new URL(s); } catch { return null; }
    if (!/(^|\.)travel\.rakuten\.(co\.jp|com)$/i.test(u.hostname)) return null;
    m = /\/hotel\/voice\/(\d+)/i.exec(u.pathname) || /\/HOTEL\/(\d+)/i.exec(u.pathname) || /\/hotelinfo\/[a-z]+\/(\d+)/i.exec(u.pathname)
        || /\/(?:hotel|HOTEL)\/(\d+)/.exec(u.pathname);
    const q = u.searchParams.get('f_no') || u.searchParams.get('f_hotel_no');
    const hid = m ? m[1] : (q && /^\d+$/.test(q) ? q : null);
    return hid ? { channel: id, hotelId: hid, extra: { url: `${BASE}/${hid}/` } } : null;
}

export const pageUrl = (hotelId, page) => `${BASE}/${hotelId}${page > 1 ? `?page=${page}` : '/'}`;

const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#x27;': "'", '&nbsp;': ' ' };
const clean = (s) => (s == null ? null : s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&[#a-z0-9]+;/gi, (e) => ENT[e] ?? e).replace(/[ \t]+/g, ' ').trim() || null);
const pick = (html, re) => { const m = re.exec(html); return m ? m[1] : null; };
const jaDate = (s) => { const m = /(\d{4})年(\d{1,2})月(?:(\d{1,2})日)?/.exec(s || ''); return m ? `${m[1]}-${m[2].padStart(2, '0')}-${(m[3] || '1').padStart(2, '0')}T00:00:00+09:00` : null; };
const COMPANION = { Family: 'family', Couple: 'couple', Friend: 'group', Alone: 'solo', Solo: 'solo', Colleague: 'business', Business: 'business' };
const SUB = { Room: 'room', Service: 'service', Location: 'location', Breakfast: 'breakfast', Dinner: 'dinner', Bath: 'bath', Facility: 'facilities', Cleanliness: 'cleanliness', Meal: 'food' };

export function parsePage(html) {
    const title = clean(pick(html, /<title[^>]*>([\s\S]*?)<\/title>/i)) || clean(pick(html, /property="og:title" content="([^"]+)"/));
    const hotelName = title ? (title.split(/\s*(?:に実際に泊まった|の(?:クチコミ|口コミ)|【)/)[0].trim() || null) : null;
    const total = Number(pick(html, /providerReview_reviewCount[^>]*><span>([\d,]+)<\/span>/)?.replace(/,/g, '')) || null;
    const parts = html.split('<div data-id="').slice(1);
    const items = [];
    for (const p of parts) {
        const rid = pick(p, /^(\d+)"/);
        if (!rid || !p.includes('reviewCardWrapper_reviewCardWrapper')) continue;
        const card = p;
        const sub = {};
        for (const m of card.matchAll(/data-object-id="Review\.Common\.([A-Za-z]+)"[^>]*>[^<]*<\/span>:<\/div><div>(\d(?:\.\d)?)<\/div>/g)) {
            if (SUB[m[1]]) sub[SUB[m[1]]] = Number(m[2]) * 2;
        }
        const comp = pick(card, /data-object-id="Review\.Common\.Companion\.([A-Za-z]+)"/);
        const purpose = pick(card, /data-object-id="PostReview\.Form\.TripPurpose\.([A-Za-z]+)"/);
        items.push({
            id: rid,
            rating: Number(pick(card, /data-testid="displayed-rating">([\d.]+)</)) || null,
            title: clean(pick(card, /data-testid="reviewTitleDescription-title">([\s\S]*?)<\/span>/)),
            text: clean(pick(card, /data-testid="reviewTitleDescription-description">([\s\S]*?)<\/p>/)),
            date: jaDate(pick(card, /data-testid="reviewTitleDescription-postDate"><span>([^<]+)</)),
            stay: jaDate(pick(card, /data-testid="Review\.Common\.StayMonth"><span>([^<]+)</)),
            nickname: clean(pick(card, /data-testid="userProfile-user-nickname">([\s\S]*?)<\/div>/)),
            traveler: COMPANION[comp] || (purpose === 'Business' ? 'business' : comp ? comp.toLowerCase() : null),
            reply: clean(pick(card, /providerReplySection_replyText[^"]*">([\s\S]*?)<\/div>/)),
            replyDate: pick(card, /providerReplySection_datePosted[^"]*">(\d{4}-\d{2}-\d{2})</),
            room: clean(pick(card, /data-testid="Review\.Common\.RoomType"[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/)),
            sub: Object.keys(sub).length ? sub : null,
        });
    }
    return { hotelName, total, items };
}

export function mapReview(r, t, opts = {}) {
    return makeReview({
        source: 'rakuten', hotelId: t.hotelId, hotelName: t.hotelName, hotelUrl: t.hotelUrl,
        reviewId: r.id, rating: r.rating, ratingScale: 5, title: r.title, text: r.text, language: 'ja',
        reviewDate: r.date, stayDate: r.stay, travelerType: r.traveler, roomType: r.room,
        reviewerName: r.nickname, hotelReply: r.reply, hotelReplyDate: r.replyDate, subRatings: r.sub,
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const t = { ...target, hotelUrl: `${BASE}/${target.hotelId}/` };
    ctx.hotelMeta = { hotelName: t.hotelName || null, totalReviews: null, avgRating10: null, url: t.hotelUrl };
    const cutoff = [opts.sinceDate, opts.stopAtDate].filter(Boolean).map((d) => new Date(d).getTime()).reduce((a, b) => Math.max(a, b), -Infinity);
    yield* pageLoop({
        name: 'rakuten', opts, ctx, sortedNewestFirst: false, maxPages: 1000,
        fetchPage: async (p) => {
            const res = await ctx.http.request(pageUrl(t.hotelId, p + 1), { headers: { accept: 'text/html' } });
            const pg = parsePage(res.text);
            if (p === 0) {
                if (pg.hotelName) { t.hotelName = pg.hotelName; ctx.hotelMeta.hotelName = pg.hotelName; }
                ctx.hotelMeta.totalReviews = pg.total;
            }
            // page 1 mixes in a few highlighted reviews; from page 2 on, a page that is entirely older than the cutoff ends the run
            const allOld = p > 0 && Number.isFinite(cutoff) && pg.items.length && pg.items.every((x) => x.date && Date.parse(x.date) < cutoff);
            const hasNext = res.text.includes(`voice/${t.hotelId}?page=${p + 2}`);
            return { items: allOld ? [] : pg.items, done: !hasNext || allOld };
        },
        toRow: (r) => mapReview(r, t, opts),
    });
}
