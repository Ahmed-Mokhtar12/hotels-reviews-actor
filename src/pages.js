// The field "hotelPages": rows of a hotel's link and its city. Turns a row into the hotel's pages on the review sites,
// or into one clear answer. Without proof nothing is read and nothing is charged.
import { checkLine, LABEL, siteOf } from './inputcheck.js';
import { chosenEntity, findByPage, openChosen } from './hotelpage.js';
import { matchHub } from './match.js';
import { sameDetails } from './links.js';
import { isPublic } from './site.js';

const pick = (o, names) => { for (const [k, v] of Object.entries(o)) if (names.includes(k.toLowerCase()) && v != null && String(v).trim()) return String(v).trim(); return ''; };
const FREE = 'Nothing was read or charged.';
const NOT_FOUND = 'We could not find this hotel.'; // never "does not exist": Google sometimes shows nothing for a real hotel

/** "booking:263509, agoda:none" -> Map(channel -> 'booking:263509' | null) */
function readFix(text) {
    const out = new Map();
    for (const part of String(text || '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean)) {
        const off = /^([a-z][a-z. ]*?)\s*:\s*(?:none|no|off|skip|-)$/i.exec(part);
        const v = checkLine(off ? `${off[1]}:1` : part); const site = off ? siteOf(`${off[1]}:`) : v.value && siteOf(v.value);
        if (!site || (!off && v.error)) return { error: `"${part}" in the column "Correct a site" is not clear. Write site:id, e.g. booking:263509, or site:none to leave a site out.` };
        out.set(site, off ? null : v.value);
    }
    return { fix: out };
}

/** One row -> { raw, kind: 'page' | 'chosen' | 'site' | 'name' | 'bad', ... }. raw is the row's `input` in every result. */
export function checkPage(row) {
    const o = row && typeof row === 'object' ? row : { url: row };
    let url = pick(o, ['url', 'link', 'website', 'hotelurl', 'hotelpage', 'page', 'hotel', 'name']).replace(/\|/g, '%7C'); const city = pick(o, ['city', 'town', 'location', 'place']).replace(/\s+/g, ' ').slice(0, 100);
    const raw = `${url || '(no link)'}${city ? ` (${city})` : ''}`.slice(0, 500);
    const bad = (code, message) => ({ raw, url, city, kind: 'bad', code, message });
    if (!url) return bad('NOT_ENOUGH_INFO', `This row has no link. Paste the address of the hotel's own page and write its city next to it. ${FREE}`);
    const { fix, error } = readFix(pick(o, ['fix'])); if (error) return bad('BAD_INPUT', `${error} ${FREE}`);
    if (!/^https?:/i.test(url) && !/^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#]|$)/i.test(url)) { // a name, or channel:id
        const c = checkLine(url); if (c.error) return bad(c.error.code, `${c.error.message} ${FREE}`);
        const site = siteOf(c.value); if (site) return { raw, url: c.value, city, fix, kind: 'site', site, line: c.value };
        return { raw, url, city, fix, kind: 'name', line: city && !c.value.toLowerCase().includes(city.toLowerCase()) ? `${c.value}, ${city}` : c.value };
    }
    if (!/^https?:/i.test(url)) url = `https://${url}`;
    let u; try { u = new URL(url); } catch { u = null; }
    if (!u || !isPublic(u)) return bad('BAD_URL', `This link cannot be opened. Open the hotel's page in your browser and copy the full address. ${FREE}`);
    const entity = chosenEntity(u.href); if (entity) return { raw, url: u.href, city, fix, kind: 'chosen', entity };
    const site = siteOf(u.href);
    if (site) { const c = checkLine(u.href); return c.error ? bad(c.error.code, `${c.error.message} ${FREE}`) : { raw, url: c.value, city, fix, kind: 'site', site, line: c.value }; }
    return { raw, url: u.href, city, fix, kind: 'page' };
}
export const pageRows = (list) => [...new Map((Array.isArray(list) ? list : list ? [list] : []).filter((r) => r && (typeof r !== 'object' || Object.values(r).some((v) => String(v ?? '').trim()))).map(checkPage).map((p) => [p.raw, p])).values()];

/** What the customer reads when the hotel was not proven. */
export function answerFor(f, p) {
    const list = (f.choices || []).map((c) => `${c.name}${c.address ? `, ${c.address}` : ''}: ${c.link}`);
    const say = (code, message) => ({ code, message: `${message} ${FREE}`, suggestions: list.length ? list : f.hotel ? [`${f.hotel.name}, ${f.hotel.address || ''}: ${f.hotel.link}`] : null });
    const take = 'copy its link from "suggestions" into this row, in place of yours';
    const noCity = p.city ? '' : ' Write the city next to the link.';
    if (f.status === 'city_differs') return say('CITY_DOES_NOT_FIT', `The link and the city do not fit: the link is for "${f.hotel.name}" (${f.hotel.address || 'address unknown'}), you typed "${p.city}". Correct the city or the link.`);
    if (f.status === 'choose' && list.length === 1) return say('HOTEL_NOT_PROVEN', `This may be "${f.choices[0].name}" (${f.choices[0].address || 'address unknown'}), but it is not sure enough.${noCity} If it is your hotel, ${take}.`);
    if (f.status === 'choose') return say('SEVERAL_HOTELS_FIT', `More than one hotel fits this link: ${f.choices.map((c) => `"${c.name}" (${c.address || 'address unknown'})`).join('; ')}. Add the state or country to the city, or ${take}.`);
    if (f.status === 'page_only') return { code: 'HOTEL_NOT_PROVEN', message: `The page is there, but the search does not show its hotel now, so it is not proven which hotel this is. Run it again later, or put the name "${f.name}" in "hotels". ${FREE}`, suggestions: [f.name] };
    if (f.status === 'not_one_hotel') return say('NOT_ENOUGH_INFO', `The link does not say which hotel it is${list.length ? '; it is the website of several hotels' : ''}. Open the page of the hotel itself and paste that address${list.length ? `, or ${take}` : ', or type the hotel name with its city in "hotels"'}.${noCity}`);
    if (f.status === 'unavailable') return say('COULD_NOT_CHECK', `The hotel could not be checked now, because ${f.site ? `${f.site} did not answer` : 'the search did not answer'}. This does not mean that the hotel does not exist. Run it again in a few minutes.`);
    return say('HOTEL_NOT_FOUND', `${NOT_FOUND}${f.gone ? ' The page of this link does not exist.' : ''} Try its name and city in the field "hotels", or check the link and the city.${noCity}`);
}

const LOOKUP_MS = 150000; // one search takes 5 to 60 seconds
const within = (ms, p) => { let t; return Promise.race([p, new Promise((ok) => { t = setTimeout(() => ok({ status: 'unavailable' }), ms); })]).finally(() => clearTimeout(t)); };
const HUB_ONLY = ['google', 'tripadvisor', 'tripcom'];
/** deps: find, chosen and match are replaced in tests. */
export function createPages({ channels, http, getResi, links, lookups, log, tape = null, find = findByPage, chosen = openChosen, match = matchHub, lookupMs = LOOKUP_MS }) {
    const lean = (t) => { const { input, providersOnly, ...rest } = t; return rest; }; // eslint-disable-line no-unused-vars
    async function matchAll(f, want) {
        const opts = { channels: new Set(want), http, getResi, log, tape };
        const m = await match(f.query, opts, f.hub);
        if (!m.ask) return m;
        // The hotel is proven, only its twins on some sites are not told apart: read where Google itself links to it.
        const sure = want.filter((c) => HUB_ONLY.includes(c));
        const r = sure.length ? await match(f.query, { ...opts, channels: new Set(sure) }, f.hub) : { targets: [], report: [] };
        return { targets: r.ask ? [] : r.targets, report: [...r.report, ...want.filter((c) => !sure.includes(c)).map((c) => ({ channel: c, status: 'low_confidence', message: `Several hotels on ${c} fit "${f.query}", so it was left out.` }))] };
    }
    /** -> { hotel, targets, report, saved } | { answer: { code, message, suggestions } } */
    return async function resolvePage(p) {
        const want = [...channels];
        const rec = await links.get(p.url, p.city);
        const missing = rec ? want.filter((c) => !rec.searched.includes(c)) : want;
        const use = (r, report = []) => ({ hotel: r.hotel, targets: r.targets.filter((t) => channels.has(t.channel)).map((t) => ({ ...t })), report, saved: true });
        if (rec && links.isFresh(rec) && !missing.length) return use(rec);
        if (!await lookups.take(p.raw)) {
            if (rec && !rec.recheck) return use(rec);
            return { answer: { code: 'DAILY_LOOKUPS_USED_UP', message: `Not looked up: ${lookups.max} free hotel searches a day are used up. Searches whose reviews were read do not count, and hotels found before go on. Run this one tomorrow, or use a review-site link or channel:id in "hotels". ${FREE}`, suggestions: null } };
        }
        const resi = await getResi(); let f = null; let look = want; let before = null;
        if (rec && !rec.recheck) {
            const c = await within(lookupMs, chosen(rec.hotel.entity, p.city, { resi, tape }));
            if (c.status === 'found' && sameDetails(rec.hotel, c.hotel)) { f = { ...c, proof: rec.proof }; before = rec; if (links.isFresh(rec)) look = missing; }
            else if (c.status === 'unavailable') { log?.warning?.(`${p.raw}: the saved hotel could not be checked again now, so it is used as saved.`); return use(rec); }
        }
        f ||= await within(lookupMs, p.kind === 'chosen' ? chosen(p.entity, p.city, { resi, tape }) : find(p, { http, resi, tape, log }));
        if (f.status !== 'found') return { answer: answerFor(f, p) };
        const m = await matchAll(f, look);
        const failed = m.report.filter((r) => r.status === 'error').map((r) => r.channel);
        const kept = before ? before.targets.filter((t) => !look.includes(t.channel) || failed.includes(t.channel)) : []; // a site that did not answer now
        const targets = [...kept, ...m.targets.map(lean)];
        const searched = [...new Set([...(before ? before.searched.filter((c) => !look.includes(c)) : []), ...look.filter((c) => !failed.includes(c))])];
        if (targets.length) await links.save(p.url, p.city, { hotel: f.hotel, query: f.query, proof: f.proof, targets, searched, before });
        return { ...use({ hotel: f.hotel, targets }, m.report.filter((r) => !kept.some((t) => t.channel === r.channel))), saved: false, proof: f.proof };
    };
}
/** The customer's corrections of this row, on top of what was found. resolve(line) gives the target of a channel:id. */
export async function applyFix(targets, fix, resolve) {
    if (!fix?.size) return targets;
    const out = targets.filter((t) => !fix.has(t.channel));
    for (const line of fix.values()) if (line) out.push({ ...await resolve(line), matchVia: 'corrected' });
    return out;
}
export const oneSiteNote = (p) => `This is a ${LABEL[p.site]} link, so only ${LABEL[p.site]} reviews are read. For all sites paste the hotel's own website with its city, or type its name in "hotels".`;
