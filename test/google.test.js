import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as g from '../src/channels/google.js';
import { resolveInput } from '../src/resolve.js';

const fx = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const collect = async (it) => { const out = []; for await (const r of it) out.push(r); return out; };

test('google ids: cid <-> entity token', () => {
    assert.equal(g.entityFromCid('402045504285854405'), 'CgoIxZWB1JjIlsoFEAE');
    assert.equal(g.cidFromEntity('ChYIxZWB1JjIlsoFGgovbS8wMnI5aDBqEAE'), '402045504285854405');
    assert.equal(g.cidFromEntity('CgoIxZWB1JjIlsoFEAE'), '402045504285854405');
});

test('google parseTarget', () => {
    assert.equal(g.parseTarget('google:402045504285854405').hotelId, '402045504285854405');
    assert.equal(g.parseTarget('https://www.google.com/travel/hotels/entity/ChYIxZWB1JjIlsoFGgovbS8wMnI5aDBqEAE/reviews?hl=en').hotelId, '402045504285854405');
    const m = g.parseTarget('https://www.google.com/maps/place/Atlantis+The+Palm/@25.13,55.11,17z/data=!3m1!4b1!4m9!3m8!1s0x3e5f153e3609c979:0x5945a418a804ac5!5m2!4m1!1i2');
    assert.equal(m.hotelId, '402045504285854405'); assert.equal(m.extra.hotelName, 'Atlantis The Palm');
    assert.equal(g.parseTarget('https://maps.google.com/?cid=402045504285854405').hotelId, '402045504285854405');
    assert.equal(g.parseTarget('https://maps.app.goo.gl/AbC123').hotelId, 'goo:AbC123');
    assert.equal(g.parseTarget('https://www.google.com/search?q=x'), null);
    assert.equal(g.parseTarget('https://www.agoda.com/x'), null);
});

test('google relDate', () => {
    const now = Date.parse('2026-12-16T12:00:00Z');
    assert.equal(g.relDate('21 minutes ago', now), '2026-12-16T11:39:00.000Z');
    assert.equal(g.relDate('Edited a day ago', now), '2026-12-15T12:00:00.000Z');
    assert.equal(g.relDate('3 weeks ago', now), '2026-11-25T12:00:00.000Z');
    assert.equal(g.relDate('a year ago', now).slice(0, 7), '2025-12');
    assert.equal(g.relDate('yesterday', now), null);
});

test('google buildFreq', () => {
    const b = decodeURIComponent(g.buildFreq('ENT', 'TOK').slice(6, -1));
    const args = JSON.parse(JSON.parse(b)[0][0][1]);
    assert.deepEqual(args, [null, null, null, 100, 2, [-1], null, null, 'ENT', 'TOK']);
});

test('google parse + map: Google-only rows, replies, subratings', () => {
    const pg = g.parseBatch(fx('google_page_mixed.txt'));
    assert.equal(pg.items.length, 10); assert.ok(pg.next);
    const now = Date.parse('2026-12-16T06:50:00Z');
    const rows = pg.items.map((r) => g.mapReview(r, { hotelId: '402045504285854405', hotelName: 'Atlantis The Palm' }, {}, now)).filter(Boolean);
    assert.equal(rows.length, 7); // 3 Tripadvisor/Trip.com items skipped
    const r = rows[0];
    assert.equal(r.source, 'google'); assert.equal(r.ratingScale, 5); assert.equal(r.rating10, 10);
    assert.match(r.text, /spacious, spotlessly clean/); assert.ok(!/<br>/.test(r.text));
    assert.match(r.hotelReply, /^Dear Rohirda/); assert.ok(r.reviewDate.startsWith('2026-12-09'));
    assert.ok(r.reviewId.length > 20); assert.match(r.reviewUrl, /maps\/contrib/);
    const withSubs = g.parseBatch(fx('google_page.txt')).items.map((x) => g.mapReview(x, { hotelId: '1' }, {}, now)).filter((x) => x?.subRatings);
    assert.ok(withSubs.length); assert.ok(['rooms', 'service', 'location'].some((k) => k in withSubs[0].subRatings));
});

test('google fetchReviews pages with token and stops at maxReviews', async () => {
    const page = fx('google_page.txt'); const calls = [];
    const ctx = { resi: { client: () => ({ request: async (url, opts = {}) => { calls.push({ url, opts }); return url.includes('batchexecute') ? { text: page } : { text: '<title>Atlantis The Palm - Google hotels</title>' }; } }) } };
    const rows = await collect(g.fetchReviews({ channel: 'google', hotelId: '402045504285854405' }, { maxReviews: 15 }, ctx));
    assert.equal(rows.length, 10); // same page twice -> no fresh items -> stop
    assert.equal(rows[0].hotelName, 'Atlantis The Palm');
    const bx = calls.filter((c) => c.url.includes('batchexecute'));
    assert.equal(bx.length, 2); assert.ok(decodeURIComponent(bx[1].opts.body).includes('CgoIxZWB1JjIlsoFEAE'));
    assert.equal(ctx.hotelMeta.hotelName, 'Atlantis The Palm');
});

test('resolveInput routes Google URLs', async () => {
    const t = await resolveInput('https://www.google.com/maps/place/Atlantis+The+Palm/data=!4m2!3m1!1s0x3e5f153e3609c979:0x5945a418a804ac5', null);
    assert.equal(t.channel, 'google'); assert.equal(t.hotelName, 'Atlantis The Palm');
});

test('google: original vs translated text, highlights, hotel page totals', () => {
    const rv = [['Google', null, null, 1, -1], [['A B', 'https://www.google.com/maps/contrib/1'], '14 hours ago', [5, 5],
        [[[1, '(Translated by Google) Best hotel.<br>(Original)<br>המלון הכי טוב.', null, '(Translated by Google) Best hotel.', false, true]]], '', null, [6, 1],
        [[1, [5, 5]]], 'ID1', '', null, null, null, null, null, ['Hotel highlights', ['Luxury', 'Great view']], null, false]];
    const r = g.mapReview(rv, { hotelId: '1' }, {}, Date.parse('2026-12-18T12:00:00Z'));
    assert.equal(r.text, 'המלון הכי טוב.'); assert.equal(r.textTranslated, 'Best hotel.'); assert.deepEqual(r.tags, ['Luxury', 'Great view']);
    const p = g.parseHotelPage('<title>Atlantis The Palm - Google hotels</title> aria-label="4.7 out of 5 stars from 103,568 reviews. Excellent." aria-label="4.6 out of 5 stars from 39,632 reviews"');
    assert.deepEqual(p, { hotelName: 'Atlantis The Palm', avgRating10: 9.4, totalReviews: 103568 });
});
