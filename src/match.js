// v0.5 auto-match: one hotel name -> the same hotel on every channel that has a name search.
// Hub = Google Travel search (residential, like the Google channel): its hotel panel gives the canonical name, the Google
// entity, and Google's own partner links (TripAdvisor, Trip.com, Booking.com, Expedia). Other channels use their own search.
// Strict: a channel is used only when its best hit scores >= MATCH_MIN (0.7) against the input name or Google's name.
// Rakuten / Jalan / Traveloka come from Google's Japanese partner offers (hotels in Japan). Airbnb, Naver, Yanolja, Vrbo need a URL or channel:id.
import { searchAgoda } from './channels/agoda.js';
import { cidFromEntity, parseHotelPage } from './channels/google.js';
import { panelSite } from './site.js';
import { searchBooking } from './channels/bookingdirect.js';
import { againstTyped, compare, countryCode, lineFor, oneHotel, placeOf, readAddress, stateName, typedPlace } from './identity.js';

export const MATCH_MIN = 0.7;
export const NAME_SEARCH = ['google', 'tripadvisor', 'tripcom', 'booking', 'expedia', 'agoda', 'hostelworld', 'ostrovok', 'holidaycheck'];
export const NO_NAME_SEARCH = ['airbnb', 'naver', 'yanolja', 'vrbo', 'hrs', 'tophotels', 'votpusk'];
// Matched through Google's Japanese partner offers (hotels in Japan only; Traveloka when Google lists it).
export const LOCAL_PARTNERS = ['rakuten', 'jalan', 'traveloka'];
const G = 'https://www.google.com';
const CONSENT = 'SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg; CONSENT=YES+';
const TA_SRC = 100532569; const TRIP_SRC = 84;

const STOP = /\b(the|hotel|hotels|and|by|a|an|resort|resorts|spa|&)\b/g;
// A listing type the user did not ask for (apartments next to the hotel, a villa with a view of it) is never the hotel.
const TYPE = new Set(['apartment', 'apartments', 'serviced', 'residence', 'residences', 'villa', 'villas', 'condo', 'studio', 'flat', 'hostel', 'bedroom', 'room', 'rooms', 'home', 'homes', 'house', 'view', 'apt', 'apts', '1br', '2br', '3br', '4br', '5br', '6br', 'br']);
// One spelling per city, whatever language the hotel name or the site uses (Wien = Vienna, München = Muenchen = Munich).
const CITY_EN = { singapur: 'singapore', kioto: 'kyoto', tokio: 'tokyo', rom: 'rome', roma: 'rome', wien: 'vienna', munchen: 'munich', koln: 'cologne', mailand: 'milan', milano: 'milan', venedig: 'venice', venezia: 'venice', florenz: 'florence', firenze: 'florence',
    neapel: 'naples', napoli: 'naples', torino: 'turin', lissabon: 'lisbon', lisboa: 'lisbon', prag: 'prague', praha: 'prague', warschau: 'warsaw', warszawa: 'warsaw', krakau: 'krakow', kopenhagen: 'copenhagen', kobenhavn: 'copenhagen', brussel: 'brussels', bruxelles: 'brussels',
    athen: 'athens', moskau: 'moscow', moskva: 'moscow', kairo: 'cairo', genf: 'geneva', geneve: 'geneva', nizza: 'nice', peking: 'beijing', bukarest: 'bucharest', bucuresti: 'bucharest', havanna: 'havana', marrakesch: 'marrakech', marrakesh: 'marrakech', sevilla: 'seville', nurnberg: 'nuremberg', antwerpen: 'antwerp', beograd: 'belgrade',
    danzig: 'gdansk', breslau: 'wroclaw', luzern: 'lucerne', korfu: 'corfu', kreta: 'crete', haag: 'hague', kapstadt: 'cape', edinburg: 'edinburgh', strassburg: 'strasbourg', teneriffa: 'tenerife', mallorca: 'majorca', sizilien: 'sicily', algier: 'algiers', tiflis: 'tbilisi' };
// "ue/oe/ae" is another way to write ü/ö/ä; folding both sides the same way keeps every comparison fair.
// British and American spelling are the same word ("City Centre" / "City Center").
const SPELL = { centre: 'center', harbour: 'harbor', theatre: 'theater', street: 'st', road: 'rd', avenue: 'ave' };
const CITY_NAMES = new Set(Object.values(CITY_EN)); // kept as they are: Prague must not become "pragu"
const fold = (t) => { if (SPELL[t]) return SPELL[t]; if (CITY_NAMES.has(t)) return t; const f = t.replace(/ue/g, 'u').replace(/oe/g, 'o').replace(/ae/g, 'a'); return CITY_EN[f] || CITY_EN[t] || f; };
// The city as the hotel itself writes it ("Hotel Austria Vienna" is listed as "Hotel Austria - Wien").
const CITY_LOCAL = { vienna: 'Wien', rome: 'Roma', milan: 'Milano', venice: 'Venezia', florence: 'Firenze', naples: 'Napoli', turin: 'Torino', munich: 'München', cologne: 'Köln', prague: 'Praha', lisbon: 'Lisboa', warsaw: 'Warszawa', copenhagen: 'København', bucharest: 'Bucuresti', seville: 'Sevilla', geneva: 'Genève', brussels: 'Bruxelles', nuremberg: 'Nürnberg' };
export const localName = (name) => String(name || '').split(/\s+/).map((w) => CITY_LOCAL[w.toLowerCase()] || w).join(' ');
// The typed name with its city in English ("Meininger Hotel Vienna Downtown Franz").
export const englishName = (name) => String(name || '').split(/\s+/).map((w) => { const t = tokens(w); return t.length === 1 && Object.values(CITY_EN).includes(t[0]) ? t[0][0].toUpperCase() + t[0].slice(1) : w; }).join(' ');
// Star marks are not part of the name: "Hotel Milano & SPA***S", "Majestic Hotel & Spa Barcelona GL" (gran lujo), "Florinn 3*".
// Nor is a group's label in front of it: "Relais & Châteaux Hotel Orfila".
const noStars = (s) => String(s || '').replace(/\brelais\s*(?:&|et|and)\s*ch(?:a|â|a\u0302)teaux\b/giu, ' ').replace(/\d?\s*\*+\s*(?:s(?:up(?:erior)?)?(?![\p{L}]))?/giu, ' ').replace(/\s(?:GL|G\.L\.)\s*$/, '');
// Letters that are not a plain letter with a mark: "Føroyar" is typed "Foroyar", "Łódź" is typed "Lodz".
const LETTER = { ø: 'o', ł: 'l', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i', đ: 'd', ð: 'd', þ: 'th' };
export const tokens = (s) => noStars(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, '').replace(/[øłßæœıđðþ]/g, (c) => LETTER[c])
    .replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(STOP, ' ').split(/\s+/).filter(Boolean).map(fold);
const dice = (A, B) => { if (!A.size || !B.size) return 0; let i = 0; for (const t of A) if (B.has(t)) i++; return (2 * i) / (A.size + B.size); };
// Words that say who runs or sells the hotel, not which hotel it is ("The Plaza, A Fairmont Hotel").
const CHAIN = ['fairmont', 'marriott', 'hilton', 'ihg', 'accor', 'hyatt', 'wyndham', 'radisson', 'kempinski', 'jumeirah', 'four', 'seasons', 'rotana', 'sofitel', 'sheraton', 'westin', 'melia', 'nh', 'rocco', 'forte', 'belmond', 'rosewood', 'managed', 'collection', 'autograph', 'curio', 'tapestry', 'vignette', 'luxury', 'member', 'portfolio', 'of'].map(fold);
// Too common to name a hotel alone: "Sheraton Plaza" is not "The Plaza".
const GENERIC = new Set(['plaza', 'grand', 'palace', 'central', 'park', 'royal', 'beach', 'garden', 'city', 'tower', 'inn', 'center', 'centre', 'airport', 'downtown', 'marina', 'bay', 'river', 'lake']);
const BRAND = new Set([...CHAIN, 'managed', 'collection', 'autograph', 'curio', 'tapestry', 'vignette', 'luxury', 'member', 'portfolio', 'fairmont', 'marriott', 'hilton', 'ihg', 'accor', 'hyatt',
    'wyndham', 'radisson', 'kempinski', 'sha', 'extra', 'plus', 'formerly', 'ex', 'only', 'adults', 'all', 'inclusive', 'allinclusive', 'official', 'city', 'intl', 'international', 'of', 'in', 'at', 'on', 'from', 'to', 'de', 'la', 'le', 'du', 'des', 'el', 'al']);
// A word that separates two sister hotels standing next to each other: never repaired by "same place on the map".
const SIBLING = new Set(['budget', 'styles', 'express', 'annex', 'annexe', 'bay', 'garden', 'gardens', 'residence', 'residences', 'suites', 'villas', 'club', 'park', 'tower', 'towers', 'royal', 'east', 'west', 'north', 'south']);
// Typed but missing in the hit = the sister hotel ("ibis budget Berlin X" is not "ibis Berlin X").
const SUBBRAND = new Set(['budget', 'styles', 'express', 'annex', 'annexe', 'bay', 'garden', 'suites', 'villas', 'residences', 'airport']);
/** Words that are this hotel's own: not its type, its owner, a well-known city or a word half of all hotels use. */
export const ownWords = (name) => tokens(name).filter((t) => !/^\d+$/.test(t) && t.length > 1 && !TYPE.has(t) && !CHAIN.includes(t) && !GENERIC.has(t) && !PLACES.has(t));
export const isCommonWord = (t) => COMMON.has(t);
const TAIL = /\s+[-–—|]\s+.*$|\s*\([^)]*\)\s*$|,\s+an?\s+.*$|,\s+[^,]*\b(?:collection|portfolio)\b.*$/i;
// "Rufi's Hotel & Apartments" is Rufi's Hotel: the apartments are an addition, not another house.
const ANNEX = /(\bhotel\b.*?)\s*(?:\b(?:convention|conference)(?:\s+cent(?:er|re))?\s*)?(?:&|\+|\band\b|\bund\b)\s*(?:serviced\s+)?(?:casino|apartments?|suites?|residences?|villas?|rooms|spa|conference cent(?:er|re))\s*$/i;
// "L7 WEST LAKE HANOI by LOTTE HOTELS": who runs it, at the end of the name.
const BY = /\s+by\s+((?:[^\s,]+\s*){1,3})$/i;
const noOwner = (name) => { const m = BY.exec(name); return m && !tokens(m[1]).some((t) => PLACES.has(t)) ? name.slice(0, m.index) : name; };
export const headName = (name) => noOwner(String(name || '').replace(TAIL, '').trim()).replace(ANNEX, '$1').trim();
// "Al Dau" = "ALDAU": two neighbouring words on one side that are one word on the other side become that word.
export function joinSplit(arr, other) {
    const O = new Set(other); const out = [];
    for (let i = 0; i < arr.length; i++) {
        const two = i + 1 < arr.length ? arr[i] + arr[i + 1] : null;
        if (two && O.has(two)) { out.push(two); i++; } else out.push(arr[i]);
    }
    return out;
}
const align = (a, b) => { const x = joinSplit(a, b); return [x, joinSplit(b, x)]; };

