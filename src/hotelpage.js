// A hotel's own page + its city -> that one hotel on Google, or a free answer that says what is missing. Nothing is guessed:
// 1. Google's "Website" button of the hotel leads to the pasted page, its name fits, and it stands in the typed city; or
// 2. a second proof is there: the page gives the street or the coordinates of Google's hotel. Needed when several hotels share the
//    website, when the name differs, and when the city is missing or unclear.
// Everything else is only offered to the customer, with a link that settles it.
import { cidFromEntity } from './channels/google.js';
import { compare, readAddress, stateName, typedPlace, againstTyped, countryCode } from './identity.js';
import { areaOf, headName, isCommonWord, km, matchScore, openGoogle, ownWords, tokens } from './match.js';
import { codedWords, domain, domainWords, host, isPublic, linkNames, readSite, sameSite, segs } from './site.js';

export const MAX_SEARCHES = 3; export const MAX_CARDS = 10; // each opened Google page costs us money, found or not
const NEAR_KM = 0.3;
const NOISE = /\b(official (web)?site|official|best rates?|book (now|direct|online)|home ?page|home|welcome to|luxury|modern|\d[- ]stars?|hotel booking|site officiel|(?:h[oô]tel )?\d (?:étoiles|sterne|estrellas|stelle)|all - all)\b/gi;
const LOOKS_HOTEL = /hotel|resort|\binn\b|suites|palace|riad|hilton|marriott|hyatt|ryokan|hostel|ibis|novotel|lodge|villa|ホテル|旅館|فندق|h[oô]tel/i;
const plainText = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const clean = (s) => String(s || '').replace(NOISE, ' ').replace(/,\s*hotel in .*$/i, '').replace(/\s+/g, ' ').replace(/^[\s,.:-]+|[\s,.:-]+$/g, '').trim();
export const entityUrl = (entity) => `https://www.google.com/travel/hotels/entity/${entity}`;
/** A link we offered for a choice: the customer has seen the hotel and pasted it back. */
export const chosenEntity = (url) => /^https?:\/\/www\.google\.[a-z.]+\/travel\/hotels\/(?:[^/]+\/)?entity\/(C[A-Za-z0-9_-]{10,})/.exec(String(url))?.[1] || null;

// Cities people write in another language than Google's address does. Each line is one city.
const CITY_NAMES = `gothenburg goteborg|copenhagen kobenhavn|cologne koln|munich munchen|nuremberg nurnberg|vienna wien|geneva geneve genf|zurich zuerich|brussels bruxelles brussel|antwerp antwerpen anvers|bruges brugge|ghent gent gand|the hague=den haag|lisbon lisboa|seville sevilla|florence firenze|venice venezia|rome roma|milan milano|naples napoli|turin torino|genoa genova|padua padova|prague praha|warsaw warszawa|krakow cracow|athens athina|thessaloniki salonica|bucharest bucuresti|belgrade beograd|moscow moskva москва|saint petersburg=st petersburg=санкт петербург|kyiv kiev|havana habana|mexico city=ciudad de mexico|marrakech marrakesh مراكش|fes fez فاس|casablanca الدار البيضاء|tangier tanger طنجة|cairo القاهرة|alexandria الإسكندرية|dubai دبي|abu dhabi=أبوظبي=أبو ظبي|sharjah الشارقة|doha الدوحة|riyadh الرياض|jeddah jiddah جدة|makkah mecca مكة|madinah medina المدينة المنورة|amman عمان|beirut بيروت|kuwait city=الكويت|manama المنامة|muscat مسقط|istanbul اسطنبول إسطنبول|seoul 서울|busan 부산|jeju 제주|tokyo 東京|osaka 大阪|kyoto 京都|sapporo 札幌|fukuoka 福岡|nagoya 名古屋|yokohama 横浜|hakone 箱根|beijing 北京|shanghai 上海|guangzhou canton 广州|shenzhen 深圳|hong kong=香港|taipei 台北|macau macao 澳門|bangkok กรุงเทพ|ho chi minh=saigon|mumbai bombay|chennai madras|kolkata calcutta|bengaluru bangalore`
    .split('|').map((x) => (x.includes('=') ? x.split('=') : / المنورة| البيضاء/.test(x) ? x.replace(/ (?=المنورة|البيضاء)/, '_').split(' ').map((y) => y.replace('_', ' ')) : x.split(' ')).map(plainText));
