// Reads the customer's input before anything is opened or charged: repairs what is clear (a link without https://),
// and says what to change where it is not. Nothing here uses the network.
import { lineFor, placeOf } from './identity.js';
import { CHANNELS, isNameInput } from './resolve.js';
import { NAME_SEARCH, LOCAL_PARTNERS } from './match.js';

// Fields of .actor/input_schema.json (a test keeps the two lists equal) and the ones only support uses.
export const FIELDS = ['hotelPages', 'hotels', 'searchLocation', 'maxHotels', 'onlyHotels', 'minHotelReviews', 'autoMatch', 'channels', 'matchOnly', 'maxReviewsPerHotel', 'sinceDate', 'untilDate', 'maxReviewsTotal',
    'includeReviewerNames', 'tophotelsFullText', 'minRating', 'maxRating', 'languages', 'keywords', 'excludeKeywords', 'travelerTypes', 'onlyWithText', 'onlyWithHotelReply', 'onlyNew', 'includeUpdates', 'stateKey', 'forgetSavedLinks',
    'alertBelowRating', 'slackWebhookUrl', 'webhookUrl', 'notifyOnlyIfNew', 'aiSummary', 'anthropicApiKey', 'resetState', 'filterScanFactor', 'maxConcurrency', 'channelConcurrency', 'useDatacenterProxy', 'maxProxyMB'];
const HIDDEN = ['searchLocations', 'language', 'agodaDelayMs', 'agodaWarmup', 'healthCheck', 'recordAnswers', 'oldWay'];
// Names other scrapers use for the same thing. A wrong name would run with our default instead, and could cost more than meant.
const ALIAS = {
    hotels: ['hotel', 'hotelname', 'hotelnames', 'hotelurl', 'hotelurls', 'url', 'urls', 'starturl', 'starturls', 'query', 'queries', 'search', 'searchterms', 'searchstrings', 'searchqueries', 'names', 'name', 'links', 'propertyurls', 'placeurls', 'hotelids', 'hotelid'],
    hotelPages: ['hotelpage', 'hotellinks', 'hotelwebsite', 'hotelwebsites', 'website'],
    searchLocation: ['location', 'locations', 'city', 'place', 'destination', 'area'],
    channels: ['sites', 'site', 'platforms', 'platform', 'sources', 'source', 'channel', 'providers', 'websites'],
    maxReviewsPerHotel: ['maxreviews', 'maxitems', 'limit', 'maxresults', 'reviewslimit', 'maxreviewscount', 'maxreviewsperplace', 'maxitemsperquery', 'numberofreviews', 'reviewscount', 'maxreviewsperproperty', 'count', 'resultslimit'],
    sinceDate: ['since', 'startdate', 'from', 'fromdate', 'datefrom', 'reviewsstartdate', 'cutoffdate', 'after', 'mindate'],
    untilDate: ['until', 'enddate', 'to', 'todate', 'dateto', 'before', 'maxdate'],
    languages: ['lang', 'reviewlanguages', 'reviewlanguage', 'reviewslanguage'],
    onlyNew: ['newonly', 'onlynewreviews', 'incremental'],
    includeReviewerNames: ['reviewernames', 'includenames', 'personaldata', 'includepersonaldata', 'scrapereviewerspersonaldata'],
};
const ALIAS_OF = new Map(Object.entries(ALIAS).flatMap(([field, list]) => list.map((a) => [a, field])));

function distance(a, b) {
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = cur;
    }
    return prev[b.length];
}
const closest = (word, list, max = 2) => { const [d, x] = list.map((x) => [distance(word.toLowerCase(), x.toLowerCase()), x]).sort((a, b) => a[0] - b[0])[0] || []; return d <= max && d < word.length / 2 ? x : null; };

// ---------- dates and languages ----------
export function readDate(v) {
    const s = String(v ?? '').trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}.*)?$/.exec(s);
    if (!m) return null;
    const day = new Date(Date.UTC(+m[1], m[2] - 1, +m[3]));
    if (day.getUTCMonth() !== m[2] - 1 || day.getUTCDate() !== +m[3] || Number.isNaN(Date.parse(s))) return null;
    return s;
}

