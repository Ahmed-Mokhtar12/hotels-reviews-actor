import test from 'node:test';
import assert from 'node:assert/strict';
import { loadOffer, offerKey, OFFER_STORE } from '../src/offer.js';

const log = { warning() {}, info() {} };
const NOW = Date.parse('2027-01-05T00:00:00Z');
function account() { // the named stores of one Apify account
    const m = new Map(); const opened = [];
    return { m, opened, openStore: async (name) => { opened.push(name); return {
        getValue: async (k) => m.get(k) ?? null, setValue: async (k, v) => { m.set(k, structuredClone(v)); },
        forEachKey: async (f) => { for (const k of [...m.keys()]) await f(k); } }; } };
}
const listOf = (o) => async () => ({ ok: true, status: 200, json: async () => o });
const list = listOf({ [offerKey('hotelA')]: { maxReviews: 100, until: '2027-01-31T20:00:00Z' } });
const load = (acc, o = {}) => loadOffer({ userId: 'hotelA', runId: 'r1', openStore: acc.openStore, log, fetchFn: list, now: () => NOW, waitMs: 0, ...o });

test('offer: an account that is not invited gets nothing, and no store is opened in it', async () => {
    const a = account();
    assert.equal(await load(a, { userId: 'someone' }), null);
    assert.equal(await load(a, { userId: undefined }), null);
    assert.deepEqual(a.opened, []);
});
test('offer: the cap holds inside a run, also when parallel sites save together', async () => {
    const a = account(); const o = await load(a);
    assert.equal(o.status, 'active');
    const got = [o.take(50), o.take(40), o.take(50)];
    assert.deepEqual(got, [50, 40, 10]);
    assert.equal(o.full, true);
    await Promise.all(got.map((n) => o.commit(n)));
    assert.equal(o.used, 100); assert.equal(a.m.get('run-r1').reviews, 100); assert.equal(o.take(1), 0);
});
test('offer: the count carries over to the next run, and to the same run after a restart', async () => {
    const a = account(); const o = await load(a); await o.commit(o.take(60));
    const again = await load(a); assert.equal(again.used, 60);
    await again.commit(again.take(10)); assert.equal(a.m.get('run-r1').reviews, 70);
    const next = await load(a, { runId: 'r2' }); assert.equal(next.take(50), 30);
    await next.commit(30);
    assert.equal((await load(a, { runId: 'r3' })).status, 'used_up');
});
test('offer: ends on its date', async () => {
    assert.equal((await load(account(), { now: () => Date.parse('2027-01-31T19:59:00Z') })).status, 'active');
    assert.equal((await load(account(), { now: () => Date.parse('2027-01-31T20:01:00Z') })).status, 'ended');
});
test('offer: list not readable: known hotel keeps its offer, everyone else is charged as usual', async () => {
    let calls = 0; const down = async () => { calls++; throw new Error('down'); };
    const a = account(); await load(a);
    assert.equal((await load(a, { fetchFn: down })).status, 'active'); assert.equal(calls, 4);
    assert.equal(await load(account(), { userId: 'someone', fetchFn: down }), null);
    assert.equal(await load(account(), { fetchFn: async () => ({ ok: false, status: 404 }) }), null);
});
test('offer: a broken entry never gives free reviews', async () => {
    for (const e of [{}, { maxReviews: 'x', until: '2027-01-31' }, { maxReviews: 10, until: 'soon' }]) assert.equal(await load(account(), { fetchFn: listOf({ [offerKey('hotelA')]: e }) }), null);
    assert.equal(OFFER_STORE, 'hotels-reviews-free-offer');
});
