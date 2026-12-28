// One hotel per typed name. A matching name says nothing about WHICH hotel of that name a site means: there is a "Hampton Inn
// Springfield" in Tennessee, Ohio, Illinois and more. Here the places the sites give (country, state, coordinates, street) are
// compared, so that one result never holds two hotels. When nobody can tell, the customer is asked and nothing is read.

const US = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
const CA = { AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick', NL: 'Newfoundland and Labrador', NS: 'Nova Scotia', ON: 'Ontario', PE: 'Prince Edward Island', QC: 'Quebec', SK: 'Saskatchewan', YT: 'Yukon' };
const AU = { NSW: 'New South Wales', VIC: 'Victoria', QLD: 'Queensland', TAS: 'Tasmania', ACT: 'Australian Capital Territory' };
const STATES = { US, CA, AU };
const plain = (s) => String(s || '').toLowerCase().replace(/ß/g, 'ss').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// "ohio" -> ["US-OH"]. "victoria" is a town in Canada more often than a state, so Australian names count only with their country.
const STATE_BY_NAME = new Map(Object.entries({ US, CA }).flatMap(([cc, list]) => Object.entries(list).map(([code, name]) => [plain(name), `${cc}-${code}`])));
STATE_BY_NAME.set('washington state', 'US-WA'); STATE_BY_NAME.set('washington dc', 'US-DC'); STATE_BY_NAME.set('washington d c', 'US-DC');
export const stateName = (state) => { const [cc, code] = String(state || '').split('-'); return STATES[cc]?.[code] || null; };
const stateIn = (text, cc) => {
    const t = plain(text); if (!t) return null;
    if (cc && STATES[cc]) { const hit = Object.entries(STATES[cc]).find(([code, name]) => plain(name) === t || code.toLowerCase() === t); return hit ? `${cc}-${hit[0]}` : null; }
    return cc ? null : STATE_BY_NAME.get(t) || null;
};

// ---------- countries ----------
const COUNTRY = (() => {
    const out = new Map(); const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (const lang of ['de', 'en']) { // English last: it wins where two languages share a word
        const names = new Intl.DisplayNames([lang], { type: 'region', fallback: 'none' });
        // Old and double codes (UK, FX, DD, SU) point to the code in use.
        for (const a of A) for (const b of A) { const n = names.of(a + b); if (n && Intl.getCanonicalLocales(`und-${a}${b}`)[0] === `und-${a}${b}` && !/^(EU|EZ|UN|XA|XB|QO|ZZ)$/.test(a + b) && (!out.has(plain(n)) || lang === 'en')) out.set(plain(n), a + b); }
    }
    for (const [n, cc] of Object.entries({ usa: 'US', us: 'US', 'united states of america': 'US', 'vereinigte staaten von amerika': 'US', uk: 'GB', 'great britain': 'GB', grossbritannien: 'GB', england: 'GB', scotland: 'GB', wales: 'GB', 'northern ireland': 'GB',
        uae: 'AE', turkey: 'TR', turkiye: 'TR', 'czech republic': 'CZ', czechia: 'CZ', tschechien: 'CZ', 'south korea': 'KR', korea: 'KR', 'republic of korea': 'KR', 'hong kong': 'HK', 'hong kong sar china': 'HK', hongkong: 'HK', macau: 'MO', macao: 'MO', holland: 'NL', 'the netherlands': 'NL',
        'russian federation': 'RU', 'viet nam': 'VN', 'ivory coast': 'CI', palestine: 'PS', 'palestinian territory': 'PS', 'myanmar': 'MM', burma: 'MM', 'cape verde': 'CV', macedonia: 'MK', 'north macedonia': 'MK', swaziland: 'SZ', 'bosnia and herzegovina': 'BA', 'trinidad and tobago': 'TT', 'antigua and barbuda': 'AG', 'st lucia': 'LC', 'saint lucia': 'LC', 'dominikanische republik': 'DO', 'republic of ireland': 'IE' })) out.set(n, cc);
    return out;
})();
// Two codes for what sites also call one country, or where they disagree about the border.
const TOGETHER = [['CN', 'HK', 'MO', 'TW'], ['US', 'PR', 'VI', 'GU', 'AS', 'MP'], ['FR', 'GP', 'MQ', 'RE', 'GF', 'PF', 'NC', 'MF', 'BL', 'YT', 'PM', 'WF'], ['NL', 'AW', 'CW', 'SX', 'BQ', 'MF'], ['GB', 'IM', 'JE', 'GG', 'GI', 'BM', 'KY', 'VG', 'TC', 'AI', 'MS', 'FK'], ['IL', 'PS'], ['RU', 'UA'], ['CY', 'TR'], ['MA', 'EH'], ['RS', 'XK'], ['DK', 'FO', 'GL'], ['FI', 'AX'], ['NO', 'SJ']];
export const countryCode = (v) => {
    const s = String(v || '').trim(); if (!s) return null;
    if (/^[a-z]{2}$/i.test(s) && !/^(uk|us)$/i.test(s)) return s.toUpperCase();
    return COUNTRY.get(plain(s.replace(/_/g, ' '))) || null;
};
const sameCountry = (a, b) => a === b || TOGETHER.some((g) => g.includes(a) && g.includes(b));
const countryName = (cc) => { try { return cc ? new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) : null; } catch { return null; } };