const LANGS = 'en de fr es it pt nl ru ar zh ja ko tr pl cs sk hu ro bg el he iw da sv no nb fi et lv lt uk hr sr sl bs mk sq th vi id in ms tl fil hi bn ta te ur fa ka hy az kk uz mn my km lo ca gl eu is ga cy mt sw af'.split(' ');
const LANG_NAMES = (() => {
    const out = new Map(); const en = new Intl.DisplayNames(['en'], { type: 'language' });
    for (const c of LANGS) { out.set(en.of(c).toLowerCase(), c); try { out.set(new Intl.DisplayNames([c], { type: 'language' }).of(c).toLowerCase(), c); } catch { /* no local name */ } }
    out.set('mandarin', 'zh'); out.set('farsi', 'fa'); out.set('flemish', 'nl');
    return out;
})();
export function languageCode(v) {
    const s = String(v ?? '').trim().toLowerCase();
    if (LANG_NAMES.has(s)) return LANG_NAMES.get(s);
    const c = s.replace('_', '-').split('-')[0];
    return LANGS.includes(c) && /^[a-z]{2,3}([-_][a-z0-9]{2,4})*$/.test(s) ? c : null;
}

// ---------- one line of the hotels list ----------
const EXAMPLE = {
    booking: 'https://www.booking.com/hotel/ae/atlantis-the-palm.html', agoda: 'https://www.agoda.com/atlantis-the-palm/hotel/dubai-ae.html', tripadvisor: 'https://www.tripadvisor.com/Hotel_Review-g295424-d302457-Reviews-...html',
    google: 'https://www.google.com/maps/place/... (or the Share link maps.app.goo.gl/...)', expedia: 'https://www.expedia.com/...h2235336.Hotel-Information', tripcom: 'https://www.trip.com/hotels/dubai-hotel-detail-984964/atlantis-the-palm-dubai/',
    hostelworld: 'https://www.hostelworld.com/hostels/p/319464/grays-hostel/', airbnb: 'https://www.airbnb.com/rooms/20669368', holidaycheck: 'https://www.holidaycheck.de/hi/.../1ef956a0-8fe5-3f0e-bfcc-810256316b96', rakuten: 'https://travel.rakuten.co.jp/HOTEL/68080/',
    naver: 'https://map.naver.com/p/entry/place/11583194', yanolja: 'https://nol.yanolja.com/stay/domestic/10054831', ostrovok: 'https://ostrovok.ru/hotel/russia/moscow/mid8662967/florinn/', jalan: 'https://www.jalan.net/yad325862/', vrbo: 'the Vrbo link that contains ?expediaPropertyId=<id>',
    traveloka: 'https://www.traveloka.com/en-id/hotel/...-2000000113168', hrs: 'hrs:393', tophotels: 'https://tophotels.ru/hotel/al73035', votpusk: 'https://www.votpusk.ru/hotels/<country>/<city>/<hotel>',
};
export const LABEL = { booking: 'Booking.com', agoda: 'Agoda', tripadvisor: 'TripAdvisor', google: 'Google', expedia: 'Expedia', tripcom: 'Trip.com', hostelworld: 'Hostelworld', airbnb: 'Airbnb', holidaycheck: 'HolidayCheck', rakuten: 'Rakuten Travel',
    naver: 'Naver', yanolja: 'Yanolja', ostrovok: 'Ostrovok', jalan: 'Jalan', vrbo: 'Vrbo', traveloka: 'Traveloka', hrs: 'HRS', tophotels: 'TopHotels', votpusk: 'Votpusk' };
