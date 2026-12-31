import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ch from '../src/channels/tripcom.js';
import { BlockedError } from '../src/http.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/ctrip_page.json', import.meta.url), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));

function mockHttp(handler) {
    const calls = [];
    return { calls, request: async (url, o = {}) => { calls.push({ url, ...o }); return handler(url, o, calls.length); } };
}
const pageResp = (list, total = 765) => { const f = clone(fixture); f.data.commentList = list; f.data.totalCount = total; f.data.totalCountForPage = total; return { status: 200, data: f, text: '' }; };
async function collect(gen) { const out = []; for await (const r of gen) out.push(r); return out; }

test('parseTarget', () => {
    assert.deepEqual(ch.parseTarget('https://www.trip.com/hotels/dubai-hotel-detail-984964/atlantis-the-palm-dubai/'),
        { channel: 'tripcom', hotelId: '984964', extra: { url: 'https://www.trip.com/hotels/dubai-hotel-detail-984964/atlantis-the-palm-dubai/', city: 'dubai', slug: 'atlantis-the-palm-dubai' } });
    assert.equal(ch.parseTarget('https://ae.trip.com/hotels/dubai-hotel-detail-984964/atlantis-the-palm-dubai/review.html?x=1').hotelId, '984964');
    assert.equal(ch.parseTarget('https://us.trip.com/hotels/detail/?cityId=220&hotelId=984964').hotelId, '984964');
    assert.equal(ch.parseTarget('https://hotels.ctrip.com/hotels/984964.html').hotelId, '984964');
    assert.equal(ch.parseTarget('tripcom:984964').hotelId, '984964');
    assert.equal(ch.parseTarget('https://www.booking.com/hotel/ae/x.html'), null);
    assert.equal(ch.parseTarget('https://www.trip.com/flights/'), null);
});

test('chinaTimeToDate converts UTC+8', () => {
    assert.equal(ch.chinaTimeToDate('2026-12-13 01:10:37').toISOString(), '2026-12-12T17:10:37.000Z');
});

test('maps fixture comment', () => {
    const t = ch.parseTarget('https://www.trip.com/hotels/dubai-hotel-detail-984964/atlantis-the-palm-dubai/');
    const c = fixture.data.commentList[0];
    const r = ch.mapComment(c, t);
    assert.equal(r.source, 'tripcom'); assert.equal(r.via, 'ctrip');
    assert.equal(r.reviewId, '2203101164');
    assert.equal(r.text, 'It is very good and nice service is the top');
    assert.equal(r.textTranslated, '服务非常好，一流。');
    assert.equal(r.rating, 5); assert.equal(r.ratingScale, 5); assert.equal(r.rating10, 10);
    assert.equal(r.reviewDate, '2026-12-12T17:10:37.000Z');
    assert.equal(r.stayDate, '2026-12-01T00:00:00.000Z');
    assert.equal(r.reviewerName, 'Mohamad eskeif');
    assert.equal(r.travelerType, 'other');
    assert.equal(r.language, 'en');
    const withReply = fixture.data.commentList.find((x) => x.feedbackList.length);
    const r2 = ch.mapComment(withReply, t);
    assert.ok(r2.hotelReply && r2.hotelReply.length > 10);
    assert.ok(r2.hotelReplyDate);
    assert.equal(ch.mapComment(c, t, { includeReviewerNames: false }).reviewerName, null);
    assert.equal(ch.mapComment(fixture.data.commentList[6], t).language, 'zh');
});

test('fetchReviews: request shape, paging, maxReviews, meta', async () => {
    const list = fixture.data.commentList;
    const http = mockHttp((url, o, n) => pageResp(n === 1 ? list : list.map((c) => ({ ...c, id: c.id + n * 1e10 })), 25));
    const ctx = { http };
    const t = ch.parseTarget('https://www.trip.com/hotels/dubai-hotel-detail-984964/atlantis-the-palm-dubai/');
    const rows = await collect(ch.fetchReviews(t, { maxReviews: 15, pageSize: 10 }, ctx));
    assert.equal(rows.length, 15);
    assert.equal(http.calls.length, 2);
    const c0 = http.calls[0];
    assert.equal(c0.url, 'https://m.ctrip.com/restapi/soa2/33278/getHotelCommentList');
    assert.equal(c0.method, 'POST');
    assert.equal(c0.headers.origin, 'https://hotels.ctrip.com');
    assert.equal(c0.json.hotelId, 984964); assert.equal(c0.json.pageIndex, 1); assert.equal(c0.json.repeatComment, 0, 'folded reviews must be in the list'); assert.equal(http.calls[1].json.pageIndex, 2);
    assert.equal(ctx.hotelMeta.totalReviews, 25);
    assert.equal(ctx.hotelMeta.hotelName, 'Atlantis The Palm Dubai');
    assert.ok(!ctx.partial);
});