/** "Gothenburg" -> also "goteborg"; the rest of what was typed (state, country) stays. */
const otherNames = (city) => { const [first, ...rest] = String(city).split(/[,،]/); const k = plainText(first); return (CITY_NAMES.find((l) => l.includes(k)) || []).filter((n) => n !== k && /^[a-z ]+$/.test(n)).map((n) => [n, ...rest].join(',')); };

/** yes; part = only some of the typed words, or nothing to compare; no = the hotel stands elsewhere. */
export function cityFits(city, name, address, more = '') {
    const own = fitsAs(city, name, address, more);
    return own !== 'yes' && otherNames(city).some((c) => fitsAs(c, name, address, more) === 'yes') ? 'yes' : own;
}
function fitsAs(city, name, address, more) {
    let raw = String(city || '').trim();
    if (!raw) return 'part';
    const at = readAddress(address);
    // "Moses Lake, Washington", "Kingston, New York": alone the word may also be the city, the address tells.
    const st = { 'US-WA': 'washington', 'US-NY': 'new york' }[at.state];
    if (st) raw = raw.replace(new RegExp(`^(.*[^\\s,])\\s*,\\s*${st}$`, 'i'), `$1, ${at.state.slice(3)}`);
    const said = typedPlace(`Zzq Zzq ${raw}`);
    if (againstTyped(said, at, '')) return 'no';
    // "Columbus, Georgia": state or country, the address has told which.
    const bare = said?.orCountry && (at.state === said.state || at.country === said.orCountry) ? raw.replace(/[\s,]+[^\s,]+\s*$/, '') : null;
    const town = tokens(bare || (said?.rest ?? said?.inCountry ?? raw)).filter((t) => t !== 'zzq' && !/^\d+$/.test(t) && !isCommonWord(t));
    if (!town.length && said?.words && ` ${plainText(address)} `.includes(` ${said.words} `)) return 'yes'; // "Singapore"
    if (!town.length) return (said?.state && said.state === at.state) || (said?.country && said.country === at.country) ? 'yes' : 'part';
    const have = tokens(`${name} ${address || ''} ${more}`);
    const hit = town.filter((t) => have.some((x) => x === t || (t.length >= 6 && x.slice(0, 5) === t.slice(0, 5))));
    if (hit.length === town.length) return said?.state && at.country === 'US' && !at.state ? 'part' : 'yes';
    return hit.length || !/[a-z]/.test(town.join('')) ? 'part' : 'no';
}

/** The page's own street or coordinates against Google's: 'address' | 'coordinates' | null. */
export function secondProof(page, panel) {
    if (!page) return null;
    const cc = countryCode(page.country); const at = readAddress(panel.address);
    if (cc && at.country && compare({ country: cc }, { country: at.country }, km).proof === 'other') return null;
    if (page.street && compare({ address: page.street }, { address: panel.address }, km).proof === 'address') return 'address';
    if (page.geo && panel.geo && km(page.geo, panel.geo) <= NEAR_KM) return 'coordinates';
    return page.hotels <= 1 && saysAddress(page.text, panel.address) ? 'address' : null;
}
/** The page's text carries this address: house number next to the street, and the postal code right after. */
function saysAddress(text, address) {
    if (!text || !address) return false;
    const line = String(address).split(',').find((x) => /\d/.test(x) && /\p{L}{4}/u.test(x) && !/\b\d{4,}\b/.test(x)); if (!line) return false;
    const no = /(?:^|\s)(\d{1,4}[a-z]?)(?=\s|$)/i.exec(line)?.[1]; const word = plainText(line).split(' ').filter((w) => w.length > 3 && !/^(street|road|avenue|boulevard|strasse|calle|drive|north|south|east|west|gate)$/.test(w)).sort((a, b) => b.length - a.length)[0];
    const zip = /\b(\d{4,6})\b(?!.*\b\d{4,6}\b)/.exec(String(address).slice(String(address).indexOf(line) + line.length))?.[1];
    if (!no || !word || !zip) return false;
    const t = plainText(text);
    for (let i = t.indexOf(word); i >= 0; i = t.indexOf(word, i + 1)) {
        if (new RegExp(`(^| )${no.toLowerCase()}( |$)`).test(t.slice(Math.max(0, i - 25), i + word.length + 20)) && new RegExp(`(^| )${zip}( |$)`).test(t.slice(i, i + 120))) return true;
    }
    return false;
}
// A city typed in the page's own letters, which Google writes in ours: the hotel's page says it in its title or its Japanese address.
const pageSaysCity = (page, city) => { const c = String(city || '').trim(); return !!page && c.length > 1 && !/[a-z]/i.test(c) && ([page.title, page.ogTitle, page.name, page.city].some((x) => x?.includes(c)) || (page.hotels <= 1 && new RegExp(`〒 ?[\\d-]{7,8}.{0,12}${c.replace(/[^\p{L}\p{M}\p{N} ]/gu, '.')}`, 'u').test(page.text || ''))); };

