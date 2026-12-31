// The hotel page a customer pastes: what it says about itself, and whether Google's "Website" button of a hotel leads to it.
// The page is opened with one plain request. A site that refuses it is not pushed: then only the words in the link are used.
const dec = (s) => String(s || '').replace(/&#x([0-9a-f]+);/gi, (_, h) => char(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => char(+d)).replace(/&quot;/g, '"').replace(/&apos;|&rsquo;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&([aeiou])(?:acute|grave|circ|uml);/gi, '$1').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();
const char = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ');
const typeOf = (n) => [].concat(n['@type'] || []).join();
const LODGING = /Hotel|LodgingBusiness|Resort|Hostel|Motel|BedAndBreakfast/;
const text = (v) => (typeof v === 'string' || typeof v === 'number' ? dec(v) : '');
const coord = (v) => { const n = Number(v); return Number.isFinite(n) && n !== 0 ? n : null; };

/** Names, address and coordinates a page gives about its hotel. hotels > 1: the page speaks of several. */
export function readSite(html) {
    const nodes = []; const walk = (x, depth = 0) => { if (depth > 12 || nodes.length > 5000) return; if (Array.isArray(x)) x.forEach((y) => walk(y, depth + 1)); else if (x && typeof x === 'object') { nodes.push(x); Object.values(x).forEach((y) => walk(y, depth + 1)); } };
    for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) { try { walk(JSON.parse(m[1].trim())); } catch { /* broken block */ } }
    const list = nodes.filter((n) => LODGING.test(typeOf(n)) && !/HotelRoom/.test(typeOf(n)) && text(n.name));
    const names = [...new Set(list.map((n) => text(n.name)))];
    const h = list.find((n) => n.address || n.geo) || list[0] || null;
    const a = [].concat(h?.address || [])[0]; const geo = [].concat(h?.geo || [])[0];
    const meta = (p) => dec((html.match(new RegExp(`<meta[^>]*(?:property|name)=["']${p}["'][^>]*?content="([^"]*)"`, 'i')) || html.match(new RegExp(`<meta[^>]*content="([^"]*)"[^>]*(?:property|name)=["']${p}["']`, 'i')) || [])[1]);
    const lat = coord(geo?.latitude); const lng = coord(geo?.longitude);
    return { hotels: names.length, name: names.length === 1 ? names[0] : null,
        street: names.length === 1 ? text(typeof a === 'string' ? a : a?.streetAddress) || null : null, city: names.length === 1 ? text(a?.addressLocality) || null : null,
        region: names.length === 1 ? text(a?.addressRegion) || null : null, country: names.length === 1 ? text(a?.addressCountry?.name ?? a?.addressCountry) || null : null,
        geo: names.length === 1 && lat && lng ? { lat, lng } : null,
        title: dec((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]).slice(0, 200), ogTitle: meta('og:title').slice(0, 200), siteName: meta('og:site_name').slice(0, 100),
        text: dec(html.replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ')).slice(0, 200000) };
}

/** Google's hotel panel: the address behind its "Website" button. */
export function panelSite(html) {
    const m = /<span[^>]*>Website<\/span><a[^>]*?href="([^"]+)"/.exec(html) || /<a[^>]*href="(https?:[^"]+)" aria-label="Visit site for/.exec(html);
    return m ? dec(m[1]) : null;
}

export const host = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\d?\./, ''); } catch { return ''; } };
export const domain = (h) => h.split('.').slice(/\.(co|com|org|net|ac|or|ne)\.[a-z]{2}$/.test(h) ? -3 : -2).join('.');
const FILLER = /^([a-z]{2}([-_][a-z]{2})?|hotels?|resorts?|index|home|homepage|default|overview|destinations?|hoteldetail|www|our-hotels|travel|rooms|welcome)$/;
/** The parts of a link that can say which hotel it is. */
export const segs = (u) => { try { return new URL(u).pathname.toLowerCase().split('/').map((s) => s.replace(/\.(s?html?|aspx?|php|jsp)$/, '').replace(/^index\.[a-z]{2}$/, 'index')).filter((s) => s && !FILLER.test(s)); } catch { return []; } };
// Chains that put a hotel's code in front of its name: "dxbae-...", "sgfsshx-hampton-springfield-southeast".
const CODED = /(^|\.)(hilton|marriott|ritzcarlton|hyatt)\.com$/;
// Chains whose link holds only the hotel's number or letters: "ihg.com/.../bristol/brsct/hoteldetail", "bestwestern.com/.../hotel-rooms.38169.html".
function shortCode(u) {
    let x; try { x = new URL(u); } catch { return null; }
    const d = domain(host(u));
    if (d === 'ihg.com') return (/\/([a-z]{5})\/hoteldetail/i.exec(x.pathname)?.[1] || /-([A-Z]{5})$/.exec(x.searchParams.get('cm_mmc') || '')?.[1] || '').toLowerCase() || null;
    return d === 'bestwestern.com' ? /(?:\.|\/)(\d{5})(?=[./]|$)/.exec(x.pathname)?.[1] || null : null;
}
const BRANDS = ['holiday inn express', 'holiday inn', 'crowne plaza', 'hotel indigo', 'staybridge suites', 'candlewood suites', 'even hotels', 'best western', 'la quinta', 'travelodge', 'days inn', 'super 8', 'four seasons', 'premier inn', 'comfort inn', 'quality inn', 'sleep inn', 'red roof'];
/** "holidayinnexpress" -> "holiday inn express" */
export const spaced = (s) => { const b = BRANDS.find((x) => x.replace(/ /g, '') === s); return b || { staybridge: 'staybridge suites', candlewood: 'candlewood suites' }[s] || s; };
/** The words of a link that name brand and town when the hotel itself is only a code in it: "holiday inn express bristol". */
export function codedWords(u) {
    const c = shortCode(u); if (!c) return null;
    return [...new Set([domain(host(u)) === 'bestwestern.com' ? 'best western' : null, ...segs(u).filter((s) => s !== c && !s.includes(c) && s !== 'book').map((s) => spaced(s).replace(/[-_+]+/g, ' '))].filter(Boolean))].join(' ');
}
const code = (s) => (/^[a-z0-9]{5,7}-/.test(s) ? s.split('-')[0] : null);