// ---------- where a listing is ----------
/** Address as Google writes it: US addresses come without the country ("..., Springfield, OH 62703"). */
export function readAddress(address) {
    const parts = String(address || '').split(/,|\s[-–]\s/).map((x) => x.trim()).filter(Boolean);
    if (!parts.length) return {};
    let country = parts.length > 1 ? countryCode(parts[parts.length - 1].length > 2 ? parts[parts.length - 1] : '') : null;
    const rest = country ? parts.slice(0, -1) : parts; const last = rest[rest.length - 1] || '';
    const m = /^([A-Z]{2,3})\s+(\d{5}(?:-\d{4})?|[A-Z]\d[A-Z]\s?\d[A-Z]\d|\d{4})$/.exec(last); let state = null; let city = null;
    if (m) {
        const cc = /^\d{5}/.test(m[2]) ? 'US' : /^[A-Z]/.test(m[2]) ? 'CA' : null;
        if (cc && STATES[cc][m[1]] && (!country || country === cc)) { country = cc; state = `${cc}-${m[1]}`; city = rest[rest.length - 2] || null; }
    } else if (country === 'AU') { const a = /\b(NSW|VIC|QLD|TAS|ACT)\s+\d{4}$/.exec(last); if (a) state = `AU-${a[1]}`; }
    if (rest.length < 2) city = null;
    return { country, state, city, address };
}

/** One shape for what every site says about where its hotel is. */
export function placeOf(h) {
    if (!h) return {};
    let city = String(h.city || '').trim(); let country = countryCode(h.country || h.cc); let state = /^(US|CA|AU)-[A-Z]{2,3}$/.test(h.state || '') ? h.state : null;
    const m = /^(.*?)\s*\(([^)]+)\)$/.exec(city); // "Springfield (TN)", "Harrisburg (Pennsylvania)"
    if (m && !state) { state = stateIn(m[2], country) || (!country && /^[A-Z]{2}$/.test(m[2]) && US[m[2]] ? `US-${m[2]}` : null); if (state) city = m[1]; }
    if (!state && h.state) state = stateIn(h.state, country);
    if (state && !country) country = state.slice(0, 2);
    const lat = Number(h.lat) || null; const lng = Number(h.lng) || null;
    return { city: city || null, state, country, address: h.address || null, ...(lat && lng ? { lat, lng } : {}) };
}

