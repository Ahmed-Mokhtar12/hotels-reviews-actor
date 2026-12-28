import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ch from '../src/channels/hostelworld.js';
import { BlockedError } from '../src/http.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/hostelworld_page.json', import.meta.url), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
function mockHttp(handler) {
    const calls = [];
    return { calls, request: async (url, o = {}) => { calls.push({ url, ...o }); return handler(url, o, calls.length); } };
}
async function collect(gen) { const out = []; for await (const r of gen) out.push(r); return out; }
const err2051 = () => new Error('prod.apigee.hostelworld.com HTTP 400: {"errors":[{"code":2051,"message":"wrong pagination parameters"}]}');
const perPageOf = (url) => Number(new URL(url).searchParams.get('per-page'));
const pageOf = (url) => Number(new URL(url).searchParams.get('page'));

test('parseTarget', () => {
    assert.deepEqual(ch.parseTarget('https://www.hostelworld.com/hostels/p/319464/some-hostel-name/'),
        { channel: 'hostelworld', hotelId: '319464', extra: { url: 'https://www.hostelworld.com/hostels/p/319464/some-hostel-name/', slug: 'some-hostel-name' } });
    assert.equal(ch.parseTarget('https://www.hostelworld.com/pwa/hostels/p/319464/x/?from=1').hotelId, '319464');
    assert.equal(ch.parseTarget('https://www.hostelworld.com/hosteldetails.php/Generator-London/London/6312').hotelId, '6312');
    assert.equal(ch.parseTarget('https://www.hostelworld.com/hosteldetails.php/Generator-London/London/6312').extra.slug, 'Generator-London');
    assert.equal(ch.parseTarget('hostelworld:319464').hotelId, '319464');
    assert.equal(ch.parseTarget('https://www.trip.com/hotels/x'), null);
});

test('maps fixture review', () => {
    const t = { channel: 'hostelworld', hotelId: '319464', hotelName: 'X', hotelUrl: 'u' };
    const r = ch.mapReview(fixture.reviews[0], t);
    assert.equal(r.source, 'hostelworld'); assert.equal(r.via, 'hostelworld');
    assert.equal(r.reviewId, '16767440');
    assert.equal(r.rating, 100); assert.equal(r.ratingScale, 100); assert.equal(r.rating10, 10);
    assert.match(r.text, /great stay/); assert.equal(r.textTranslated, null);
    assert.equal(r.language, 'en');
    assert.equal(r.reviewDate, '2026-12-10T00:00:00.000Z');
    assert.equal(r.reviewerName, 'aniketmathur184114'); assert.equal(r.reviewerCountry, 'India');
    assert.equal(r.travelerType, 'solo');
    assert.deepEqual(r.subRatings, { safety: 10, location: 10, staff: 10, atmosphere: 10, cleanliness: 10, facilities: 10 });
    const notMt = { ...clone(fixture.reviews[0]), isMachineTranslated: false, ownerComment: { notes: 'Thanks!', date: '2026-12-11' }, liked: 'beds', rating: { ...fixture.reviews[0].rating, value: 84, overall: 84, staff: 90 } };
    const r2 = ch.mapReview(notMt, t, { includeReviewerNames: false });
    assert.match(r2.text, /great stay/); assert.equal(r2.textTranslated, null);
    assert.equal(r2.hotelReply, 'Thanks!'); assert.equal(r2.positives, 'beds');
    assert.equal(r2.rating10, 8.4); assert.equal(r2.subRatings.staff, 9);
    assert.equal(r2.reviewerName, null);
});

test('fetchReviews: paging, URL, meta, maxReviews', async () => {
    const http = mockHttp((url) => {
        const f = clone(fixture); const p = pageOf(url);
        f.reviews = f.reviews.map((r) => ({ ...r, id: `${r.id}_${p}` }));
        return { status: 200, data: f, text: '' };
    });
    const ctx = { http };
    const t = ch.parseTarget('https://www.hostelworld.com/hostels/p/319464/happy-hostel/');
    const rows = await collect(ch.fetchReviews(t, { maxReviews: 120 }, ctx));
    assert.equal(rows.length, 120); assert.equal(http.calls.length, 3);
    assert.equal(http.calls[0].url, 'https://prod.apigee.hostelworld.com/legacy-hwapi-service/2.2/properties/319464/reviews/?page=1&sort=newest&allLanguages=true&monthCount=72&per-page=50');
    assert.equal(ctx.hotelMeta.totalReviews, 132); assert.equal(ctx.hotelMeta.hotelName, 'Happy Hostel');
    assert.equal(rows[0].hotelName, 'Happy Hostel');
});