// Does the name on Google belong to the pasted link? For a home page every word that is the hotel's own must be there:
// "Amwaj Rotana" may have rotana.com as its website, but rotana.com does not say Amwaj.
function nameFits(url, page, name, area) {
    const root = !segs(url).length;
    const said = [domainWords(url), ...linkNames(url), ...segs(url), page?.name, page?.siteName, page?.title, page?.ogTitle].filter(Boolean).join(' ');
    const words = new Set(tokens(said)); const run = tokens(said.replace(/\s+/g, '')).join('') + tokens(domainWords(url).replace(/\s+/g, '')).join('');
    const own = ownWords(headName(name)); const list = own.length ? own : tokens(headName(name));
    const has = (w) => words.has(w) || (w.length >= 3 && run.includes(w));
    if (list.length > 0 && (root ? list.every(has) : list.some(has))) return true;
    // "fourseasons.com/istanbul" says the brand and the city, Google adds "At Sultanahmet". Fine for the hotel's own page, unless it gives another name.
    return !root && !page?.name && tokens(headName(name)).some((w) => w.length > 4 && !isCommonWord(w) && !/^(hotels?|resorts?|suites?|palace|grand|inns?)$/.test(w) && !area.includes(w) && has(w));
}

/** What to ask Google, best first. Always with the city, its state and country as typed. */
export function questions(url, page, city) {
    const bits = page ? [...`${page.siteName || ''} | ${page.ogTitle} | ${page.title}`.split(/\s+[|–—\-:•]\s+|\s*[|｜]\s*|[【】]/)].map(clean).filter((x) => x.length > 3 && x.length < 70 && LOOKS_HOTEL.test(x) && !/^(the )?(hotels?|resorts?)( (in|near|and|&) .*)?$/i.test(x)) : [];
    const place = city || [page?.city, page?.region].filter(Boolean).join(', ');
    const add = (n) => { const have = tokens(n); const rest = String(place).split(',').map((x) => x.trim()).filter((x) => x && !tokens(x).every((t) => have.includes(t))); return [n, ...rest].join(rest.length ? ', ' : ''); };
    const last = linkNames(url); const path = segs(url).map((x) => x.replace(/[-_+]+/g, ' ')).filter((x) => /[a-z]{4}/.test(x)).join(' ');
    // "nishimuraya.ne.jp/honkan": the group is in the address, the house in the path. Neither says enough alone.
    const own = domainWords(url); const one = segs(url).length === 1 && last[0] && !/ /.test(last[0]) && !own.includes(last[0]) && !last[0].includes(own.split(' ')[0]) && !tokens(place).includes(tokens(last[0])[0]) ? `${own} ${last[0]}` : null;
    const coded = codedWords(url);
    // Some of these links spell the hotel out next to its number: "/best-western-rochester-marketplace-inn/33132".
    const spelled = coded && segs(url).map((x) => x.replace(/[-_+]+/g, ' ')).find((x) => /^best western .*\w+ \w+/.test(x));
    const names = coded ? [page?.name ? clean(page.name) : null, spelled || coded, spelled || coded, `${spelled || coded} hotel`].filter(Boolean) : [page?.name ? clean(page.name) : null, one, ...last.filter((n) => tokens(n).filter((w) => !tokens(place).includes(w)).length >= 2 || (ownWords(n).some((w) => !tokens(place).includes(w)) && segs(url).length < 3)), ...bits, tokens(path).every((w) => tokens(place).includes(w)) ? null : path, domainWords(url)].filter((x) => x && x.length > 3);
    const seen = new Set();
    // Google shows nothing for some lines with the state in full and something for its short form, so the later lines use that.
    const st = /^US-([A-Z]{2})$/.exec(typedPlace(`Zzq Zzq ${place}`)?.state || '')?.[1]; const full = st ? stateName(`US-${st}`) : null;
    return names.map(add).map((q, i) => (i && full && q.endsWith(`, ${full}`) ? `${q.slice(0, -full.length)}${st}` : q)).filter((q) => { const k = coded ? q : [...new Set(tokens(q))].sort().join(' '); return k && !seen.has(k) && seen.add(k); }).slice(0, MAX_SEARCHES);
}

