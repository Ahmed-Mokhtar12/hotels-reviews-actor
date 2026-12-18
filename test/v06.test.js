import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDigest, digestText } from '../src/digest.js';
import { fillLanguage } from '../src/langdetect.js';
import { reviewsBlock } from '../src/aisummary.js';
import { setStateKey } from '../src/state.js';

test('digest: per hotel/source counts, averages, alerts', () => {
    const d = createDigest({ alertBelowRating: 6 });
    d.add({ source: 'google', rating10: 10, hotelName: 'A' }, 'a');
    d.add({ source: 'google', rating10: 4, hotelName: 'A', text: 'Dirty room' }, 'a');
    d.add({ source: 'agoda', rating10: 8 }, 'a');
    const b = d.build();
    assert.equal(b.totalNewReviews, 3);
    assert.equal(b.hotels[0].sources.google.avgRating10, 7);
    assert.equal(b.hotels[0].avgRating10, 7.3);
    assert.equal(b.alerts.length, 1);
    assert.match(digestText(b), /Dirty room/);
});

test('language detection fills only missing, long-enough texts', () => {
    assert.equal(fillLanguage({ rowType: 'review', text: 'Das Zimmer war sauber und das Personal sehr freundlich' }).language, 'de');
    assert.equal(fillLanguage({ rowType: 'review', text: 'Great' }).language, undefined);
    assert.equal(fillLanguage({ rowType: 'review', language: 'en', text: 'Das Zimmer war sauber und das Personal' }).language, 'en');
});

test('ai summary prompt block and stateKey names', () => {
    const b = reviewsBlock([{ source: 'booking', rating10: 9, reviewDate: '2026-12-01T00:00:00Z', positives: 'pool', negatives: 'wifi' }]);
    assert.match(b, /#1 \[booking 9\/10 2026-12-01\]/); assert.match(b, /\+ pool/);
    assert.equal(setStateKey('Client A!'), 'hotels-reviews-state-client-a');
    assert.equal(setStateKey(''), 'hotels-reviews-state');
});

test('filters v0.10: traveler types, text, reply, exclude, until', async () => {
    const { makeFilter, travelerKind } = await import('../src/filters.js');
    assert.equal(travelerKind('Group of friends'), 'group'); assert.equal(travelerKind('家庭亲子'), 'family'); assert.equal(travelerKind('Tourist'), 'other'); assert.equal(travelerKind('family'), 'family');
    const f = makeFilter({ travelerTypes: ['family', 'couple'], onlyWithText: true, onlyWithHotelReply: true, excludeKeywords: ['noise'], untilDate: '2026-06-30' });
    assert.ok(f.active);
    const base = { travelerType: 'family', text: 'Great pool', hotelReply: 'Thanks', reviewDate: '2026-06-30T20:00:00Z' };
    assert.equal(f.pass(base), true);
    assert.equal(f.pass({ ...base, travelerType: 'business' }), false);
    assert.equal(f.pass({ ...base, text: null }), false);
    assert.equal(f.pass({ ...base, hotelReply: null }), false);
    assert.equal(f.pass({ ...base, text: 'Too much NOISE' }), false);
    assert.equal(f.pass({ ...base, reviewDate: '2026-07-01T00:00:01Z' }), false);
});
