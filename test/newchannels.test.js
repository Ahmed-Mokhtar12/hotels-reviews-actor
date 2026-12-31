import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as booking from '../src/channels/bookingdirect.js';
import * as hc from '../src/channels/holidaycheck.js';
import * as ta from '../src/channels/tripadvisor.js';
import * as airbnb from '../src/channels/airbnb.js';
import { createResiHttp, isChallenge } from '../src/httpResi.js';
import { BlockedError } from '../src/http.js';
import { resolveInput } from '../src/resolve.js';

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8'));
const collect = async (g) => { const out = []; for await (const r of g) out.push(r); return out; };
const fakeResi = (handler) => { const calls = []; return { calls, client: (o) => ({ request: async (url, opts = {}) => { calls.push({ url, opts, client: o }); return handler(url, opts, calls.length); } }) }; };

test('parseTarget for new channels', () => {
    assert.equal(booking.parseTarget('booking:263509').hotelId, '263509');
    assert.equal(booking.parseTarget('https://www.booking.com/hotel/ae/x.html?hotel_id=7830624&aid=1').hotelId, '7830624');
    const sl = booking.parseTarget('https://www.booking.com/hotel/ae/atlantis-the-palm.en-gb.html?aid=1');
    assert.equal(sl.hotelId, null); assert.equal(sl.extra.pageName, 'atlantis-the-palm'); assert.equal(sl.extra.cc, 'ae');
    assert.equal(booking.parseTarget('https://www.booking.com/searchresults.html?ss=x'), null);
    const h = hc.parseTarget('https://www.holidaycheck.de/hi/blue-lagoon-resort/595aa16f-6527-3ab6-ad38-47780a2bb341');
    assert.equal(h.hotelId, '595aa16f-6527-3ab6-ad38-47780a2bb341'); assert.equal(h.extra.hotelName, 'blue lagoon resort');
    assert.equal(hc.parseTarget('holidaycheck:595AA16F-6527-3AB6-AD38-47780A2BB341').hotelId, '595aa16f-6527-3ab6-ad38-47780a2bb341');
    const t = ta.parseTarget('https://www.tripadvisor.co.uk/Hotel_Review-g295424-d302457-Reviews-Jumeirah_Burj_Al_Arab-Dubai_Emirate_of_Dubai.html');
    assert.equal(t.hotelId, '302457'); assert.equal(t.extra.geoId, '295424');
    assert.equal(airbnb.parseTarget('https://www.airbnb.co.uk/rooms/20669368?adults=2').hotelId, '20669368');
    assert.equal(airbnb.parseTarget('airbnb:123').hotelId, '123');
    assert.equal(airbnb.parseTarget('https://www.agoda.com/x'), null);
});

test('resolveInput routes new channels; bare Vrbo link needs expediaPropertyId', async () => {
    assert.equal((await resolveInput('booking:263509')).channel, 'booking');
    assert.equal((await resolveInput('https://www.airbnb.com/rooms/1')).channel, 'airbnb');
    assert.equal((await resolveInput('holidaycheck:595aa16f-6527-3ab6-ad38-47780a2bb341')).channel, 'holidaycheck');
    await assert.rejects(resolveInput('https://www.vrbo.com/1234567'), /expediaPropertyId/);
    assert.equal((await resolveInput('https://www.vrbo.com/1234567?expediaPropertyId=63066336')).channel, 'vrbo');
    assert.equal((await resolveInput('https://www.expedia.com/h2235336.Hotel-Information')).channel, 'expedia');
    await assert.rejects(resolveInput('https://www.hotels.com/ho123456/'), /no hotel name/);
    await assert.rejects(resolveInput('https://de.hotels.com/ho123456/hotel-adlon-kempinski-berlin-berlin-deutschland/'), /Could not match/);
    const hc = await resolveInput('https://de.hotels.com/ho123456/hotel-adlon/?expediaPropertyId=7777');
    assert.equal(hc.channel, 'expedia'); assert.equal(hc.hotelId, '7777'); assert.equal(hc.extra.inputSite, 'hotels.com');
    assert.equal((await resolveInput('https://www.tripadvisor.com/Hotel_Review-g1-d2-Reviews.html')).channel, 'tripadvisor');
});

