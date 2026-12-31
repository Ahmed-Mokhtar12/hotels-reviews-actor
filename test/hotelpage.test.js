import test from 'node:test';
import assert from 'node:assert/strict';
import { panelSite, readSite, sameSite, isPublic } from '../src/site.js';
import { chosenEntity, cityFits, findByPage, openChosen, questions, secondProof } from '../src/hotelpage.js';
import { applyFix, answerFor, checkPage, createPages, pageRows } from '../src/pages.js';
import { linkKey, openLinks } from '../src/links.js';
import { openLookups } from '../src/freelookups.js';
import { checkSettings, maxReviewsOf } from '../src/inputcheck.js';

const E1 = 'ChcIabcdefghijklmnopqrstuvwxyz1'; const E2 = 'ChcIabcdefghijklmnopqrstuvwxyz2';
const store = () => { const m = new Map(); return { m, getValue: async (k) => m.get(k) ?? null, setValue: async (k, v) => { if (v === null) m.delete(k); else m.set(k, v); }, forEachKey: async (f) => { for (const k of [...m.keys()]) await f(k); } }; };
const ld = (o) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Hotel', ...o })}</script>`;

test('website button against the pasted link', () => {
    const same = [['https://www.hilton.com/en/hotels/dxbhitw-hilton-dubai-al-habtoor-city/', 'https://www.hilton.com/en/hotels/dxbhitw-hilton-dubai-al-habtoor-city/?SEO_id=GMB'], ['https://www.marriott.com/hotels/travel/dxbae-x', 'https://www.marriott.com/en-us/hotels/dxbae-new-name/overview/'], ['https://hotel-x.com', 'http://www.hotel-x.com/en/']];
    for (const [a, b] of same) assert.equal(sameSite(a, b), 'same', a);
    assert.equal(sameSite('https://www.hilton.com/en/hotels/dxbhitw-hilton-x/', 'https://www.hilton.com/en/hotels/dxbabcd-hilton-y/'), 'host');
    assert.equal(sameSite('https://www.rotana.com/', 'https://www.rotana.com/amwajrotana'), 'host');
    assert.equal(sameSite('https://x.com/vienna/rooms-a', 'https://x.com/berlin/rooms-a'), 'host');
    assert.equal(sameSite('https://a.com/x', 'https://b.com/x'), 'no'); assert.equal(sameSite('https://a.com/x', null), 'none');
    assert.equal(panelSite('<span class="x">Website</span><a class="y" href="https://a.com/x?a=1&amp;b=2">'), 'https://a.com/x?a=1&b=2');
});

test('city: right, wrong, unclear', () => {
    const t = [['Dubai', 'Sheikh Zayed Rd - Dubai - United Arab Emirates', 'yes'], ['Dubai', 'Philharmoniker Str. 4, 1010 Wien, Austria', 'no'], ['Vienna', 'Philharmoniker Str. 4, 1010 Wien, Austria', 'yes'], ['Springfield, Ohio', '3370 E Montclair St, Springfield, MO 65804', 'no'],
        ['Springfield, Missouri', '3370 E Montclair St, Springfield, MO 65804', 'yes'], ['Singapore', '1 Fullerton Sq, Singapore 049178', 'yes'], ['', 'Dubai', 'part'], ['دبي', 'x - Dubai - United Arab Emirates', 'yes'], ['أبها', 'x, Abha, Saudi Arabia', 'part'], ['Paris, France', '1 Main St, Paris, TX 75460', 'no']];
    for (const [c, a, r] of t) assert.equal(cityFits(c, '', a), r, `${c} / ${a}`);
});

test('second proof: street or coordinates, never against another country', () => {
    const page = { street: 'Philharmoniker Straße 4', country: 'AT', geo: { lat: 48.2039, lng: 16.3694 } };
    assert.equal(secondProof(page, { address: 'Philharmoniker Str. 4, 1010 Wien, Austria' }), 'address');
    assert.equal(secondProof({ geo: page.geo }, { address: 'x', geo: { lat: 48.2041, lng: 16.3696 } }), 'coordinates');
    assert.equal(secondProof({ geo: page.geo }, { address: 'x', geo: { lat: 48.24, lng: 16.3696 } }), null);
    assert.equal(secondProof({ ...page, country: 'DE' }, { address: 'Philharmoniker Str. 4, 1010 Wien, Austria', geo: page.geo }), null);
});