const SITE_OF = [
    ['booking', /(^|\.)booking\.com$/], ['agoda', /(^|\.)agoda\.com$/], ['tripadvisor', /(^|\.)tripadvisor\.[a-z.]+$/], ['tripcom', /(^|\.)(trip\.com|ctrip\.com)$/], ['hostelworld', /(^|\.)hostelworld\.com$/],
    ['airbnb', /(^|\.)airbnb\.[a-z.]+$/], ['holidaycheck', /(^|\.)holidaycheck\.(de|at|ch|com)$/], ['rakuten', /(^|\.)travel\.rakuten\.(co\.jp|com)$/], ['naver', /(^|\.)naver\.(com|me)$/],
    ['expedia', /(^|\.)(expedia|hotels|orbitz|travelocity|wotif|ebookers|cheaptickets)\.[a-z.]+$/], ['yanolja', /(^|\.)yanolja\.com$/], ['ostrovok', /(^|\.)(ostrovok\.ru|zenhotels\.com|emergingtravel\.com)$/],
    ['google', /(^|\.)(google\.[a-z.]+|goo\.gl|g\.co|share\.google)$/], ['jalan', /(^|\.)jalan\.net$/], ['vrbo', /(^|\.)(vrbo|abritel|fewo-direkt|stayz|bookabach)\.[a-z.]+$/], ['traveloka', /(^|\.)traveloka\.com$/],
    ['hrs', /(^|\.)hrs\.[a-z]+$/], ['tophotels', /(^|\.)tophotels\.ru$/], ['votpusk', /(^|\.)votpusk\.ru$/],
];
const PREFIX = { 'booking.com': 'booking', bookingcom: 'booking', 'trip.com': 'tripcom', trip: 'tripcom', ctrip: 'tripcom', 'hotels.com': 'expedia', hotelscom: 'expedia', googlemaps: 'google', ta: 'tripadvisor', 'agoda.com': 'agoda', 'tripadvisor.com': 'tripadvisor', 'expedia.com': 'expedia', nol: 'yanolja', 'airbnb.com': 'airbnb' };
/** The review site of a link or of site:id; null for a hotel's own website and for names. */
export function siteOf(s) {
    if (/^https?:/i.test(s)) { try { const h = new URL(s).hostname.toLowerCase(); return SITE_OF.find(([, re]) => re.test(h))?.[0] || null; } catch { return null; } }
    const w = /^([a-z][a-z. ]*?)\s*:/i.exec(s)?.[1].toLowerCase().replace(/\s+/g, ''); return w ? (CHANNELS[w] ? w : PREFIX[w] || null) : null;
}
const bad = (code, message) => ({ code, message });
const known = (s) => { for (const m of Object.values(CHANNELS)) if (m.parseTarget(s)) return true; return false; };