test('booking direct maps and pages', async () => {
    const page = fx('booking_direct_page.json');
    const cards = page.data.reviewListFrontend.reviewCard;
    const r = booking.mapReview(cards[3], { hotelId: '263509' });
    assert.equal(r.source, 'booking'); assert.equal(r.via, 'booking'); assert.equal(r.ratingScale, 10);
    assert.equal(r.reviewId, cards[3].reviewUrl);
    assert.equal(r.reviewDate, new Date(cards[3].reviewedDate * 1000).toISOString());
    const info = { data: { searchQueries: { search: { results: [{ displayName: { text: 'Test Hotel' }, basicPropertyData: { id: 263509, pageName: 'test-hotel', location: { countryCode: 'ae', city: 'Dubai' }, reviewScore: { score: 8.6, reviewsCount: 2934 } } }] } } } };
    const withScores = { data: { reviewListFrontend: { ...page.data.reviewListFrontend, ratingScores: [{ name: 'hotel_clean', value: 9.123 }, { name: 'hotel_staff', value: null }] } } };
    const resi = fakeResi((url, o, n) => ({ data: n === 1 ? info : n === 2 ? withScores : { data: { reviewListFrontend: { reviewCard: [], reviewsCount: 2934 } } } }));
    const ctx = { resi };
    const rows = await collect(booking.fetchReviews({ channel: 'booking', hotelId: '263509', extra: {} }, { maxReviews: 30 }, ctx));
    assert.equal(rows.length, cards.length);
    assert.equal(ctx.hotelMeta.totalReviews, 2934);
    assert.equal(ctx.hotelMeta.hotelName, 'Test Hotel'); assert.equal(ctx.hotelMeta.avgRating10, 8.6);
    assert.deepEqual(ctx.hotelMeta.subRatings, { cleanliness: 9.12 });
    assert.equal(rows[0].hotelName, 'Test Hotel'); assert.equal(rows[0].hotelUrl, 'https://www.booking.com/hotel/ae/test-hotel.html');
    assert.equal(resi.calls[0].opts.json.variables.input.location.destId, 263509);
    assert.equal(resi.calls[1].opts.json.variables.input.hotelId, 263509);
    assert.equal(resi.calls[1].opts.json.variables.input.sorter, 'NEWEST_FIRST');
    const few = await collect(booking.fetchReviews({ channel: 'booking', hotelId: '1', extra: {} }, { maxReviews: 3 }, { resi: fakeResi(() => ({ data: page })) }));
    assert.equal(few.length, 3);
});

test('booking: stay dates, nights, photos; slug resolve and name search', async () => {
    const card = { reviewUrl: 'abc', reviewedDate: 1797582427, reviewScore: 9, textDetails: { lang: 'en', positiveText: 'Good' }, guestDetails: { username: 'A', countryName: 'Kuwait' },
        bookingDetails: { customerType: 'FAMILIES', numNights: 2, checkinDate: '2026-12-16', checkoutDate: '2026-12-18', roomType: { name: 'Ocean Queen Room' } },
        photos: [{ id: 1, urls: [{ size: 'small', url: 'https://x/s.jpg' }, { size: 'max1280', url: 'https://x/l.jpg' }] }] };
    const r = booking.mapReview(card, { hotelId: '1' });
    assert.equal(r.stayDate, '2026-12-16T00:00:00.000Z'); assert.equal(r.nights, 2); assert.deepEqual(r.photos, ['https://x/l.jpg']); assert.equal(r.travelerType, 'family');
    const res = (id, pageName, name) => ({ displayName: { text: name }, basicPropertyData: { id, pageName, location: { countryCode: 'ae', city: 'Dubai' } } });
    const searchAns = { data: { searchQueries: { search: { results: [res(17790031, 'palm-apartment', 'Palm Apt'), res(23227, 'atlantis-the-palm', 'Atlantis, The Palm')] } } } };
    const http = { request: async (url, o) => ({ data: o.json.operationName === 'S' ? searchAns : { data: { autoCompleteSuggestions: { results: [{ destination: { destId: '23227', destType: 'HOTEL' }, displayInfo: { title: 'Atlantis, The Palm', subTitle: 'Dubai, United Arab Emirates' } }, { destination: { destId: '-782831', destType: 'CITY' }, displayInfo: { title: 'Dubai' } }] } } } }) };
    const hit = await booking.resolveSlug(http, 'atlantis-the-palm', 'ae');
    assert.equal(hit.id, '23227'); assert.equal(hit.url, 'https://www.booking.com/hotel/ae/atlantis-the-palm.html');
    assert.equal(await booking.resolveSlug(http, 'atlantis-the-palm', 'fr'), null);
    const hits = await booking.searchBooking(http, 'Atlantis The Palm');
    assert.equal(hits[0].id, '23227'); assert.equal(hits[0].city, 'Dubai'); assert.equal(hits.length, 2);
});

