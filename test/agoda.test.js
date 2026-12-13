import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as agoda from '../src/channels/agoda.js';

const load = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), 'utf8'));
const POOL = load('agoda_pool_page');
const OWN = load('agoda_own_page');

// Build a response for a provider/page from the pool fixture (50 per provider on page 1).
function providerPage(providerId, { comments, total } = {}) {
    const base = structuredClone(POOL);
    base.comments = comments ?? base.comments.filter((c) => c.providerId === providerId);
    if (total !== undefined) base.providerList = base.providerList.map((p) => (p.id === providerId ? { ...p, totalIndex: total } : p));
    return base;
}
const empty = (data) => ({ ...structuredClone(data), comments: [] });

function mockCtx(handler) {
    const calls = [];
    const ctx = {
        calls,
        sleep: async () => {},
        log: { info() {}, debug() {}, warning() {} },
        http: {
            async request(url, o) {
                calls.push({ url, ...o });
                const data = await handler(o?.json, calls.length, o);
                return { status: 200, data, text: JSON.stringify(data) };
            },
        },
    };
    return ctx;
}
async function collect(gen) { const out = []; for await (const r of gen) out.push(r); return out; }

test('exports contract surface', () => {
    assert.equal(agoda.id, 'agoda');
    assert.equal(typeof agoda.parseTarget, 'function');
    assert.equal(typeof agoda.fetchReviews, 'function');
    assert.equal(typeof agoda.resolveAgodaUrl, 'function');
    assert.equal(typeof agoda.searchAgoda, 'function');
});

test('sort id is "Most recent" from fixture', () => {
    assert.equal(POOL.reviewsSortOptions[String(agoda.SORT_MOST_RECENT)], 'Most recent');
});

test('parseTarget', () => {
    assert.deepEqual(agoda.parseTarget('agoda:239394'), { channel: 'agoda', hotelId: '239394', extra: {} });
    assert.equal(agoda.parseTarget('239394'), null);
    assert.equal(agoda.parseTarget('239394', 'agoda').hotelId, '239394');
    assert.equal(agoda.parseTarget('https://www.agoda.com/two-seasons/hotel/dubai-ae.html?hotel_id=239394&x=1').hotelId, '239394');
    assert.equal(agoda.parseTarget('https://www.agoda.com/partners/partnersearch.aspx?hid=239394').hotelId, '239394');
    assert.equal(agoda.parseTarget('https://www.agoda.com/hotel/239394').hotelId, '239394');
    assert.equal(agoda.parseTarget('https://www.agoda.com/two-seasons/hotel/dubai-ae.html'), null);
    assert.equal(agoda.parseTarget('https://www.booking.com/hotel/ae/x.html?hotel_id=1'), null);
    assert.equal(agoda.parseTarget(''), null);
    assert.equal(agoda.parseTarget('garbage'), null);
});

test('resolveAgodaUrl extracts id from HTML', async () => {
    const http = { request: async () => ({ text: '<script>var x = {"propertyId": 239394, "hotelId":239394}</script>' }) };
    assert.equal(await agoda.resolveAgodaUrl('https://www.agoda.com/two-seasons/hotel/dubai-ae.html', http), '239394');
    const none = { request: async () => ({ text: '<html></html>' }) };
    assert.equal(await agoda.resolveAgodaUrl('https://www.agoda.com/x/hotel/y.html', none), null);
});

test('searchAgoda maps property items defensively', async () => {
    let seenUrl;
    const http = { request: async (url) => { seenUrl = url; return { data: { ViewModelList: [
        { Name: 'Dubai', ResultType: 'City', ObjectId: 2994 },
        { Name: 'Two Seasons Hotel', ResultType: 'Hotel', ObjectId: 239394, CityName: 'Dubai', CountryName: 'UAE' },
        { name: 'Other', hotelId: 111, cityName: 'X', countryName: 'Y' },
    ] } }; } };
    const r = await agoda.searchAgoda('Two Seasons', http);
    assert.match(seenUrl, /searchText=Two\+Seasons/);
    assert.deepEqual(r, [
        { hotelId: '239394', name: 'Two Seasons Hotel', city: 'Dubai', country: 'UAE' },
        { hotelId: '111', name: 'Other', city: 'X', country: 'Y' },
    ]);
});

test('field mapping for Agoda and Booking.com rows', () => {
    const a = POOL.comments.find((c) => c.providerId === 332 && c.responseText);
    const ra = agoda.mapComment(a, { hotelId: '239394', hotelUrl: 'https://www.agoda.com/x', includeReviewerNames: true });
    assert.equal(ra.source, 'agoda'); assert.equal(ra.via, 'agoda');
    assert.equal(ra.reviewId, `agoda:${a.hotelReviewId}`);
    assert.equal(ra.rating10, a.rating);
    assert.equal(ra.reviewerName, a.reviewerInfo.displayMemberName);
    assert.equal(ra.reviewerCountry, a.reviewerInfo.countryName);
    assert.equal(ra.travelerType, a.reviewerInfo.reviewGroupName);
    assert.equal(ra.hotelReply, a.responseText.trim());
    assert.ok(ra.hotelReplyDate);
    assert.equal(ra.reviewDate, new Date(a.reviewDate).toISOString());

    const b = POOL.comments.find((c) => c.providerId === 3038);
    const rb = agoda.mapComment(b, { hotelId: '239394', hotelUrl: null, includeReviewerNames: false });
    assert.equal(rb.source, 'booking'); assert.equal(rb.via, 'agoda');
    assert.equal(rb.reviewId, `booking:${b.hotelReviewId}`);
    assert.equal(rb.reviewerName, null);
    assert.equal(rb.positives, b.reviewPositives.trim());
    assert.equal(rb.hotelReply, null);

    const de = OWN.comments.find((c) => c.translateSource === 'de');
    assert.equal(agoda.mapComment(de, { hotelId: '1', includeReviewerNames: true }).language, 'de');
});