test('fetchReviews: stops at total pages and on empty list', async () => {
    const list = fixture.data.commentList;
    const http = mockHttp((url, o, n) => pageResp(n <= 2 ? list.map((c) => ({ ...c, id: c.id + n })) : [], 100));
    const rows = await collect(ch.fetchReviews({ channel: 'tripcom', hotelId: '1', extra: {} }, { pageSize: 10 }, { http, sleep: async () => {} }));
    assert.equal(rows.length, 20); assert.equal(http.calls.length, 2 + ch.EMPTY_TRIES);
});
test('fetchReviews: an empty answer is asked again; empty every time is said when reviews are announced', async () => {
    const list = fixture.data.commentList; const target = { channel: 'tripcom', hotelId: '1', extra: {} }; const sleep = async () => {};
    const once = { http: mockHttp((url, o, n) => (n === 1 ? pageResp([], 0) : pageResp(list, 10))), sleep };
    assert.equal((await collect(ch.fetchReviews(target, {}, once))).length, 10); assert.ok(!once.partial); assert.equal(once.hotelMeta.totalReviews, 10);
    const none = { http: mockHttp(() => pageResp([], 0)), sleep };
    assert.equal((await collect(ch.fetchReviews(target, {}, none))).length, 0); assert.ok(!none.partial); assert.equal(none.http.calls.length, ch.EMPTY_TRIES);
    const hidden = { http: mockHttp(() => pageResp([], 50)), sleep };
    await collect(ch.fetchReviews(target, { sinceDate: new Date('2026-01-01') }, hidden)); assert.equal(hidden.partialReason, 'tripcom_page_1_empty');
});

test('fetchReviews: sinceDate with unsorted order skips old, stops when a page has nothing new', async () => {
    const list = fixture.data.commentList; // unsorted (orderBy=1)
    const http = mockHttp((url, o, n) => pageResp(n === 1 ? list : list.map((c) => ({ ...c, id: c.id + n, createDate: '2020-01-01 00:00:00' })), 1000));
    const rows = await collect(ch.fetchReviews({ channel: 'tripcom', hotelId: '1', extra: {} }, { sinceDate: new Date('2026-12-05T00:00:00Z') }, { http }));
    assert.deepEqual(rows.map((r) => r.reviewId).sort(), ['2196126586', '2199633263', '2203096127', '2203101164', '2203279767']);
    assert.equal(http.calls.length, 3); // two old pages in a row: Trip.com is not newest first
});

test('fetchReviews: known reviews are skipped, two pages of known reviews end the reading', async () => {
    const list = fixture.data.commentList;
    const http = mockHttp((url, o, n) => pageResp(list.map((c) => ({ ...c, id: c.id + n })), 1000));
    const known = new Set([2, 3, 4, 5].flatMap((n) => list.map((c) => String(c.id + n))));
    const rows = await collect(ch.fetchReviews({ channel: 'tripcom', hotelId: '1', extra: {} }, { knownIds: known }, { http }));
    assert.equal(rows.length, new Set(list.map((c) => String(c.id + 1))).size); assert.equal(http.calls.length, 3);
});

const SSR_HTML = `<html><head><script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org', '@type': 'Hotel', name: 'Atlantis, The Palm',
    aggregateRating: { '@type': 'AggregateRating', ratingValue: 4.7, bestRating: 5, reviewCount: 2345 },
    review: [
        { '@type': 'Review', author: { '@type': 'Person', name: 'An‍na' }, datePublished: '2026-12-01', reviewBody: 'Great', reviewRating: { ratingValue: 5, bestRating: 5 } },
        { '@type': 'Review', author: { '@type': 'Person', name: 'Bob' }, datePublished: '2026-12-10', reviewBody: 'Good', reviewRating: { ratingValue: 4, bestRating: 5 } },
    ] })}</script></head></html>`;

test('fetchReviews: API failure on page 1 falls back to SSR JSON-LD', async () => {
    const t = ch.parseTarget('https://www.trip.com/hotels/dubai-hotel-detail-984964/atlantis-the-palm-dubai/');
    const http = mockHttp((url) => {
        if (url.includes('m.ctrip.com')) throw new Error('m.ctrip.com HTTP 500: x');
        return { status: 200, text: SSR_HTML, data: null };
    });
    const ctx = { http };
    const rows = await collect(ch.fetchReviews(t, {}, ctx));
    assert.equal(http.calls[1].url, 'https://www.trip.com/hotels/dubai-hotel-detail-984964/atlantis-the-palm-dubai/review.html');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].via, 'tripcom_ssr'); assert.equal(rows[0].reviewerName, 'Bob');
    assert.equal(rows[1].reviewerName, 'Anna');
    assert.equal(ctx.partial, true); assert.equal(ctx.partialReason, 'ssr_first_page_only');
    assert.equal(ctx.hotelMeta.hotelName, 'Atlantis, The Palm');
    assert.equal(ctx.hotelMeta.totalReviews, 2345); assert.equal(ctx.hotelMeta.avgRating10, 9.4);
});

test('fetchReviews: Ack failure triggers fallback; blocked SSR propagates BlockedError', async () => {
    const http = mockHttp((url) => {
        if (url.includes('m.ctrip.com')) return { status: 200, data: { ResponseStatus: { Ack: 'Failure' } }, text: '' };
        throw new BlockedError('www.trip.com returned 430', 430);
    });
    await assert.rejects(collect(ch.fetchReviews({ channel: 'tripcom', hotelId: '5', extra: {} }, {}, { http })), BlockedError);
    assert.equal(http.calls[1].url, 'https://www.trip.com/hotels/detail/?hotelId=5');
});

test('fetchReviews: BlockedError on later page propagates without retry', async () => {
    const http = mockHttp((url, o, n) => { if (n === 2) throw new BlockedError('m.ctrip.com returned 429', 429); return pageResp(fixture.data.commentList, 100); });
    const out = [];
    await assert.rejects(async () => { for await (const r of ch.fetchReviews({ channel: 'tripcom', hotelId: '1', extra: {} }, {}, { http })) out.push(r); }, BlockedError);
    assert.equal(out.length, 10); assert.equal(http.calls.length, 2);
});
test('oldWay hides folded reviews again', async () => {
    const { buildBody } = await import('../src/channels/tripcom.js');
    assert.equal(buildBody('1', 1).repeatComment, 0); assert.equal(buildBody('1', 1, { oldWay: true }).repeatComment, 1);
});