test('holidaycheck maps 1-6 scale and texts', async () => {
    const page = fx('holidaycheck_page.json');
    const r = hc.mapReview(page.items[0], { hotelId: 'u' });
    assert.equal(r.ratingScale, 6); assert.equal(r.rating, 6); assert.equal(r.rating10, 10);
    assert.match(r.text, /Room: /); assert.equal(r.language, 'de');
    assert.equal(r.subRatings.room, 10);
    const resi = fakeResi((url) => ({ data: new URL(url).searchParams.get('offset') === '0' ? page : { items: [], total: page.total } }));
    const ctx = { resi };
    const rows = await collect(hc.fetchReviews({ channel: 'holidaycheck', hotelId: '595aa16f-6527-3ab6-ad38-47780a2bb341', extra: {} }, { maxReviews: 500 }, ctx));
    assert.equal(rows.length, page.items.length); assert.equal(ctx.hotelMeta.totalReviews, 1191);
    assert.equal(resi.calls[0].client.country, 'DE');
    assert.match(resi.calls[0].url, /select=id,entryDate/);
});

test('tripadvisor maps reviews and owner reply', async () => {
    const page = fx('tripadvisor_page.json');
    const items = page[0].data.ReviewsProxy_getPublishedReviewsForLocation[0].result.reviews;
    const withReply = items.find((x) => x.ownerResponse);
    const r = ta.mapReview(withReply, { hotelId: '302457' });
    assert.equal(r.ratingScale, 5); assert.ok(r.hotelReply); assert.ok(r.reviewUrl.startsWith('https://www.tripadvisor.com/ShowUserReviews'));
    const resi = fakeResi((url, o, n) => ({ data: n === 1 ? page : [{ data: { ReviewsProxy_getPublishedReviewsForLocation: [{ result: { totalCount: 7179, reviews: [] } }] } }] }));
    const ctx = { resi };
    const rows = await collect(ta.fetchReviews({ channel: 'tripadvisor', hotelId: '302457', extra: {} }, { maxReviews: 100 }, ctx));
    assert.equal(rows.length, items.length); assert.equal(ctx.hotelMeta.totalReviews, 7179);
    assert.ok(resi.calls[0].client.warmup.url.includes('d302457'));
});

test('airbnb maps and stops at sinceDate', async () => {
    const page = fx('airbnb_page.json');
    const items = page.data.presentation.stayProductDetailPage.reviews.reviews;
    const r = airbnb.mapReview(items[0], { hotelId: '20669368' });
    assert.equal(r.rating10, 8); assert.equal(r.reviewerName, 'Michaela'); assert.equal(r.reviewDate, '2026-12-06T10:11:13.000Z');
    const http = { request: async (url) => { assert.match(url, /StaysPdpReviewsQuery/); return { data: page }; } };
    const rows = await collect(airbnb.fetchReviews({ channel: 'airbnb', hotelId: '20669368', extra: {} }, { maxReviews: 1000, sinceDate: new Date('2026-12-01') }, { http }));
    assert.ok(rows.length >= 1 && rows.length < items.length);
    assert.ok(rows.every((x) => x.reviewDate >= '2026-12-01'));
    assert.equal(airbnb.findHash('{name:"StaysPdpReviewsQuery",type:"query",operationId:"' + 'a'.repeat(64) + '"}'), 'a'.repeat(64));
});

