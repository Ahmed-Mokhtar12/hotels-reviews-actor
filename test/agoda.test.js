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

test('pages until page*50 >= total, dedupes repeated ids', async () => {
    // provider 332 total 120 -> pages 1,2,3; page 3 repeats page 1 ids partly
    const own = OWN.comments;
    const pages = { 1: own.slice(0, 50), 2: own.slice(0, 50).map((c) => ({ ...c, hotelReviewId: c.hotelReviewId + 1e9 })), 3: own.slice(0, 20) };
    const ctx = mockCtx((b) => providerPage(332, { comments: pages[b.page], total: 120 }));
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'] }, ctx));
    assert.deepEqual(ctx.calls.map((c) => c.json.page), [1, 2, 3]);
    assert.equal(rows.length, 100); // page 3 all duplicates
});

test('knownIds: a known review is skipped, a page of known reviews ends the reading', async () => {
    const ids = OWN.comments.map((c) => `agoda:${c.hotelReviewId}`);
    const one = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], knownIds: new Set([ids[5]]) }, mockCtx(() => providerPage(332, { comments: OWN.comments, total: 50 }))));
    assert.equal(one.length, new Set(ids).size - 1);
    const ctx = mockCtx(() => providerPage(332, { comments: OWN.comments, total: 500 }));
    assert.equal((await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], knownIds: new Set(ids) }, ctx))).length, 0);
    assert.equal(ctx.calls.length, 1);
});

test('a small Booking.com pool does not shrink the result: Agoda fills the rest of maxReviews', async () => {
    const mk = (p, n, id) => Array.from({ length: n }, (_, i) => ({ providerId: p, hotelReviewId: id + i, rating: 8, reviewDate: '2026-01-01' }));
    const ctx = mockCtx((b) => ({ comments: [...mk(332, 50, b.page * 1000), ...(b.page === 1 ? mk(3038, 5, 9e6) : [])], providerList: [{ id: 332, totalIndex: 1000 }, { id: 3038, totalIndex: 5 }] }));
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { maxReviews: 100 }, ctx));
    assert.equal(rows.length, 100); assert.equal(rows.filter((r) => r.source === 'booking').length, 5);
});

test('sinceDate filters older reviews', async () => {
    const since = new Date('2026-11-01T00:00:00Z');
    const ctx = mockCtx(() => providerPage(332, { comments: OWN.comments, total: 500 }));
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], sinceDate: since }, ctx));
    assert.ok(rows.length > 0);
    assert.ok(rows.every((r) => new Date(r.reviewDate) >= since));
});