test('a page that names several hotels gives no name; only public addresses are opened', () => {
    assert.equal(readSite(ld({ name: 'A' }) + ld({ name: 'B' })).name, null);
    const r = readSite(ld({ name: 'Hotel &amp; Spa', address: { streetAddress: 'Main St 5', addressLocality: 'Bern' }, geo: { latitude: '46.9', longitude: '7.4' } }));
    assert.deepEqual([r.name, r.street, r.city, r.geo], ['Hotel & Spa', 'Main St 5', 'Bern', { lat: 46.9, lng: 7.4 }]);
    for (const u of ['http://localhost/x', 'http://127.0.0.1/', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://a.internal/', 'ftp://a.com/', 'http://u:p@a.com/', 'http://a.com:8080/']) assert.equal(isPublic(new URL(u)), false, u);
    assert.equal(isPublic(new URL('https://hotel-x.com/en')), true);
});

test('search lines carry the state', () => {
    assert.deepEqual(questions('https://www.hilton.com/en/hotels/sprsohx-hampton-springfield-south/', null, 'Springfield, Missouri')[0], 'hampton springfield south, Missouri');
    assert.ok(questions('https://www.ihg.com/intercontinental/hotels/gb/en/cairo/crohc/hoteldetail', null, 'Cairo')[0].match(/intercontinental/i));
});

// ---- the whole search against Google pages made here ----
const card = (h) => `<title>${h.name}</title>`;
function world(hotels, { page = null, fail = null, down = false } = {}) {
    const http = { async request(u) { if (fail) throw fail; return { url: u, text: page || '<title>x</title>' }; } };
    const google = { async search() { if (down) throw new Error('timeout'); return { hotel: null, list: hotels.map((h) => ({ name: h.name, entity: h.entity })) }; }, async hotel(e) { const h = hotels.find((x) => x.entity === e); return h ? { name: h.name, entity: e, p: { address: h.address, geo: h.geo || null, site: h.site, pairs: [], bookingIds: [], tripcomIds: [], expediaIds: [] }, http: {} } : null; } };
    return { http, resi: {}, google, card };
}
const find = (row, w) => findByPage(row, w);
const sacher = { name: 'Hotel Sacher Wien', entity: E1, address: 'Philharmoniker Str. 4, 1010 Wien, Austria', geo: { lat: 48.2039, lng: 16.3694 }, site: 'https://www.sacher.com/en/vienna/' };

test('website proof: found, and a wrong city is said', async () => {
    const r = await find({ url: 'https://www.sacher.com/en/vienna/', city: 'Vienna' }, world([sacher]));
    assert.equal(r.status, 'found'); assert.equal(r.hotel.entity, E1); assert.equal(r.proof, 'website');
    const w = await find({ url: 'https://www.sacher.com/en/vienna/', city: 'Dubai' }, world([sacher]));
    assert.equal(w.status, 'city_differs');
    assert.match(answerFor(w, { city: 'Dubai' }).message, /link is for "Hotel Sacher Wien" \(Philharmoniker.*you typed "Dubai".*Nothing was read/);
});

test('shared website: only the second proof decides, else the customer chooses', async () => {
    const a = { name: 'Alpha Hotel Mitte', entity: E1, address: 'Main Street 5, 10115 Berlin, Germany', site: 'https://alphahotels.com/' }; const b = { name: 'Alpha Hotel West', entity: E2, address: 'Linden Street 9, 10719 Berlin, Germany', site: 'https://alphahotels.com/' };
    const r = await find({ url: 'https://alphahotels.com/', city: 'Berlin' }, world([a, b]));
    assert.notEqual(r.status, 'found'); assert.equal(r.choices.length, 2);
    assert.equal(chosenEntity(r.choices[0].link), E1);
    const p = await find({ url: 'https://alphahotels.com/', city: 'Berlin' }, world([a, b], { page: ld({ name: 'Alpha Hotel West', address: { streetAddress: 'Linden Street 9', addressLocality: 'Berlin', addressCountry: 'DE' } }) }));
    assert.equal(p.status, 'found'); assert.equal(p.hotel.entity, E2); assert.equal(p.proof, 'website+address');
});

test('no website on Google: a like name is offered, never read', async () => {
    const r = await find({ url: 'https://www.sacher.com/en/vienna/', city: 'Vienna' }, world([{ ...sacher, site: null }]));
    assert.notEqual(r.status, 'found');
});

test('not found, not there and could not check are three answers', async () => {
    const gone = Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } }); const row = { url: 'https://no-such-hotel-zz.com/', city: 'Vienna' };
    const a = await find(row, world([], { fail: gone })); assert.deepEqual(a, { status: 'not_found', gone: true });
    assert.match(answerFor(a, row).message, /^We could not find this hotel\. .*name and city/);
    const b = await find(row, world([], { fail: new Error('HTTP 502') })); assert.equal(b.status, 'unavailable'); assert.match(answerFor(b, row).message, /does not mean that the hotel does not exist/);
    assert.equal((await find(row, world([], { down: true }))).status, 'unavailable');
    assert.equal((await find({ url: 'https://www.bigchain.com/', city: 'Vienna' }, world([]))).status, 'not_one_hotel');
});