// Well-known cities whose name is one word. Used to see which typed word is the city: "Hotel Milano Rome" is a hotel in Rome.
const PLACES = new Set([...Object.values(CITY_EN).filter((t) => !['cape', 'nice', 'hague', 'crete'].includes(t)), ...['london', 'paris', 'berlin', 'madrid', 'barcelona', 'amsterdam', 'rotterdam', 'dublin', 'edinburgh', 'glasgow', 'manchester', 'liverpool', 'birmingham', 'leeds', 'bristol', 'cardiff', 'belfast', 'hamburg', 'frankfurt', 'dresden', 'leipzig', 'stuttgart', 'salzburg', 'innsbruck', 'zurich', 'basel', 'bern', 'lyon', 'marseille', 'bordeaux', 'porto', 'valencia', 'malaga', 'granada', 'budapest', 'oslo', 'stockholm', 'helsinki', 'tallinn', 'riga', 'vilnius', 'sofia', 'istanbul', 'ankara', 'antalya', 'izmir', 'dubai', 'sharjah', 'doha', 'riyadh', 'jeddah', 'muscat', 'manama', 'amman', 'beirut', 'jerusalem', 'alexandria', 'luxor', 'hurghada', 'casablanca', 'tunis', 'nairobi', 'johannesburg', 'mumbai', 'delhi', 'jaipur', 'bangalore', 'chennai', 'kolkata', 'colombo', 'kathmandu', 'bangkok', 'phuket', 'pattaya', 'hanoi', 'saigon', 'jakarta', 'manila', 'seoul', 'busan', 'osaka', 'nagoya', 'sapporo', 'fukuoka', 'shanghai', 'guangzhou', 'shenzhen', 'taipei', 'sydney', 'melbourne', 'brisbane', 'perth', 'auckland', 'chicago', 'boston', 'miami', 'toronto', 'vancouver', 'montreal', 'havana', 'lima', 'bogota', 'santiago', 'montevideo',
    'trieste', 'verona', 'bologna', 'genoa', 'palermo', 'catania', 'pisa', 'siena', 'rimini', 'bari', 'padua', 'bergamo', 'krakow', 'gdansk', 'wroclaw', 'poznan', 'bratislava', 'ljubljana', 'zagreb', 'belgrade', 'sarajevo', 'skopje', 'tirana', 'thessaloniki', 'bergen', 'trondheim', 'gothenburg', 'malmo', 'aarhus', 'reykjavik', 'toulouse', 'strasbourg', 'lille', 'nantes', 'antwerp', 'brussels', 'bilbao', 'zaragoza', 'nuremberg', 'dusseldorf', 'hannover', 'bremen', 'dortmund', 'graz', 'linz', 'lausanne', 'lucerne'].map(fold)]);
// Cities in the typed name that are part of the hotel's name, not its place: all but the last one.
const namedCities = (typed) => { const c = [...new Set(tokens(typed).filter((t) => PLACES.has(t)))]; const last = tokens(typed).filter((t) => PLACES.has(t)).pop(); return c.filter((t) => t !== last); };

// Score of a candidate hotel against what the user typed. The candidate's city is often part of the query
// ("Atlantis The Palm Dubai"), so city words are removed from both sides first: a shared city alone never makes a match
// (Atlantis The Royal, Dubai scores 0.5 against "Atlantis The Palm Dubai"). "contained": all >= 2 name words in the query.
// strict (used for every channel hit): a word in the candidate's name that is neither typed, nor a place, nor a brand means
// another hotel (Fullerton BAY Hotel, ibis Paris ORNANO). place = address words Google gives for the hotel.
export function matchScore(query, name, city = '', { strict = false, place = [] } = {}) {
    const [qa, na] = align(tokens(query), tokens(name)); const ca = tokens(String(city || '').replace(/napoli di romania/i, '')).filter((t, i, all) => !/^cent(?:er|re)$/.test(t) || all.length < 3); // Nafplio in Greece is not Naples; Blois is in the region Centre, which is no typed town
    const rq = new Set(qa); const nn = new Set(na); const C = new Set(ca); const P = new Set(place);
    const rn = new Set([...na, ...ca]);
    const here = ca.some((t) => rq.has(t) || P.has(t)); // the candidate's city is the typed / Google city
    const same = (N) => N.size && [...N].every((t) => rq.has(t)) && [...rq].every((t) => N.has(t) || C.has(t) || (here && P.has(t))) && [...N].some((t) => !C.has(t));
    // "Newcastle under Lyme" is another town than "Newcastle".
    const otherTown = tokens(/\sunder\s+(\p{L}{3,})/iu.exec(String(name).replace(/-/g, ' '))?.[1]).some((t) => !rq.has(t));
    if (same(nn) && !otherTown) return 1; // same words, city included
    // "Hostel Generator Rome" is "Generator Rome": the type word alone is not another hotel.
    // Not when "hotel" was typed, or when only common words are left ("Hostel The Dublin Central" is not "Central Hotel Dublin").
    if (nn.has('hostel') && !rq.has('hostel') && !/\bhotel\b/i.test(query) && [...nn].some((t) => t !== 'hostel' && !C.has(t) && !GENERIC.has(t))) { const h = new Set(nn); h.delete('hostel'); if (same(h)) return 0.95; }
    // "Jumeirah Burj Al Arab", "Danieli, Venezia, A Four Seasons Hotel": the operator's name added to the same hotel, in the same city.
    const bare = new Set([...nn].filter((t) => rq.has(t) || !CHAIN.includes(t)));
    // Not when "of" makes it another name: the "Jumeirah Gulf of Bahrain" is not the "Gulf Hotel Bahrain".
    const ofName = !/\bof\b/i.test(query) && [...String(name).matchAll(/([^\s,]+)\s+of\s+(?:the\s+)?([^\s,]+)/gi)].some((m) => tokens(m[1]).some((t) => rq.has(t)) && tokens(m[2]).some((t) => rq.has(t)));
    if (!ofName && bare.size < nn.size && here && same(bare) && [...bare].some((t) => !C.has(t) && !GENERIC.has(t))) return 0.93;
    if ([...nn].some((t) => TYPE.has(t) && !rq.has(t))) return Math.min(0.65, dice(rq, rn));
    const strip = (arr) => { const out = arr.filter((t) => !C.has(t)); return new Set(out.length ? out : arr); };
    const Q = strip(qa); const N = strip(na);
    let s = dice(Q, N);
    if (N.size >= 2 && [...N].every((t) => Q.has(t))) s = Math.max(s, 0.9);
    // A swapped word on both sides = a different hotel of the same brand/area (Burj Al Arab vs Marsa Al Arab, Park Hyatt
    // vs Hyatt Regency). One generic word left on both sides (Plaza) is too weak. Both stay below MATCH_MIN.
    const extras = [...N].filter((t) => !Q.has(t)); const missing = [...Q].filter((t) => !N.has(t));
    if ((extras.length && missing.length) || (Q.size === 1 && N.size === 1)) s = Math.min(s, 0.65);
    // The user typed a word this hotel lacks AND the hotel's own city was not typed: same brand, other city
    // (Rixos Premium Alamein, El Alamein for "Rixos Premium Belek").
    if (missing.length && ca.length && !ca.some((t) => rq.has(t) || P.has(t)) && [...nn].some((t) => C.has(t))) s = Math.min(s, 0.65);
    // Same when the name carries no city: "Radisson Blu Royal Hotel" (Bergen) is not "Radisson Blu Royal Hotel Copenhagen".
    // A typed word the hit lacks is fine only when it is a known place word or the hit is in the typed / Google city.
    if (strict && !here && missing.some((t) => !P.has(t))) s = Math.min(s, 0.65);
    if (missing.some((t) => SUBBRAND.has(t) && !P.has(t))) s = Math.min(s, 0.65);
    // Only operator words added ("Hotel Indigo Edinburgh by IHG"): more literal than "<hotel> - Princes Street" (0.9).
    if (!missing.length && extras.length && Q.size && extras.every((t) => CHAIN.includes(t)) && [...Q].some((t) => !GENERIC.has(t) && !PLACES.has(t)) && (here || Q.size >= 2)) s = Math.max(s, 0.93);
    if (otherTown) s = Math.min(s, 0.65);
    if (ofName || (strict && extras.some((t) => !BRAND.has(t) && !P.has(t)))) s = Math.min(s, 0.65);
    // A brand in front of common words is a hotel of its own: "City Hotel Vienna" is not the "NH Wien City".
    if (!rq.has(na[0]) && CHAIN.includes(na[0]) && [...Q].every((t) => GENERIC.has(t) || PLACES.has(t) || P.has(t))) s = Math.min(s, 0.65);
    return Math.round(s * 100) / 100;
}

