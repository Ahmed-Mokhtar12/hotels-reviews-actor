// Runs src/main.js as a real process with local storage and pay-per-event on, against a fake review site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const readDir = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8'))) : []);

// A local file can be cut in half by the kill; Apify's storage saves a row or it does not.
const dropTorn = (dir) => { for (const e of existsSync(dir) ? readdirSync(dir, { withFileTypes: true, recursive: true }) : []) if (e.isFile() && e.name.endsWith('.json')) { const f = path.join(e.parentPath || e.path, e.name); try { JSON.parse(readFileSync(f, 'utf8')); } catch { rmSync(f); } } };

function account() {
    const dir = mkdtempSync(path.join(tmpdir(), 'reviews-e2e-'));
    let n = 0;
    const clear = () => { for (const d of ['datasets', 'key_value_stores/default']) rmSync(path.join(dir, d), { recursive: true, force: true }); };
    // again: true = the same run started again with its storage; otherwise a new run (named stores stay, like on Apify)
    async function run(input, { fake = {}, again = false, env = {}, exit = 0 } = {}) {
        if (!again) { clear(); n++; }
        mkdirSync(path.join(dir, 'key_value_stores/default'), { recursive: true });
        writeFileSync(path.join(dir, 'key_value_stores/default/INPUT.json'), JSON.stringify({ useDatacenterProxy: false, ...input }));
        const child = spawn(process.execPath, ['--import', path.join(root, 'test/e2e/fakesite.mjs'), path.join(root, 'src/main.js')], { cwd: dir,
            env: { ...process.env, CRAWLEE_STORAGE_DIR: dir, APIFY_LOCAL_STORAGE_DIR: dir, CRAWLEE_PURGE_ON_START: '0', ACTOR_TEST_PAY_PER_EVENT: '1', ACTOR_RUN_ID: `run${n}`, FAKE: JSON.stringify(fake), ...env } });
        let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
        const code = await new Promise((ok) => { child.on('close', (c, sig) => ok(sig || c)); });
        if (code === 'SIGKILL') dropTorn(dir);
        if (!fake.killAfterMs) { assert.equal(code, exit, out); assert.doesNotMatch(out, /Unexpected error|ReferenceError|TypeError/); }
        const reviews = readDir(path.join(dir, 'datasets/default')); const info = readDir(path.join(dir, 'datasets/summaries'));
        const digest = path.join(dir, 'key_value_stores/default/DIGEST.json');
        return { code, out, reviews, info, ids: reviews.map((r) => r.reviewId), errors: info.filter((r) => r.rowType === 'error'), summaries: info.filter((r) => r.rowType === 'hotelSummary'),
            digest: existsSync(digest) ? JSON.parse(readFileSync(digest, 'utf8')) : null };
    }
    return { run, dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const it = (name, fn) => test(`e2e: ${name}`, { timeout: 120000 }, async () => { const a = account(); try { await fn(a.run, a.dir); } finally { a.done(); } });
const unique = (ids) => assert.equal(new Set(ids).size, ids.length, 'a review was delivered twice');
const nums = (r) => r.ids.map((x) => Number(x) % 100000).sort((a, b) => a - b);

it('reviews in one table, summaries and errors in the other', async (run) => {
    const r = await run({ hotels: ['hostelworld:1', 'hostelworld:2'], maxReviewsPerHotel: 60 }, { fake: { blocked: [2] } });
    assert.equal(r.code, 0, r.out);
    assert.equal(r.reviews.length, 60); assert.ok(r.reviews.every((x) => x.rowType === 'review' && x.input === 'hostelworld:1'));
    assert.deepEqual(r.summaries.map((x) => [x.hotelId, x.reviewsReturned, x.partial]), [['1', 60, false]]);
    assert.deepEqual(r.errors.map((x) => [x.hotelId, x.errorCode]), [['2', 'BLOCKED']]);
    assert.deepEqual(r.digest.notRead.map((x) => x.input), ['hostelworld:2']);
});

it('matchOnly: shows the hotels, reads and charges nothing', async (run) => {
    const r = await run({ hotels: ['HOTEL-17 | hostelworld:1', 'hostelworld:2'], matchOnly: true });
    assert.equal(r.reviews.length, 0); assert.equal(r.errors.length, 0);
    assert.deepEqual(r.info.map((x) => [x.rowType, x.source, x.hotelId, x.yourCode, x.pasteLine]).sort(), [['hotelMatch', 'hostelworld', '1', 'HOTEL-17', 'hostelworld:1'], ['hotelMatch', 'hostelworld', '2', null, 'hostelworld:2']]);
    assert.match(r.out, /Found 2 of 2 hotels \(2 pages on the sites\)/);
});

it('the same hotel given twice is read and charged once', async (run) => {
    const r = await run({ hotels: ['hostelworld:1', 'https://www.hostelworld.com/hostels/p/1/x/'], maxReviewsPerHotel: 30 });
    assert.equal(r.reviews.length, 30); unique(r.ids);
    assert.deepEqual(r.errors.map((x) => x.errorCode), ['SAME_HOTEL_ALREADY_READ']);
});

it('run limit: never passed by parallel hotels, cut and unread hotels are named', async (run) => {
    const r = await run({ hotels: [1, 2, 3, 4, 5].map((i) => `hostelworld:${i}`), maxReviewsPerHotel: 100, maxReviewsTotal: 130, maxConcurrency: 3 });
    assert.equal(r.reviews.length, 130);
    const partial = r.summaries.filter((x) => x.partial);
    assert.ok(partial.length >= 1 && partial.every((x) => x.partialReason === 'run_limit_reached'));
    assert.deepEqual([...new Set([...r.summaries, ...r.errors].map((x) => x.hotelId || x.input.split(':')[1]))].sort(), ['1', '2', '3', '4', '5']);
    assert.ok(r.errors.every((x) => x.errorCode === 'NOT_READ_LIMIT_REACHED'));
});

it('customer max charge: stops at the money limit', async (run) => {
    const r = await run({ hotels: ['hostelworld:1', 'hostelworld:2'], maxReviewsPerHotel: 200 }, { env: { ACTOR_MAX_TOTAL_CHARGE_USD: '70' } }); // local runs price every event at $1
    assert.ok(r.reviews.length <= 70, `${r.reviews.length} reviews for $70`); assert.ok(r.reviews.length > 0);
    assert.ok(r.summaries.some((x) => x.partialReason === 'run_limit_reached'));
});

it('killed at any moment and started again: every review once, nothing missing', async (run) => {
    const input = { hotels: ['hostelworld:1', 'hostelworld:2', 'hostelworld:3'], maxReviewsPerHotel: 120, maxConcurrency: 2, onlyNew: true };
    let killed = 0;
    for (const killAfterMs of [700, 1000, 1300, 1700, 2200, 2800]) {
        const first = await run({ ...input, stateKey: `k${killAfterMs}` }, { fake: { killAfterMs } });
        if (first.code !== 'SIGKILL') continue;
        killed++;
        const r = await run({ ...input, stateKey: `k${killAfterMs}` }, { again: true });
        assert.equal(r.code, 0, r.out);
        unique(r.ids);
        assert.equal(r.reviews.length, 360, `killed after ${killAfterMs} ms with ${first.reviews.length} saved`);
        assert.deepEqual(r.summaries.map((x) => [x.hotelId, x.reviewsReturned]).sort(), [['1', 120], ['2', 120], ['3', 120]]);
        assert.equal(r.digest.totalNewReviews, 360);
    }
    assert.ok(killed >= 3, `only ${killed} runs were really interrupted`);
});

it('onlyNew: more new reviews than the limit arrive in the next run', async (run) => {
    const input = { hotels: ['hostelworld:1'], maxReviewsPerHotel: 100, onlyNew: true };
    assert.equal((await run(input)).reviews.length, 100);
    const second = await run(input, { fake: { extra: 120 } });
    const third = await run(input, { fake: { extra: 120 } });
    const fourth = await run(input, { fake: { extra: 121 } });
    const news = [...second.ids, ...third.ids]; unique(news);
    assert.deepEqual([...nums(second), ...nums(third)].sort((a, b) => a - b).filter((k) => k > 200), Array.from({ length: 120 }, (_, i) => 201 + i));
    assert.ok(third.reviews.every((x) => Number(x.reviewId) % 100000 > 200), 'old reviews delivered as new');
    assert.deepEqual(nums(fourth), [321]);
});

it('onlyNew: a failed page is made up for in the next run', async (run) => {
    const input = { hotels: ['hostelworld:1'], maxReviewsPerHotel: 300, onlyNew: true };
    await run(input);
    const second = await run(input, { fake: { extra: 130, fail: [2] } });
    assert.equal(second.reviews.length, 50); assert.equal(second.digest.notRead.length, 1);
    const third = await run(input, { fake: { extra: 130 } });
    unique([...second.ids, ...third.ids]);
    assert.deepEqual([...nums(second), ...nums(third)].sort((a, b) => a - b), Array.from({ length: 130 }, (_, i) => 201 + i));
    assert.equal((await run(input, { fake: { extra: 130 } })).reviews.length, 0);
});

it('onlyNew: the first run is the starting point, older reviews never come as new', async (run) => {
    const input = { hotels: ['hostelworld:1'], maxReviewsPerHotel: 3, onlyNew: true };
    const first = await run(input);
    assert.deepEqual(nums(first), [198, 199, 200]); assert.equal(first.digest.hotels[0].sources.hostelworld.firstRun, true);
    const same = nums(await run(input));
    assert.ok(same.every((k) => k >= 197), `older reviews came as new: ${same}`); // 197 was written the same day as 198: the site gives no hour
    assert.deepEqual(nums(await run(input, { fake: { extra: 2 } })), [201, 202]);
});

it('onlyNew: a review the site publishes three weeks late still arrives', async (run) => {
    const input = { hotels: ['hostelworld:1'], maxReviewsPerHotel: 300, onlyNew: true };
    assert.equal((await run(input, { fake: { hidden: [160] } })).reviews.length, 199);
    const late = await run(input); // 160 = 20 days older than the newest, below 40 reviews that are known
    assert.deepEqual(nums(late), [160]); assert.equal(late.reviews[0].changeType, 'new');
    assert.equal((await run(input)).reviews.length, 0);
});

it('includeUpdates: a late hotel reply comes once more, once, and is not charged', async (run) => {
    const input = { hotels: ['hostelworld:1'], maxReviewsPerHotel: 300, onlyNew: true, includeUpdates: true };
    assert.equal((await run(input, { fake: { replied: [199] } })).reviews.length, 200);
    assert.equal((await run(input, { fake: { replied: [199] } })).reviews.length, 0);
    const r = await run(input, { fake: { replied: [199, 180, 100], extra: 1 } }); // 100 is older than 30 days
    assert.deepEqual(r.reviews.map((x) => [Number(x.reviewId) % 100000, x.changeType, x.changedFields]).sort(), [[180, 'updated', ['hotelReply']], [201, 'new', null]]);
    assert.equal(r.digest.totalNewReviews, 1); assert.equal(r.digest.totalUpdatedReviews, 1);
    assert.match(r.out, /Review rows pushed: 1\./);
    assert.equal((await run(input, { fake: { replied: [199, 180, 100], extra: 1 } })).reviews.length, 0);
    const off = await run({ ...input, includeUpdates: false }, { fake: { replied: [199, 180, 179], extra: 1 } });
    assert.equal(off.reviews.length, 0);
});

it('includeUpdates: the limit counts new reviews, not the ones compared again', async (run) => {
    const input = { hotels: ['hostelworld:1'], maxReviewsPerHotel: 59, onlyNew: true, includeUpdates: true };
    assert.equal((await run(input)).reviews.length, 59);
    const r = await run(input, { fake: { extra: 20, replied: [150] } });
    assert.deepEqual(r.reviews.filter((x) => x.changeType === 'new').length, 20); assert.deepEqual(r.reviews.filter((x) => x.changeType === 'updated').map((x) => Number(x.reviewId) % 100000), [150]);
});

it('filters: stops reading when the hotel has enough matches', async (run) => {
    const r = await run({ hotels: ['hostelworld:1'], maxReviewsPerHotel: 10, minRating: 8 }, { fake: { total: 5000 } });
    assert.equal(r.reviews.length, 10); assert.ok(r.summaries[0].scanned <= 50, `read ${r.summaries[0].scanned}`);
});

it('wrong settings: the run stops at once, says the fix, charges nothing', async (run) => {
    const r = await run({ hotel: 'hostelworld:1', maxReviews: 5 }, { exit: 1 });
    assert.equal(r.reviews.length, 0); assert.deepEqual(r.errors.map((x) => x.errorCode), ['INVALID_INPUT']);
    assert.match(r.errors[0].message, /Use "hotels".*Use "maxReviewsPerHotel"/); assert.match(r.out, /nothing was charged/);
});

it('one wrong line does not stop the others, and the last message names it', async (run) => {
    const r = await run({ hotels: ['Hostelworld: 1', 'https://www.tripadvisor.com/Restaurant_Review-g1-d2-Reviews-X.html', '302457'], maxReviewsPerHotel: 10, healthCheck: { sites: { hostelworld: 11 } } });
    assert.equal(r.reviews.length, 10); assert.ok(r.reviews.every((x) => x.input === 'Hostelworld: 1'));
    assert.deepEqual(r.errors.map((x) => x.errorCode).sort(), ['BAD_ID', 'NOT_A_HOTEL_PAGE']);
    assert.match(r.out, /up to 10 reviews, at most \$0\.015/);
    assert.match(r.out, /CHECK FAILED: hostelworld \(10 of 11 reviews\)\. 10 reviews from 1 of 3 hotels\..*restaurant page/);
});

// ---- hotelPages ----
it('hotelPages: a review-site link reads that site only, and says so; bad rows are free and do not stop the others', async (run) => {
    const r = await run({ hotelPages: [{ url: 'https://www.hostelworld.com/hostels/p/1/x/', city: 'Vienna' }, { city: 'Dubai' }, { url: 'http://127.0.0.1/x', city: 'Dubai' }], maxReviewsPerHotel: 30 });
    assert.equal(r.reviews.length, 30); assert.ok(r.reviews.every((x) => x.input === 'https://www.hostelworld.com/hostels/p/1/x/ (Vienna)'));
    assert.deepEqual(r.errors.map((x) => x.errorCode).sort(), ['BAD_URL', 'NOT_ENOUGH_INFO', 'ONE_SITE_ONLY']);
    assert.match(r.out, /up to 30 reviews.*One link is from a review site \(Hostelworld\): only that site is read/);
    assert.match(r.out, /30 reviews from 1 of 3 hotels/);
});

it('hotelPages: a saved link is read without a search, with the correction of the customer', async (run, dir) => {
    const { linkKey, LINK_STORE } = await import('../src/links.js');
    const url = 'https://hotel-x-test.com/'; const now = new Date().toISOString();
    const rec = { v: 1, url, city: 'Vienna', hotel: { name: 'Hotel X', address: 'Main St 1, Vienna, Austria', entity: 'ChcIabcdefghijkl' }, query: 'Hotel X Vienna', proof: 'website', searched: ['hostelworld'], names: {}, savedAt: now, checkedAt: now,
        targets: [{ channel: 'hostelworld', hotelId: '1', extra: {}, hotelName: 'Hotel X', matchedHotelName: 'Hotel X', matchConfidence: 1, matchVia: 'x' }] };
    mkdirSync(path.join(dir, 'key_value_stores', LINK_STORE), { recursive: true }); writeFileSync(path.join(dir, 'key_value_stores', LINK_STORE, `${linkKey(url, 'Vienna')}.json`), JSON.stringify(rec));
    const input = { hotelPages: [{ url, city: 'Vienna' }], channels: ['hostelworld'], maxReviewsPerHotel: 20 };
    const r = await run(input);
    assert.equal(r.reviews.length, 20); assert.deepEqual(r.info.filter((x) => x.rowType === 'hotelFound').map((x) => [x.hotelName, x.hotelAddress, x.matchEvidence]), [['Hotel X', 'Main St 1, Vienna, Austria', 'saved']]);
    const f = await run({ ...input, hotelPages: [{ url, city: 'Vienna', fix: 'hostelworld:2' }] });
    assert.deepEqual([...new Set(f.reviews.map((x) => x.hotelId))], ['2']);
    const m = await run({ ...input, matchOnly: true }); assert.equal(m.reviews.length, 0); assert.deepEqual(m.info.map((x) => x.rowType), ['hotelFound', 'hotelMatch']);
});