test('a link that names only the brand is proven by the website button; a page Google does not show is not called missing', async () => {
    const ihg = 'https://www.ihg.com/intercontinental/hotels/gb/en/cairo/crohc/hoteldetail';
    const r = await find({ url: ihg, city: 'Cairo' }, world([{ name: 'InterContinental Cairo Semiramis by IHG', entity: E2, address: 'Nile Corniche, Cairo Governorate 4272047, Egypt', site: ihg.replace('crohc', 'croha') }, { name: 'InterContinental Citystars Cairo by IHG', entity: E1, address: 'Nasr City, Cairo Governorate 11737, Egypt', site: `${ihg}?cm_mmc=x` }], { fail: new Error('HTTP 403') }));
    assert.deepEqual([r.status, r.hotel?.entity], ['found', E1]);
    const g = await find({ url: 'https://gewanhotels.com/hotels/gewan-hotel-cairo/', city: 'Cairo' }, world([], { page: ld({ name: 'Gewan Hotel Cairo' }) }));
    assert.deepEqual(g, { status: 'page_only', name: 'Gewan Hotel Cairo' }); assert.doesNotMatch(answerFor(g, { city: 'Cairo' }).message, /does not exist/);
});

test('own page that says brand and city only: found; a like hotel with another website is offered, never read', async () => {
    const a = { name: 'Four Seasons Hotel Istanbul At The Bosphorus', entity: E1, address: 'Beşiktaş/İstanbul, Türkiye', site: 'https://www.fourseasons.com/bosphorus/?utm=1' }; const b = { name: 'Four Seasons Hotel Istanbul At Sultanahmet', entity: E2, address: 'Sultanahmet, 34122 Fatih/İstanbul, Türkiye', site: 'https://www.fourseasons.com/istanbul/?utm=1' };
    const r = await find({ url: 'https://www.fourseasons.com/istanbul/', city: 'Istanbul' }, world([a, b])); assert.deepEqual([r.status, r.hotel?.entity], ['found', E2]);
    const s = await find({ url: 'https://www.itchotels.com/in/en/sheraton-new-delhi', city: 'New Delhi' }, world([{ name: 'Sheraton New Delhi Hotel', entity: E1, address: 'Saket, New Delhi, Delhi 110017, India', site: 'https://www.marriott.com/en-us/hotels/delsn-sheraton-new-delhi-hotel/overview/' }]));
    assert.equal(s.status, 'choose'); assert.equal(s.choices.length, 1);
    const crowd = Array.from({ length: 12 }, (_, i) => ({ name: `Marriott Tower ${i}`, entity: `ChcIzzzzzzzzzzzzz${String(i).padStart(2, '0')}`, address: 'Dubai - United Arab Emirates', site: `https://www.marriott.com/en-us/hotels/dxba${i}-x/overview/` }));
    const m = await find({ url: 'https://www.marriott.com/en-us/hotels/dxbsz-residence-inn-sheikh-zayed-road-dubai/overview/', city: 'Dubai' }, world([...crowd, { name: 'Residence Inn by Marriott Sheikh Zayed Road, Dubai', entity: E1, address: 'Sheikh Zayed Rd - Dubai - United Arab Emirates', site: 'https://www.marriott.com/en-us/hotels/dxbsz-residence-inn-sheikh-zayed-road-dubai/overview/?scid=1' }]));
    assert.deepEqual([m.status, m.hotel?.entity], ['found', E1]);
});