/** The state or country at the end of the typed line: "Hampton Inn Springfield, Ohio", "... Springfield OH". */
export function typedPlace(typed) {
    const raw = String(typed || '').trim(); const words = raw.split(/[\s,]+/).filter(Boolean);
    const code = /[\s,]([A-Z]{2})$/.exec(raw)?.[1];
    // "LA" is Los Angeles for most people; two capitals say nothing in a line written in capitals.
    if (code && raw !== raw.toUpperCase() && words.length > 2) for (const cc of ['US', 'CA']) if (STATES[cc][code] && (code !== 'LA' || /,\s*LA$/.test(raw))) return { state: `${cc}-${code}`, country: cc, rest: raw.replace(/[\s,]+[A-Z]{2}$/, '') };
    // "... Lafayette LA" may be either, but it is not in Indiana.
    if (code === 'LA' && raw !== raw.toUpperCase() && words.length > 2) return { country: 'US', states: ['US-LA', 'US-CA'] };
    for (const n of [4, 3, 2, 1]) {
        if (words.length < n + 2) continue;
        const tail = plain(words.slice(-n).join(' ')); const rest = () => raw.replace(new RegExp(`(?:[\\s,]+[^\\s,]+){${n}}[\\s,]*$`), '');
        const country = countryCode(tail.length > 2 || /^(uk|us)$/.test(tail) ? tail : '');
        const before = country === 'US' || country === 'CA' ? typedPlace(rest()) : null;
        if (before?.state?.startsWith(country)) return before;
        // City and state share these names: nothing is cut off, and only "Washington state" / "Washington DC" are clear.
        const state = tail === 'washington' ? null : STATE_BY_NAME.get(tail);
        if (state && country) return { state, country: state.slice(0, 2), orCountry: country, words: tail }; // Georgia
        if (state) return { state, country: state.slice(0, 2), words: tail, ...(['new york', 'quebec', 'washington dc', 'washington d c', 'district of columbia'].includes(tail) ? {} : { rest: rest() }) };
        if (country) return { country, words: tail, inCountry: rest() };
    }
    return null;
}
/** The listing is in another state or country than the typed one. A state word in the hotel's own name ("Rosewood Hotel Georgia") says nothing. */
export function againstTyped(tp, p, name = '') {
    if (!tp || !p) return false;
    if (tp.words && ` ${plain(name)} `.includes(` ${tp.words} `)) return false;
    if (tp.orCountry && p.country && sameCountry(tp.orCountry, p.country)) return false;
    if (tp.country && p.country && !sameCountry(tp.country, p.country)) return true;
    if (tp.states) return !!p.state && !tp.states.includes(p.state);
    return !!(tp.state && p.state && tp.state !== p.state);
}

const FAR = 3; // km: the same limit as in match.js
const street = (a) => { const t = plain(String(a || '').split(/,|\s[-–]\s/).slice(0, 2).join(' ')).split(' '); return { no: t.filter((x) => /^\d+[a-z]?$/.test(x)), words: t.filter((x) => x.length > 3 && !/^\d/.test(x) && !/^(street|road|avenue|strasse|calle|boulevard|drive|north|south|east|west|hotel|highway|ulitsa)$/.test(x)) }; };
const sameStreet = (a, b) => { const x = street(a); const y = street(b); return x.no.some((n) => y.no.includes(n)) && x.words.some((w) => y.words.includes(w)); };
const BRAND_WORDS = /^(hotels?|resort|marriott|hilton|wyndham|radisson|carlson|choice|suites|conference|center|area|near|downtown|collection|autograph|curio|tapestry|vignette)$/;
// Only who runs it, never which branch it is.
const OWNER_WORDS = /^(hotels?|resort|marriott|hilton|wyndham|radisson|carlson|choice|suites|inn|area|near|collection|autograph|curio|tapestry|vignette)$/;
const cityWords = (s) => plain(s).split(' ');
/** What two places say about each other: 'other' = two hotels; else the strongest proof that they are one. */
export function compare(a, b, km, words = cityWords) { // words: match.js gives its own, which know that Athen is Athens
    if (!a || !b) return { proof: 'name_only', distanceKm: null };
    if (a.lat && b.lat) { const d = km(a, b); return d > FAR ? { proof: 'other', distanceKm: d } : { proof: 'coordinates', distanceKm: d }; }
    if (a.country && b.country && !sameCountry(a.country, b.country)) return { proof: 'other', distanceKm: null };
    if (a.state && b.state && a.state !== b.state) return { proof: 'other', distanceKm: null };
    if (a.address && b.address && sameStreet(a.address, b.address)) return { proof: 'address', distanceKm: null };
    const [ca, cb, aa, ab] = [a.city, b.city, a.address, b.address].map((x) => words(x || '').filter((w) => w.length > 2 && !/^\d/.test(w)));
    if (ca.some((w) => cb.includes(w) || ab.includes(w)) || cb.some((w) => aa.includes(w))) return { proof: 'city', distanceKm: null };
    return { proof: 'name_only', distanceKm: null };
}
const add = (a, b) => ({ city: a.city || b.city, state: a.state || b.state, country: a.country || b.country, address: a.address || b.address, lat: a.lat || b.lat, lng: a.lat ? a.lng : b.lng });

