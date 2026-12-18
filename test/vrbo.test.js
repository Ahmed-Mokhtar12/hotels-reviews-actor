import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as v from '../src/channels/vrbo.js';
import { isNameInput } from '../src/resolve.js';

test('vrbo parseTarget', () => {
    assert.equal(v.parseTarget('vrbo:63066336').hotelId, '63066336');
    assert.equal(v.parseTarget('https://www.vrbo.com/2165911?expediaPropertyId=63066336&chkin=2027-01-01').hotelId, '63066336');
    assert.equal(v.parseTarget('https://www.fewo-direkt.de/ferienwohnung/p123?expediaPropertyId=42').hotelId, '42');
    const bare = v.parseTarget('https://www.vrbo.com/2165911');
    assert.equal(bare.hotelId, null); assert.ok(bare.extra.missingExpediaId);
    assert.equal(v.parseTarget('https://www.expedia.com/h1.Hotel-Information'), null);
    assert.equal(isNameInput('https://www.vrbo.com/2165911'), false);
});

test('expedia: stay, photos, themes, summary sub-ratings', async () => {
    const ex = await import('../src/channels/expedia.js');
    assert.deepEqual(ex.parseStay('Stayed 2 nights in Dec 2026'), { nights: 2, stayDate: '2026-12-01T00:00:00Z' });
    const r = ex.mapReview({ id: 'x', locale: 'en_US', text: 'ok', reviewScoreWithDescription: { value: '8/10 Good' }, stayDuration: 'Stayed 1 night in Nov 2026',
        travelers: ['Traveled with family'], themes: [{ label: 'Liked: Amenities' }], photos: [{ url: 'https://a/x.jpg?impolicy=resizecrop&rw=204&ra=fit' }] }, { hotelId: '1' });
    assert.equal(r.nights, 1); assert.equal(r.travelerType, 'Traveled with family'); assert.deepEqual(r.tags, ['Liked: Amenities']);
    assert.deepEqual(r.photos, ['https://a/x.jpg?impolicy=resizecrop&rw=1200&ra=fit']);
    const pg = ex.parsePage({ data: { propertyInfo: { summary: { name: 'H' }, reviewInfo: { summary: { totalCount: { raw: 10 }, averageOverallRating: { raw: 9.399 }, cleanliness: { raw: 4.9 }, neighborhoodSatisfaction: { raw: 0 } }, reviews: [] } } } });
    assert.equal(pg.avgRating10, 9.4); assert.deepEqual(pg.subRatings, { cleanliness: 9.8 });
});
