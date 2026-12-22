// Turn one input string into a target: { channel, hotelId, input, hotelUrl?, hotelName?, matchedHotelName?, matchConfidence? }
import * as agoda from './channels/agoda.js';
import * as tripcom from './channels/tripcom.js';
import * as hostelworld from './channels/hostelworld.js';
import * as airbnb from './channels/airbnb.js';
import * as bookingdirect from './channels/bookingdirect.js';
import * as holidaycheck from './channels/holidaycheck.js';
import * as tripadvisor from './channels/tripadvisor.js';
import * as rakuten from './channels/rakuten.js';
import * as naver from './channels/naver.js';
import * as expedia from './channels/expedia.js';
import * as yanolja from './channels/yanolja.js';
import * as ostrovok from './channels/ostrovok.js';
import * as google from './channels/google.js';
import * as jalan from './channels/jalan.js';
import * as vrbo from './channels/vrbo.js';
import * as traveloka from './channels/traveloka.js';
import * as hrs from './channels/hrs.js';
import * as tophotels from './channels/tophotels.js';
import * as votpusk from './channels/votpusk.js';
import { expediaBySlug } from './match.js';

// TripAdvisor: owner OK 15 Dec 2026 (keep the cookies the first page view sets; nothing solved).
export const TRIPADVISOR_ENABLED = true;

export const CHANNELS = { agoda, tripcom, hostelworld, airbnb, booking: bookingdirect, holidaycheck, rakuten, naver, expedia, yanolja, ostrovok, google, jalan, vrbo, traveloka, hrs, tophotels, votpusk, ...(TRIPADVISOR_ENABLED ? { tripadvisor } : {}) };
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\b(the|hotel|hotels|and|by|a|an|resort|apartments?)\b/g, ' ').replace(/\s+/g, ' ').trim();
export function similarity(a, b) {
    const A = new Set(norm(a).split(' ').filter(Boolean)); const B = new Set(norm(b).split(' ').filter(Boolean));
    if (!A.size || !B.size) return 0;
    let inter = 0; for (const t of A) if (B.has(t)) inter++;
    return Math.round((2 * inter / (A.size + B.size)) * 100) / 100;
}
export const MIN_CONFIDENCE = 0.6;

export class InputError extends Error { constructor(code, msg, supported = true) { super(msg); this.code = code; this.supported = supported; } }

const UNSUPPORTED = [
    ...(TRIPADVISOR_ENABLED ? [] : [[/tripadvisor\./i, 'TripAdvisor']]),
    [/yelp\./i, 'Yelp'],
];

function bookingSlugName(u) {
    const m = u.pathname.match(/\/hotel\/[a-z]{2}\/([^/.]+)/i);
    return m ? m[1].replace(/-/g, ' ') : null;
}

async function byName(name, http, input, extra = {}) {
    const hits = await agoda.searchAgoda(name, http);
    if (!hits.length) throw new InputError('HOTEL_NOT_FOUND', `No Agoda match for "${name}"`);
    const scored = hits.map((h) => ({ ...h, score: similarity(name, `${h.name}`) })).sort((a, b) => b.score - a.score);
    const best = scored[0];
    if (best.score < MIN_CONFIDENCE) throw new InputError('LOW_MATCH_CONFIDENCE', `Best match "${best.name}" (${best.city || ''}) confidence ${best.score} < ${MIN_CONFIDENCE}. Use an Agoda URL or agoda:<id> instead.`);
    return { channel: 'agoda', hotelId: best.hotelId, input, hotelName: best.name, matchedHotelName: best.name, matchConfidence: best.score, ...extra };
}

