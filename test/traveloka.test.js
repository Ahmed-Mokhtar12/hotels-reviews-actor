import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTarget, mapReview, reviewsBody } from '../src/channels/traveloka.js';

test('traveloka parseTarget', () => {
    assert.equal(parseTarget('traveloka:2000000113168').hotelId, '2000000113168');
    const t = parseTarget('https://www.traveloka.com/en-id/hotel/indonesia/hotel-indonesia-kempinski-jakarta-2000000113168');
    assert.equal(t.hotelId, '2000000113168');
    assert.equal(t.extra.hotelName, 'Hotel Indonesia Kempinski Jakarta');
    assert.equal(parseTarget('https://www.traveloka.com/en-id/flight'), null);
    assert.equal(parseTarget('https://example.com/hotel/x-2000000113168'), null);
});

test('traveloka mapReview', () => {
    const r = mapReview({ reviewerName: 'Nur C. ', overallScore: '8.5', originalReviewText: 'Kamar nyaman.', reviewText: 'The room is comfortable.', cleanlinessScore: '8.0', foodScore: '0', language: 'ENGLISH', timestamp: '1795481804076', anonymous: false, reviewId: '188', businessReply: { replyText: 'Thanks', timestamp: '1795664113158' }, travelPurpose: { travelPurposeText: 'Staycation' }, reactionSummaries: { reactionSummaryMap: { LIKE: { reactionCount: '1' } } } }, { hotelId: '1', hotelName: 'X', hotelUrl: 'u' });
    assert.equal(r.source, 'traveloka'); assert.equal(r.rating10, 8.5); assert.equal(r.text, 'Kamar nyaman.');
    assert.equal(r.textTranslated, 'The room is comfortable.'); assert.equal(r.language, null);
    assert.deepEqual(r.subRatings, { cleanliness: 8 }); assert.equal(r.hotelReply, 'Thanks'); assert.equal(r.helpfulVotes, 1);
    assert.equal(r.reviewDate, new Date(1795481804076).toISOString()); assert.equal(r.travelerType, 'Staycation');
    assert.equal(reviewsBody('5', 100).data.skip, 100);
});