/** Opens the pasted page. state: ok | refused (the site does not want us) | gone (no such page or site) | down */
export async function openPage(url, http) {
    try {
        const r = await http.request(url, { timeoutMs: 9000, retry: false, maxBytes: 3e6, headers: { accept: 'text/html,application/xhtml+xml' } });
        return { state: 'ok', url: isPublic(new URL(r.url || url)) ? r.url || url : url, page: readSite(r.text) };
    } catch (e) {
        const net = e?.cause?.code || e?.code || '';
        if (e?.name === 'BlockedError') return { state: e.status === 503 ? 'down' : 'refused', page: null, url };
        if (/HTTP (404|410)\b/.test(e.message) || net === 'ENOTFOUND') return { state: 'gone', page: null, url };
        return { state: /HTTP 4\d\d/.test(e.message) ? 'refused' : 'down', page: null, url };
    }
}

const hubOf = (x) => ({ ok: true, geo: x.p.geo, place: tokens(x.p.address), names: [...new Set([x.name, headName(x.name)])], name: x.name, entity: x.entity, cid: cidFromEntity(x.entity), score: 1, proven: true,
    page: { ...x.p, detail: true, pairs: [{ name: x.name, entity: x.entity }] }, http: x.http });
// The line for the search on the other sites carries town and state: "Hampton Inn Springfield, Ohio".
function lineOf(name, address, city) {
    const at = readAddress(address); const town = at.city || (cityFits(city, '', address) === 'yes' ? String(city).split(',')[0].trim() : '');
    const n = town && !tokens(name).some((t) => tokens(town).includes(t)) ? `${name} ${town}` : name;
    return at.state ? `${n}, ${stateName(at.state)}` : n;
}
const found = (x, proof, city) => { const hub = hubOf(x); const query = lineOf(x.name, x.p.address, city); return { status: 'found', proof, hub: { ...hub, query }, query, hotel: { name: x.name, address: x.p.address || null, entity: x.entity, cid: hub.cid, site: x.p.site || null } }; };
const offer = (x) => ({ name: x.name, address: x.p.address || null, link: entityUrl(x.entity) });

/** A hotel the customer picked from our list, or one saved earlier: only its Google page is opened. */
export async function openChosen(entity, city, { resi, tape = null, google = null }) {
    const g = google || openGoogle(resi, { tape });
    let x = null; try { x = await g.hotel(entity); } catch (e) { if (e?.name === 'BudgetError') throw e; }
    if (!x?.name) return { status: 'unavailable' };
    if (cityFits(city, x.name, x.p.address) === 'no') return { status: 'city_differs', hotel: offer(x) };
    return found(x, 'chosen', city);
}