export async function resolveInput(raw, http, { getResi = null, channels = null } = {}) {
    const input = String(raw || '').trim();
    if (!input) throw new InputError('EMPTY_INPUT', 'Empty hotel entry');
    if (expedia.isLegacyHotelsCom(input) && !expedia.parseTarget(input)) {
        // Hotels.com pages (/ho<id>/) are blocked and use their own id: find the Expedia id from the hotel name in the link.
        const slug = expedia.hotelsComSlugName(input);
        let hit = null;
        if (slug && getResi && (!channels || channels.has('expedia'))) {
            try { hit = await expediaBySlug(await getResi(), slug); } catch (e) { if (e?.name === 'BudgetError') throw e; }
        }
        if (!hit) throw new InputError(slug ? 'HOTEL_NOT_FOUND' : 'BAD_URL', `${slug ? `Could not match this Hotels.com hotel ("${slug}") to Expedia with enough confidence.` : 'This Hotels.com link has no hotel name.'} Use the hotel's expedia.com URL (…h<id>.Hotel-Information), expedia:<id>, the Hotels.com link with ?expediaPropertyId=<id>, or the hotel name.`);
        return { channel: 'expedia', hotelId: hit.id, input, hotelUrl: input, hotelName: hit.name, matchedHotelName: hit.name, matchConfidence: hit.score, matchVia: 'hotelscom_slug', extra: { url: input, inputSite: 'hotels.com' } };
    }
    for (const [re, name] of UNSUPPORTED) if (re.test(input)) throw new InputError('CHANNEL_NOT_SUPPORTED', `${name} is not supported yet`, false);
    for (const mod of Object.values(CHANNELS)) {
        const t = mod.parseTarget(input);
        if (t && t.channel === 'vrbo' && !t.hotelId) {
            throw new InputError('VRBO_ID_NEEDED', 'vrbo.com pages cannot be opened (bot protection). Use the Vrbo link that contains ?expediaPropertyId=<id> (Share → Copy link on Vrbo), or vrbo:<expediaPropertyId>, or the listing name.');
        }
        if (t && t.channel === 'jalan' && !t.hotelId) {
            const hid = await jalan.resolveHotelId(t.extra.pageUrl, http).catch(() => null);
            if (!hid) throw new InputError('HOTEL_ID_NOT_FOUND', 'Could not read the hotel id from this Jalan page. Use the Japanese page URL (jalan.net/yad<id>/) or jalan:<id>.');
            return { channel: 'jalan', hotelId: hid, input, hotelUrl: `https://www.jalan.net/yad${hid}/`, hotelName: null, extra: {} };
        }
        if (t && t.channel === 'booking' && !t.hotelId) {
            // Normal Booking.com hotel URL: find the hotel id with Booking's own search; else the Agoda pool (older path).
            let hit = null;
            if (getResi && (!channels || channels.has('booking'))) {
                try { hit = await bookingdirect.resolveSlug((await getResi()).client({ country: 'US' }), t.extra.pageName, t.extra.cc); }
                catch (e) { if (e?.name === 'BudgetError') throw e; }
            }
            if (hit) return { channel: 'booking', hotelId: hit.id, input, hotelUrl: hit.url || t.extra.url, hotelName: hit.name, matchedHotelName: hit.name, matchConfidence: 1, matchVia: 'booking_url', extra: { url: hit.url || t.extra.url } };
            return byName(t.extra.pageName.replace(/-/g, ' '), http, input, { bookingUrl: input });
        }
        if (t) return { ...t, input, hotelUrl: t.extra?.url || (/^https?:/i.test(input) ? input : null), hotelName: t.extra?.hotelName || null };
    }
    let u = null; try { if (/^https?:\/\//i.test(input)) u = new URL(input); } catch { /* not url */ }
    if (u && /(^|\.)agoda\.com$/i.test(u.hostname)) {
        const hid = await agoda.resolveAgodaUrl(input, http);
        if (!hid) throw new InputError('HOTEL_ID_NOT_FOUND', 'Could not read the hotel id from this Agoda page');
        return { channel: 'agoda', hotelId: String(hid), input, hotelUrl: input };
    }
    if (u && /(^|\.)booking\.com$/i.test(u.hostname)) {
        const name = bookingSlugName(u);
        if (!name) throw new InputError('BAD_URL', 'Booking.com URL must be a hotel page (booking.com/hotel/<cc>/<name>.html)');
        return byName(name, http, input, { bookingUrl: input });
    }
    if (u) throw new InputError('CHANNEL_NOT_SUPPORTED', `${u.hostname} is not supported yet`, false);
    return byName(input, http, input);
}

// A plain hotel name (no URL, no channel:id) -> v0.5 auto-match on every channel.
export function isNameInput(raw) {
    const s = String(raw || '').trim();
    if (!s || /^https?:\/\//i.test(s) || /^[a-z]+:\S+$/i.test(s) || /^(www\.)?[a-z0-9-]+\.[a-z.]{2,}\//i.test(s)) return false;
    return !Object.values(CHANNELS).some((m) => m.parseTarget(s));
}