test('httpResi: retries on new sessions, then BlockedError; challenge detection', async () => {
    assert.equal(isChallenge(403, ''), true); assert.equal(isChallenge(202, 'x'), true); assert.equal(isChallenge(200, '{"a":1}'), false);
    assert.equal(isChallenge(200, '<html>captcha-delivery.com</html>'), true);
    let sessions = 0; const seen = [];
    class FakeImpit { constructor(o) { sessions++; this.o = o; } async fetch(url) { seen.push(url); const ok = sessions >= 3 && !url.includes('warm'); return { status: ok ? 200 : 403, text: async () => (ok ? '{"ok":1}' : 'blocked') }; } }
    const resi = await createResiHttp({ minDelayMs: 0, deps: { Impit: FakeImpit, CookieJar: class {}, newProxyUrl: async () => 'http://p' } });
    const c = resi.client({ warmup: { url: 'https://x.com/warm' } });
    const r = await c.request('https://x.com/api');
    assert.deepEqual(r.data, { ok: 1 }); assert.equal(sessions, 3);
    assert.equal(seen.filter((u) => u.includes('warm')).length, 3); // warm-up once per session, status ignored
    const resi2 = await createResiHttp({ minDelayMs: 0, deps: { Impit: class { async fetch() { return { status: 429, text: async () => '' }; } }, CookieJar: class {}, newProxyUrl: async () => 'http://p' } });
    await assert.rejects(resi2.client().request('https://y.com/api'), BlockedError);
    assert.equal(resi2.stats.sessions, 3);
});

test('httpResi: standard proxy first, residential after a refusal, Expedia never on the standard one', async () => {
    const used = []; let refuse = () => false;
    const deps = { CookieJar: class {}, newProxyUrl: async (c, id, plain) => (plain ? 'plain' : 'resi'),
        Impit: class { constructor(o) { this.p = o.proxyUrl; } async fetch(url) { used.push(this.p); return { status: this.p === 'plain' && refuse() ? 403 : 200, text: async () => '{"ok":1}' }; } } };
    const resi = await createResiHttp({ minDelayMs: 0, deps, maxProxyMB: 1 });
    const c = resi.client(); await c.request('https://a.com/1'); await c.request('https://a.com/2');
    assert.deepEqual(used.splice(0), ['plain', 'plain']); assert.equal(resi.stats.bytes, 0); assert.equal(resi.stats.sessions, 0);
    refuse = () => true;
    assert.deepEqual((await c.request('https://a.com/3')).data, { ok: 1 }); await c.request('https://a.com/4');
    assert.deepEqual(used.splice(0), ['plain', 'resi', 'resi']); // stays residential for this hotel
    await resi.client().request('https://a.com/5'); await resi.client().request('https://a.com/6');
    assert.deepEqual(used.splice(0), ['plain', 'resi', 'plain', 'resi']);
    await resi.client().request('https://a.com/7'); // three refusals in a row: not asked again
    await resi.client().request('https://euro.expedia.net/x');
    assert.deepEqual(used.splice(0), ['resi', 'resi']);
    const old = await createResiHttp({ minDelayMs: 0, deps, plainFirst: false });
    await old.client().request('https://b.com/'); assert.deepEqual(used, ['resi']);
});