test('a picked hotel is opened by its link, and its city is still checked', async () => {
    assert.equal((await openChosen(E1, 'Vienna', world([sacher]))).status, 'found');
    assert.equal((await openChosen(E1, 'Dubai', world([sacher]))).status, 'city_differs');
    assert.equal((await openChosen(E2, 'Vienna', world([sacher]))).status, 'unavailable');
});

test('rows of the field', () => {
    const k = (r) => checkPage(r).kind;
    assert.equal(k({ url: 'www.sacher.com/en/vienna', city: 'Vienna' }), 'page'); assert.equal(k('https://hotel-x.com'), 'page');
    assert.equal(k({ url: 'https://www.booking.com/hotel/ae/atlantis-the-palm.html', city: 'Dubai' }), 'site'); assert.equal(k({ url: 'booking:263509' }), 'site');
    assert.equal(k({ url: `https://www.google.com/travel/hotels/entity/${E1}`, city: 'x' }), 'chosen');
    const n = checkPage({ url: 'Hotel Sacher', city: 'Vienna' }); assert.deepEqual([n.kind, n.line, n.raw], ['name', 'Hotel Sacher, Vienna', 'Hotel Sacher (Vienna)']);
    assert.equal(checkPage({ city: 'Vienna' }).code, 'NOT_ENOUGH_INFO'); assert.equal(checkPage({ url: 'http://127.0.0.1/x' }).code, 'BAD_URL');
    assert.equal(checkPage({ url: 'https://a.com', fix: 'bla' }).code, 'BAD_INPUT');
    assert.deepEqual([...checkPage({ url: 'https://a.com', fix: 'booking:263509, agoda:none' }).fix], [['booking', 'booking:263509'], ['agoda', null]]);
    assert.equal(pageRows([{ url: 'a.com' }, { url: 'a.com' }, {}, null, { url: '' }]).length, 1);
    assert.deepEqual(checkSettings({ hotelPages: [{ url: 'https://a.com', city: 'x' }] }).stop, []); assert.match(checkSettings({ hotelPages: [{}] }).stop.join(), /empty/);
    assert.equal(maxReviewsOf({ lines: [], pages: 1, channels: new Set(['google', 'booking', 'airbnb']), perHotel: 100 }), 200);
});

function setup({ s = store(), now = () => Date.parse('2026-12-30T10:00:00Z'), channels = ['google', 'agoda'], forget = false, max = 50, found = null, matched = null, run = 'r1' } = {}) {
    const calls = { find: 0, chosen: 0, match: [] };
    const hotel = { name: 'Hotel Sacher Wien', address: sacher.address, entity: E1 };
    return { calls, s, async open() {
        const links = await openLinks({ openStore: async () => s, forget, now }); const lookups = await openLookups({ openStore: async () => s2(s), runId: run, max, now });
        return { links, lookups, resolve: createPages({ channels: new Set(channels), http: {}, getResi: async () => ({}), links, lookups, find: async () => { calls.find++; return found || { status: 'found', proof: 'website', hub: {}, query: 'q', hotel }; },
            chosen: async () => { calls.chosen++; return { status: 'found', proof: 'chosen', hub: {}, query: 'q', hotel }; },
            match: matched || (async (q, o) => { calls.match.push([...o.channels]); return { targets: [...o.channels].map((c) => ({ channel: c, hotelId: '1', input: q })), report: [] }; }) }) };
    } };
}
const s2 = (s) => (s.lookups ||= store());
const row = { ...checkPage({ url: 'https://www.sacher.com/en/vienna/', city: 'Vienna' }) };