// One chain, two addresses, the very same path that spells the hotel out: "leonardo-hotels.com/munich/leonardo-hotel-munchen-city-center" and ".de/...".
function sister(u, v) {
    const brand = (x) => domain(host(x)).split('.')[0].split('-')[0]; const A = segs(u); const B = segs(v);
    return brand(u) === brand(v) && A.join('/') === B.join('/') && (A.at(-1) || '').split('-').filter((w) => /[a-z]/.test(w)).length >= 4;
}

/** same = this very page; host = the same website, another page; no; none = Google shows no website. */
export function sameSite(given, panel) {
    if (!panel) return 'none';
    const a = host(given); const b = host(panel);
    if (!a || domain(a) !== domain(b)) return a && sister(given, panel) ? 'same' : 'no';
    const [ca, cb] = [shortCode(given), shortCode(panel)]; if (ca && cb) return ca === cb ? 'same' : 'host';
    const A = segs(given); const B = segs(panel);
    if (!A.length && !B.length) return a === b ? 'same' : 'host';
    if (!A.length || !B.length) return 'host';
    if (CODED.test(a) && A.some((x) => code(x) && B.some((y) => code(y) === code(x)))) return 'same';
    const [few, many] = A.length <= B.length ? [A, B] : [B, A];
    return A.at(-1) === B.at(-1) && few.every((x) => many.includes(x)) ? 'same' : 'host';
}

/** Words of the link that may be the hotel's name, the last part first: ".../sgfsshx-hampton-springfield-southeast/". */
export const linkNames = (u) => segs(u).map((s) => { try { s = decodeURIComponent(s); } catch { /* keep */ } return (CODED.test(host(u)) ? s.replace(/^[a-z0-9]{5,7}-/, '') : s).replace(/[-_+]+/g, ' ').trim(); }).filter((s) => /\p{L}{4}/u.test(s)).slice(-2).reverse();
export const domainWords = (u) => host(u).split('.').slice(0, -1).filter((x) => !/^(com|co|org|net|ne|or|ac)$/.test(x)).join(' ').replace(/-/g, ' ');

/** Only addresses on the public internet are opened. */
export function isPublic(u) {
    const h = u.hostname.toLowerCase();
    return /^https?:$/.test(u.protocol) && /\.[a-z][a-z0-9-]+$/.test(h) && !/(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|invalid|example)$/.test(h) && !u.username && (!u.port || /^(80|443)$/.test(u.port));
}
