// Ostrovok / Emerging Travel Group (plain HTTP, the public JSON API behind ostrovok.ru hotel pages).
// Rows: source 'ostrovok'. Rating scale 10. The API splits reviews by language (lang=ru, en, ...); each list is newest first.
// Only Ostrovok's own reviews are kept (review_type 'ost'); TripAdvisor snippets it shows are skipped (TripAdvisor is its own channel).
import { makeReview } from '../schema.js';
import { pageLoop } from './_paging.js';

export const id = 'ostrovok';
const API = 'https://ostrovok.ru/hotel/search/v1/site/reviews';
export const PER_PAGE = 100;
export const LANGS = ['ru', 'en', 'de', 'fr', 'es', 'it', 'zh', 'ar', 'tr', 'kk', 'pt', 'pl', 'uk'];

// Hotel URL: ostrovok.ru/hotel/<country>/<region>/mid<master id>/<slug>/  -> API key is the slug.
export function parseTarget(input) {
    const s = String(input ?? '').trim();
    let m = /^ostrovok:([a-z0-9_-]+)$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1].toLowerCase(), extra: {} };
    let u; try { u = new URL(s); } catch { return null; }
    if (!/(^|\.)(ostrovok\.ru|emergingtravel\.com|zenhotels\.com)$/i.test(u.hostname)) return null;
    m = /\/hotel\/[^/]+\/[^/]+\/(?:mid(\d+)\/)?([a-z0-9_-]+)\/?$/i.exec(u.pathname);
    return m ? { channel: id, hotelId: m[2].toLowerCase(), extra: { url: `https://ostrovok.ru${u.pathname}`, masterId: m[1] || null } } : null;
}

export const pageUrl = (slug, lang, page) => `${API}?hotel=${encodeURIComponent(slug)}&lang=${lang}&page=${page}&page_size=${PER_PAGE}`;

const TRAVELER = { solo_travel: 'solo', couple: 'couple', family: 'family', friends: 'group', group: 'group', business_travel: 'business' };
const iso = (s) => { if (!s) return null; const d = new Date(String(s).replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1').replace(/\+00$/, 'Z')); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };

export function mapReview(r, t, lang, opts = {}) {
    const oc = r.order_context || {};
    const plus = (r.review_plus || '').trim(); const minus = (r.review_minus || '').trim(); const body = (r.review_text || '').trim();
    const text = [body, plus && `+ ${plus}`, minus && `- ${minus}`].filter(Boolean).join('\n\n') || null;
    const sub = {};
    for (const [k, v] of Object.entries(r.detailed || {})) if (typeof v === 'number' && v > 0) sub[k === 'cleanness' ? 'cleanliness' : k] = v;
    return makeReview({
        source: 'ostrovok', hotelId: t.hotelId, hotelName: t.hotelName, hotelUrl: t.hotelUrl,
        reviewId: String(r.id), rating: r.rating ?? null, ratingScale: 10, title: r.review_title || null, text, language: lang,
        reviewDate: iso(r.review_date), stayDate: oc.check_in ? `${oc.check_in}T00:00:00Z` : null,
        travelerType: TRAVELER[r.traveller_type] || (r.trip_type === 'business' ? 'business' : null), roomType: oc.author_room || null,
        reviewerName: oc.author_name || null, hotelReply: r.reply?.text || null, subRatings: Object.keys(sub).length ? sub : null,
    }, { includeReviewerNames: opts.includeReviewerNames !== false });
}

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    const hotelUrl = target.extra?.url || `https://ostrovok.ru/hotel/x/x/${target.hotelId}/`;
    const t = { ...target, hotelUrl };
    ctx.hotelMeta = { hotelName: t.hotelName || null, totalReviews: 0, avgRating10: null, url: hotelUrl };
    const langs = opts.ostrovokLangs || LANGS;
    let left = opts.maxReviews ?? Infinity; let own = 0; let open = false;
    const headers = { accept: 'application/json', referer: hotelUrl };
    if (!t.hotelName) {
        try {
            const res = await ctx.http.request(hotelUrl, { headers: { accept: 'text/html' } });
            const title = /<title[^>]*>([^<]+)</i.exec(res.text)?.[1];
            const name = title ? title.split(/\s+(?:in|в)\s+[A-ZА-Я]|\s+\d+ (?:reviews|отзыв)|\s*[–|-]\s/)[0].trim() : null;
            if (name) { t.hotelName = name; ctx.hotelMeta.hotelName = name; }
        } catch { /* name is optional */ }
    }
    for (const lang of langs) {
        if (left <= 0) { ctx.hotelMeta.totalReviews = null; break; } // other languages not read: total unknown
        let n = 0;
        try {
        for await (const row of pageLoop({
            name: `ostrovok_${lang}`, opts: { ...opts, maxReviews: left }, ctx, maxPages: 200,
            fetchPage: async (p) => {
                const res = await ctx.http.request(pageUrl(t.hotelId, lang, p + 1), { headers });
                const d = res.data ?? JSON.parse(res.text);
                const items = (d.reviews || []).filter((r) => (r.review_type || 'ost') === 'ost');
                // d.total also counts the TripAdvisor snippets we skip: count Ostrovok's own reviews; when a language has more
                // pages than we read, the full total is unknown (null), never overstated.
                const more = (p + 1) * PER_PAGE < (d.total || 0);
                own += items.length; if (more) open = true; if (p > 0 && !more) open = false;
                ctx.hotelMeta.totalReviews = open ? null : own;
                return { items, done: (d.reviews || []).length < PER_PAGE };
            },
            toRow: (r) => mapReview(r, t, lang, opts),
        })) { n++; yield row; }
        } catch (e) {
            if (lang === langs[0] && n === 0) throw e;
            ctx.partial = true; ctx.partialReason = `ostrovok_error_${lang}`;
            ctx.log?.warning?.(`ostrovok ${t.hotelId} lang=${lang}: ${e.message}`);
        }
        left -= n;
    }
}