test('saved link: later runs do not search; a new site is searched alone; 30 days and changes are looked at again', async () => {
    const a = setup(); await (await a.open()).resolve(row); assert.equal(a.calls.find, 1); assert.equal(a.s.m.size, 1);
    const b = setup({ s: a.s }); const r = await (await b.open()).resolve(row); assert.equal(r.saved, true); assert.equal(r.targets.length, 2); assert.equal(r.targets[0].input, undefined); assert.deepEqual(b.calls, { find: 0, chosen: 0, match: [] });
    const c = setup({ s: a.s, channels: ['google', 'agoda', 'booking'] }); const rc = await (await c.open()).resolve(row); assert.deepEqual(c.calls, { find: 0, chosen: 1, match: [['booking']] }); assert.equal(rc.targets.length, 3);
    const later = setup({ s: a.s, now: () => Date.parse('2027-02-15T10:00:00Z') }); await (await later.open()).resolve(row); assert.deepEqual([later.calls.find, later.calls.chosen, later.calls.match.length], [0, 1, 1]);
    const f = setup({ s: a.s, forget: true }); await (await f.open()).resolve(row); assert.equal(f.calls.find, 1);
    const g = await setup({ s: a.s }).open(); assert.equal(await g.links.seen(row.url, row.city, 'agoda', { name: 'Hotel Sacher Wien' }), false); assert.equal(await g.links.seen(row.url, row.city, 'agoda', { name: 'Grand Budapest Palace' }), true);
    const h = setup({ s: a.s }); await (await h.open()).resolve(row); assert.equal(h.calls.find, 1);
    assert.equal(linkKey('https://www.sacher.com/en/vienna/?utm_source=x', 'vienna '), linkKey('http://sacher.com/en/vienna', 'Vienna'));
});

test('a search that hangs ends as "could not check"', async () => {
    const links = await openLinks({ openStore: async () => store() }); const lookups = await openLookups({ openStore: async () => store(), runId: 'x' });
    const r = await createPages({ channels: new Set(['google']), http: {}, getResi: async () => ({}), links, lookups, find: () => new Promise(() => {}), lookupMs: 20 })(row);
    assert.equal(r.answer.code, 'COULD_NOT_CHECK');
    const { createServer } = await import('node:http'); const { createHttp } = await import('../src/http.js');
    const srv = createServer((q, a) => { a.write('<title>slow'); }); await new Promise((ok) => { srv.listen(0, ok); });
    const http = await createHttp({ useDatacenterProxy: false, minDelayMs: 0 }); const t = Date.now();
    await assert.rejects(http.request(`http://127.0.0.1:${srv.address().port}/`, { timeoutMs: 300, retry: false, maxBytes: 1000 })); assert.ok(Date.now() - t < 2000); srv.closeAllConnections(); srv.close();
});

test('right hotel, wrong city: said even when the search in that city shows nothing', async () => {
    const w = world([]); const cl = { name: "Claridge's", entity: E1, address: 'Brook St, London W1K 4HR, United Kingdom', site: 'https://www.claridges.co.uk/' };
    w.google = { async search(q) { return { hotel: null, list: /paris/i.test(q) ? [] : [{ name: cl.name, entity: E1 }] }; }, async hotel() { return { name: cl.name, entity: E1, p: { address: cl.address, site: cl.site, pairs: [] }, http: {} }; } };
    const r = await find({ url: 'https://www.claridges.co.uk', city: 'Paris' }, w); assert.equal(r.status, 'city_differs');
});

test('nothing unproven is saved', async () => {
    const a = setup({ found: { status: 'choose', choices: [{ name: 'A', address: 'B', link: 'C' }] } }); const r = await (await a.open()).resolve(row);
    assert.equal(r.answer.code, 'HOTEL_NOT_PROVEN'); assert.equal(a.s.m.size, 0); assert.equal(a.calls.match.length, 0);
});