/**
 * -> { status: 'found', proof, hub, query, hotel }  the one hotel, proven
 *  | { status: 'city_differs', hotel } | { status: 'choose', choices } | { status: 'not_one_hotel', choices }
 *  | { status: 'page_only', name } the page names a hotel that Google does not show | { status: 'not_found', gone } | { status: 'unavailable' }
 */
export async function findByPage({ url, city }, { http, resi, tape = null, log = null, google = null }) {
    const opened = await openPage(url, http); const { page } = opened;
    const urls = [...new Set([opened.url, url])]; // a short address may lead to the hotel's real page
    const same = (panel) => { const r = urls.map((u) => sameSite(u, panel)); return ['same', 'host', 'no', 'none'].find((k) => r.includes(k)); };
    const deep = urls.some((u) => segs(u).length); const best = urls.find((u) => segs(u).length) || urls[0];
    const g = google || openGoogle(resi, { tape });
    const cards = new Map(); let asked = 0; let answered = 0; let differs = null;
    // Which hotels of a list to open: those that share most words with the link and the page, the city aside.
    const clue = new Set(tokens([...segs(best), ...linkNames(best), domainWords(best), page?.name, page?.ogTitle].filter(Boolean).join(' ').replace(/[-_]+/g, ' ')).filter((t) => !tokens(city).includes(t) && !isCommonWord(t) && !/^(hotels?|resorts?|the)$/.test(t)));
    const fit = (n) => tokens(n).filter((t) => clue.has(t)).length;
    const judge = (x) => {
        const link = x.link === 'same' ? 'same' : same(x.p.site); const second = secondProof(page, x.p);
        let fits = cityFits(city, x.name, x.p.address);
        // Google writes the suburb; the hotel's page says which city that is. The spot must be proven then.
        if (fits !== 'yes' && city && second && cityFits(city, '', x.p.address, `${page.city || ''} ${page.region || ''}`) === 'yes') fits = 'yes';
        if (fits === 'part' && link === 'same' && pageSaysCity(page, city)) fits = 'yes';
        const named = nameFits(best, page, x.name, [...tokens(city), ...tokens(x.p.address)]);
        const exact = page?.name ? Math.max(matchScore(clean(page.name), x.name), matchScore(clean(page.name), x.name, areaOf(x.p.address).join(' '))) >= 0.9 : false;
        return { ...x, link, second, fits, named, exact };
    };
    const decide = () => {
        const all = [...cards.values()].filter((x) => x.p);
        const here = all.filter((x) => x.fits !== 'no');
        const mine = here.filter((x) => x.link === 'same');
        const shared = mine.length > 1 || (!deep && all.some((x) => x.link === 'host'));
        for (const x of mine) if (x.named && x.fits === 'yes' && !shared) return found(x, x.second ? `website+${x.second}` : 'website', city);
        // The page itself names this hotel and its place.
        const second = here.filter((x) => x.second && x.exact); const pick = second.filter((x) => x.link === 'same').length ? second.filter((x) => x.link === 'same') : second;
        if (pick.length === 1) return found(pick[0], `${['same', 'host'].includes(pick[0].link) ? 'website+' : 'page+'}${pick[0].second}`, city);
        const off = all.find((x) => x.fits === 'no' && (x.link === 'same' ? x.named || x.second : x.second && x.exact));
        if (off) differs = offer(off);
        return null;
    };
    for (const q of questions(best, page, city)) {
        let s = null;
        try { asked++; s = await g.search(q); answered++; } catch (e) { if (e?.name === 'BudgetError') throw e; log?.warning?.(`Google search for the hotel page: ${e.message}`); continue; }
        const list = s.hotel ? [s.hotel] : s.list.filter((c) => !cards.has(c.entity)).map((c) => [fit(c.name), c]).sort((a, b) => b[0] - a[0]).map(([n, c], i) => (n || i < 2 ? c : null)).filter(Boolean).slice(0, 5);
        for (const c of list) {
            if (cards.has(c.entity) || cards.size >= MAX_CARDS) continue;
            let x = c;
            if (!c.p) { try { x = await g.hotel(c.entity, c.name); } catch (e) { if (e?.name === 'BudgetError') throw e; x = null; } }
            if (!x) continue;
            cards.set(c.entity, judge(x));
            const r = deep ? decide() : null; if (r) return r; // a home page may belong to a group: see all of the list first
        }
        const r = decide(); if (r) return r;
        if (differs) break;
    }
    // Google's button may hold the hotel's old address, which leads on to the pasted page. Asked once, for the one hotel that fits.
    if (!differs) {
        const near = [...cards.values()].filter((x) => x.link === 'no' && x.p.site && x.named && x.fits === 'yes' && fitsLink(best, page, x.name, city));
        if (near.length === 1 && isPublic(new URL(near[0].p.site))) {
            const to = await openPage(near[0].p.site, http);
            if (to.state === 'ok' && domain(host(to.url)) !== domain(host(near[0].p.site)) && same(to.url) === 'same') { cards.set(near[0].entity, judge({ ...near[0], link: 'same' })); const r = decide(); if (r) return r; }
        }
    }
    if (differs) return { status: 'city_differs', hotel: differs };
    if (!answered) return { status: 'unavailable' };
    // Nothing in this city: is the link of a hotel somewhere else? One search without the city tells.
    const bare = page?.name ? clean(page.name) : linkNames(best)[0] || domainWords(best);
    if (city && asked < MAX_SEARCHES && !tokens(bare).some((t) => tokens(city).includes(t)) && ![...cards.values()].some((x) => ['same', 'host'].includes(x.link)) && cards.size < MAX_CARDS && opened.state !== 'gone') {
        try {
            const s = await g.search(bare); const c = s.hotel || s.list.find((x) => fit(x.name)); const x = c && !cards.has(c.entity) ? (c.p ? c : await g.hotel(c.entity, c.name)) : null;
            if (x) { cards.set(x.entity, judge(x)); const r = decide(); if (r) return r; if (differs) return { status: 'city_differs', hotel: differs }; }
        } catch (e) { if (e?.name === 'BudgetError') throw e; }
    }
    const all = [...cards.values()].filter((x) => x.fits !== 'no');
    const group = !deep && (all.some((x) => x.link === 'host') || (page && page.hotels > 1));
    const like = all.filter((x) => x.link === 'same' || (x.second && x.named) || (x.named && (x.exact || fitsLink(best, page, x.name, city))));
    // The hotels of the same website before those of another, and of these the ones closest to the link.
    const near = like.some((x) => x.link !== 'no') ? like.filter((x) => x.link !== 'no') : like; const top = Math.max(0, ...near.map((x) => fit(x.name)));
    const close = near.filter((x) => x.link === 'same' || fit(x.name) === top);
    if (group) return { status: 'not_one_hotel', choices: all.filter((x) => ['host', 'same'].includes(x.link)).slice(0, 5).map(offer) };
    if (close.length) return { status: 'choose', choices: close.slice(0, 5).map(offer) };
    if (opened.state === 'gone') return { status: 'not_found', gone: true };
    if (opened.state === 'down') return { status: 'unavailable', site: host(url) };
    if (!deep && !page?.name) return { status: 'not_one_hotel', choices: [] };
    // The page is there and names its hotel: then "does not exist" would be wrong. Google shows some hotels only now and then.
    if (page?.name) return { status: 'page_only', name: tokens(city).every((t) => tokens(page.name).includes(t)) ? clean(page.name) : `${clean(page.name)}, ${city}` };
    return { status: 'not_found' };
}
// All own words of the listed hotel are in the link or on the page: near enough to be offered, never to be read.
// The town alone is no likeness: "Hilton Garden Inn Columbus" is not offered for a La Quinta in Columbus.
const fitsLink = (url, page, name, city) => { const own = ownWords(headName(name)).filter((w) => !tokens(city).includes(w)); const have = tokens([...linkNames(url), domainWords(url), page?.name, page?.title].filter(Boolean).join(' ')); return (own.length > 0 && own.every((w) => have.includes(w))) || linkNames(url).some((n) => matchScore(n, name) >= 0.85); };
export const siteOfLink = (url) => domain(host(url));
