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
    const st = nextState(readState({ sigs: { a: full } }), [], { complete: () => true, sigs: { a: signature(row()) } });
    assert.deepEqual(changesOf(st.sigs.a, full), []);
});

test('late reviews count as new for 30 days; on Google, whose dates are guesses, for 6', () => {
    const st = readState({ ids: ['a'], newest: { agoda: '2026-12-29T00:00:00.000Z', google: '2026-12-29T00:00:00.000Z' } });
    const t = Date.parse('2026-12-29T00:00:00.000Z');
    assert.equal(cutoffFor(st, 'agoda'), t - 30 * DAY); assert.equal(cutoffFor(st, 'google'), t - 6 * DAY);
    assert.equal(recheckFrom(st, 'google'), t - 30 * DAY); assert.equal(recheckFrom(st, 'x'), null);
});
