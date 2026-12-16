import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync as rf } from 'node:fs';
import * as jl from '../src/channels/jalan.js';

test('jalan parseTarget', () => {
    assert.equal(jl.parseTarget('jalan:325862').hotelId, '325862');
    assert.equal(jl.parseTarget('https://www.jalan.net/yad325862/kuchikomi/').hotelId, '325862');
    assert.equal(jl.parseTarget('https://www.jalan.net/yad325862/?screenId=UWW3701').hotelId, '325862');
    const en = jl.parseTarget('https://www.jalan.net/en/japan_hotels_ryokan/Hotels/Kanagawa_Hotels/Hakone_Hotels/Hakone_Hotels/fujiya_hotel/?x=1');
    assert.equal(en.hotelId, null); assert.ok(en.extra.pageUrl.endsWith('/fujiya_hotel/'));
    assert.equal(jl.parseTarget('https://www.agoda.com/x'), null);
    assert.equal(jl.pageUrl('1', true, 3), 'https://www.jalan.net/yad1/kuchikomi/archive/3.HTML?idx=60');
});

test('jalan parses recent + archive pages', () => {
    const p = jl.parsePage(rf(new URL('./fixtures/jalan_recent_p1.html', import.meta.url), 'utf8'));
    assert.equal(p.hotelName, '富士屋ホテル'); assert.equal(p.total, 1883); assert.equal(p.avg, 4.8);
    assert.equal(p.items.length, 30); assert.equal(p.hasNext, true);
    const r = jl.mapReview(p.items[0], { hotelId: '325862', hotelName: p.hotelName });
    assert.equal(r.source, 'jalan'); assert.equal(r.reviewId, '15759388'); assert.equal(r.rating10, 10);
    assert.equal(r.reviewDate, '2026-12-08T15:00:00.000Z'); assert.equal(r.stayDate, '2026-10-31T15:00:00.000Z');
    assert.equal(r.travelerType, 'couple'); assert.equal(r.roomType, 'ツイン'); assert.equal(r.reviewerName, 'マーちゃんさん');
    assert.equal(r.subRatings.room, 10); assert.equal(r.subRatings.breakfast, 10);
    assert.ok(r.title.startsWith('部屋が最高')); assert.ok(r.text.includes('チャップリン')); assert.ok(r.hotelReply.length > 50);
    assert.equal(r.hotelReplyDate, '2026-12-10T15:00:00.000Z');
    const a = jl.parsePage(rf(new URL('./fixtures/jalan_archive_p1.html', import.meta.url), 'utf8'));
    assert.equal(a.hotelName, '富士屋ホテル'); assert.equal(a.items.length, 30); assert.equal(a.hasNext, true);
    assert.ok(a.items.every((x) => x.id && x.rating && x.date));
});

test('jalan archive reviewer without profile link keeps own name', () => {
    const a = jl.parsePage(rf(new URL('./fixtures/jalan_archive_p1.html', import.meta.url), 'utf8'));
    assert.equal(a.items[0].nickname, 'かおりんさん');
    assert.ok(a.items.every((x) => x.nickname !== x.title));
});
