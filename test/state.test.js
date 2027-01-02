import test from 'node:test';
import assert from 'node:assert/strict';
import { changesOf, cutoffFor, nextState, readState, recheckFrom, signature } from '../src/state.js';

const row = (o) => ({ source: 'agoda', reviewId: 'a', rating10: 8, text: 'Nice  stay', hotelReply: null, reviewDate: '2026-12-20T00:00:00.000Z', ...o });
const DAY = 864e5;

test('changes: a late reply, a new text or rating; not a field the site left out this time', () => {
    const s = signature(row());
    assert.deepEqual(changesOf(s, signature(row({ text: 'Nice stay ' }))), []);
    assert.deepEqual(changesOf(s, signature(row({ hotelReply: 'Thanks' }))), ['hotelReply']);
    assert.deepEqual(changesOf(s, signature(row({ text: 'Bad', rating10: 2 }))), ['rating', 'text']);
    assert.deepEqual(changesOf(signature(row({ hotelReply: 'Thanks' })), signature(row({ text: null }))), []);
    assert.deepEqual(changesOf(undefined, s), [], 'no fingerprint from an older build: nothing to compare with');
});

test('a field that is missing once does not look new when it comes back', () => {
    const full = signature(row({ hotelReply: 'Thanks' }));
    const st = nextState(readState({ sigs: [['a', full]], v: 2 }), [], { complete: () => true, sigs: new Map([['a', signature(row())]]) });
    assert.deepEqual(changesOf(new Map(st.sigs).get('a'), full), []);
});

test('late reviews count as new for 30 days; on Google, whose dates are guesses, for 6', () => {
    const st = readState({ v: 2, ids: ['a'], newest: { agoda: '2026-12-29T00:00:00.000Z', google: '2026-12-29T00:00:00.000Z' } });
    const t = Date.parse('2026-12-29T00:00:00.000Z');
    assert.equal(cutoffFor(st, 'agoda'), t - 30 * DAY); assert.equal(cutoffFor(st, 'google'), t - 6 * DAY);
    assert.equal(recheckFrom(st, 'google'), t - 30 * DAY); assert.equal(recheckFrom(st, 'x'), null);
});

test('a record of an older build keeps its 3 days, and the window grows from there', () => {
    const newest = '2026-12-29T00:00:00.000Z'; const t = Date.parse(newest);
    const old = readState({ ids: ['a'], newest: { agoda: newest } });
    assert.equal(cutoffFor(old, 'agoda'), t - 3 * DAY);
    const rec = nextState(old, [row({ reviewId: 'b', reviewDate: '2027-01-05T00:00:00.000Z' })], { complete: () => true, runId: 'r1' });
    assert.equal(cutoffFor(readState(rec, 'r2'), 'agoda'), t - 3 * DAY, 'reviews below the old window stay out');
    assert.equal(cutoffFor(readState(rec, 'r1'), 'agoda'), t - 3 * DAY, 'same run again after a restart');
    const later = nextState(readState(rec, 'r2'), [row({ reviewId: 'c', reviewDate: '2027-02-20T00:00:00.000Z' })], { complete: () => true, runId: 'r2' });
    assert.equal(cutoffFor(readState(later, 'r3'), 'agoda'), Date.parse('2027-02-20T00:00:00.000Z') - 30 * DAY);
});

test('fingerprints: the newest are kept, also when ids are numbers', () => {
    const sigs = new Map(Array.from({ length: 7000 }, (_, i) => [String(9000 - i), 's']));
    const kept = new Map(nextState(readState(null), [], { complete: () => true, sigs }).sigs);
    assert.ok(kept.has('9000')); assert.ok(!kept.has('2001'));
});