/** "Hampton Inn Springfield, Ohio": a line the customer can paste back. */
export function lineFor(name, p) {
    const has = (w) => w && ` ${plain(name)} `.includes(` ${plain(w)} `);
    const tail = p.state ? stateName(p.state) : countryName(p.country);
    return [name, has(p.city) ? null : p.city, has(tail) ? null : tail].filter(Boolean).join(', ');
}

/**
 * Checks that all matches of one typed name are one hotel.
 * targets: [{ channel, matchedHotelName, matchConfidence, place, linked }]; linked = Google's own link, so where Google's hotel is.
 * hub: { place, score } of Google's hotel, or null. twins: other hits of the same name [{ name, place }] the sites offered.
 * -> { keep, drop: [target], ask: [line] | null }
 */
export function oneHotel(typed, { targets, hub = null, twins = [], known = () => false, km, words = cityWords, chain = false, brand = chain }) {
    const tp = typedPlace(typed);
    const drop = []; let left = [];
    const hubAgainst = hub && againstTyped(tp, hub.place, hub.name);
    for (const t of targets) ((t.linked ? hubAgainst : againstTyped(tp, t.place, t.matchedHotelName)) ? drop : left).push(t);
    let anchor = hub && !hubAgainst ? hub.place : null;
    const own = left.filter((t) => !t.linked);
    // In the USA a line without its state would be asked about again, so it is offered only when nothing better is there.
    const lines = (all) => { const list = all.some((x) => x.place?.state) ? all.filter((x) => x.place?.state || x.place?.country !== 'US') : all; return linesOf(list); };
    const linesOf = (list) => [...new Map(list.filter((x) => x.place?.state || x.place?.country || x.place?.city).map((x) => { const l = lineFor(x.name || x.matchedHotelName, x.place); return [plain(l), l]; })).values()];
    const other = (a, b) => compare(a, b, km, words).proof === 'other';
    // Google was not sure (below 0.8) and a site has exactly the typed name in another place: nobody can tell.
    if (anchor && hub.score < 0.8) {
        const exact = own.filter((t) => t.matchConfidence >= 0.95 && other(t.place, anchor));
        if (exact.length) return { keep: [], drop: targets, ask: lines([...exact, { name: hub.name, place: anchor }]) };
    }
    // The same name in another state or country, and no state typed: "Hampton Inn Springfield". A well-known city needs no state.
    if (!tp?.state && !known(typed, anchor)) {
        // Google's hotel stands in the typed town; a listing in a town nobody typed is no rival ("Holiday Inn Cambridge" in Glenwood Springs).
        const inTown = (p) => !!(p?.city || p?.address) && words(p.city || p.address).some((w) => words(typed).includes(w));
        const rival = (x) => !againstTyped(tp, x.place, x.name) && !(anchor && inTown(anchor) && x.place?.city && !inTown(x.place));
        const places = [...own.filter((t) => !anchor || !inTown(anchor) || !t.place?.city || inTown(t.place)), ...twins.filter(rival), ...(anchor ? [{ name: hub.name, place: anchor }] : [])].filter((x) => x.place?.country || x.place?.state);
        const far = places.find((x, i) => places.slice(0, i).some((y) => (x.place.state && y.place.state && x.place.state !== y.place.state) || (x.place.country && y.place.country && !sameCountry(x.place.country, y.place.country))));
        if (far && (anchor ? places.some((x) => x.exact && other(x.place, anchor)) : true)) return { keep: [], drop: targets, ask: lines(places) };
    }
    if (!anchor) {
        const placed = own.filter((t) => t.place);
        for (let i = 0; i < placed.length; i++) for (let j = 0; j < i; j++) if (other(placed[i].place, placed[j].place)) return { keep: [], drop: targets, ask: lines(placed) };
        // A state was typed, and this listing says only "Auburn, United States": nobody can compare it.
        if (tp?.state && placed.length && placed.every((t) => !t.place.state)) return { keep: [], drop: targets, ask: null };
        // Google shows no hotel for a chain and a town without its state: other towns of that name may have one too.
        if (chain && !tp?.state && placed.some((t) => t.place.state?.startsWith('US')) && !known(typed, null)) return { keep: [], drop: targets, ask: lines(placed) };
        anchor = placed.sort((a, b) => (b.place.lat ? 1 : 0) - (a.place.lat ? 1 : 0)).reduce((a, t) => (a ? add(a, t.place) : t.place), null);
    } else {
        // Google gives no state for some addresses: a hit on its spot fills it in, so that sites without coordinates can be checked.
        for (const t of own) if (t.place?.lat && anchor.lat && km(t.place, anchor) <= 0.5) anchor = add(anchor, t.place);
    }
    // Two branches of the chain in one town: "Holiday Inn Express Fargo - West Acres" and "... Fargo SW - Medical Center".
    // One is proven by its spot, the other one only by the town. Each has a word of its own: nobody can tell which one was typed.
    if (brand && anchor && !(hub && hubAgainst)) {
        const branch = (n, p) => words(String(n || '').replace(/\barpt\b/gi, 'airport')).filter((w) => w.length > 3 && !/^\d/.test(w) && !OWNER_WORDS.test(w) && ![typed, p?.city, stateName(p?.state)].some((x) => words(x || '').includes(w)));
        const byTown = (t) => compare(t.place, anchor, km, words).proof === 'city';
        const spot = own.filter((t) => ['coordinates', 'address'].includes(compare(t.place, anchor, km, words).proof));
        const here = [hub ? branch(hub.name, anchor) : [], ...spot.map((t) => branch(t.matchedHotelName, t.place))].flat();
        const mine = (t) => branch(t.matchedHotelName, t.place).filter((w) => !words(anchor.address || '').includes(w));
        const beside = own.filter((t) => { const w = mine(t); return here.length && w.length && byTown(t) && !w.some((x) => here.includes(x)); });
        if (beside.length) { const one = spot.find((t) => branch(t.matchedHotelName, t.place).length); return { keep: [], drop: targets, ask: lines([one ? { ...one, place: add(anchor, one.place) } : { name: hub.name, place: anchor }, ...beside]) }; }
        // Without Google: "Super 8 Amarillo" on the map and "Super 8 Amarillo West" somewhere in the town may be two hotels. The one on the map is read.
        if (!hub && spot.length) { const doubt = own.filter((t) => byTown(t) && !!mine(t).length !== !!here.length); drop.push(...doubt); left = left.filter((t) => !doubt.includes(t)); }
    }
    const keep = [];
    for (const t of left) {
        if (t.linked) { keep.push({ ...t, place: anchor, proof: 'google', distanceKm: null }); continue; }
        const c = compare(t.place, anchor, km, words);
        if (c.proof === 'other') { drop.push(t); continue; }
        // A chain's branch in the next town, listed without coordinates: "Residence Inn Rocklin Roseville" beside "Residence Inn Roseville".
        // It has a word that no other site, no address and no typed word knows.
        if (brand && !t.place?.lat && ['city', 'name_only'].includes(c.proof) && left.length > 2) {
            const have = new Set([typed, hub?.name, anchor.address, ...left.filter((x) => x !== t).map((x) => `${x.matchedHotelName} ${x.place?.address || ''}`)].flatMap((x) => words(x || '')));
            if (words(t.matchedHotelName).some((w) => w.length > 3 && !have.has(w) && !BRAND_WORDS.test(w))) { drop.push(t); continue; }
        }
        // Another town, and a word nobody else has: "Comfort Inn Lancaster - Rockvale Outlets" beside "Comfort Inn Lancaster County".
        if (c.proof === 'name_only' && t.place?.city && anchor?.city && (hub || brand)) { const have = new Set([typed, hub?.name, anchor.address].flatMap((x) => [...plain(x).split(' '), ...words(x || '')])); if (words(t.matchedHotelName).some((w) => w.length > 3 && !have.has(w) && !/^(hotel|hotels|resort|marriott|hilton|wyndham|radisson)$/.test(w))) { drop.push(t); continue; } }
        // In the USA every chain has a dozen towns of the same name: a state that no one can compare is no proof.
        if (c.proof === 'name_only' && t.place?.country === 'US' && !t.place.state && anchor?.state) { drop.push(t); continue; }
        keep.push({ ...t, proof: own.length === 1 && !hub ? 'name_only' : c.proof, distanceKm: c.distanceKm });
    }
    return { keep, drop, ask: null };
}
