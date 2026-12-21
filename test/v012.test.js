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