// A hotel like the real one: English reviews first (newest first), then the other languages, each newest first again.
function byLanguage({ en, others, english = true }) {
    const day = (n) => new Date(Date.UTC(2026, 11, 29) - n * 864e5).toISOString();
    const mk = (n, base, step) => Array.from({ length: n }, (_, i) => ({ providerId: 332, hotelReviewId: base + i, rating: 8, reviewDate: day(i * step) }));
    const en1 = mk(en, 1e6, 2); const all = [...en1, ...others.flatMap((n, k) => mk(n, (k + 2) * 1e6, 5))];
    const ctx = mockCtx((b) => { const l = b.filters.language.includes(1) ? (english ? en1 : mk(en, 9e6, 2)) : all; return { comments: l.slice((b.page - 1) * 50, b.page * 50), providerList: [{ id: 332, totalIndex: l.length }] }; });
    return { ctx, all };
}
test('sinceDate: new reviews in other languages are found behind the English part, newest first, without reading all pages', async () => {
    const since = new Date('2026-12-01T00:00:00Z');
    const { ctx, all } = byLanguage({ en: 1000, others: [30, 120, 7] });
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], sinceDate: since }, ctx));
    const want = all.filter((c) => new Date(c.reviewDate) >= since).map((c) => `agoda:${c.hotelReviewId}`);
    assert.deepEqual(rows.map((r) => r.reviewId).sort(), want.sort());
    assert.deepEqual(ctx.calls.map((c) => (c.json.filters.language.includes(1) ? 'en' : c.json.page)).sort(), [1, 2, 'en', 20, 21, 22, 23, 24].sort());
});
test('sinceDate: pages of other languages are asked ahead; empty answers in between lose nothing', async () => {
    const since = new Date('2026-12-01T00:00:00Z');
    const { ctx, all } = byLanguage({ en: 400, others: [130, 260, 90, 70, 30] });
    const real = ctx.http.request; const asked = {}; let open = 0; let most = 0;
    ctx.http.request = async (u, o) => {
        open++; most = Math.max(most, open);
        const n = (asked[o.json.page] = (asked[o.json.page] || 0) + 1); const r = await real(u, o);
        await new Promise((f) => setImmediate(f)); open--;
        return o.json.page % 2 && n < 4 ? { data: { comments: [] } } : r;
    };
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], sinceDate: since }, ctx));
    assert.deepEqual(rows.map((r) => r.reviewId).sort(), all.filter((c) => new Date(c.reviewDate) >= since).map((c) => `agoda:${c.hotelReviewId}`).sort());
    assert.ok(most > 1 && most <= agoda.TAIL_AHEAD, `open at once: ${most}`);
    assert.ok(!ctx.partial);
});
test('sinceDate: jumps over old reviews of one language and never over a new one (200 made-up hotels, two sources, empty answers)', async () => {
    let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const since = new Date('2026-12-01T00:00:00Z'); const start = Date.UTC(2026, 11, 29); let cut = 0;
    const order = ['es', 'fr', 'de', 'ja', 'zh-TW', 'ko', 'zh-CN', 'ar', 'ru', 'zh-TW', null, 'en'];
    for (let h = 0; h < 200; h++) {
        let no = 0; const lists = new Map();
        for (const providerId of [332, 3038]) {
            const block = (lang, n) => { let d = start - rnd(60) * 864e5; return Array.from({ length: n }, () => { d -= rnd(4) * 864e5; return { providerId, hotelReviewId: ++no, rating: 8, translateSource: lang, reviewDate: new Date(d).toISOString() }; }); };
            const en = block('en', rnd(300));
            lists.set(providerId, { en, all: [...en, ...order.flatMap((l) => (rnd(3) ? block(l, rnd(4) ? rnd(40) : rnd(400)) : []))] });
        }
        const ctx = mockCtx((b) => {
            const of = (l) => (b.filters.language.includes(1) ? l.en : l.all);
            return { comments: [...lists.values()].flatMap((l) => of(l).slice((b.page - 1) * 50, b.page * 50)), providerList: [...lists].map(([id, l]) => ({ id, totalIndex: of(l).length })) };
        });
        const real = ctx.http.request;
        ctx.http.request = async (u, o) => { const r = await real(u, o); for (let i = rnd(9); i > 0; i--) await new Promise((f) => setImmediate(f)); return rnd(3) ? r : { data: { comments: [] } }; };
        const providers = [['agoda'], ['agoda', 'booking']][h % 2];
        const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers, sinceDate: since }, ctx));
        const want = [...lists].filter(([id]) => id === 332 || providers.length > 1).flatMap(([, l]) => l.all).filter((c) => new Date(c.reviewDate) >= since).map((c) => c.hotelReviewId).sort();
        if (/read_to_page/.test(ctx.partialReason || '')) { cut++; continue; } // over the page limit, and said so
        assert.deepEqual(rows.map((r) => Number(r.reviewId.split(':')[1])).sort(), want, `hotel ${h} ${ctx.partialReason}`);
    }
    assert.ok(cut < 20, `${cut} cut`);
});
// Like Agoda on 30 Dec 2026: every language can be asked for alone; one without reviews answers like a failed call; some reviews
// are in several language lists (Agoda translates them); a list of several languages is one block per language.
function languageHotel({ sources, rnd, half = false }) { // sources: Map provider -> { all: [...], lists: Map number -> rows }
    const ctx = mockCtx((b) => {
        const f = b.filters.language; const out = []; const totals = [];
        for (const [id, s] of sources) {
            const l = f.includes(0) ? s.all : [...new Set([...s.lists].filter(([n]) => f.includes(n)).flatMap(([, r]) => r))];
            if (l.length) totals.push({ id, totalIndex: l.length });
            out.push(...l.slice((b.page - 1) * 50, b.page * 50));
        }
        return { comments: out, providerList: out.length ? totals : [] };
    });
    const real = ctx.http.request;
    ctx.http.request = async (u, o) => {
        const r = await real(u, o); for (let i = rnd(9); i > 0; i--) await new Promise((f) => setImmediate(f));
        if (half && !rnd(12)) r.data.comments = r.data.comments.filter((c) => c.providerId !== 332); // the other source answers alone
        return rnd(5) < 2 ? { data: { comments: [], providerList: [] } } : r;
    };
    return ctx;
}
test('sinceDate: large hotels are read language by language, and no new review is lost (200 made-up hotels)', async () => {
    let seed = 11; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return (seed >> 8) % n; };
    const since = new Date('2026-12-01T00:00:00Z'); const start = Date.UTC(2026, 11, 29); let alone = 0;
    for (let h = 0; h < 200; h++) {
        let no = 0; const sources = new Map();
        for (const providerId of [332, 3038]) {
            const block = (n) => { let d = start - rnd(90) * 864e5; return Array.from({ length: n }, () => { d -= rnd(4) * 864e5; return { providerId, hotelReviewId: ++no, rating: 8, reviewDate: new Date(d).toISOString() }; }); };
            const lists = new Map([[1, block(rnd(600))]]);
            for (const n of [7, 20, 6, 9, 8, 22, 24, 23, 2, 3, 5, 16, 10, 14, 25, 32, 34, 40, 43, 60, 88]) if (rnd(3)) lists.set(n, block(rnd(3) ? rnd(60) : rnd(700)));
            const all = [...lists.values()].flat();
            for (const [n, l] of lists) if (n !== 1 && !rnd(3)) lists.set(n, [...l, ...lists.get(1).slice(0, 40)].sort((a, b) => b.reviewDate.localeCompare(a.reviewDate)));
            sources.set(providerId, { all, lists });
        }
        const ctx = languageHotel({ sources, rnd, half: true });
        const providers = [['agoda'], ['agoda', 'booking']][h % 2];
        const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers, sinceDate: since }, ctx));
        const want = [...sources].filter(([id]) => id === 332 || providers.length > 1).flatMap(([, s]) => s.all).filter((c) => new Date(c.reviewDate) >= since).map((c) => c.hotelReviewId).sort();
        if (ctx.calls.some((c) => c.json.filters.language[0] > 1)) alone++;
        assert.deepEqual(rows.map((r) => Number(r.reviewId.split(':')[1])).sort(), want, `hotel ${h} ${ctx.partialReason}`);
        assert.ok(!ctx.partial, `hotel ${h} ${ctx.partialReason}`);
    }
    assert.ok(alone > 100, `${alone} read by language`);
});
test('sinceDate: a hotel with 5,000 reviews in other languages needs few calls', async () => {
    const day = (n) => new Date(Date.UTC(2026, 11, 29) - n * 864e5).toISOString(); let no = 0;
    const lists = new Map([[1, 2000], [5, 30], [2, 40], [6, 1300], [9, 900], [8, 600], [20, 1900], [22, 200], [11, 20], [40, 12], [25, 30]].map(([l, n]) => [l, Array.from({ length: n }, (_, i) => ({ providerId: 332, hotelReviewId: ++no, rating: 8, reviewDate: day(i) }))]));
    const all = [...lists.values()].flat();
    const ctx = languageHotel({ sources: new Map([[332, { all, lists }]]), rnd: (n) => (n === 5 ? 4 : 0) });
    const since = new Date('2026-12-01T00:00:00Z');
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], sinceDate: since }, ctx));
    assert.equal(rows.length, all.filter((c) => new Date(c.reviewDate) >= since).length);
    assert.ok(ctx.calls.length < 75, `${ctx.calls.length} calls`);
});
test('a site that blocks while languages are read ends the reading with that error', async () => {
    const lists = new Map([[1, 100], [20, 1500]].map(([l, n]) => [l, Array.from({ length: n }, (_, i) => ({ providerId: 332, hotelReviewId: l * 1e5 + i, rating: 8, reviewDate: new Date(Date.UTC(2026, 11, 29) - i * 864e5).toISOString() }))]));
    const ctx = languageHotel({ sources: new Map([[332, { all: [...lists.values()].flat(), lists }]]), rnd: (n) => (n === 5 ? 4 : 0) });
    const real = ctx.http.request;
    ctx.http.request = async (u, o) => { if (o.json.filters.language[0] === 9) throw Object.assign(new Error('blocked'), { name: 'BlockedError' }); return real(u, o); };
    await assert.rejects(collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], sinceDate: new Date('2026-12-01') }, ctx)), { name: 'BlockedError' });
});
test('sinceDate: a list that does not start with the English part is read to the end', async () => {
    const { ctx } = byLanguage({ en: 200, others: [30], english: false });
    await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], sinceDate: new Date('2026-12-20T00:00:00Z') }, ctx));
    assert.deepEqual(ctx.calls.filter((c) => !c.json.filters.language.includes(1)).map((c) => c.json.page), [1, 2, 3, 4, 5]);
});
test('first onlyNew run with a limit: the newest of all languages, so that the rest does not come as new later', async () => {
    const { ctx, all } = byLanguage({ en: 300, others: [60] });
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], onlyNew: true, maxReviews: 70 }, ctx));
    const want = [...all].sort((a, b) => b.reviewDate.localeCompare(a.reviewDate)).slice(0, 70).at(-1).reviewDate;
    assert.equal(rows.length, 70); assert.equal(rows.at(-1).reviewDate, want);
});