test('fetchReviews: stops at numberOfPages', async () => {
    const http = mockHttp((url) => { const f = clone(fixture); f.reviews = f.reviews.map((r) => ({ ...r, id: `${r.id}_${pageOf(url)}` })); return { status: 200, data: f }; });
    const rows = await collect(ch.fetchReviews({ channel: 'hostelworld', hotelId: '1', extra: {} }, {}, { http }));
    assert.equal(http.calls.length, 3); assert.equal(rows.length, 150);
});

test('fetchReviews: sinceDate and knownIds stop', async () => {
    const http = mockHttp(() => ({ status: 200, data: clone(fixture) }));
    let rows = await collect(ch.fetchReviews({ channel: 'hostelworld', hotelId: '1', extra: {} }, { sinceDate: new Date('2026-08-01') }, { http }));
    assert.equal(rows.length, 5); assert.equal(http.calls.length, 2);
    rows = await collect(ch.fetchReviews({ channel: 'hostelworld', hotelId: '1', extra: {} }, { knownIds: new Set(['16716260']) }, { http }));
    assert.equal(rows.length, fixture.reviews.length - 1); // skipped, but not the end: the rest of the page is still read
    const all = mockHttp(() => ({ status: 200, data: clone(fixture) }));
    rows = await collect(ch.fetchReviews({ channel: 'hostelworld', hotelId: '1', extra: {} }, { knownIds: new Set(fixture.reviews.map((r) => String(r.id))) }, { http: all }));
    assert.equal(rows.length, 0); assert.equal(all.calls.length, 1);
});

test('fetchReviews: 2051 on page 1 probes total and refetches with per-page=total', async () => {
    const small = clone(fixture); small.reviews = small.reviews.slice(0, 7); small.pagination = { prev: null, next: null, numberOfPages: 1, totalNumberOfItems: 7 };
    const http = mockHttp((url) => {
        const pp = perPageOf(url);
        if (pp > 7) throw err2051();
        const f = clone(small); f.reviews = f.reviews.slice(0, pp); f.pagination.numberOfPages = Math.ceil(7 / pp);
        return { status: 200, data: f };
    });
    const ctx = { http };
    const rows = await collect(ch.fetchReviews({ channel: 'hostelworld', hotelId: '1', extra: {} }, {}, ctx));
    assert.equal(rows.length, 7);
    assert.deepEqual(http.calls.map((c) => perPageOf(c.url)), [50, 1, 7]);
    assert.equal(ctx.hotelMeta.totalReviews, 7);
});

test('fetchReviews: 2051 with zero reviews ends cleanly', async () => {
    const http = mockHttp(() => { throw err2051(); });
    const ctx = { http };
    const rows = await collect(ch.fetchReviews({ channel: 'hostelworld', hotelId: '1', extra: {} }, {}, ctx));
    assert.equal(rows.length, 0); assert.equal(http.calls.length, 2); assert.equal(ctx.hotelMeta.totalReviews, 0);
});

test('fetchReviews: 2051 on a later page is treated as end', async () => {
    const http = mockHttp((url) => { if (pageOf(url) === 2) throw err2051(); return { status: 200, data: clone(fixture) }; });
    const rows = await collect(ch.fetchReviews({ channel: 'hostelworld', hotelId: '1', extra: {} }, {}, { http }));
    assert.equal(rows.length, 50); assert.equal(http.calls.length, 2);
});

test('fetchReviews: BlockedError propagates, no retry', async () => {
    const http = mockHttp(() => { throw new BlockedError('prod.apigee.hostelworld.com returned 403', 403); });
    await assert.rejects(collect(ch.fetchReviews({ channel: 'hostelworld', hotelId: '1', extra: {} }, {}, { http })), BlockedError);
    assert.equal(http.calls.length, 1);
});