test('request body: isReviewPage false, pageSize 50, newest sort, per provider', async () => {
    const ctx = mockCtx((b) => providerPage(b.providerIds[0]));
    await collect(agoda.fetchReviews({ hotelId: '239394' }, { maxReviews: 10, providers: ['booking'] }, ctx));
    const b = ctx.calls[0].json;
    assert.equal(ctx.calls[0].method, 'POST');
    assert.equal(ctx.calls[0].headers.origin, 'https://www.agoda.com');
    assert.equal(b.isReviewPage, false); assert.equal(b.pageSize, 50); assert.equal(b.sorting, 1);
    assert.equal(b.hotelId, 239394); assert.deepEqual(b.providerIds, [3038]); assert.equal(b.providerId, 3038);
});

test('maxReviews split across providers, both sources yielded, hotelMeta set', async () => {
    const ctx = mockCtx((b) => providerPage(b.providerIds[0]));
    const rows = await collect(agoda.fetchReviews({ hotelId: '239394' }, { maxReviews: 30 }, ctx));
    assert.equal(rows.length, 30);
    assert.equal(rows.filter((r) => r.source === 'agoda').length, 15);
    assert.equal(rows.filter((r) => r.source === 'booking').length, 15);
    assert.equal(new Set(rows.map((r) => r.reviewId)).size, 30);
    assert.equal(ctx.hotelMeta.totalReviews, 827 + 2594);
    assert.equal(ctx.hotelMeta.url, 'https://www.agoda.com/two-seasons-hotel-apartments/reviews/dubai-ae.html');
    assert.equal(rows[0].hotelUrl, ctx.hotelMeta.url);
    assert.ok(!ctx.partial);
});

test('pages until page*50 >= total, dedupes repeated ids', async () => {
    // provider 332 total 120 -> pages 1,2,3; page 3 repeats page 1 ids partly
    const own = OWN.comments;
    const pages = { 1: own.slice(0, 50), 2: own.slice(0, 50).map((c) => ({ ...c, hotelReviewId: c.hotelReviewId + 1e9 })), 3: own.slice(0, 20) };
    const ctx = mockCtx((b) => providerPage(332, { comments: pages[b.page], total: 120 }));
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'] }, ctx));
    assert.deepEqual(ctx.calls.map((c) => c.json.page), [1, 2, 3]);
    assert.equal(rows.length, 100); // page 3 all duplicates
});

test('empty-200 re-ask: rotates on retries and recovers', async () => {
    let n = 0;
    const ctx = mockCtx((b) => { n++; return n <= 2 ? empty(OWN) : OWN; });
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'] }, ctx));
    assert.equal(rows.length, 50);
    assert.deepEqual(ctx.calls.map((c) => c.rotate), [false, true, true, false]); // 3 tries page 1, then page 2 (52 total) first try
    assert.ok(!ctx.partial);
});

test('empty-200 persistent: max 4 extra tries then partial, no infinite loop', async () => {
    const ctx = mockCtx((b) => (b.page === 1 ? OWN : empty(OWN))); // total 52 -> page 2 expected but always empty
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'] }, ctx));
    assert.equal(rows.length, 50);
    const p2 = ctx.calls.filter((c) => c.json.page === 2);
    assert.equal(p2.length, 5);
    assert.deepEqual(p2.map((c) => c.rotate), [false, true, true, true, true]);
    assert.equal(ctx.partial, true);
    assert.equal(ctx.partialReason, 'agoda_empty_pages');
});

test('empty page with total 0 ends without retries or partial', async () => {
    const ctx = mockCtx(() => ({ ...empty(OWN), providerList: [{ id: 332, totalIndex: 0 }] }));
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'] }, ctx));
    assert.equal(rows.length, 0); assert.equal(ctx.calls.length, 1); assert.ok(!ctx.partial);
});

test('knownIds stops the provider', async () => {
    const known = new Set([`agoda:${OWN.comments[5].hotelReviewId}`]);
    const ctx = mockCtx(() => OWN);
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], knownIds: known }, ctx));
    assert.ok(rows.every((r) => !known.has(r.reviewId)));
    assert.equal(ctx.calls.length, 1);
    assert.ok(rows.length >= 5 && rows.length < 50);
});

test('sinceDate filters older reviews and stops paging when a page is all older', async () => {
    const since = new Date('2026-11-01T00:00:00Z');
    const ctx = mockCtx(() => providerPage(332, { comments: OWN.comments, total: 500 }));
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], sinceDate: since }, ctx));
    assert.ok(rows.length > 0);
    assert.ok(rows.every((r) => new Date(r.reviewDate) >= since));
    // page 1 had new rows -> page 2 fetched; page 2 (same data, deduped) yields none -> stop
    assert.ok(ctx.calls.length <= 3);
});

test('falls back to mixed providerIds [] when per-provider filter is ignored', async () => {
    const ctx = mockCtx((b) => (b.providerIds.length && b.providerIds[0] === 3038 ? providerPage(332) : POOL));
    const rows = await collect(agoda.fetchReviews({ hotelId: '239394' }, { providers: ['booking'], maxReviews: 20 }, ctx));
    assert.equal(rows.length, 20);
    assert.ok(rows.every((r) => r.source === 'booking'));
    assert.deepEqual(ctx.calls[1].json.providerIds, []);
    assert.equal(ctx.calls[1].rotate, false);
});

test('includeReviewerNames false nulls names', async () => {
    const ctx = mockCtx(() => OWN);
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], maxReviews: 5, includeReviewerNames: false }, ctx));
    assert.ok(rows.every((r) => r.reviewerName === null));
});
