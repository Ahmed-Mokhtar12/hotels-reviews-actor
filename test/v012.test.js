import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as ex from '../src/channels/expedia.js';
import { resolveInput } from '../src/resolve.js';
import { makeReview } from '../src/schema.js';

test('v1.2 optional fields default to null and validate', () => {
    const r = makeReview({ source: 'x', hotelId: 1, reviewId: 2 });
    for (const k of ['recommend', 'stayVerified', 'tripMonth', 'reviewKind', 'inputSite']) assert.equal(r[k], null);
    const r2 = makeReview({ source: 'x', hotelId: 1, reviewId: 2, recommend: false, stayVerified: true, tripMonth: '2017-06', reviewKind: 'claim', inputSite: 'orbitz.com' });
    assert.equal(r2.recommend, false); assert.equal(r2.stayVerified, true); assert.equal(r2.tripMonth, '2017-06');
    assert.equal(makeReview({ source: 'x', hotelId: 1, reviewId: 2, tripMonth: '2017-13', recommend: 'yes' }).tripMonth, null);
});

test('Expedia sister sites: Orbitz, Wotif (.com.au), Travelocity, ebookers, CheapTickets', () => {
    const cases = [
        ['https://www.orbitz.com/Dubai-Hotels-Atlantis-The-Palm.h2235336.Hotel-Information', 'orbitz.com'],
        ['https://www.wotif.com/Dubai-Hotels.h2235336.Hotel-Information', 'wotif.com'],
        ['https://www.wotif.com.au/Dubai-Hotels.h2235336.Hotel-Information', 'wotif.com.au'],
        ['https://www.travelocity.com/Dubai-Hotels.h2235336.Hotel-Information', 'travelocity.com'],
        ['https://www.ebookers.com/Dubai-Hotels.h2235336.Hotel-Information', 'ebookers.com'],
        ['https://www.cheaptickets.com/Dubai-Hotels.h2235336.Hotel-Information', 'cheaptickets.com'],
    ];
    for (const [u, site] of cases) {
        const t = ex.parseTarget(u);
        assert.equal(t?.hotelId, '2235336', u); assert.equal(t.extra.inputSite, site);
    }
    assert.equal(ex.parseTarget('https://www.expedia.com/x.h2235336.Hotel-Information').extra.inputSite, undefined);
    // Hotels.com: hotelId / selected may be the Hotels.com id -> not accepted; expediaPropertyId is.
    assert.equal(ex.parseTarget('https://de.hotels.com/ho123456/?hotelId=999'), null);
    assert.equal(ex.parseTarget('https://de.hotels.com/ho123456/x/?expediaPropertyId=2235336').hotelId, '2235336');
    assert.equal(ex.parseTarget('https://www.orbitz.com/Hotel-Search?selected=2235336').hotelId, '2235336');
    assert.equal(ex.hotelsComSlugName('https://de.hotels.com/ho123456/hotel-adlon-kempinski-berlin-berlin-deutschland/'), 'hotel adlon kempinski berlin berlin deutschland');
    assert.equal(ex.hotelsComSlugName('https://de.hotels.com/ho123456/'), null);
});

test('mapReview carries inputSite from the target', () => {
    const r = ex.mapReview({ id: 'r1', reviewScoreWithDescription: { value: '8/10 Very good' } }, { hotelId: '1', extra: { inputSite: 'orbitz.com' } });
    assert.equal(r.inputSite, 'orbitz.com');
});