test('a site that did not answer is asked again next time', async () => {
    const a = setup({ matched: async () => ({ targets: [{ channel: 'google', hotelId: '1' }], report: [{ channel: 'agoda', status: 'error', message: 'x' }] }) }); await (await a.open()).resolve(row);
    const b = setup({ s: a.s }); await (await b.open()).resolve(row); assert.deepEqual(b.calls.match, [['agoda']]);
});

test('daily limit: for all runs of the day together, paid hotels do not count, saved links go on', async () => {
    const s = store(); const p = (i) => checkPage({ url: `https://h${i}.com/`, city: 'Vienna' });
    const one = await setup({ s, max: 3 }).open(); for (const i of [1, 2]) await one.resolve(p(i));
    const two = await setup({ s, max: 3, run: 'r2' }).open(); await two.resolve(p(3));
    assert.equal((await two.resolve(p(4))).answer.code, 'DAILY_LOOKUPS_USED_UP');
    assert.equal((await two.resolve(p(1))).saved, true);
    await two.lookups.paid(p(3).raw); assert.equal((await two.resolve(p(4))).saved, false);
    const next = await setup({ s, max: 3, run: 'r3', now: () => Date.parse('2026-12-31T10:00:00Z') }).open(); assert.equal(next.lookups.left, 3);
});

test('corrections of the customer win', async () => {
    const { fix } = checkPage({ url: 'https://a.com', fix: 'booking:5, agoda:none' });
    const r = await applyFix([{ channel: 'agoda', hotelId: '1' }, { channel: 'booking', hotelId: '2' }, { channel: 'google', hotelId: '3' }], fix, async (l) => ({ channel: 'booking', hotelId: l.split(':')[1] }));
    assert.deepEqual(r.map((t) => [t.channel, t.hotelId]), [['google', '3'], ['booking', '5']]);
});

test('links that hold only a code: asked by brand and town, proven by the code', async () => {
    const u = 'https://www.ihg.com/holidayinnexpress/hotels/us/en/bristol/brsct/hoteldetail';
    assert.equal(questions(u, null, 'Bristol')[0], 'holiday inn express bristol');
    assert.equal(questions('https://www.bestwestern.com/en_US/book/hotel-rooms.38169.html', null, 'Portland, Oregon')[0], 'best western, Portland, Oregon');
    assert.equal(sameSite(u, 'https://www.ihg.com/holidayinnexpress/hotels/us/en/reservation?cm_mmc=GoogleMaps-_-EX-_-GB-_-BRSCT'), 'same');
    assert.equal(sameSite(u, u.replace('brsct', 'brsnt')), 'host');
    assert.equal(sameSite('https://www.bestwestern.com/en_US/book/hotel-rooms.38169.html', 'https://www.bestwestern.com/en_US/book/hotels-in-portland/x/propertyCode.38169.html?iata=1'), 'same');
    assert.equal(sameSite('https://www.bestwestern.com/en_US/book/hotel-rooms.38169.html', 'https://www.bestwestern.com/en-us/book/hotel/38169?iata=00171880'), 'same');
    assert.equal(sameSite('https://www.bestwestern.com/en_US/book/hotel-rooms.38169.html', 'https://www.bestwestern.com/en-us/book/hotel/38182?iata=00171880'), 'host');
    assert.equal(questions('https://www.wyndhamhotels.com/laquinta/columbus-georgia/la-quinta-columbus-north', { name: 'La Quinta Inn Columbus North' }, 'Columbus, Georgia')[1], 'la quinta columbus north, GA');
    const hix = (n, e, c) => ({ name: `Holiday Inn Express Bristol ${n} by IHG`, entity: e, address: 'Bristol BS1 6NL, United Kingdom', site: u.replace('brsct', c) });
    const r = await find({ url: u, city: 'Bristol' }, world([hix('North', E2, 'brsnt'), hix('City Centre', E1, 'brsct')], { fail: new Error('HTTP 403') })); assert.deepEqual([r.status, r.hotel?.entity], ['found', E1]);
    const no = await find({ url: u.replace('brsct', 'zzzqq'), city: 'Bristol' }, world([hix('North', E2, 'brsnt'), hix('City Centre', E1, 'brsct')], { fail: new Error('HTTP 403') })); assert.notEqual(no.status, 'found');
});