// City words of a Google address, without the street (first part) and the country (last part).
// "Sheikh Zayed Rd - Trade Centre - Dubai - United Arab Emirates" -> trade, center, dubai.
const COMMON = new Set(['new', 'san', 'santa', 'saint', 'st', 'city', 'north', 'south', 'east', 'west', 'port', 'al', 'el', 'la', 'le', 'los', 'las', 'de', 'del', 'di', 'da', 'united']);
// Names that unrelated hotels use all over the world.
const SHARED_NAMES = new Set(['ambassador', 'astoria', 'atlantic', 'bellevue', 'bristol', 'carlton', 'continental', 'crown', 'europa', 'europe', 'excelsior', 'golden', 'heritage', 'imperial', 'international', 'kings', 'lotus', 'majestic', 'metropol', 'metropole', 'metropolitan', 'national', 'orchid', 'oriental', 'panorama', 'paradise', 'premier', 'princess', 'queens', 'regent', 'savoy', 'splendid', 'star', 'sun', 'sunrise', 'victoria', 'windsor'].map(fold));
const CITY_STATE = /singapore|monaco|hong kong|maca[uo]|gibraltar|luxembourg/i;
export function areaOf(address) {
    const parts = String(address || '').split(/,|\s[-–]\s/).map((x) => x.trim()).filter(Boolean);
    if (parts.length > 1) parts.shift();
    if (parts.length > 1 && !CITY_STATE.test(parts[parts.length - 1])) parts.pop();
    return tokens(parts.join(' ')).filter((t) => !/^\d+$/.test(t));
}
// Is the hit in the city the hotel is in? Google's name of a hotel often has no city ("Gevora Hotel"), so a perfect match on
// that name says nothing about the city: "Hotel Gevora" in Thanesar, India was taken for "Gevora Hotel Dubai".
// Proof = the hit's city is typed, or is in Google's address / the city Booking.com or Expedia give at the same coordinates.
// A joined town name counts by its first word: "Berlin-Mitte" is Berlin, "Le Touquet-Paris-Plage" is not Paris.
const cityWords = (city) => String(city || '').replace(/napoli di romania/i, '').split(/[\s,/]+/).flatMap((w) => { const t = tokens(w); return t.length > 1 && w.includes('-') && t.slice(1).some((x) => PLACES.has(x)) ? t.slice(0, 1) : t; });
function cityProven(typed, hit, area) {
    const T = new Set(tokens(typed)); const A = new Set(area); const C = cityWords(hit.city);
    const key = C.filter((t) => !COMMON.has(t)); const use = key.length ? key : C;
    const notHere = new Set(namedCities(typed)); // "Hotel London Rome" is not the "Hotel Rome" in London
    if (use.some((t) => A.has(t))) return true;
    // "Hotel Venezia Trieste" is not the "Hotel Trieste" in Venice, also when we do not know that Trieste is a city: a typed city
    // with only common words before it and one other word after it proves nothing for a hotel whose name does not have the city.
    const TT = tokens(typed); const N0 = new Set(tokens(hit.name)); const at = TT.findIndex((t) => use.includes(t)); const after = TT.slice(at + 1).filter((t) => !GENERIC.has(t));
    const swapped = at >= 0 && TT.slice(0, at).every((t) => GENERIC.has(t)) && after.length === 1 && !use.includes(after[0]) && !use.some((t) => N0.has(t));
    if (swapped) return false;
    if (use.some((t) => T.has(t) && !notHere.has(t))) return true;
    // Same city in another language (Teneriffa / Tenerife): the first five letters are the same.
    if (use.some((t) => t.length >= 5 && [...T, ...A].some((x) => !notHere.has(x) && x.length >= 5 && x.slice(0, 5) === t.slice(0, 5)))) return true;
    // Suburb as city ("Hilton Garden Inn Frankfurt Airport", Kelsterbach): the whole typed name, city included (or four words and more), is in the hit's name.
    // An airport hotel stands in a suburb by nature: "Carlton Hotel Dublin Airport" is in Santry. City and airport typed, and the same words.
    const typedT = tokens(typed);
    if (typedT.length >= 3 && T.has('airport') && typedT.some((t) => PLACES.has(t)) && typedT.length === tokens(hit.name).length && typedT.every((t, i) => tokens(hit.name)[i] === t)) return true;
    // It needs a word that is this hotel's own: "Hotel Tokyo Palace" stands in Jaisalmer, India, and is not the Palace Hotel Tokyo.
    const N = new Set(tokens(hit.name));
    // The last typed word does not count: it is usually the city ("Palace Hotel London" is not the "Hotel London Palace" in Montevideo).
    const own = tokens(typed).slice(0, -1).some((t) => !A.has(t) && !GENERIC.has(t) && !COMMON.has(t) && !SHARED_NAMES.has(t) && !PLACES.has(t));
    return own && [...T].every((t) => N.has(t)) && (!A.size || T.size >= 4 || [...T].some((t) => A.has(t)));
}

// Two cities typed, and the address has only the one that belongs to the hotel's name.
export function swappedCity(typed, address, name = '') {
    const others = namedCities(typed); const last = tokens(typed).filter((t) => PLACES.has(t)).pop(); const A = new Set(areaOf(address));
    // An address without either city is refused too: "Hotel Roma in Milan" stands in a suburb, and its address does not say Milan.
    // Unless Google's own name ends with the typed city: "Hotel Paris Prague" stands in "110 00 Staré Město".
    if (!others.length || !A.size || A.has(last)) return false;
    return others.some((t) => A.has(t)) || tokens(name).filter((t) => PLACES.has(t)).pop() !== last;
}

// Typed by its street, listed by its area: "Hilton Garden Inn Dubai Al Mina" (Al Mina Rd) is "Hilton Garden Inn Dubai Jumeirah".
// Never the other way round: a street in the listed name is that hotel's own name.
export function namedByStreet(typed, name, address) {
    const T = tokens(typed); const N = tokens(name); const all = new Set(tokens(address)); const area = new Set(areaOf(address));
    const extras = N.filter((t) => !T.includes(t)); const missing = T.filter((t) => !N.includes(t));
    return N.length - extras.length >= 3 && missing.length > 0 && missing.every((t) => all.has(t)) && extras.every((t) => area.has(t) || CHAIN.includes(t));
}

