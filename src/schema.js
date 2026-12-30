// Normalized row schema (frozen v1, + optional v1.2 fields). Do not add required fields without updating CONTRACT.md.
export const ROW_TYPES = { REVIEW: 'review', SUMMARY: 'hotelSummary', ERROR: 'error', MATCH: 'hotelMatch', FOUND: 'hotelFound' };
import { stateName } from './identity.js';

const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
export function toTen(value, scaleMax) {
    const v = num(value); const m = num(scaleMax);
    if (v === null || !m) return null;
    return Math.round((v / m) * 10 * 100) / 100;
}
// A site that gives only a day gives it as midnight of its own time zone: the day must stay the same day.
const DAY = /^(\d{4}-\d{2}-\d{2})(?:[T ]00:00(?::00(?:\.0+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const iso = (d) => {
    if (!d) return null;
    const day = typeof d === 'string' && DAY.exec(d.trim());
    if (day) { const x = new Date(`${day[1]}T00:00:00.000Z`); return Number.isNaN(x.getTime()) ? null : x.toISOString(); }
    const t = new Date(typeof d === 'string' && /^\d{4}-\d{2}-\d{2} \d/.test(d) ? d.replace(' ', 'T') + 'Z' : d);
    return Number.isNaN(t.getTime()) ? null : t.toISOString();
};
const bool = (b) => (b === true || b === false ? b : null);
const month = (m) => (typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : null);
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', euro: '€', deg: '°', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', auml: 'ä', ouml: 'ö', uuml: 'ü', szlig: 'ß' };
const entity = (all, x) => {
    if (x[0] !== '#') return ENT[x.toLowerCase()] ?? all;
    const n = /^#x/i.test(x) ? parseInt(x.slice(2), 16) : parseInt(x.slice(1), 10);
    return n >= 32 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
};
/** Plain text: no HTML codes or tags, no control characters. "2 < 3" and "<3" stay. */
export function str(s) {
    if (s === null || s === undefined) return null;
    let t = String(s);
    if (/[&<]/.test(t)) {
        t = t.replace(/&amp;(?=#?\w{2,8};)/gi, '&').replace(/<br\s*\/?>|<\/p>|<\/li>/gi, '\n').replace(/<\/?(?:p|b|i|u|em|strong|span|div|a|ul|ol|li|font|small|h[1-6])(?:\s[^<>]*)?\/?>/gi, '').replace(/&(#x?[0-9a-f]{1,6}|[a-z]{2,8});/gi, entity);
    }
    // eslint-disable-next-line no-control-regex
    return t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim() || null;
}

// Names off: the reviewer must not be readable elsewhere in the row either. Best effort for the greeting in the hotel's reply.
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const GREETING = /^(\s*(?:dear|hello|hi|hey|good (?:morning|afternoon|evening|day)|greetings|sehr geehrte[rs]?|liebe[rs]?|hallo|guten tag|estimad[oa]s?|querid[oa]s?|hola|cher|chère|bonjour|gentile|car[oa]|prezad[oa]s?|olá|beste|уважаем\S+|дорог\S+|здравствуйте)[ ,]+)((?:(?:mr|mrs|ms|miss|dr|prof|herr|frau)\.?\s+)*[^,!:.\n]{1,60})(?=[,!:.\n]|$)/iu;
export function withoutName(reply, name) {
    let t = str(reply);
    if (!t) return null;
    t = t.replace(GREETING, (all, hi, who) => (/^(guest|valued|customer|sir|madam|traveller|traveler|gast|gäste|huésped|client)/i.test(who.trim()) ? all : `${hi}guest`));
    const n = str(name);
    for (const w of n ? [n, ...n.split(/\s+/)] : []) if (w.length >= 3 && !/^(guest|user|traveler|traveller|anonymous|the|and|hotel|team|manager)$/i.test(w)) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${esc(w)}(?![\\p{L}\\p{N}])`, 'gu'), 'guest');
    return t;
}
const isProfile = (u) => /\/maps\/contrib\/|\/(?:profile|members?|users?)\//i.test(String(u || ''));

export function makeReview(f, { includeReviewerNames = true } = {}) {
    return {
        rowType: ROW_TYPES.REVIEW,
        source: f.source,                    // 'agoda' | 'booking' | 'tripcom' | 'hostelworld'
        via: f.via || f.source,              // where it was read: e.g. booking via 'agoda', tripcom via 'ctrip'
        hotelId: String(f.hotelId),          // id on the channel we read
        hotelName: str(f.hotelName),
        hotelUrl: str(f.hotelUrl),
        reviewId: String(f.reviewId),
        reviewUrl: includeReviewerNames || !isProfile(f.reviewUrl) ? str(f.reviewUrl) : null, // Google's link opens the reviewer's profile
        rating: num(f.rating),
        ratingScale: num(f.ratingScale),
        rating10: toTen(f.rating, f.ratingScale),
        title: str(f.title),
        text: str(f.text),
        textTranslated: str(f.textTranslated),
        positives: str(f.positives),
        negatives: str(f.negatives),
        language: str(f.language),
        reviewDate: iso(f.reviewDate),
        stayDate: iso(f.stayDate),
        nights: num(f.nights),
        travelerType: str(f.travelerType),
        roomType: str(f.roomType),
        reviewerName: includeReviewerNames ? str(f.reviewerName) : null,
        reviewerCountry: /^\d+$/.test(String(f.reviewerCountry ?? '').trim()) ? null : str(f.reviewerCountry), // TripAdvisor sometimes gives a place number
        hotelReply: includeReviewerNames ? str(f.hotelReply) : withoutName(f.hotelReply, f.reviewerName),
        hotelReplyDate: iso(f.hotelReplyDate),
        subRatings: f.subRatings || null,    // { cleanliness: 9.2, ... } on /10 where possible
        helpfulVotes: num(f.helpfulVotes),
        tags: Array.isArray(f.tags) && f.tags.length ? f.tags : null,
        photos: includeReviewerNames && Array.isArray(f.photos) && f.photos.length ? f.photos : null, // guest photos can show the guest
        // v1.2 optional fields (null when the site does not give them)
        recommend: bool(f.recommend),        // reviewer recommends the hotel (HRS, TopHotels)
        stayVerified: bool(f.stayVerified),  // site says the stay was confirmed (TopHotels)
        tripMonth: month(f.tripMonth),       // 'YYYY-MM' when only the trip month is known
        reviewKind: str(f.reviewKind),       // site's own review type (e.g. TopHotels 'claim')
        changeType: null,                    // onlyNew runs: 'new' | 'updated' (set in main.js)
        changedFields: null,                 // updated rows: what changed, e.g. ['hotelReply']
        datePrecision: str(f.datePrecision), // 'estimated' when the site says only "2 weeks ago" (Google)
        inputSite: str(f.inputSite),         // site of the input link when read from a sister site (orbitz, wotif, hotels.com...)
        input: str(f.input),                 // the hotels line this review came from (set in main.js)
        scrapedAt: new Date().toISOString(),
    };
}

// Where the matched hotel is and what shows that it is the same one: coordinates (near the hotel found on Google or another site),
// address (same street and number), city, google (Google's own link for that hotel), name_only (nothing but the name).
const matchedPlace = ({ place, matchEvidence, distanceKm }) => ({ matchedCity: str(place?.city), matchedState: place?.state ? stateName(place.state) : null, matchedCountry: str(place?.country), matchedAddress: str(place?.address),
    distanceKm: typeof distanceKm === 'number' ? Math.round(distanceKm * 100) / 100 : null, matchEvidence: str(matchEvidence) });

/** Which hotel a pasted page belongs to: shown before any review is read. Free. */
export function makeHotelFound(f) {
    return { rowType: ROW_TYPES.FOUND, source: null, input: f.input, hotelId: String(f.entity), hotelName: str(f.hotelName), hotelAddress: str(f.address), hotelUrl: str(f.website), pasteLine: `https://www.google.com/travel/hotels/entity/${f.entity}`,
        matchEvidence: f.saved ? 'saved' : str(f.proof), scrapedAt: new Date().toISOString() };
}

/** Input matchOnly: which hotel each site has for a line, without its reviews. */
export function makeMatch(f) {
    return { rowType: ROW_TYPES.MATCH, source: f.source, hotelId: String(f.hotelId), hotelUrl: str(f.hotelUrl), input: f.input, yourCode: str(f.yourCode), pasteLine: `${f.source}:${f.hotelId}`,
        matchedHotelName: str(f.matchedHotelName), matchConfidence: num(f.matchConfidence), ...matchedPlace(f), matchVia: str(f.matchVia), scrapedAt: new Date().toISOString() };
}

export function makeSummary(f) {
    return {
        rowType: ROW_TYPES.SUMMARY, source: f.source, via: f.via || f.source, hotelId: String(f.hotelId),
        hotelName: str(f.hotelName), hotelUrl: str(f.hotelUrl), input: f.input,
        matchedHotelName: str(f.matchedHotelName), matchConfidence: num(f.matchConfidence), ...matchedPlace(f), yourCode: str(f.yourCode),
        totalReviewsOnChannel: num(f.totalReviews), avgRating10: num(f.avgRating10),
        reviewsReturned: f.reviewsReturned || 0, avgRating10Returned: num(f.avgRating10Returned), newestReviewDate: iso(f.newestReviewDate),
        partial: !!f.partial, partialReason: str(f.partialReason),
        subRatings: f.subRatings && Object.keys(f.subRatings).length ? f.subRatings : null,
        matchVia: str(f.matchVia), scanned: f.scanned ?? null, filteredOut: f.filteredOut ?? null, scrapedAt: new Date().toISOString(),
    };
}

export function makeError(f) {
    return { rowType: ROW_TYPES.ERROR, source: f.source || null, input: f.input, hotelId: f.hotelId ? String(f.hotelId) : null,
        errorCode: f.code, message: f.message, supported: f.supported !== false, scrapedAt: new Date().toISOString() };
}