test('includeReviewerNames false nulls names', async () => {
    const ctx = mockCtx(() => OWN);
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], maxReviews: 5, includeReviewerNames: false }, ctx));
    assert.ok(rows.every((r) => r.reviewerName === null));
});

test('mixed paging: one request per page, both providers split maxReviews, hotelMeta set', async () => {
    const ctx = mockCtx((body) => { assert.equal(body.isReviewPage, false); assert.equal(body.pageSize, 50); assert.deepEqual(body.providerIds, []); assert.deepEqual(body.filters.language, [0], 'an empty filter gives an old cached list'); return structuredClone(POOL); });
    const rows = await collect(agoda.fetchReviews({ hotelId: '239394' }, { maxReviews: 60 }, ctx));
    assert.equal(rows.length, 60);
    assert.equal(rows.filter((r) => r.source === 'agoda').length, 30);
    assert.equal(rows.filter((r) => r.source === 'booking').length, 30);
    assert.ok(rows.filter((r) => r.source === 'booking').every((r) => r.via === 'agoda'));
    assert.equal(ctx.calls.length, 1);
    assert.equal(ctx.hotelMeta.totals[3038], 2594);
});

test('booking only: providers filter yields only booking rows', async () => {
    const ctx = mockCtx(() => structuredClone(POOL));
    const rows = await collect(agoda.fetchReviews({ hotelId: '239394' }, { maxReviews: 20, providers: ['booking'] }, ctx));
    assert.equal(rows.length, 20);
    assert.ok(rows.every((r) => r.source === 'booking'));
});