test('Hotels.com slug matches Expedia only with city + score', async () => {
    const http = { request: async () => ({ data: { sr: [
        { hotelId: 111, type: 'HOTEL', regionNames: { shortName: 'Hotel Adlon Kempinski Berlin' }, hotelAddress: { city: 'Berlin' } },
        { hotelId: 222, type: 'HOTEL', regionNames: { shortName: 'Hotel Adlon Kempinski' }, hotelAddress: { city: 'Munich' } },
    ] } }) };
    const getResi = async () => ({ client: () => http });
    const t = await resolveInput('https://de.hotels.com/ho123456/hotel-adlon-kempinski-berlin-berlin-deutschland/', null, { getResi });
    assert.equal(t.channel, 'expedia'); assert.equal(t.hotelId, '111'); assert.equal(t.matchVia, 'hotelscom_slug'); assert.equal(t.extra.inputSite, 'hotels.com');
    const none = { request: async () => ({ data: { sr: [{ hotelId: 222, type: 'HOTEL', regionNames: { shortName: 'Hotel Adlon Kempinski' }, hotelAddress: { city: 'Munich' } }] } }) };
    await assert.rejects(resolveInput('https://de.hotels.com/ho123456/hotel-adlon-kempinski-berlin-berlin-deutschland/', null, { getResi: async () => ({ client: () => none }) }), /Could not match/);
});

test('HRS: parseTarget, page parse, mapping, newest-first + stop rules', async () => {
    const hrs = await import('../src/channels/hrs.js');
    const { readFileSync } = await import('node:fs');
    assert.equal(hrs.parseTarget('https://www.hrs.de/de/hotel/393')?.hotelId, '393');
    assert.equal(hrs.parseTarget('https://www.hrs.com/en/hotel/572146?x=1')?.hotelId, '572146');
    assert.equal(hrs.parseTarget('hrs:525919').hotelId, '525919');
    assert.equal(hrs.parseTarget('https://www.hrs.de/de/destination/55133'), null);
    const html = readFileSync(new URL('./fixtures/hrs_hotel_393.html', import.meta.url), 'utf8');
    const pg = hrs.parsePage(html);
    assert.equal(pg.items.length, 49); assert.equal(pg.total, 49); assert.equal(pg.avgRating10, 8.2);
    assert.equal(pg.hotelName, 'Vignette Collection BRISTOL BERLIN by IHG'); assert.equal(pg.subRatings.cleanliness, 8.5);
    const r = hrs.mapReview(pg.items[1], { hotelId: '393' });
    assert.equal(r.source, 'hrs'); assert.equal(r.rating10, 5.33); assert.equal(r.recommend, false); assert.equal(r.travelerType, 'business');
    assert.equal(r.positives, 'Neue Empfangslösung'); assert.ok(r.hotelReply.startsWith('Vielen Dank')); assert.equal(r.subRatings.roomSize, 3);
    assert.equal(r.subRatings.breakfast, undefined); // vote 0 = not rated
    assert.equal(r.reviewId, hrs.reviewIdOf(pg.items[1])); assert.match(r.reviewId, /^hrs_[0-9a-f]{16}$/);
    const http = { request: async () => ({ text: html }) };
    const ctx = { http };
    const rows = []; for await (const x of hrs.fetchReviews({ channel: 'hrs', hotelId: '393' }, { maxReviews: 100 }, ctx)) rows.push(x);
    assert.equal(rows.length, 49); assert.equal(new Set(rows.map((x) => x.reviewId)).size, 49);
    assert.ok(rows.every((x, i) => !i || x.reviewDate <= rows[i - 1].reviewDate));
    assert.equal(ctx.hotelMeta.totalReviews, 49); assert.equal(rows[0].hotelUrl, 'https://www.hrs.de/de/hotel/393');
    const some = []; for await (const x of hrs.fetchReviews({ channel: 'hrs', hotelId: '393' }, { maxReviews: 100, sinceDate: new Date('2025-06-01') }, { http })) some.push(x);
    assert.ok(some.length > 0 && some.length < 49 && some.every((x) => x.reviewDate >= '2025-06-01'));
    const two = []; for await (const x of hrs.fetchReviews({ channel: 'hrs', hotelId: '393' }, { maxReviews: 2 }, { http })) two.push(x);
    assert.equal(two.length, 2);
});