// Channel hits, best first. names = the typed name + names of the same hotel already proven elsewhere (Google, or a
// Booking/Expedia hit at the same coordinates). geo = Google's coordinates of the hotel, used when the hit has its own:
// > 3 km away is never the hotel; <= 200 m away with mostly the same words is.
// typed = state or country at the end of the typed line; at = where Google's hotel is: a hit in another state or country is another hotel.
export function rankHits(names, hits, { geo = null, place = [], area = null, typed: said = null, at = null } = {}) {
    const opt = { strict: true, place };
    // "Maysville (Kentucky)" is not in the typed town because "Kentucky" was typed: the state counts on its own, below.
    // "Albany, New York": a hotel in "Clifton Park (New York)" is in the typed state, not in the typed town.
    if (said?.state && !said.rest) hits = hits.map((h) => { const place = hitPlace(h); return place.city && !tokens(place.city).some((t) => tokens(stateName(said.state)).includes(t)) ? { ...h, place, city: place.city } : h; });
    const inState = said?.rest ? tokens(said.words || stateName(said.state)) : [];
    if (inState.length) hits = hits.map((h) => ({ ...h, place: hitPlace(h), city: tokens(said.rest).some((t) => inState.includes(t)) ? h.city : String(h.city || '').split(/[\s,()]+/).filter((w) => !tokens(w).some((t) => inState.includes(t))).join(' ') }));
    const townWords = said?.state && US_CHAIN.test(names[0]) ? tokens(names[0]).filter((t) => !/^(usa|us|canada|\d+)$/.test(t) && !tokens(stateName(said.state)).includes(t) && t !== said.state.slice(3).toLowerCase() && !CHAIN.includes(t) && !GENERIC.has(t) && !BRAND.has(t) && !FRONT.has(t) && !CHAIN_WORDS.has(t) && !SUBBRAND.has(t)) : [];
    const heads = hits.map((h) => { const hd = headName(h.name); return hd && hd !== h.name && tokens(hd).length >= 2 ? Math.max(...names.map((n) => matchScore(n, hd, h.city, opt))) : 0; });
    const scored = hits.map((h, i) => {
        let score = Math.max(...names.map((n) => matchScore(n, h.name, h.city, opt)));
        const where = h.place || placeOf(h);
        if (said?.rest && where.state === said.state) score = Math.max(score, matchScore(said.rest, h.name, h.city, opt)); // "Hampton Inn Springfield, Ohio", and the hit is in Ohio
        const plain = noOwner(h.name).replace(ANNEX, '$1');
        if (plain !== h.name) score = Math.max(score, Math.min(0.9, Math.max(...names.map((n) => matchScore(n, plain, h.city, opt)))));
        const typed = names.some((n) => ![...tokens(h.name.replace(ANNEX, '$1'))].some((t) => TYPE.has(t) && !tokens(n).includes(t)));
        // "<hotel> - <advertising tail>": the part before the dash counts when only one hit has it.
        if (typed && heads[i] >= 0.9 && heads.filter((x) => x >= 0.9).length === 1) score = Math.max(score, 0.9);
        let distanceKm = null;
        if (geo && h.lat && h.lng) {
            distanceKm = km(geo, h);
            if (distanceKm > 3) score = Math.min(score, 0.5);
            else if (distanceKm <= 0.2 && typed && score < 0.95 && !brandMissing(names[0], h.name)) {
                const near = names.some((n) => { const [a, b] = align(tokens(n), tokens(h.name)); const A = new Set(a); const B = new Set(b);
                    const diff = [...A].filter((t) => !B.has(t)).concat([...B].filter((t) => !A.has(t)));
                    return dice(A, B) >= 0.5 && !diff.some((t) => SIBLING.has(t)); });
                if (near) score = 0.95;
            }
        }
        // Only a hit with coordinates near Google's does not need its city checked.
        if (area && distanceKm == null && !cityProven(names[0], h, area)) score = Math.min(score, 0.65);
        // A word that is in the typed name AND in the name other sites give the hotel belongs to it, also when its street has the same word:
        // "NH Buenos Aires Tango" is not the "Tango de Mayo Hotel" (Avenida de Mayo).
        if (distanceKm == null && names.length > 1 && score < 1) {
            const HC = new Set([...cityWords(h.city), ...(area || [])]); const all = names.slice(0, 2).map((n) => align(tokens(n), tokens(h.name))); // later names can be shortened ones
            if (all[0][0].some((t) => !all[0][1].includes(t) && all.every(([a]) => a.includes(t)) && !CHAIN.includes(t) && !BRAND.has(t) && !PLACES.has(t) && !HC.has(t) && (SIBLING.has(t) || (!GENERIC.has(t) && !COMMON.has(t))))) score = Math.min(score, 0.65);
        }
        // "Astoria" in Budapest is a block of apartments beside the "Danubius Hotel Astoria": "hotel" typed, a name used all over the
        // world, no "hotel" and no city in this hit's name, and another hit in the same city that is a hotel with the same word. Nobody can tell.
        const own = tokens(h.name).filter((t) => !GENERIC.has(t) && !PLACES.has(t));
        if (distanceKm == null && /\bhotel\b/i.test(names[0]) && !/hotel/i.test(h.name) && !tokens(h.name).some((t) => PLACES.has(t)) && own.length && own.every((t) => SHARED_NAMES.has(t))
            && hits.some((o) => o !== h && o.id !== h.id && /hotel/i.test(o.name) && tokens(o.city).join() === tokens(h.city).join() && own.every((t) => tokens(o.name).includes(t)))) score = Math.min(score, 0.65);
        // A chain, a town and its state: every typed word that is not the brand must be found at the hotel. "Days Inn Marion, Ohio" is not the one in Batavia, Ohio.
        if (townWords.length) { const there = tokens(`${h.name} ${h.town || h.city || ''} ${h.address || ''}`); if (townWords.some((t) => !there.some((x) => x === t || (t.length > 4 && x.slice(0, 5) === t.slice(0, 5))))) score = Math.min(score, 0.65); }
        // "Hotel Central Ghent": a listing called only "Central" says neither that it is a hotel nor which one, unless its place is Google's.
        if (distanceKm == null && !(names.length > 1) && /\bhotel\b/i.test(names[0]) && !/hotel|h[oô]tel|inn|resort/i.test(h.name)) { const w = tokens(h.name).filter((t) => !tokens(h.city).includes(t)); if (w.length && w.every((t) => GENERIC.has(t))) score = Math.min(score, 0.65); }
        // "B&B Hotel Lyon" is the chain; "B&B Adelaide" in Trieste is a guest house.
        if (/^b\s*(?:&|and)\s*b\s+hotels?\b/i.test(names[0]) && !/hotel/i.test(h.name)) score = Math.min(score, 0.65);
        if (againstTyped(said, where, h.name) || (at && distanceKm == null && compare(where, at, km, tokens).proof === 'other')) score = Math.min(score, 0.5);
        else if (score < 0.9 && !strange(names, h.name)) {
            const w = tokens(h.name); const typedW = tokens(names[0]); const hotelWord = (s) => /\b(?:hotel|inn|resort)\b/i.test(s);
            // The hotel is named after its town, so the town proves nothing: "The Hotel Hershey" in Hershey. The same words, and the only one here.
            const townOnly = (x) => { const t = tokens(x.name); return t.length && hotelWord(x.name) && t.every((y) => typedW.includes(y)) && typedW.every((y) => t.includes(y)) && t.every((y) => tokens(x.city).includes(y)); };
            if (hotelWord(names[0]) && townOnly(h) && hits.filter(townOnly).every((x) => x.id === h.id)) score = 0.9;
            // On Google's street and number under a longer name: "The Betsy Hotel" = "The Betsy Hotel, South Beach", 1440 Ocean Drive.
            else if (at && compare({ address: at.address }, { address: where.address }, km).proof === 'address' && (distanceKm == null || distanceKm <= 0.2) && names.slice(1).some((n) => tokens(n).length && tokens(n).every((t) => w.includes(t)))) score = 0.9;
            // Only the country was typed: "The Merchant House Bahrain" is in Manama. Two words of its own, and no other town with that name.
            else if (said?.inCountry && where.country === said.country && inCountry(said, h) && hits.filter((x) => placeOf(x).country === said.country && inCountry(said, x)).every((x) => tokens(x.city).join() === tokens(h.city).join())) score = 0.85;
        }
        return { ...h, score, distanceKm };
    });
    return scored.sort((a, b) => b.score - a.score || (a.distanceKm ?? 99) - (b.distanceKm ?? 99));
}
// Words that make it a sister hotel in the same building ("ibis budget" beside "ibis"), or a type nobody asked for.
const strange = (names, name) => { const N = new Set(names.flatMap((n) => tokens(n))); return tokens(name).some((t) => !N.has(t) && !/^(north|south|east|west)$/.test(t) && (TYPE.has(t) || SIBLING.has(t) || SUBBRAND.has(t))); };
// The typed name without its country, and the hotel's name without its town, are the same words.
const inCountry = (said, h) => { const q = tokens(said.inCountry); const C = tokens(h.town || h.city); const n = tokens(h.name).filter((t) => !C.includes(t)); return q.filter((t) => !GENERIC.has(t) && !COMMON.has(t)).length >= 2 && q.length === n.length && q.every((t) => n.includes(t)); };
const best = (query, alt, hits, ctx) => rankHits([query, ...[].concat(alt || [])].filter(Boolean), hits, ctx)[0] || null;
// A word put in front of a hotel's own name by its owner. It never says which of two hotels it is.
const FRONT = new Set([...CHAIN, 'grand', 'scandic', 'thon', 'clarion', 'mercure', 'novotel', 'pullman', 'leonardo', 'ramada', 'eurostars', 'tryp', 'maritim', 'steigenberger', 'elite', 'best', 'western', 'premier', 'golden', 'tulip', 'austria', 'trend', 'ac', 'crowne', 'holiday', 'inn', 'original', 'historic', 'ibis', 'motel', 'one', 'hampton', 'moxy', 'aloft', 'citadines', 'adagio', 'campanile', 'kyriad', 'yotel', 'ginger', 'meininger', 'generator', 'days', 'super', 'comfort', 'quality', 'travelodge', 'courtyard', 'residence', 'doubletree', 'hyatt', 'novum', 'star'].map(fold));
// The typed hotel under the longer name the sites use today. Strict, because nothing else proves it:
// the city is typed; the hotel's own word (not "Grand" or "Palace", not only a brand) is in the listed name; only owner's words
// were added, all in front; it is the only hotel with that word in the city on every site; and three sites agree.
export function listedAs(query, seen) {
    const T = tokens(query); const city = T.filter((t) => PLACES.has(t)).pop(); if (!city) return null;
    const own = T.filter((t) => t !== city); if (!own.length) return null;
    if (own.some((t) => PLACES.has(t)) || !own.some((t) => !GENERIC.has(t) && !CHAIN.includes(t) && !COMMON.has(t))) return null;
    const groups = new Map();
    for (const [ch, hits] of Object.entries(seen)) for (const h of hits || []) {
        if (!cityWords(h.city).includes(city)) continue;
        const w = tokens(headName(h.name)).filter((t) => t !== city);
        if (!own.every((t) => w.includes(t))) continue;
        const k = [...w].sort().join(' '); const g = groups.get(k) || { name: headName(h.name), w, city: city[0].toUpperCase() + city.slice(1), ch: new Set() };
        g.ch.add(ch); groups.set(k, g);
    }
    if (groups.size !== 1) return null;
    const g = [...groups.values()][0]; const at = g.w.findIndex((t) => own.includes(t));
    if (g.ch.size < 3) return null;
    const front = at > 0 && g.w.length - at === own.length && g.w.slice(0, at).every((t) => FRONT.has(t));
    // Or the last word was left out: "Washington R&B Hotel Kyoto Station" for "... Station Hachijoguchi". Only with two words that are the hotel's own.
    const last = g.w[g.w.length - 1];
    const cut = at === 0 && g.w.length === own.length + 1 && !own.includes(last) && !SIBLING.has(last) && !SUBBRAND.has(last) && !TYPE.has(last) && !GENERIC.has(last)
        && own.filter((t) => t.length > 1 && !GENERIC.has(t) && !CHAIN.includes(t) && !COMMON.has(t) && !SHARED_NAMES.has(t) && !FRONT.has(t)).length >= 2;
    if (!front && !cut) return null;
    return { name: g.name, city: g.city, sites: g.ch.size };
}
// The brand in front of the typed name is not in the listed one.
export function brandMissing(typed, listed) {
    const first = tokens(typed)[0];
    return !!first && (FRONT.has(first) || CHAIN.includes(first)) && !GENERIC.has(first) && !tokens(listed).includes(first);
}
// Google's page of a hotel can carry a link to the hotel next door ("Haymarket Hotel" on the page of the "Meininger Hotel Edinburgh
// Haymarket"). A linked hotel we know the name of is refused when the brand in front of the typed name is missing, or when it stands elsewhere.
export function linkedElsewhere(typed, linked, geo = null) {
    if (!linked) return false;
    if (brandMissing(typed, linked.name)) return true;
    return !!(geo && linked.lat && linked.lng && km(geo, linked) > 0.3);
}
const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"');
const flat = (t) => { let u = String(t || ''); for (let i = 0; i < 2; i++) { try { u = decodeURIComponent(u); } catch { /* keep */ } } return decode(u).replace(/\\u003d/g, '=').replace(/\\u0026/g, '&').replace(/\\+/g, ''); };
const counts = (re, text) => { const m = new Map(); for (const x of text.matchAll(re)) m.set(x[1], (m.get(x[1]) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };

// ---------- Google hub ----------
// The opened hotel panel carries a small fixed map box (0.0027 x 0.0027 degrees) centred on the hotel.
export function panelGeo(html) {
    const n = new Map();
    for (const m of html.matchAll(/\[(-?\d+\.\d+),(-?\d+\.\d+)\],\[(-?\d+\.\d+),(-?\d+\.\d+)\]/g)) {
        const [a, b, c, d] = m.slice(1).map(Number);
        if (Math.abs(Math.abs(a - c) - 0.0027) > 0.0001 || Math.abs(Math.abs(b - d) - 0.0027) > 0.0001) continue;
        const k = `${((a + c) / 2).toFixed(5)},${((b + d) / 2).toFixed(5)}`; n.set(k, (n.get(k) || 0) + 1);
    }
    const top = [...n].sort((x, y) => y[1] - x[1])[0];
    if (!top) return null;
    const [lat, lng] = top[0].split(',').map(Number); return { lat, lng };
}
// Parse /travel/search?q=<name>. When Google is sure it opens the hotel panel ("Back to list of all results").
export function parseGoogleSearch(html) {
    const pairs = []; const seen = new Set();
    for (const m of html.matchAll(/aria-label="Open ([^"]+?) in a new tab\."[^>]*?href="\/travel\/hotels\/entity\/([A-Za-z0-9_-]+)/g)) {
        if (seen.has(m[2])) continue; seen.add(m[2]); pairs.push({ name: decode(m[1]), entity: m[2] });
    }
    const detail = html.includes('Back to list of all results');
    const u = flat(html);
    // TripAdvisor review-site links carry the review count: choose the TripAdvisor listing with most reviews.
    const ta = [];
    for (const m of html.matchAll(/aria-label="Tripadvisor [\d.]+ out of 5 from ([\d,]+) reviews\."[^>]*?href="[^"]*?Hotel_Review-g(\d+)-d(\d+)/g)) ta.push({ reviews: Number(m[1].replace(/,/g, '')), geoId: m[2], id: m[3] });
    ta.sort((a, b) => b.reviews - a.reviews);
    // Several hotels fit: Google shows a list of cards instead of one hotel's panel.
    const list = [];
    for (const m of html.matchAll(/jscontroller="Nt9mXe" aria-label="([^"]+)"[^>]*?href="\/travel\/hotels\/entity\/([A-Za-z0-9_-]{10,})\?/g)) if (!list.some((x) => x.entity === m[2])) list.push({ name: decode(m[1]), entity: m[2] });
    // TripAdvisor's price offer in the hotel's panel names the same listing when the review link is missing.
    const offer = dominant(counts(/tripadvisor\.com\/HotelHighlight(?:\?|%3F)detail(?:=|%3D)(\d+)/gi, html));
    // Copied through JSON: a piece cut out of a page keeps the whole page (2-3 MB) in memory as long as the piece lives.
    return JSON.parse(JSON.stringify({
        detail, pairs, list, dbg: [html.length, (html.match(/<title>([^<]{0,90})/) || [])[1], (html.match(/entity\/[A-Za-z0-9_-]{10,}/g) || []).length, [...html.matchAll(/aria-label="([^"]{8,60})"/g)].slice(0, 400).map((m) => m[1]).filter((x) => /hotel|suite|resort|no result|didn/i.test(x)).slice(0, 8)],
        tripadvisor: ta[0] || (offer && pairs.length ? { id: offer } : null),
        tripcomIds: counts(/trip\.com\/hotels\/(?:detail|redirect)\?[^"\s]*?hotelid=(\d+)/gi, u),
        expediaIds: counts(/(?:expedia|hotels)\.com\/Hotel-Search\?[^"\s]*?selected=(\d+)/gi, u),
        bookingIds: counts(/booking\.com\/[^"\s]*?dest_id=(\d+)[^"\s]*?dest_type=hotel/gi, u),
        // v0.11: Japanese / Asian partners. Google shows them only to Japanese visitors (gl=jp + JP IP), see localPartners().
        rakutenIds: counts(/rakuten\.co\.jp\/hotelinfo\/plan\/(\d+)/gi, u),
        jalanIds: counts(/jalan\.net\/yad(\d+)/gi, u),
        travelokaIds: counts(/traveloka\.com\/[^"\s]*?hotelId=(\d+)/gi, u),
        geo: panelGeo(html), site: panelSite(html), title: parseHotelPage(html).hotelName || null,
        address: (html.match(/address is ([^"<>]{5,250})"/) || [])[1] ? decode(html.match(/address is ([^"<>]{5,250})"/)[1]) : null,
    }));
}

// Review ids of one partner source inside Google's own review list (exact for that hotel).
export function partnerIdsFromReviews(text, src) {
    const u = flat(text);
    if (src === TA_SRC) return counts(/tripadvisor\.[a-z.]+\/(?:ShowUserReviews|Hotel_Review)-g\d+-d(\d+)/gi, u);
    return counts(/trip\.com\/hotels\/[^"\s]*?hotelid=(\d+)/gi, u);
}

// Every question to a site goes through here. With a tape the answers are kept, so that the matching rules can be tried again
// on the same answers without asking the sites (tools/replay.mjs). An empty answer is asked again in the same run, so each ask has its number.
async function asked(tape, key, fn) {
    if (!tape) return fn();
    const k = tape.next(key); const had = tape.get(k);
    if (had !== undefined) return JSON.parse(JSON.stringify(had));
    const v = await fn(); tape.set(k, v); return v;
}

const ocpBody = (entity, src, size = 20) => `f.req=${encodeURIComponent(JSON.stringify([[['ocp93e', JSON.stringify([null, null, null, size, 2, [src], null, null, entity]), null, 'generic']]]))}&`;
const googleReviewsOf = (http, entity, src, tape) => asked(tape, `reviews ${entity} ${src}`, () => readReviewsOf(http, entity, src));
async function readReviewsOf(http, entity, src) {
    const url = `${G}/_/TravelFrontendUi/data/batchexecute?rpcids=ocp93e&source-path=${encodeURIComponent(`/travel/hotels/entity/${entity}/reviews`)}&hl=en&gl=us&rt=c&soc-app=162&soc-platform=1&soc-device=1`;
    const res = await http.request(url, { method: 'POST', body: ocpBody(entity, src), headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8', accept: '*/*',
        'accept-language': 'en-US,en;q=0.9', origin: G, referer: `${G}/travel/hotels/entity/${entity}/reviews`, 'x-same-domain': '1', cookie: CONSENT } });
    return partnerIdsFromReviews(res.text, src);
}

// Google lists the hotel under its short name, without the city ("Hotel Riu Tikida Garden" for "Riu Tikida Garden Marrakech").
// Possible: every word of the listed name was typed (or is the owner's), and it holds a word that is the hotel's own.
export function couldBe(typed, name) {
    const T = new Set(tokens(typed)); const N = tokens(name); const cities = new Set([...T].filter((t) => PLACES.has(t)));
    return N.length > 0 && N.every((t) => T.has(t) || CHAIN.includes(t)) && N.some((t) => T.has(t) && !GENERIC.has(t) && !cities.has(t) && !CHAIN.includes(t));
}
// Proven by its address: every typed word is in the listed name or in the address, and a typed city is in the town part of it.
export function provenByAddress(typed, name, address) {
    const N = new Set(tokens(name)); const all = new Set(tokens(address)); const area = new Set(areaOf(address)); const T = tokens(typed);
    if (!address || swappedCity(typed, address, name)) return false;
    return T.every((t) => N.has(t) || (PLACES.has(t) ? area.has(t) : all.has(t))) && T.some((t) => area.has(t) && !COMMON.has(t));
}

// near: coordinates a site gives for the hotel. brief: one question only.
export async function googleHub(name, resi, { near = null, brief = false, tape = null } = {}) {
    let http = resi.client({ country: 'US' });
    let list = [];
    const cards = [];
    const page = async (path) => asked(tape, `google ${path}`, async () => parseGoogleSearch((await http.request(`${G}${path}`, { headers: { accept: 'text/html,application/xhtml+xml', 'accept-language': 'en-US,en;q=0.9', cookie: CONSENT } })).text));
    const get = async (q) => { const p = await page(`/travel/search?q=${encodeURIComponent(q)}&hl=en&gl=us`); if (!p.pairs.length) { if (!list.length) list = p.list; for (const x of p.list) if (!cards.some((c) => c.entity === x.entity)) cards.push(x); } if (process.env.HUB_DEBUG) console.log('HUB', JSON.stringify({ q, detail: p.detail, pairs: p.pairs.slice(0, 3), list: p.list.length, l3: p.list.slice(0, 4).map((x) => x.name), address: p.address, geo: p.geo, dbg: p.dbg })); return p; };
    let pg = await get(name);
    // Some sessions get an empty page for hotels Google knows well ("Hilton Vienna Park"): ask again on a new one, then from another country.
    for (const country of ['US', 'GB']) if (!pg.pairs.length && !cards.length && !(brief && country === 'GB')) { http = resi.client({ country }); pg = await get(name); }
    if (!brief && !pg.pairs.length && !/\bhotel\b/i.test(name)) pg = await get(`${name} hotel`); // Google sometimes shows places/rentals first
    // Booking/Expedia style names carry brand tails Google does not use ("... by IHG", "..., Vignette Collection", "... - Adults only").
    const short = name.replace(/\s+by\s+[^,]+/i, '').replace(/\s+[-–|]\s+[^,]+/, '').replace(/,\s*(a\s+)?[^,]*\b(collection|portfolio|autograph|curio|tapestry)\b[^,]*/i, '').trim();
    if (!brief && !pg.pairs.length && short && short !== name) pg = await get(short);
    const en = englishName(name);
    if (!brief && !pg.pairs.length && en !== name) pg = await get(en); // "… Wien …" -> "… Vienna …"
    const lo = localName(name);
    if (!brief && !pg.pairs.length && lo !== name) pg = await get(lo);
    // Google answers "nothing found" when one word is too much ("Premier Inn Dubai Ibn Battuta Mall"): once more without the last word.
    if (!brief && !pg.pairs.length && tokens(name).length >= 4) pg = await get(name.trim().split(/\s+/).slice(0, -1).join(' '));
    // Google listed several hotels ("Hotel Indigo Edinburgh" has two): open the one whose name fits, if one clearly does.
    if (!pg.pairs.length && list.length) {
        const [a, b] = rankHits([name], list);
        if (a.score >= MATCH_MIN && (!b || a.score > b.score)) {
            const p = await page(`/travel/hotels/entity/${a.entity}?hl=en&gl=us`);
            pg = { ...p, detail: true, pairs: [{ name: a.name, entity: a.entity }], tripadvisor: p.tripadvisor };
        }
    }
    if (!pg.pairs.length) {
        const maybe = () => cards.filter((c) => couldBe(name, c.name)).slice(0, 2);
        // The city was one word too much for Google: ask for the name alone.
        const bareName = name.split(/\s+/).filter((w) => { const t = tokens(w); return !(t.length === 1 && PLACES.has(t[0])); }).join(' ');
        if (!brief && !maybe().length && bareName !== name && tokens(bareName).length) { const p = await get(bareName); if (p.pairs.length) cards.push(p.pairs[0]); }
        const sure = [];
        for (const c of maybe()) {
            const p = await page(`/travel/hotels/entity/${c.entity}?hl=en&gl=us`);
            if (process.env.HUB_DEBUG) console.log('HUB-E', JSON.stringify({ name, card: c.name, address: p.address, geo: p.geo, near: near && [near.lat, near.lng] }));
            if (near && p.geo ? km(p.geo, near) <= 0.3 : provenByAddress(name, c.name, p.address)) sure.push({ c, p });
        }
        if (sure.length === 1) {
            const { c, p } = sure[0];
            return { ok: true, geo: p.geo, place: tokens(p.address), names: [c.name], name: c.name, entity: c.entity, cid: cidFromEntity(c.entity), score: 0.9, proven: true, page: { ...p, detail: true, pairs: [{ name: c.name, entity: c.entity }] }, http, query: name };
        }
    }
    let pick = best(name, null, pg.pairs);
    if (pg.detail && pg.pairs[0]) {
        // Google opened one hotel's panel: its own entity resolution chose it. Trust it when all of its name words are in the query.
        // Only the area of the address counts as the city, not the street: "ibis Styles London Gloucester Road" stands in Kensington, but is not the "ibis Styles London Kensington".
        const p0 = pg.pairs[0]; const hd = headName(p0.name); const sc = Math.max(matchScore(name, p0.name), matchScore(name, p0.name, areaOf(pg.address).join(' ')), namedByStreet(name, p0.name, pg.address) ? 0.8 : 0, hd !== p0.name && Math.max(matchScore(name, hd), matchScore(name, hd, areaOf(pg.address).join(' '))) >= 0.9 ? 0.95 : 0,
            // Google's hotel stands on the spot a site gives for the typed hotel, and shares a word of its own with it.
            near && pg.geo && km(pg.geo, near) <= 0.15 && tokens(p0.name).some((t) => tokens(name).includes(t) && !GENERIC.has(t) && !PLACES.has(t) && !CHAIN.includes(t)) && ![...tokens(name), ...tokens(p0.name)].some((t) => (SUBBRAND.has(t) || TYPE.has(t)) && !(tokens(name).includes(t) && tokens(p0.name).includes(t))) ? 0.8 : 0); const Q = new Set(tokens(name));
        pick = { ...p0, score: tokens(p0.name).length && tokens(p0.name).every((t) => Q.has(t)) ? Math.max(sc, 0.8) : sc };
    }
    const said = typedPlace(name); const there = pg.detail ? readAddress(pg.address) : null;
    if (pick && pick.score < MATCH_MIN && said?.inCountry && there?.country === said.country && inCountry(said, { name: pick.name, city: areaOf(pg.address).join(' ') })) pick.score = 0.85;
    // "Hotel Milano Rome" opened "Hotel Roma in Milan": Google's hotel stands in the city that is only part of the typed name.
    const wrongCity = pick && pg.detail && pg.address && swappedCity(name, pg.address, pick.name);
    if (pick && there && againstTyped(said, there, pick.name)) pick.score = Math.min(pick.score, 0.5); // another state than the typed one
    if (!pick || wrongCity || pick.score < MATCH_MIN) return { ok: false, candidate: pick && wrongCity ? { ...pick, score: Math.min(pick.score, 0.65) } : pick, http, page: pg };
    return { ok: true, geo: pg.detail ? pg.geo : null, place: tokens(pg.detail ? pg.address : ''), names: [...new Set([pick.name, matchScore(name, headName(pick.name)) >= 0.9 ? headName(pick.name) : null].filter(Boolean))], name: pick.name, entity: pick.entity, cid: cidFromEntity(pick.entity), score: pick.score, page: pg, http, query: name };
}

// Google pages for a pasted hotel link (hotelpage.js): a search, and one hotel's own page.
export function openGoogle(resi, { tape = null } = {}) {
    const get = async (path, ok, again = path) => {
        let last = null; let error = null; // some sessions get an empty page: once more on a new one, then from another country
        for (const [i, country] of ['US', 'US', 'GB'].entries()) {
            const http = resi.client({ country }); if (i) path = again;
            try {
                const p = await asked(tape, `google ${path}`, async () => parseGoogleSearch((await http.request(`${G}${path}`, { headers: { accept: 'text/html,application/xhtml+xml', 'accept-language': 'en-US,en;q=0.9', cookie: CONSENT } })).text));
                last = { p, http }; if (ok(p)) return last;
            } catch (e) { if (e?.name === 'BudgetError') throw e; error = e; }
        }
        if (!last) throw error;
        return last;
    };
    return {
        async search(q) {
            const { p, http } = await get(`/travel/search?q=${encodeURIComponent(q)}&hl=en&gl=us`, (x) => x.pairs.length || x.list.length, `/travel/search?q=${encodeURIComponent(q.toLowerCase())}&hl=en&gl=us`); // other letters sometimes bring an answer
            return { hotel: p.pairs[0] ? { ...p.pairs[0], p, http } : null, list: p.list };
        },
        async hotel(entity, name = null) {
            const { p, http } = await get(`/travel/hotels/entity/${entity}?hl=en&gl=us`, (x) => x.address);
            return p.address ? { name: name || p.pairs.find((x) => x.entity === entity)?.name || p.title, entity, p, http } : null;
        },
    };
}
/** The same hotel on every site, when its page on Google is already known. */
export async function matchHub(query, opts, hub) { const seen = {}; return settle(query, await matchOnce(query, { ...opts, givenHub: { ...hub, query }, seen }), seen); }

// Google lists Rakuten Travel, Jalan and Traveloka offers only for Japanese visitors. For a hotel in Japan, open the same
// Google search as a Japanese visitor (gl=jp, JP residential IP). The ids are used only when Google opened the SAME hotel's
// panel (same CID as the US hub) and one id is clearly dominant.
export const isJapan = (address) => /\b(Japan|Nihon)\b|日本/i.test(address || '');
const dominant = (ids) => (ids.length === 1 || (ids.length > 1 && ids[0][1] >= 2 * ids[1][1]) ? ids[0][0] : null);
export function pickLocalPartners(page, cid) {
    if (!page?.detail || !page.pairs?.[0] || cidFromEntity(page.pairs[0].entity) !== cid) return null;
    return { rakuten: dominant(page.rakutenIds), jalan: dominant(page.jalanIds), traveloka: dominant(page.travelokaIds) };
}
async function localPartners(hub, resi, tape) {
    const http = resi.client({ country: 'JP' });
    for (const q of [...new Set([hub.name, hub.query].filter(Boolean))]) {
        const page = await asked(tape, `google-jp ${q}`, async () => parseGoogleSearch((await http.request(`${G}/travel/search?q=${encodeURIComponent(q)}&hl=en&gl=jp`, { headers: { accept: 'text/html,application/xhtml+xml', 'accept-language': 'en-US,en;q=0.9', cookie: CONSENT } })).text));
        const got = pickLocalPartners(page, hub.cid);
        if (got) return got;
    }
    return null;
}

// ---------- channel searches ----------
async function expediaSearch(resi, q) {
    const http = resi.client({ country: 'IE' });
    const url = `https://euro.expedia.net/api/v4/typeahead/${encodeURIComponent(q)}?browser=Chrome&client=SearchForm&dest=true&format=json&lob=HOTELS&locale=en_IE&maxresults=10&siteid=70125&regiontype=2047`;
    const r = await http.request(url, { headers: { accept: 'application/json' } });
    return (r.data?.sr || []).filter((x) => x.hotelId && /HOTEL/i.test(x.type || '')).map((x) => ({
        id: String(x.hotelId), name: x.regionNames?.shortName || x.regionNames?.primaryDisplayName || '', city: x.hotelAddress?.city || '',
        state: x.hotelAddress?.province || null, country: countryCode(String(x.regionNames?.fullName || '').split(',').pop()), address: x.hotelAddress?.street || null,
        lat: Number(x.coordinates?.lat) || null, lng: Number(x.coordinates?.long) || null }));
}
// v0.12: old Hotels.com links (/ho<id>/<slug>/) -> Expedia id by the slug words. Strict: score >= MATCH_MIN and the
// hit's city must be among the slug words (the slug ends with city + country), else null.
export async function expediaBySlug(resi, slugName) {
    const words = tokens(slugName);
    if (words.length < 2) return null;
    const qs = [...new Set([slugName, words.slice(0, -1).join(' ')])];
    let b = null;
    for (const q of qs) {
        const hits = (await expediaSearch(resi, q)).filter((h) => !h.city || tokens(h.city).every((t) => words.includes(t)));
        const hit = best(slugName, null, hits);
        if (hit && (!b || hit.score > b.score)) b = hit;
        if (b && b.score >= MATCH_MIN) break;
    }
    return b && b.score >= MATCH_MIN ? b : null;
}
async function hostelworldSearch(http, q) {
    const r = await http.request(`https://prod.apigee.hostelworld.com/legacy-hwapi-service/2.2/suggestions/?text=${encodeURIComponent(q)}`, { headers: { accept: 'application/json' } });
    return (Array.isArray(r.data) ? r.data : []).filter((x) => x.type === 'property').map((x) => ({ id: String(x.property?.id || x.id), name: x.property?.name || x.name, city: x.city?.name || '', country: countryCode(x.city?.country) }));
}
// Its page address says the state where a town name is used twice: "united_states_of_america/tennessee_springfield".
export function ostrovokPlace(x) {
    const [, town = ''] = String(x.slug || '').split('/'); const country = countryCode(x.country_code || x.country_name_en);
    const state = country === 'US' || country === 'CA' ? [3, 2, 1].map((n) => placeOf({ state: town.split('_').slice(0, n).join(' '), country }).state).find((v) => v && town.split('_').length > stateWords(v)) : null;
    return { country, state: state || null, address: x.hotel_address || null };
}
const stateWords = (state) => (stateName(state) || '').split(' ').length;
async function ostrovokSearch(http, q) {
    const r = await http.request(`https://ostrovok.ru/api/site/multicomplete.json?query=${encodeURIComponent(q)}&locale=en`, { headers: { accept: 'application/json' } });
    return (r.data?.hotels || []).map((x) => ({ id: String(x.otahotel_id), name: x.hotel_name, city: x.region_name_en || x.region_name || '',
        ...ostrovokPlace(x),
        url: `https://ostrovok.ru/hotel/${x.slug}/mid${x.master_id}/${x.otahotel_id}/` }));
}
// Parents go from the town up to the country: ["Springfield", "Ohio", "USA"].
export const holidaycheckPlace = (parents) => { const p = parents || []; const country = countryCode(p[p.length - 1]); return { town: p[0] || null, country, state: placeOf({ state: p[p.length - 2], country }).state }; };
async function holidaycheckSearch(resi, q) {
    const http = resi.client({ country: 'DE' });
    const r = await http.request(`https://www.holidaycheck.de/svc/search-mixer/search?query=${encodeURIComponent(q)}`, { headers: { accept: 'application/json' } });
    return (r.data?.hotels?.entities || []).filter((x) => x.classifier === 'HOTEL').map((x) => ({ id: String(x.id).toLowerCase(), name: x.name, city: (x.parents || []).join(' '), ...holidaycheckPlace(x.parents) }));
}
async function agodaSearch(http, q, tape) {
    const list = await searchAgoda(q, http);
    if (tape && list.raw) tape.set('agoda raw', list.raw);
    return list.map((h) => ({ id: h.hotelId, name: h.name, city: h.city || '', country: h.country || null }));
}

const km = (a, b) => { const R = 6371; const r = (d) => (d * Math.PI) / 180; const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
export { km };

// Returns { targets: [...], report: [{ channel, status, hotelId?, name?, score?, via, message? }] }
// status: matched | not_found | low_confidence | no_name_search | error
export async function autoMatch(query, opts) {
    const seen = {};
    return settle(query, await findAll(query, opts, seen), seen);
}
// A name the sites use for hotels in more than one place. Same words, so the place decides.
function twinsOf(query, seen, said) {
    return Object.values(seen).flatMap((hits) => rankHits([query], hits || [], { area: [], typed: said }).filter((h) => h.score >= 0.9)).map((h) => ({ name: h.name, place: hitPlace(h), exact: true }));
}
// Brands with hotels in dozens of American towns of the same name.
const US_CHAIN = /\b(?:inn|suites|courtyard|motel|super 8|hyatt|hilton|marriott|sheraton|doubletree|best western|la quinta|ramada|radisson|wyndham|westin|aloft|travelodge|howard johnson)\b/i;
// Words of their names that say nothing about which house it is.
const CHAIN_WORDS = new Set(['suites', 'courtyard', 'motel', 'sheraton', 'la', 'quinta', 'wyndham', 'westin', 'aloft', 'howard', 'johnson', 'fairfield', 'towneplace', 'springhill', 'express', 'country', 'embassy', 'homewood', 'home2', 'candlewood', 'staybridge', 'econo', 'lodge', 'red', 'roof', 'knights', 'baymont', 'microtel', 'drury', 'sleep', '6', '8']);
// "Hotel Giraffe Manor, Nairobi, Kenya", "Giraffe Manor, Nairobi, Kenya" and "Giraffe Manor, Kenya" are one choice: the fullest line stays.
const distinct = (lines) => {
    const list = lines.map((l) => ({ l, t: new Set(tokens(l).filter((t) => !CHAIN.includes(t))) }));
    return list.filter((x, i) => !list.some((y, j) => i !== j && [...x.t].every((t) => y.t.has(t)) && (y.t.size > x.t.size || j < i))).map((x) => x.l);
};
const hitPlace = (h) => placeOf({ ...h, city: h.town || h.city }); // HolidayCheck: city = town, region and country in one
/** All sites together must have found one hotel (identity.js). A site with another hotel is left out; when nobody can tell which one is meant, nothing is read. */
export function settle(query, m, seen = {}) {
    if (m.choose) return { ...m, targets: [], canonicalName: null, ask: distinct(m.choose),
        report: m.report.map((x) => (x.status === 'matched' ? { channel: x.channel, status: 'low_confidence', name: x.name, score: x.score, message: `Several hotels fit "${query}"` } : x)) };
    if (!m.targets.length) return m;
    const said = typedPlace(query); const hub = m.hub?.ok ? { name: m.hub.name, score: m.hub.score, place: { ...readAddress(m.hub.page?.detail ? m.hub.page.address : ''), ...(m.hub.geo || {}) } } : null;
    const area = hub ? areaOf(hub.place.address) : null;
    const known = () => { const c = tokens(query).filter((t) => PLACES.has(t)).pop(); return !!c && (!area || area.includes(c)); };
    const r = oneHotel(query, { targets: m.targets, hub, twins: m.renamed ? [] : twinsOf(query, seen, said), known, km, words: tokens, brand: US_CHAIN.test(query), chain: US_CHAIN.test(query) && !m.targets.some((t) => t.place && tokens(query).some((w) => !tokens(t.place.city).includes(w) && !tokens(stateName(t.place.state)).includes(w) && !FRONT.has(w) && !CHAIN.includes(w) && !GENERIC.has(w) && !BRAND.has(w) && !CHAIN_WORDS.has(w))) });
    if (r.ask) r.ask = distinct(r.ask);
    // "Radisson Blu Cardiff Airport", and all that was found is the one in the city.
    const AIRPORT = /airport|a[eé]rop|flughafen|\barpt\b|luchthaven|lufthavn|flygplats|havaliman|空港|공항/i;
    if (!r.ask && /\bairport\b/i.test(query) && r.keep.length && ![hub?.name, hub?.place?.address, ...r.keep.flatMap((t) => [t.matchedHotelName, t.place?.address, t.place?.city])].some((x) => AIRPORT.test(x || ''))) { r.drop = m.targets; r.keep = []; r.noAirport = true; }
    const gone = new Map((r.ask ? m.targets : r.drop).map((t) => [t.channel, t])); const target = new Map(r.keep.map((t) => [t.channel, t]));
    const report = m.report.map((x) => { const t = gone.get(x.channel); return t && x.status === 'matched' ? { channel: x.channel, status: 'low_confidence', name: t.matchedHotelName, score: t.matchConfidence,
        message: r.ask ? `Several hotels fit "${query}"` : r.noAirport ? `"${t.matchedHotelName}" is not an airport hotel` : `${x.channel} has "${lineFor(t.matchedHotelName, t.place || {})}", another hotel than the one found on the other sites` } : x; });
    return { ...m, targets: m.targets.filter((t) => target.has(t.channel)).map((t) => target.get(t.channel)), report, canonicalName: r.ask ? null : m.canonicalName, ask: r.ask, offered: m.offered || [m.candidate, ...Object.values(seen).flat()].filter(Boolean) };
}

// The state or country was typed, and in that town the brand has one hotel only, which carries one more word:
// "Novotel Newcastle, Australia" is the "Novotel Newcastle Beach". Two or more of them: the customer chooses.
export function inTypedPlace(query, seen) {
    const said = typedPlace(query); const line = said?.rest || said?.inCountry; if (!line) return null;
    const want = tokens(line); const groups = [];
    for (const [ch, hits] of Object.entries(seen)) for (const h of hits || []) {
        const place = hitPlace(h); const name = tokens(h.name); const town = tokens(h.town || place.city);
        if (said.state ? place.state !== said.state : place.country !== said.country) continue;
        if (!want.every((t) => name.includes(t) || town.includes(t)) || !want.some((t) => town.includes(t) || name.includes(t) && !BRAND.has(t) && !CHAIN.includes(t))) continue;
        if (!want.some((t) => town.includes(t))) continue;
        // Something of the hotel's own must be there besides the town. Only a brand: then the name starts with it ("Hilton Reno" is not the "Whitney Peak Hotel, Tapestry Collection by Hilton").
        const own = want.filter((t) => !town.includes(t)); if (!own.length || (own.every((t) => CHAIN.includes(t)) && name[0] !== own[0])) continue;
        const more = name.filter((t) => !want.includes(t) && !town.includes(t));
        // "Drury Inn" and "Drury Inn & Suites" are one brand; "Holiday Inn Express" is not "Holiday Inn".
        if (more.some((t) => TYPE.has(t) || (SUBBRAND.has(t) && !(t === 'suites' && /\binn\b/i.test(line)) && t !== 'airport' && t !== 'bay'))) continue;
        const key = name.filter((t) => !CHAIN.includes(t) && !town.includes(t)).sort().join(' ');
        const near = (g) => g.key === key || (place.lat && g.places.some((p) => p.lat && km(p, place) <= 0.5));
        const mine = groups.filter(near); const g = mine[0] || { key, places: [], names: [], sites: new Set() };
        for (const o of mine.slice(1)) { g.places.push(...o.places); g.names.push(...o.names); o.sites.forEach((s) => g.sites.add(s)); groups.splice(groups.indexOf(o), 1); }
        g.places.push(place); g.names.push(h.name); g.sites.add(ch); if (!mine.length) groups.push(g);
    }
    return groups.map((g) => ({ name: g.names[0], city: g.places[0].city || '', place: g.places[0], sites: g.sites.size }));
}

async function findAll(query, opts, seen) {
    const first = await matchOnce(query, { ...opts, seen });
    if (first.canonicalName) return first;
    first.offered = [first.candidate, ...Object.values(seen).flat()].filter(Boolean); // what the sites offered, for "did you mean"
    // Google did not open the hotel for the typed name, but a site did find it: ask Google with that site's name and street.
    // Google's hotel counts only when it stands where the site says (300 m).
    const at = provenHits(query, seen);
    if (at.length && opts.channels.size > 1) {
        const resi = await opts.getResi();
        for (const h of at) {
            let hub = null;
            try { hub = await hubFor(h, resi, opts.tape); } catch (e) { if (e?.name === 'BudgetError') throw e; opts.log?.warning?.(`auto-match google again: ${e.message}`); }
            if (!hub) continue;
            opts.log?.info?.(`${query}: Google lists it as "${hub.name}"`);
            const again = await matchOnce(query, { ...opts, givenHub: { ...hub, query } });
            const have = new Set(again.targets.map((t) => t.channel));
            const kept = first.targets.filter((t) => !have.has(t.channel)); const k = new Set(kept.map((t) => t.channel));
            return { targets: [...again.targets, ...kept], report: again.report.map((x) => (k.has(x.channel) ? first.report.find((y) => y.channel === x.channel) : x)), canonicalName: again.canonicalName, hub: again.hub };
        }
    }
    // Google does not know the typed name. Sites may list the hotel under a longer one ("Victoria Hotel Oslo" = "Scandic Victoria").
    const here = listedAs(query, seen) ? null : inTypedPlace(query, seen);
    if (here?.length > 1 && !first.targets.some((t) => tokens(t.hit?.town || t.hit?.city || t.place?.city).some((w) => tokens(query).includes(w)))) return { ...first, choose: here.map((x) => lineFor(x.name, x.place)) };
    const other = listedAs(query, seen) || (here?.length === 1 && here[0].sites > 1 ? here[0] : null);
    if (!other) return first;
    opts.log?.info?.(`${query}: not listed under this name; ${other.sites} sites list "${other.name}" in ${other.city}`);
    const second = await matchOnce(`${other.name}${tokens(other.name).some((t) => tokens(other.city).includes(t)) ? '' : ` ${other.city}`}`, opts);
    const have = new Set(first.targets.map((t) => t.channel));
    const more = second.targets.filter((t) => !have.has(t.channel)).map((t) => ({ ...t, input: query, matchConfidence: Math.min(t.matchConfidence, 0.75), matchVia: `${t.matchVia}_listed_as` }));
    const got = new Map(more.map((t) => [t.channel, t]));
    const report = first.report.map((x) => (got.has(x.channel) ? { channel: x.channel, status: 'matched', hotelId: got.get(x.channel).hotelId, name: got.get(x.channel).matchedHotelName, score: got.get(x.channel).matchConfidence, via: got.get(x.channel).matchVia } : x));
    return { targets: [...first.targets, ...more], report, canonicalName: more.length ? second.canonicalName : null, hub: second.hub, renamed: true, offered: first.offered };
}

// Sure hits with coordinates (Booking.com, Expedia), one per name.
function provenHits(query, seen) {
    const all = rankHits([query], [...(seen.booking || []), ...(seen.expedia || [])], { area: [], typed: typedPlace(query) }).filter((h) => h.score >= 0.9 && h.lat && h.lng);
    if (all.some((h) => km(h, all[0]) > 0.5)) return []; // two houses fit: no guess
    return [...new Map(all.map((h) => [tokens(h.name).join(' '), h])).values()].slice(0, 1);
}
async function hubFor(h, resi, tape) {
    const head = headName(h.name); const has = tokens(h.name).some((t) => cityWords(h.city).includes(t));
    for (const q of [...new Set([has ? head : `${head} ${h.city}`, h.address ? `${head}, ${h.address}, ${h.city}` : null].filter(Boolean))]) {
        const g = await googleHub(q, resi, { near: h, brief: true, tape });
        if (g.ok && (g.geo ? km(g.geo, h) <= 0.3 : g.proven)) return g; // without coordinates only a full address proof counts
    }
    return null;
}

// Google's "The Gardens Hotel & Residences" covers two listings elsewhere: the hotel and "The Gardens Residences". Without the
// addition the name fits only the hotel. A type the user typed stays.
export const plainNames = (typed, list) => { const T = new Set(tokens(typed)); return [...new Set(list.map((n) => { const p = n.replace(ANNEX, '$1'); return p !== n && tokens(n).some((t) => TYPE.has(t) && !T.has(t)) ? p : n; }))]; };

async function matchOnce(query, { channels, http, getResi, log, tape = null, seen = {}, givenHub = null }) {
    const want = (c) => channels.has(c);
    const report = []; const targets = [];
    const add = (channel, hotelId, extra, { name, score, via, hit = null }) => {
        targets.push({ channel, hotelId: String(hotelId), input: query, extra: extra || {}, hotelName: name || null, hotelUrl: extra?.url || null,
            matchedHotelName: name || null, matchConfidence: score, matchVia: via, linked: !hit, place: hit ? hitPlace(hit) : null });
        report.push({ channel, status: 'matched', hotelId: String(hotelId), name, score, via });
    };
    const miss = (channel, status, message, extra = {}) => report.push({ channel, status, message, ...extra });
    const safe = async (channel, fn) => { try { await fn(); } catch (e) { if (e?.name === 'BudgetError') throw e; log?.warning?.(`auto-match ${channel}: ${e.message}`); miss(channel, 'error', e.message); } };

    const needHub = ['google', 'tripadvisor', 'tripcom', 'booking', 'expedia', ...LOCAL_PARTNERS].some(want);
    const resi = needHub || want('holidaycheck') ? await getResi() : null;
    let hub = givenHub;
    if (needHub && !hub) {
        try { hub = await googleHub(query, resi, { tape }); } catch (e) { if (e?.name === 'BudgetError') throw e; log?.warning?.(`auto-match google: ${e.message}`); hub = { ok: false, error: e.message }; }
    }
    const canon = hub?.ok ? hub.name : null;
    const hubMsg = hub?.error ? `Google search failed (${hub.error})` : hub?.candidate ? `Google's best match "${hub.candidate.name}" scored ${hub.candidate.score} < ${MATCH_MIN}` : 'Google found no hotel for this name';

    // Names, coordinates and address words every channel hit is checked against. Booking and Expedia hits that sit on
    // Google's coordinates add their own spelling of the hotel name for the channels that give no coordinates.
    const names = hub?.ok ? plainNames(query, hub.names) : [];
    const ctx = { geo: hub?.ok && hub.score >= 0.8 ? hub.geo : null, place: hub?.ok ? hub.place : [], area: hub?.ok ? areaOf(hub.page.detail ? hub.page.address : '') : [], typed: typedPlace(query),
        at: hub?.ok && hub.page.detail ? { ...readAddress(hub.page.address), ...(hub.score >= 0.8 ? hub.geo : {}) } : null };
    const learn = (b) => { if (b && b.score >= 0.9 && b.distanceKm != null && b.distanceKm <= 0.2) ctx.area.push(...tokens(b.city).filter((t) => !COMMON.has(t)));
        if (b && b.score >= 0.9 && b.distanceKm != null && b.distanceKm <= 0.2) for (const n of plainNames(query, [b.name, headName(b.name)])) if (tokens(n).length >= 2 && !names.includes(n)) names.push(n); };
    const learned = [];
    const jobs = [];
    if (want('google')) jobs.push(safe('google', async () => {
        if (hub?.ok) add('google', hub.cid, { hotelName: hub.name }, { name: hub.name, score: hub.score, via: 'google_search' });
        else miss('google', hub?.error ? 'error' : hub?.candidate ? 'low_confidence' : 'not_found', hubMsg);
    }));
    if (want('tripadvisor')) jobs.push(safe('tripadvisor', async () => {
        if (!hub?.ok) return miss('tripadvisor', 'not_found', `TripAdvisor is matched through Google: ${hubMsg}`);
        let ta = hub.page.tripadvisor; let via = 'google_partner_link';
        if (!ta) { let ids = await googleReviewsOf(hub.http, hub.entity, TA_SRC, tape); if (!ids.length) ids = await googleReviewsOf(resi.client({ country: 'US' }), hub.entity, TA_SRC, tape); if (ids.length) { ta = { id: ids[0][0] }; via = 'google_partner_reviews'; } }
        if (!ta) return miss('tripadvisor', 'not_found', `Google shows no TripAdvisor listing for "${hub.name}"`);
        add('tripadvisor', ta.id, ta.geoId ? { url: `https://www.tripadvisor.com/Hotel_Review-g${ta.geoId}-d${ta.id}`, geoId: ta.geoId } : {}, { name: hub.name, score: hub.score, via });
    }));
    if (want('tripcom')) jobs.push(safe('tripcom', async () => {
        if (!hub?.ok) return miss('tripcom', 'not_found', `Trip.com is matched through Google: ${hubMsg}`);
        let ids = await googleReviewsOf(hub.http, hub.entity, TRIP_SRC, tape); if (!ids.length && !hub.page.tripcomIds.length) ids = await googleReviewsOf(resi.client({ country: 'US' }), hub.entity, TRIP_SRC, tape); let via = 'google_partner_reviews';
        if (!ids.length && hub.page.tripcomIds.length === 1) { ids = hub.page.tripcomIds; via = 'google_partner_link'; }
        if (!ids.length) return miss('tripcom', 'not_found', `Google shows no Trip.com listing for "${hub.name}"`);
        add('tripcom', ids[0][0], {}, { name: hub.name, score: hub.score, via });
    }));
    if (want('booking')) learned.push(safe('booking', async () => {
        // Booking direct needs Booking's hotel id; Google's Booking.com offer link has it (dest_type=hotel). Only a single,
        // unambiguous id is used. Otherwise Booking.com reviews still come through the Agoda pool (if Agoda matches).
        const ids = hub?.ok ? hub.page.bookingIds : [];
        if (ids.length === 1 || (ids.length > 1 && ids[0][1] >= 2 * ids[1][1])) return add('booking', ids[0][0], {}, { name: hub.name, score: hub.score, via: 'google_partner_link' });
        // v0.10: Booking's own search (GraphQL autocomplete + result list), scored like every other channel.
        const bk = resi.client({ country: 'US', tries: 5, altCountry: 'GB' }); let b = null;
        for (const q of [...new Set([query, canon, englishName(query), localName(query)].filter(Boolean))]) {
            const hits = await asked(tape, `booking ${q}`, () => searchBooking(bk, q)); (seen.booking ||= []).push(...hits);
            const hit = best(query, names, hits, ctx);
            if (hit && (!b || hit.score > b.score)) b = hit;
            if (b && b.score >= MATCH_MIN) break;
        }
        learn(b);
        if (b && b.score >= MATCH_MIN) add('booking', b.id, b.url ? { url: b.url } : {}, { name: b.name, score: b.score, via: 'booking_search', hit: b });
        else miss('booking', b ? 'low_confidence' : 'not_found', b ? `Best Booking.com match "${b.name}"${b.city ? ` (${b.city})` : ''} scored ${b.score}; Booking.com reviews come via Agoda if Agoda matches` : 'No Booking.com hotel found; Booking.com reviews come via Agoda if Agoda matches');
    }));
    if (want('expedia')) learned.push(safe('expedia', async () => {
        // The typeahead sometimes answers with places only; the hotel name + "hotel" usually brings the hotel up.
        let b = null;
        for (const q of [...new Set([query, canon, englishName(query), localName(query), `${canon || query} hotel`].filter(Boolean))]) {
            const hits = await asked(tape, `expedia ${q}`, () => expediaSearch(resi, q)); (seen.expedia ||= []).push(...hits);
            const hit = best(query, names, hits, ctx);
            if (hit && (!b || hit.score > b.score)) b = hit;
            if (b && b.score >= MATCH_MIN) break;
        }
        learn(b);
        const ids = hub?.ok ? hub.page.expediaIds : [];
        let hubId = ids.length && (ids.length === 1 || ids[0][1] >= 2 * ids[1][1]) ? ids[0][0] : null; // Google's Expedia offer link, if unambiguous
        if (hubId && linkedElsewhere(query, (seen.expedia || []).find((x) => x.id === hubId), hub.geo)) hubId = null;
        if (b && (b.score >= MATCH_MIN || (hubId && b.id === hubId))) add('expedia', b.id, {}, { name: b.name, score: hubId && b.id === hubId ? Math.max(b.score, 0.95) : b.score, via: 'expedia_search', hit: b });
        else if (hubId) add('expedia', hubId, {}, { name: hub.name, score: hub.score, via: 'google_partner_link' });
        else miss('expedia', b ? 'low_confidence' : 'not_found', b ? `Best Expedia match "${b.name}" scored ${b.score}` : 'No Expedia hotel found');
    }));
    // Booking.com and Expedia answer side by side: what the later one taught us (another spelling at the same spot) can settle the earlier one.
    const again = Promise.all(learned).then(() => { for (const [ch, extra] of [['booking', (b) => (b.url ? { url: b.url } : {})], ['expedia', () => ({})]]) {
        const at = report.findIndex((r) => r.channel === ch && r.status === 'low_confidence'); if (at < 0 || !seen[ch]?.length) continue;
        const b = best(query, names, seen[ch], ctx); if (!b || b.score < MATCH_MIN) continue;
        report.splice(at, 1); add(ch, b.id, extra(b), { name: b.name, score: b.score, via: `${ch}_search`, hit: b });
    } });
    jobs.push(again);
    const simple = [
        ['agoda', (q) => agodaSearch(http, q, tape), (b) => [b.id, {}]],
        ['hostelworld', (q) => hostelworldSearch(http, q), (b) => [b.id, {}]],
        ['ostrovok', (q) => ostrovokSearch(http, q), (b) => [b.id, { url: b.url }]],
        ['holidaycheck', (q) => holidaycheckSearch(resi, q), (b) => [b.id, { url: `https://www.holidaycheck.de/hi/x/${b.id}` }]],
    ];
    for (const [ch, ask, toId] of simple) {
        const search = (q) => asked(tape, `${ch} ${q}`, () => ask(q));
        if (!want(ch)) continue;
        jobs.push(safe(ch, async () => {
            const found = await search(query); seen[ch] = found;
            await Promise.all(learned);
            let b = best(query, names, found, ctx);
            // Not found under the typed name: ask once more with Google's name for the hotel.
            const other = names.find((n) => tokens(n).join(' ') !== tokens(query).join(' '));
            if ((!b || b.score < MATCH_MIN) && other) { seen[ch].push(...await search(headName(other))); const b2 = best(query, names, seen[ch], ctx); if (b2) b = b2; }
            // Still nothing: the city in English or in its own language.
            for (const q of [englishName(query), localName(query)]) if (q !== query && (!b || b.score < MATCH_MIN)) {
                seen[ch].push(...await search(q)); const b3 = best(query, names, seen[ch], ctx); if (b3) b = b3;
            }
            if (!b) return miss(ch, 'not_found', `No ${ch} hotel found`);
            if (b.score < MATCH_MIN) return miss(ch, 'low_confidence', `Best ${ch} match "${b.name}"${b.city ? ` (${b.city})` : ''} scored ${b.score} < ${MATCH_MIN}`, { name: b.name, score: b.score });
            const [hid, extra] = toId(b);
            add(ch, hid, extra, { name: b.name, score: b.score, via: `${ch}_search`, hit: b });
        }));
    }
    const local = LOCAL_PARTNERS.filter(want);
    if (local.length) jobs.push((async () => {
        if (!hub?.ok) { for (const ch of local) miss(ch, 'no_name_search', `${ch} is matched through Google (hotels in Japan only): ${hubMsg}`); return; }
        if (!isJapan(hub.page.address)) {
            for (const ch of local) miss(ch, 'no_name_search', ch === 'traveloka' ? `Traveloka has no name search; Google lists it only for some hotels in Japan. Add the Traveloka hotel URL or traveloka:<id>` : `${ch} lists hotels in Japan only${hub.page.address ? ` ("${hub.name}" is in ${hub.page.address.split(',').pop().trim()})` : ''}`);
            return;
        }
        let ids = null;
        try { ids = await localPartners(hub, resi, tape); } catch (e) { if (e?.name === 'BudgetError') throw e; log?.warning?.(`auto-match japan partners: ${e.message}`); for (const ch of local) miss(ch, 'error', e.message); return; }
        for (const ch of local) {
            if (ids?.[ch]) add(ch, ids[ch], {}, { name: hub.name, score: hub.score, via: 'google_partner_link' });
            else miss(ch, 'not_found', `Google (Japan) shows no ${ch} offer for "${hub.name}"; add its hotel URL or ${ch}:<id> to include it`);
        }
    })());
    for (const ch of NO_NAME_SEARCH) if (want(ch)) miss(ch, 'no_name_search', `${ch} has no name search here; add its hotel URL or ${ch}:<id> to include it`);
    await Promise.all([...learned, ...jobs]);
    return { targets, report, canonicalName: canon, hub, candidate: hub?.candidate || null, hubError: hub?.error || null };
}