// What a link to a supported site points to, when it is clearly no hotel.
function otherPage(site, u) {
    const p = u.pathname;
    if (site === 'tripadvisor') {
        if (/\/Restaurant/i.test(p)) return 'a restaurant page';
        if (/\/Attraction/i.test(p)) return 'an attraction page';
        if (/\/(Hotels|Tourism|Vacation_Packages|Flights)-/i.test(p)) return 'a list of places, not one hotel';
    }
    if (site === 'naver' && /\/(restaurant|hairshop|hospital|cafe)\//i.test(p)) return 'not a hotel page';
    if (site === 'booking' && /^\/(Share|share)-/.test(p)) return 'a short share link: open it in your browser and copy the full address of the hotel page';
    if (site === 'google' && /\/maps\/search\//i.test(p)) return 'a list of search results: open the hotel first';
    return null;
}

/** "HOTEL-17 | Atlantis The Palm Dubai": the customer's own code in front of the hotel; it comes back as `yourCode`. */
export function splitCode(line) {
    const m = /^\s*([^|]{1,60}?)\s*\|\s*(\S[^|]*)$/.exec(String(line)); // more than one bar: part of a name or link
    return m ? { code: m[1], rest: m[2] } : { code: null, rest: String(line) };
}

/** One typed line -> { value } to read (repaired when the meaning is clear) or { error: { code, message } }. */
export function checkLine(line) {
    let s = splitCode(line).rest.trim().replace(/^[<"'“”‘’\s]+|[>"'“”‘’\s,;]+$/g, '').replace(/\s+/g, ' ');
    if (!s) return { error: bad('EMPTY_INPUT', 'This line is empty.') };
    if (s === '[object Object]') return { error: bad('BAD_INPUT', 'Each hotel must be plain text: a name, a link or channel:id.') };
    if (/^\S+@\S+\.\S+$/.test(s)) return { error: bad('BAD_INPUT', `"${s}" is an e-mail address. Type the hotel name with its city, or paste its link.`) };
    if (/^\d+$/.test(s)) return { error: bad('BAD_ID', `Which site is ${s} from? Write the site first, e.g. booking:${s} or tripadvisor:${s}.`) };
    if (s.length > 200 && !/^https?:/i.test(s)) return { error: bad('BAD_INPUT', 'This line is too long for one hotel. Put one hotel on each line.') };
    s = s.replace(/^(?:h?t?tps?|https?)\s*:?\s*\/{1,2}\s*(?=[a-z0-9-]+\.)/i, 'https://');
    if (!/^https?:\/\//i.test(s) && /^(?:www\.)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#]|$)/i.test(s) && (/[/?#]/.test(s) || SITE_OF.some(([, re]) => re.test(s.toLowerCase())))) s = `https://${s}`;

    if (/^https?:\/\//i.test(s)) {
        let u; try { u = new URL(s.replace(/ /g, '%20')); } catch { return { error: bad('BAD_URL', 'This link is broken. Open the hotel page in your browser and copy the full address again.') }; }
        s = u.href;
        const site = SITE_OF.find(([, re]) => re.test(u.hostname.toLowerCase()))?.[0];
        if (!site) return { value: s }; // resolveInput says which sites are supported
        const other = otherPage(site, u);
        if (other) return { error: bad('NOT_A_HOTEL_PAGE', `This ${LABEL[site]} link is ${other}. Example of a hotel link: ${EXAMPLE[site]}. You can also type the hotel name with its city.`) };
        // These open the page to find the id: Agoda by page address, old Hotels.com links by the name in them.
        const openable = (site === 'agoda' && /\/hotel\//i.test(u.pathname)) || (site === 'expedia' && /\/ho\d+/i.test(u.pathname));
        if (!openable && !known(s)) return { error: bad('NOT_A_HOTEL_PAGE', `This ${LABEL[site]} link is not a hotel page. Example of a hotel link: ${EXAMPLE[site]}. You can also type the hotel name with its city.`) };
        return { value: s };
    }

    const m = /^([a-z][a-z. ]{1,20}?)\s*:\s*(.+)$/i.exec(s);
    if (m) {
        const word = m[1].toLowerCase().replace(/\s+/g, ''); const rest = m[2].trim();
        const site = CHANNELS[word] ? word : PREFIX[word];
        if (/^(hotel|name|url|link)$/.test(word)) return checkLine(rest);
        if (site) {
            if (/^https?:|^www\./i.test(rest)) return checkLine(rest);
            const v = `${site}:${rest.replace(/\s+/g, '')}`;
            if (known(v)) return { value: v };
            return { error: bad('BAD_ID', `"${rest}" is not a ${LABEL[site]} hotel id. To search by name, type only the name and the city, without "${m[1]}:". Or paste the hotel link, e.g. ${EXAMPLE[site]}.`) };
        }
        if (/^\S*\d\S*$/.test(rest)) {
            const near = closest(word, Object.keys(CHANNELS));
            return { error: near ? bad('BAD_ID', `"${m[1]}" is not a site name here. Did you mean ${near}:${rest}?`) : bad('CHANNEL_NOT_SUPPORTED', `"${m[1]}" is not a supported site. Supported: ${Object.keys(CHANNELS).join(', ')}.`) };
        }
    }
    if (!/\p{L}{2}/u.test(s)) return { error: bad('BAD_INPUT', `"${s}" is not a hotel name. Type the hotel name with its city, or paste its link.`) };
    return { value: s };
}

const textOf = (h) => (h && typeof h === 'object' ? h.url || h.name || h.hotel || h.hotelName || '[object Object]' : h);
/** The hotels field as clean lines (one hotel each, no repeats). */
export const hotelLines = (hotels) => [...new Set((Array.isArray(hotels) ? hotels : hotels ? [hotels] : []).map(textOf)
    .flatMap((h) => String(h ?? '').split(/\r?\n/)).flatMap((h) => (/:\/\//.test(h) ? [h] : h.split(';'))).map((h) => h.trim()).filter(Boolean))];

/** Problems in the settings that would give a wrong or a more expensive run: the run stops before reading, nothing is charged. */
export function checkSettings(input, now = Date.now()) {
    const stop = []; const notes = [];
    for (const key of Object.keys(input)) {
        if (FIELDS.includes(key) || HIDDEN.includes(key)) continue;
        const should = ALIAS_OF.get(key.toLowerCase().replace(/[^a-z]/g, '')) || FIELDS.find((f) => f.toLowerCase() === key.toLowerCase().replace(/[^a-z]/g, '')) || closest(key, FIELDS);
        if (should) stop.push(`The field "${key}" is not known here. Use "${should}" instead.`);
        else notes.push(`The field "${key}" is not known here and was ignored.`);
    }
    for (const key of ['sinceDate', 'untilDate']) if (input[key] && !readDate(input[key])) stop.push(`"${key}" is "${input[key]}". Write the date as year-month-day, e.g. ${new Date(now - 90 * 864e5).toISOString().slice(0, 10)}.`);
    const since = readDate(input.sinceDate); const until = readDate(input.untilDate);
    if (since && Date.parse(since) > now + 864e5) stop.push(`"sinceDate" (${since}) is in the future, so no review can match.`);
    if (since && until && Date.parse(since) > Date.parse(until) + 864e5 - 1) stop.push(`"sinceDate" (${since}) is after "untilDate" (${until}), so no review can match.`);
    const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
    if (num(input.minRating) != null && num(input.maxRating) != null && num(input.minRating) > num(input.maxRating)) stop.push(`"minRating" (${input.minRating}) is higher than "maxRating" (${input.maxRating}), so no review can match.`);
    const languages = [];
    for (const l of [input.languages, input.language].flat().flatMap((x) => String(x ?? '').split(',')).map((x) => x.trim()).filter(Boolean)) {
        const code = languageCode(l);
        if (code) languages.push(code); else stop.push(`Language "${l}" is not known. Use a language name or a 2-letter code, e.g. English or en.`);
    }
    if (!hotelLines(input.hotels).length && ![input.hotelPages].flat().some((r) => (r && typeof r === 'object' ? Object.values(r) : [r]).some((x) => String(x ?? '').trim())) && ![input.searchLocation, input.searchLocations].flat().some((x) => String(x ?? '').trim()) && !stop.some((x) => /Use "(hotels|searchLocation)"/.test(x))) stop.push('The list "hotels" is empty, and so is "hotelPages". Add the link and city of a hotel, hotel names with their city, hotel links or channel:id values, or a place in "searchLocation".');
    return { stop, notes, languages: [...new Set(languages)] };
}

/** The most this run can return: a name can be read on every selected site with a name search, a link on one. */
export function maxReviewsOf({ lines, pages = 0, places = 0, maxHotels = 20, channels, perHotel, total = Infinity, filtered = false, autoMatch = true }) {
    const sites = autoMatch ? [...NAME_SEARCH, ...LOCAL_PARTNERS].filter((c) => channels.has(c)).length : 1;
    const agoda = filtered && channels.has('booking') ? 2 : 1; // with filters Agoda's own and its Booking.com reviews are counted apart
    const n = lines.map((l) => checkLine(l).value).filter(Boolean).reduce((a, l) => a + (isNameInput(l) ? sites : /agoda/i.test(l) ? agoda : 1), 0) + pages * [...NAME_SEARCH, ...LOCAL_PARTNERS].filter((c) => channels.has(c)).length + places * maxHotels * Math.max(sites, 1);
    return Math.min(n * perHotel, total);
}

// ---------- "did you mean" ----------
const plain = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const near = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && distance(a, b) <= (Math.max(a.length, b.length) >= 7 ? 2 : 1))
    || (a.length >= 4 && a.length === b.length && [...a].sort().join('') === [...b].sort().join('')); // two letters swapped
const COMMON_WORDS = new Set('hilton garden inn hampton courtyard marriott suites express holiday residence hyatt regency place sheraton best western plus comfort quality super 8 6 motel days la quinta fairfield towneplace springhill embassy doubletree ramada radisson blu ibis novotel mercure sofitel premier crowne plaza grand royal palace park resort spa'.split(' '));
/** Hotels the sites offered for a name that matched nothing, the closest first. Only a suggestion: never read by itself. */
export function suggest(typed, hits, max = 3) {
    const word = (s) => plain(s).split(' ').filter((w) => w && !/^(the|hotels?|hostel|by|and)$/.test(w));
    const T = word(typed); const special = T.filter((t) => !COMMON_WORDS.has(t)); // what tells this hotel from the others of its brand
    if (T.length < 2) return []; // "Hilton": any hotel of the brand would fit
    const list = new Map();
    for (const h of hits) {
        if (!h?.name) continue;
        const name = word(h.name); if (!name.length) continue; const town = h.town || h.city; const city = plain(town).split(' ').filter(Boolean);
        const used = T.filter((t) => [...name, ...city].some((w) => near(t, w))).length;
        if (special.length && !special.some((t) => [...name, ...city].some((w) => near(t, w)))) continue;
        const back = name.filter((w) => T.some((t) => near(t, w))).length;
        const score = (used / T.length + back / name.length) / 2;
        const at = placeOf({ ...h, city: town }); // with its state: the line must be clear when it is pasted back
        const label = at.state ? lineFor(h.name, at) : town && !city.every((c) => name.includes(c)) ? `${h.name}, ${town}` : h.name;
        const key = plain(label);
        if (score >= 0.6 && used / T.length >= 0.6 && score > (list.get(key)?.score || 0)) list.set(key, { label, score });
    }
    const best = [...list.values()].sort((a, b) => b.score - a.score);
    return best.filter((x) => x.score >= best[0].score - 0.1).slice(0, max).map((x) => x.label);
}