test('TopHotels: parseTarget, list page, full review page, fetch with full text', async () => {
    const th = await import('../src/channels/tophotels.js');
    const { readFileSync } = await import('node:fs');
    assert.equal(th.parseTarget('https://tophotels.ru/hotel/al73035/reviews/list')?.hotelId, '73035');
    assert.equal(th.parseTarget('https://tophotels.ru/en/hotel/al73035')?.hotelId, '73035');
    assert.equal(th.parseTarget('tophotels:al36568').hotelId, '36568');
    assert.equal(th.parseTarget('https://tophotels.ru/review/1569257'), null);
    const list = readFileSync(new URL('./fixtures/tophotels_list.html', import.meta.url), 'utf8');
    const pg = th.parseListPage(list);
    assert.equal(pg.items.length, 8); assert.equal(pg.total, 54); assert.equal(pg.avgRating10, 7.02); assert.equal(pg.hotelName, 'Парк-Отель Пушкин (закрыт)');
    const a = pg.items[0];
    assert.equal(a.id, '1569257'); assert.equal(a.rating, 2.33); assert.equal(a.recommend, false); assert.equal(a.stayVerified, false);
    assert.equal(a.tripMonth, '2017-06'); assert.equal(a.stayDate, '2017-06-01'); assert.equal(a.reviewDate, '2017-07-14'); assert.equal(a.reviewKind, 'claim');
    assert.deepEqual(a.subRatings, { accommodation: 6, service: 2, food: 6 }); assert.equal(a.travelerType, 'couple'); assert.equal(a.reviewerName, 'Александр');
    assert.equal(pg.items[1].title, 'Не 4* ка это'); assert.equal(pg.items[1].recommend, true); assert.equal(pg.items[1].travelerType, 'family');
    const r = th.mapReview(a, { hotelId: '36568' });
    assert.equal(r.source, 'tophotels'); assert.equal(r.rating10, 4.66); assert.equal(r.reviewUrl, 'https://tophotels.ru/review/1569257'); assert.equal(r.language, 'ru');
    const full = th.parseReviewPage(readFileSync(new URL('./fixtures/tophotels_review.html', import.meta.url), 'utf8'));
    assert.ok(full.text.startsWith('Попали с девушкой')); assert.deepEqual(full.pros, ['воздух']); assert.deepEqual(full.cons, ['все остальное']);
    const review = readFileSync(new URL('./fixtures/tophotels_review.html', import.meta.url), 'utf8');
    const urls = [];
    const http = { request: async (u) => { urls.push(u); return { text: /\/review\//.test(u) ? review : list }; } };
    const rows = []; for await (const x of th.fetchReviews({ channel: 'tophotels', hotelId: '36568' }, { maxReviews: 3, tophotelsFullText: true }, { http })) rows.push(x);
    assert.equal(rows.length, 3); assert.match(urls[0], /reviews\/list\?sort=-date&per-page=50&page=1$/);
    assert.ok(rows[0].text.startsWith('Попали')); assert.equal(rows[0].positives, 'воздух');
    const plain = []; for await (const x of th.fetchReviews({ channel: 'tophotels', hotelId: '36568' }, { maxReviews: 50 }, { http })) plain.push(x);
    assert.equal(plain.length, 8); assert.ok(plain[0].text.endsWith('...'));
});

test('votpusk: parseTarget, hotel page, ajax paging', async () => {
    const vo = await import('../src/channels/votpusk.js');
    const { readFileSync } = await import('node:fs');
    assert.equal(vo.parseTarget('https://www.votpusk.ru/hotels/turkey/istanbul/rios-hotel')?.hotelId, 'turkey/istanbul/rios-hotel');
    assert.equal(vo.parseTarget('votpusk:turkey/istanbul/rios-hotel').hotelId, 'turkey/istanbul/rios-hotel');
    assert.equal(vo.parseTarget('https://www.votpusk.ru/hotels/turkey'), null);
    const page = readFileSync(new URL('./fixtures/votpusk_hotel.html', import.meta.url), 'utf8');
    const pg = vo.parseHotelPage(page);
    assert.equal(pg.vid, '6974709'); assert.equal(pg.pages, 7); assert.equal(pg.total, 35); assert.equal(pg.items.length, 5); assert.equal(pg.hotelName, "Rio's Hotel");
    const a = pg.items[0];
    assert.equal(a.id, '9031461'); assert.equal(a.date, '2026-12-06'); assert.equal(a.score, 1.7); assert.equal(a.subRatings.wifi, 5); assert.equal(a.positives, null);
    const r = vo.mapReview(a, { hotelId: 'x' });
    assert.equal(r.source, 'votpusk'); assert.equal(r.rating10, 1.7); assert.deepEqual(r.tags, ['3 гостя']);
    const ajaxRow = '<div class="reviews-table__row"><dd class="reviews-table__name">Ekaterina</dd><dd class="reviews-table__date"> 11 апр. 2025 г. </dd><dd class="reviews-table__days">1 ночь</dd><span class="score__value">9.7</span><div data-id="score5238583"></div><div class="reviews-table__plus">Чисто</div></div>';
    const urls = [];
    const http = { request: async (u) => { urls.push(u); return /hotels-ajax/.test(u) ? { data: { html: ajaxRow.replace('5238583', String(5238583 - urls.length)) } } : { text: page }; } };
    const rows = []; for await (const x of vo.fetchReviews({ channel: 'votpusk', hotelId: 'turkey/istanbul/rios-hotel' }, { maxReviews: 100 }, { http })) rows.push(x);
    assert.equal(rows.length, 11); assert.equal(urls.length, 7); assert.match(urls[1], /get-hotel-reviews\?hotelId=6974709&page=2$/);
    assert.equal(rows[5].nights, 1); assert.equal(rows[5].reviewDate, '2025-04-11T00:00:00.000Z');
});

test('TopHotels: rating-only and mini reviews keep date and kind', async () => {
    const th = await import('../src/channels/tophotels.js');
    const { readFileSync } = await import('node:fs');
    const pg = th.parseListPage(readFileSync(new URL('./fixtures/tophotels_rixos.html', import.meta.url), 'utf8'));
    assert.equal(pg.items.length, 3);
    assert.equal(pg.items[0].reviewDate, '2026-11-30'); assert.equal(pg.items[0].reviewKind, 'miniRating'); assert.equal(pg.items[0].text, null);
    assert.equal(pg.items[1].reviewKind, 'miniReview'); assert.equal(pg.items[1].reviewDate, '2026-11-01');
    assert.equal(pg.items[2].reviewKind, 'review');
});

test('votpusk: a check page is asked again, then reported as blocked, never solved', async () => {
    const vo = await import('../src/channels/votpusk.js');
    const check = '<html><head><title>votpusk.ru</title></head><body>...</body></html>';
    const hotel = '<html><head><title>Rios Hotel (Istanbul)</title></head><body>' + 'x'.repeat(6000) + '</body></html>';
    const read = async (pages) => {
        let n = 0; const rows = [];
        const ctx = { http: { request: async () => ({ status: 200, text: pages[Math.min(n++, pages.length - 1)] }) } };
        try { for await (const r of vo.fetchReviews({ hotelId: 'a/b/c' }, { maxReviews: 5, votpuskPauses: [1, 1] }, ctx)) rows.push(r); } catch (e) { return [n, e.name, e.message]; }
        return [n, 'ok'];
    };
    assert.deepEqual((await read([check, hotel])).slice(0, 2), [2, 'ok']);
    assert.deepEqual((await read([check])).slice(0, 2), [3, 'BlockedError']);
});

test('hrs: a hotel.de link is the same hotel on HRS', async () => {
    const hrs = await import('../src/channels/hrs.js');
    assert.equal(hrs.parseTarget('https://www.hotel.de/de/hotel/64587').hotelId, '64587');
    assert.equal(hrs.parseTarget('https://www.nothotel.de/de/hotel/64587'), null);
});