test('empty-200 re-ask: recovers, last tries rotate proxy', async () => {
    const ctx = mockCtx((b, n) => (n < 20 ? empty(POOL) : structuredClone(POOL)));
    const rows = await collect(agoda.fetchReviews({ hotelId: '239394' }, { maxReviews: 10 }, ctx));
    assert.equal(rows.length, 10);
    assert.equal(ctx.calls[0].rotate, false);
    assert.equal(ctx.calls[18].rotate, false); assert.equal(ctx.calls[19].rotate, true); assert.equal(ctx.calls[19].timeoutMs, 8000);
    assert.equal(ctx.partial, undefined);
});

test('empty-200 persistent: skips a dead page, continues, stops after 2 dead pages in a row', async () => {
    const pageData = (p) => { const d = structuredClone(POOL); d.comments = d.comments.map((c) => ({ ...c, hotelReviewId: c.hotelReviewId * 100 + p })); return d; };
    const ctx = mockCtx((b) => ([2, 4, 5].includes(b.page) ? empty(POOL) : pageData(b.page)));
    const rows = await collect(agoda.fetchReviews({ hotelId: '239394' }, { maxReviews: 1000 }, ctx));
    assert.equal(rows.length, 200); // pages 1 and 3
    assert.equal(ctx.calls.length, 2 + 3 * agoda.MAX_TRIES);
    assert.equal(ctx.partial, true);
    assert.equal(ctx.partialReason, 'agoda_pages_missing:2,4,5');
});

test('network error counts as an attempt; BlockedError propagates', async () => {
    let n = 0;
    const ctx = mockCtx(() => { n++; if (n === 1) throw new Error('fetch failed'); return structuredClone(POOL); });
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { maxReviews: 5 }, ctx));
    assert.equal(rows.length, 5);
    const ctx2 = mockCtx(() => { const e = new Error('blocked'); e.name = 'BlockedError'; throw e; });
    await assert.rejects(collect(agoda.fetchReviews({ hotelId: '1' }, { maxReviews: 5 }, ctx2)), /blocked/);
});