test('tripadvisor: originals from the German site, only when needed, and never at the cost of a review', async () => {
    const mk = (id, lang, mt, text) => ({ id, rating: 5, title: `t-${text}`, text, language: lang, translationInfo: { translationType: mt ? 'MACHINE' : 'NONE', originalLanguage: lang } });
    const wrap = (reviews) => ({ data: [{ data: { ReviewsProxy_getPublishedReviewsForLocation: [{ result: { totalCount: 2, reviews } }] } }] });
    const go = async (en, de) => { const resi = fakeResi((url) => { if (url.includes('.de/')) { if (!de) throw new Error('down'); return wrap(de); } return wrap(en); });
        return { rows: await collect(ta.fetchReviews({ channel: 'tripadvisor', hotelId: '1', extra: {} }, { maxReviews: 9 }, { resi })), calls: resi.calls }; };
    const en = [mk(1, 'en', false, 'Good'), mk(2, 'it', true, 'Beautiful')];
    const a = await go(en, [mk(2, 'it', false, 'Bello'), mk(1, 'en', true, 'Gut')]);
    assert.deepEqual(a.rows.map((r) => [r.reviewId, r.title, r.text, r.textTranslated, r.language]), [['1', 't-Good', 'Good', null, 'en'], ['2', 't-Bello', 'Bello', 'Beautiful', 'it']]);
    const b = await go(en, null);
    assert.deepEqual(b.rows.map((r) => [r.text, r.textTranslated]), [['Good', null], [null, 'Beautiful']]);
    assert.equal((await go([en[0]], null)).calls.length, 1);
    const { signature, changesOf } = await import('../src/state.js');
    assert.deepEqual(changesOf(signature(b.rows[1]), signature(a.rows[1])), []);
});

test('rakuten parses SSR review cards and pages', async () => {
    const { readFileSync: rf } = await import('node:fs');
    const rk = await import('../src/channels/rakuten.js');
    const html = rf(new URL('./fixtures/rakuten_page.html', import.meta.url), 'utf8');
    const pg = rk.parsePage(html);
    assert.equal(pg.items.length, 20); assert.equal(pg.total, 267); assert.match(pg.hotelName, /花月亭/);
    const r = rk.mapReview(pg.items[1], { hotelId: '68080' });
    assert.equal(r.source, 'rakuten'); assert.equal(r.rating10, 8); assert.equal(r.reviewDate, '2026-11-26T00:00:00.000Z');
    assert.equal(r.travelerType, 'family'); assert.equal(r.subRatings.location, 8); assert.ok(r.roomType);
    assert.ok(pg.items.some((x) => x.reply && x.replyDate));
    assert.equal(rk.parseTarget('https://travel.rakuten.co.jp/HOTEL/68080/68080.html').hotelId, '68080');
    const calls = [];
    const http = { request: async (url) => { calls.push(url); return { text: calls.length === 1 ? html : html.replace(/voice\/68080\?page=\d+/g, 'x') }; } };
    const rows = await collect(rk.fetchReviews({ channel: 'rakuten', hotelId: '68080', extra: {} }, { maxReviews: 100 }, { http }));
    assert.equal(rows.length, 20); // page 2 returns the same ids (deduped) and has no next link
    assert.equal(calls[1], 'https://review.travel.rakuten.co.jp/hotel/voice/68080?page=2');
});