test('Georgia is a state and a country', () => {
    for (const [c, a, r] of [['Columbus, Georgia', '1711 Rollins Way, Columbus, GA 31904', 'yes'], ['Columbus, Georgia', '1 High St, Columbus, OH 43215', 'no'], ['Atlanta, Georgia', '1711 Rollins Way, Columbus, GA 31904', 'no'], ['Tbilisi, Georgia', '1 Rustaveli Ave, Tbilisi 0108, Georgia', 'yes']]) assert.equal(cityFits(c, '', a), r, `${c} / ${a}`);
});

test('a city in Japanese letters is read from the hotel page itself, and only there', async () => {
    const h = { name: 'Kyoto Century Hotel', entity: E1, address: '680 Higashishiokojicho, Kyoto, 600-8216, Japan', site: 'https://www.keihan-x.co.jp/kyoto-centuryhotel/?utm=1' }; const url = 'https://www.keihan-x.co.jp/kyoto-centuryhotel/';
    const w = world([h], { page: '<title>京都センチュリーホテル｜JR京都駅</title>' });
    assert.equal((await find({ url, city: '京都' }, w)).status, 'found'); assert.notEqual((await find({ url, city: '東京' }, w)).status, 'found');
});

test('the address in the text of the page: number, street and postal code together', () => {
    const p = (text, hotels = 1) => ({ hotels, text }); const at = { address: '17 E Monroe St, Chicago, IL 60603' };
    assert.equal(secondProof(p('Call us. 17 East Monroe Street, Chicago, IL 60603'), at), 'address');
    for (const t of ['19 East Monroe Street, Chicago, IL 60603', '17 East Monroe Street, Chicago', '17 rooms near Monroe', 'Chicago 60603']) assert.equal(secondProof(p(t), at), null, t);
    assert.equal(secondProof(p('17 East Monroe Street, Chicago, IL 60603', 3), at), null);
});

test("Google's button holds an old address that leads to the pasted page", async () => {
    const h = { name: 'Hotel Bristol Fjord', entity: E1, address: 'Kristian gate 7, 0164 Oslo, Norway', site: 'https://bristolfjord.no/?utm=1' }; const url = 'https://www.thon-x.com/hotels/norway/oslo/hotel-bristol-fjord/';
    const w = (to) => { const x = world([h]); x.http = { async request(u) { return { url: u.includes('bristolfjord.no') ? to : u, text: '<title>x</title>' }; } }; return x; };
    assert.equal((await find({ url, city: 'Oslo' }, w(url))).status, 'found');
    assert.equal((await find({ url, city: 'Oslo' }, w('https://www.thon-x.com/hotels/norway/oslo/another-house/'))).status, 'choose');
});

test('another brand in the same town is not offered', async () => {
    const r = await find({ url: 'https://www.wyndhamhotels.com/laquinta/columbus-georgia/la-quinta-columbus-north', city: 'Columbus, Georgia' }, world([{ name: 'Hilton Garden Inn Columbus', entity: E1, address: '1500 Bradley Lake Blvd, Columbus, GA 31904', site: 'https://www.hilton.com/en/hotels/csgghgi-hilton-garden-inn-columbus/' }], { fail: new Error('HTTP 403') }));
    assert.equal(r.status, 'not_found');
});

test('sister addresses of one chain with the very same hotel path are the same page', () => {
    assert.equal(sameSite('https://www.leonardo-hotels.com/munich/leonardo-hotel-munchen-city-center', 'https://www.leonardo-hotels.de/munich/leonardo-hotel-munchen-city-center?utm_source=gmb'), 'same');
    assert.equal(sameSite('https://www.nh-collection.com/en/hotel/nh-collection-madrid-gran-via', 'https://www.nh-hotels.com/en/hotel/nh-collection-madrid-gran-via'), 'same');
    assert.equal(sameSite('https://www.leonardo-hotels.com/munich/leonardo-hotel-munchen-city-center', 'https://www.leonardo-hotels.de/munich/leonardo-hotel-munich-city-east'), 'no');
    assert.equal(sameSite('https://www.grand-hotel.com/rooms', 'https://www.grand-hotel.de/rooms'), 'no');
    assert.equal(sameSite('https://www.leonardo-hotels.com/', 'https://www.leonardo-hotels.de/'), 'no');
    assert.equal(sameSite('https://www.agoda.com/leonardo-hotel-munchen-city-center', 'https://www.leonardo-hotels.de/leonardo-hotel-munchen-city-center'), 'no');
});