test('onlyNew after a run cut by the limit: the reviews below the delivered ones still come', async () => {
    const { ctx, all } = byLanguage({ en: 151, others: [20] });
    const known = new Set(all.slice(0, 100).map((c) => `agoda:${c.hotelReviewId}`));
    const opts = { providers: ['agoda'], onlyNew: true, stopAtDate: new Date('2020-01-01'), resume: true, maxReviews: 100, knownIds: known };
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, opts, ctx));
    assert.equal(rows.length, 71); assert.ok(rows.every((r) => !known.has(r.reviewId)));
});
test('a full limit ends the reading; a very long list of other languages is cut and said so', async () => {
    const small = byLanguage({ en: 3000, others: [6000] });
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], maxReviews: 5, sinceDate: new Date('2026-12-01') }, small.ctx));
    assert.equal(rows.length, 5); assert.equal(small.ctx.calls.length, 1);
    const big = byLanguage({ en: 3000, others: [6000] });
    await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], onlyNew: true, stopAtDate: new Date('2026-12-01'), maxReviews: 1000 }, big.ctx));
    assert.equal(big.ctx.calls.filter((c) => c.json.filters.language[0] < 2).length, 2 + 1 + agoda.MAX_TAIL_PAGES); assert.match(big.ctx.partialReason, /other_languages/);
});
test('newest first without totals from Agoda: reads on until a page is not full', async () => {
    const list = Array.from({ length: 201 }, (_, i) => ({ providerId: 332, hotelReviewId: 1 + i, rating: 8, reviewDate: '2026-12-01' }));
    const ctx = mockCtx((b) => ({ comments: list.slice((b.page - 1) * 50, b.page * 50), providerList: [] }));
    assert.equal((await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], sinceDate: new Date('2026-01-01') }, ctx))).length, 201);
});
test('oldWay: one cached list, read from the top, as before v0.20', async () => {
    const { ctx } = byLanguage({ en: 200, others: [600] });
    await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], sinceDate: new Date('2026-12-01'), oldWay: true }, ctx));
    assert.ok(ctx.calls.every((c) => c.json.filters.language.length === 0)); assert.equal(ctx.calls.length, 2);
});
test('Agoda stops giving later pages (page 1 instead): the new reviews come from page 1 of every language; what is out of reach is said', async () => {
    const since = new Date('2026-12-01T00:00:00Z'); let no = 0; let seed = 5; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return (seed >> 8) % n; };
    const block = (n, step) => Array.from({ length: n }, (_, i) => ({ providerId: 332, hotelReviewId: ++no, rating: 8, reviewDate: new Date(Date.UTC(2026, 11, 29) - i * step * 864e5).toISOString() }));
    for (const from of [1, 3, 5, 9, 14, 40]) for (const busy of [false, true]) {
        const lists = new Map([[1, block(130, 3)], [5, block(60, 2)], [9, block(400, busy ? 0.2 : 2)], [20, block(700, 1)], [40, block(9, 1)], [88, block(3, 1)]]); const all = [...lists.values()].flat();
        const ctx = languageHotel({ sources: new Map([[332, { all, lists }]]), rnd });
        const real = ctx.http.request; let n = 0; let slow = 0; ctx.http.slower = () => { slow++; };
        ctx.http.request = async (u, o) => real(u, ++n > from && o.json.page > 1 ? { ...o, json: { ...o.json, page: 1 } } : o);
        const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], sinceDate: since }, ctx));
        const want = all.filter((c) => new Date(c.reviewDate) >= since).length;
        if (rows.length < want || busy) assert.match(ctx.partialReason, /language9\/2\+/, `${from} ${rows.length}/${want}`); else assert.ok(!ctx.partial, ctx.partialReason);
        if (!busy) assert.equal(rows.length, want); else assert.ok(rows.length > want * 0.5);
        assert.ok(slow);
    }
    // Without a date there is no such way round: said, never silent.
    const { ctx } = byLanguage({ en: 200, others: [60] }); const real = ctx.http.request;
    ctx.http.request = async (u, o) => real(u, { ...o, json: { ...o.json, page: 1 } });
    assert.equal((await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'] }, ctx))).length, 50);
    assert.match(ctx.partialReason, /agoda_pages_missing:2/); assert.ok(ctx.calls.length < 10);
});
test('Agoda refuses the connection halfway: the reading ends soon, keeps what it has and says so', async () => {
    const { ctx } = byLanguage({ en: 200, others: [900] }); const real = ctx.http.request; let n = 0;
    ctx.http.request = async (u, o) => { if (++n > 6) throw new Error('fetch failed'); return real(u, o); };
    const rows = await collect(agoda.fetchReviews({ hotelId: '1' }, { providers: ['agoda'], sinceDate: new Date('2026-12-01') }, ctx));
    assert.ok(rows.length); assert.equal(ctx.partialReason, 'agoda_stopped_answering'); assert.ok(n < 6 + agoda.REFUSED_AFTER + 10, `${n} calls`);
});