test('naver parses visitor reviews, dates and cursor paging', async () => {
    const { readFileSync: rf } = await import('node:fs');
    const nv = await import('../src/channels/naver.js');
    const json = JSON.parse(rf(new URL('./fixtures/naver_page.json', import.meta.url), 'utf8'));
    const pg = nv.parsePage(json);
    assert.equal(pg.items.length, 50); assert.equal(pg.total, 980);
    const now = new Date('2026-12-15T00:00:00Z');
    assert.equal(nv.naverDate('12.5.토', now), '2026-12-05T00:00:00+09:00');
    assert.equal(nv.naverDate('25.3.10.월', now), '2025-03-10T00:00:00+09:00');
    assert.equal(nv.naverDate('12.20.일', now), '2025-12-20T00:00:00+09:00'); // future date -> last year
    const r = nv.mapReview(pg.items[0], { hotelId: '11583194' }, {}, now);
    assert.equal(r.source, 'naver'); assert.ok(r.reviewId); assert.ok(r.reviewDate); assert.equal(r.language, 'ko');
    assert.equal(nv.parseTarget('https://map.naver.com/p/entry/place/11583194?c=15').hotelId, '11583194');
    assert.equal(nv.parseTarget('https://m.place.naver.com/accommodation/11583194/review/visitor').hotelId, '11583194');
    assert.equal(nv.parseTarget('naver:11583194').channel, 'naver');
    const bodies = [];
    const second = JSON.parse(JSON.stringify(json)); second[0].data.visitorReviews.items = second[0].data.visitorReviews.items.slice(0, 5).map((x, i) => ({ ...x, id: 'z' + i, cursor: 'c' + i }));
    const http = { request: async (url, o = {}) => {
        if (!o.method) return { text: '<meta property="og:title" content="더그랜드롯데 서울 : 네이버">' };
        bodies.push(JSON.parse(o.body)); return { data: bodies.length === 1 ? json : second };
    } };
    const ctx = { http };
    const rows = await collect(nv.fetchReviews({ channel: 'naver', hotelId: '11583194', extra: {} }, { maxReviews: 1000 }, ctx));
    assert.equal(rows.length, 55); assert.equal(rows[0].hotelName, '더그랜드롯데 서울');
    assert.equal(bodies[1][0].variables.input.after, json[0].data.visitorReviews.items[49].cursor);
});

test('expedia parses reviews, targets and pages', async () => {
    const { readFileSync: rf } = await import('node:fs');
    const ex = await import('../src/channels/expedia.js');
    const json = JSON.parse(rf(new URL('./fixtures/expedia_page.json', import.meta.url), 'utf8'));
    const pg = ex.parsePage(json);
    assert.equal(pg.items.length, 50); assert.equal(pg.total, 1633); assert.equal(pg.hotelName, 'Atlantis, The Palm');
    const r = ex.mapReview(pg.items[0], { hotelId: '2235336' });
    assert.equal(r.source, 'expedia'); assert.equal(r.rating10, 8); assert.equal(r.reviewDate, '2026-12-14T00:00:00.000Z');
    assert.equal(r.language, 'en'); assert.ok(r.hotelReply); assert.equal(ex.expDate('2 Sept 2026'), '2026-09-02T00:00:00Z');
    assert.equal(ex.parseTarget('https://www.expedia.com/Dubai-Hotels-Atlantis-The-Palm.h2235336.Hotel-Information?chkin=2027-01-01').hotelId, '2235336');
    assert.equal(ex.parseTarget('https://uk.hotels.com/h2235336.Hotel-Information').hotelId, '2235336');
    assert.equal(ex.parseTarget('expedia:527497').hotelId, '527497');
    assert.equal(ex.parseTarget('https://www.booking.com/hotel/ae/x.html'), null);
    assert.ok(ex.isLegacyHotelsCom('https://www.hotels.com/ho123456/'));
    const bodies = [];
    const http = { request: async (url, o) => { bodies.push(JSON.parse(o.body)); return { data: bodies.length === 1 ? json : [{ data: { propertyInfo: { reviewInfo: { reviews: [] } } } }] }; } };
    const rows = await collect(ex.fetchReviews({ channel: 'expedia', hotelId: '2235336', extra: {} }, { maxReviews: 500 }, { resi: { client: () => http } }));
    assert.equal(rows.length, 50); assert.equal(rows[0].hotelName, 'Atlantis, The Palm');
    assert.equal(bodies[1][0].variables.searchCriteria.secondary.counts[0].value, 50);
});