test('a town in Washington state, the state written in full', () => {
    const at = '1735 Kittelson Rd, Moses Lake, WA 98837';
    assert.equal(cityFits('Moses Lake, Washington', 'Wingate by Wyndham Moses Lake', at), 'yes');
    assert.notEqual(cityFits('Spokane, Washington', 'Wingate by Wyndham Moses Lake', at), 'yes');
    assert.notEqual(cityFits('Georgetown, Washington', 'X Hotel', '1 M St NW, Washington, DC 20007'), 'no');
});

test('a town in New York state, and cities with a name in another language', () => {
    const ny = '1307 Ulster Ave, Kingston, NY 12401';
    assert.equal(cityFits('Kingston, New York', 'Hampton Inn Kingston', ny), 'yes');
    assert.notEqual(cityFits('Albany, New York', 'Hampton Inn Kingston', ny), 'yes');
    assert.equal(cityFits('Kingston, Ontario', 'Hampton Inn Kingston', ny), 'no');
    assert.equal(cityFits('New York', 'X Hotel', '1 W 50th St, New York, NY 10020'), 'yes');
    assert.equal(cityFits('Gothenburg', 'Scandic Opalen', 'Engelbrektsgatan 73, 402 23 G\u00f6teborg, Sweden'), 'yes');
    assert.equal(cityFits('\uc11c\uc6b8', 'Park Hyatt', '606 Teheran-ro, Gangnam District, Seoul, South Korea'), 'yes');
    assert.equal(cityFits('Havana', 'Hotel Nacional', 'Calle 21 y O, Vedado, Plaza La Habana, 10400, Cuba'), 'yes');
    assert.equal(cityFits('\u0627\u0644\u0642\u0627\u0647\u0631\u0629', 'X Hotel', '5 Nile St, Cairo, Egypt'), 'yes');
    assert.equal(cityFits('Gothenburg, Nebraska', 'Scandic Opalen', 'Engelbrektsgatan 73, 402 23 G\u00f6teborg, Sweden'), 'no');
    assert.notEqual(cityFits('\uc11c\uc6b8', 'Park Hyatt', '1 Haeundae, Busan, South Korea'), 'yes');
});

test('chain links with a code: the hotel spelled out in the link comes first, then the short state', () => {
    assert.equal(questions('https://www.bestwestern.com/en-us/book/hotel-rooms/rochester/best-western-rochester-marketplace-inn/33132', null, 'Rochester, New York')[0], 'best western rochester marketplace inn, New York');
    assert.deepEqual(questions('https://www.ihg.com/staybridge/hotels/us/en/wilmington/ilmsb/hoteldetail', null, 'Wilmington, North Carolina'), ['staybridge suites wilmington, North Carolina', 'staybridge suites wilmington, NC', 'staybridge suites wilmington hotel, NC']);
});

test('a second question looks at hotels the first one did not open', async () => {
    const all = Array.from({ length: 7 }, (_, i) => ({ name: `Alpha Hotel ${['Mitte', 'West', 'Nord', 'Park', 'Dom', 'Zoo', 'Spree'][i]}`, entity: `${E1.slice(0, -1)}${'abcdefg'[i]}`, address: `Main Street ${i + 5}, 10115 Berlin, Germany`, site: `https://alphahotels.com/berlin/alpha-hotel-${'abcdefg'[i]}` }));
    const r = await find({ url: 'https://alphahotels.com/berlin/alpha-hotel-g', city: 'Berlin' }, world(all));
    assert.equal(r.status, 'found'); assert.match(r.hotel.name, /Spree/);
});