test('yanolja parses reviews, relative dates, pinned best reviews last', async () => {
    const { readFileSync: rf } = await import('node:fs');
    const yj = await import('../src/channels/yanolja.js');
    const json = JSON.parse(rf(new URL('./fixtures/yanolja_page.json', import.meta.url), 'utf8'));
    const pg = yj.parsePage(json);
    assert.equal(pg.items.length, 20); assert.equal(pg.total, 184); assert.equal(pg.hotelName, '안산 호텔 정');
    const now = new Date('2026-12-15T03:00:00Z');
    assert.equal(yj.yaDate('2일 전', now), '2026-12-13T00:00:00+09:00');
    assert.equal(yj.yaDate('2026.12.05', now), '2026-12-05T00:00:00+09:00');
    const r = yj.mapReview(pg.items[4], { hotelId: '10054831' }, {}, now);
    assert.equal(r.source, 'yanolja'); assert.equal(r.rating10, 10); assert.ok(r.text); assert.ok(r.hotelReply);
    assert.equal(yj.parseTarget('https://nol.yanolja.com/stay/domestic/10054831?x=1').hotelId, '10054831');
    assert.equal(yj.parseTarget('yanolja:10054831').channel, 'yanolja');
    const calls = [];
    const last = JSON.parse(JSON.stringify(json)); last.meta.isLast = true; last.data.body.reviewListSection.filteredReviewList = [];
    const http = { request: async (url) => { calls.push(url); return { data: calls.length === 1 ? json : last }; } };
    const rows = await collect(yj.fetchReviews({ channel: 'yanolja', hotelId: '10054831', extra: {} }, { maxReviews: 100 }, { http }));
    assert.equal(rows.length, 20); assert.equal(rows[0].hotelName, '안산 호텔 정');
    assert.ok(!json.data.body.reviewListSection.filteredReviewList.slice(0, 3).some((x) => x.reviewId === Number(rows[0].reviewId))); // pinned best moved last
    assert.match(calls[1], /page=2&sort=HOST_CHOICE/);
});

test('ostrovok maps reviews and walks languages', async () => {
    const { readFileSync: rf } = await import('node:fs');
    const os = await import('../src/channels/ostrovok.js');
    const json = JSON.parse(rf(new URL('./fixtures/ostrovok_page.json', import.meta.url), 'utf8'));
    assert.equal(json.reviews.length, 100);
    const r = os.mapReview(json.reviews[0], { hotelId: 'florinn' }, 'ru');
    assert.equal(r.source, 'ostrovok'); assert.equal(r.rating10, 9.3); assert.equal(r.reviewDate, '2026-12-06T11:56:30.313Z');
    assert.match(r.text, /^\+ /); assert.equal(r.travelerType, 'solo'); assert.equal(r.subRatings.cleanliness, 10);
    const t = os.parseTarget('https://ostrovok.ru/hotel/russia/moscow/mid8662967/florinn/?q=1');
    assert.equal(t.hotelId, 'florinn'); assert.equal(t.extra.masterId, '8662967');
    const calls = [];
    const http = { request: async (url) => {
        calls.push(url);
        if (!url.includes('/site/reviews')) return { text: '<title>Florinn Mini-Hotel 3* in Moscow 238 reviews</title>' };
        if (url.includes('lang=ru&page=1')) return { data: json };
        if (url.includes('lang=en&page=1')) return { data: { reviews: [{ ...json.reviews[0], id: 1 }], total: 1 } };
        if (url.includes('lang=de')) throw new Error('HTTP 400');
        return { data: { reviews: [], total: 0 } };
    } };
    const rows = await collect(os.fetchReviews(t, { ostrovokLangs: ['ru', 'en', 'de', 'fr'] }, { http }));
    assert.equal(rows.length, 98); // 97 own reviews (3 TripAdvisor snippets skipped) + 1 en
    assert.equal(rows[0].hotelName, 'Florinn Mini-Hotel 3*'); assert.equal(rows[97].language, 'en');
    assert.ok(calls.some((u) => u.includes('lang=ru&page=2')));
});

test('tripadvisor: photos from the review', async () => {
    const ta = await import('../src/channels/tripadvisor.js');
    const page = fx('tripadvisor_page.json'); const d = Array.isArray(page) ? page[0] : page;
    const r0 = d.data.ReviewsProxy_getPublishedReviewsForLocation[0].result.reviews[0];
    const row = ta.mapReview(r0, { hotelId: '302457' });
    assert.equal(row.photos.length, 7); assert.match(row.photos[0], /w=1200&h=1200/);
});
