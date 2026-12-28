// v0.18: what customers type wrong must end in the right hint, not in a wrong or an expensive run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkLine, checkSettings, hotelLines, languageCode, maxReviewsOf, readDate, suggest, FIELDS } from '../src/inputcheck.js';
import { str, withoutName, makeReview } from '../src/schema.js';
import { digestText } from '../src/digest.js';
import { mapReview } from '../src/channels/tripadvisor.js';
import { makeFilter } from '../src/filters.js';
import { createHealth } from '../src/health.js';
import { DEFAULT_CHANNELS } from './helpers/channels.js';

const NOW = Date.parse('2026-12-28T08:00:00Z');
const value = (s) => checkLine(s).value; const code = (s) => checkLine(s).error?.code; const msg = (s) => checkLine(s).error?.message || '';

test('known fields = the input schema', () => {
    const schema = JSON.parse(readFileSync(new URL('../.actor/input_schema.json', import.meta.url), 'utf8'));
    assert.deepEqual([...FIELDS].sort(), Object.keys(schema.properties).sort());
});

test('lines: clear slips are repaired', () => {
    assert.equal(value('www.booking.com/hotel/ae/atlantis-the-palm.html'), 'https://www.booking.com/hotel/ae/atlantis-the-palm.html');
    assert.equal(value('booking.com/hotel/ae/atlantis-the-palm.html'), 'https://booking.com/hotel/ae/atlantis-the-palm.html');
    assert.equal(value('ttps://www.booking.com/hotel/ae/atlantis-the-palm.html'), 'https://www.booking.com/hotel/ae/atlantis-the-palm.html');
    assert.equal(value('https:/www.airbnb.com/rooms/20669368'), 'https://www.airbnb.com/rooms/20669368');
    assert.equal(value('"Atlantis The Palm Dubai",'), 'Atlantis The Palm Dubai');
    assert.equal(value('Booking.com: 263509'), 'booking:263509');
    assert.equal(value('booking: 263509'), 'booking:263509');
    assert.equal(value('Hotel: Atlantis The Palm Dubai'), 'Atlantis The Palm Dubai');
    assert.equal(value('trip.com:984964'), 'tripcom:984964');
    assert.equal(value('booking: www.booking.com/hotel/ae/atlantis-the-palm.html'), 'https://www.booking.com/hotel/ae/atlantis-the-palm.html');
});

test('lines: right names and links stay as they are', () => {
    for (const s of ['Atlantis The Palm Dubai', 'St. Regis Saadiyat Island', 'NH Collection: Roma Centro', '25hours Hotel One Central', 'W Dubai', 'Hotel 41 London', 'アパホテル新宿', 'فندق أتلانتس دبي', 'booking:263509', 'ostrovok:florinn',
        'https://www.tripadvisor.com/Hotel_Review-g295424-d302457-Reviews-Atlantis_The_Palm-Dubai.html', 'https://maps.app.goo.gl/abcDEF123', 'https://www.agoda.com/atlantis-the-palm/hotel/dubai-ae.html',
        'https://www.hotels.com/ho123456/hotel-adlon-kempinski-berlin-berlin-germany/', 'https://www.vrbo.com/1234567?expediaPropertyId=98765', 'https://www.vrbo.com/1234567', 'https://www.yelp.com/biz/x']) assert.equal(value(s), s, s);
});

test('lines: mistakes get their own hint', () => {
    assert.match(msg('https://www.tripadvisor.com/Restaurant_Review-g295424-d8016522-Reviews-X-Dubai.html'), /restaurant page.*Hotel_Review/);
    assert.match(msg('tripadvisor.com/Attraction_Review-g295424-d123-Reviews-X.html'), /attraction page/);
    assert.match(msg('https://www.tripadvisor.com/Hotels-g295424-Dubai-Hotels.html'), /list of places/);
    assert.match(msg('https://www.booking.com/searchresults.html?ss=Dubai'), /not a hotel page/);
    assert.match(msg('https://www.booking.com/Share-1AlsMo'), /share link/);
    assert.match(msg('https://www.booking.com'), /not a hotel page/);
    assert.match(msg('https://www.expedia.com/Hotel-Search?destination=Dubai'), /not a hotel page/);
    assert.match(msg('https://www.google.com/maps/search/hotels+dubai'), /search results/);
    assert.match(msg('https://www.agoda.com/search?city=2994'), /not a hotel page/);
    assert.match(msg('https://pcmap.place.naver.com/restaurant/123456/home'), /not a hotel page/);
    assert.match(msg('302457'), /booking:302457/);
    assert.match(msg('booking:Atlantis The Palm'), /type only the name/);
    assert.match(msg('bokking:263509'), /Did you mean booking:263509/);
    assert.match(msg('kayak:12345'), /not a supported site/);
    assert.match(msg('info@atlantis.com'), /e-mail/);
    assert.equal(code('???'), 'BAD_INPUT'); assert.equal(code('https://'), 'BAD_URL');
});

test('the hotels list: pasted blocks, objects, repeats', () => {
    assert.deepEqual(hotelLines(['A Hotel Rome\nB Hotel Rome', ' A Hotel Rome ', '', { url: 'https://x.y/z;1' }, 'C Hotel; D Hotel']), ['A Hotel Rome', 'B Hotel Rome', 'https://x.y/z;1', 'C Hotel', 'D Hotel']);
    assert.deepEqual(hotelLines('One Hotel'), ['One Hotel']); assert.deepEqual(hotelLines(undefined), []);
});

test('settings: mistakes stop the run with the fix', () => {
    const stop = (x) => checkSettings({ hotels: ['A Hotel Rome'], ...x }, NOW).stop.join(' ');
    assert.match(checkSettings({ hotel: 'A' }, NOW).stop.join(' '), /"hotel" is not known here. Use "hotels"/);
    assert.equal(checkSettings({ hotel: 'A' }, NOW).stop.length, 1);
    assert.match(stop({ maxReviews: 5 }), /Use "maxReviewsPerHotel"/); assert.match(stop({ maxReviewPerHotel: 5 }), /Use "maxReviewsPerHotel"/);
    assert.match(stop({ startDate: '2026-01-01' }), /Use "sinceDate"/);
    assert.match(stop({ sinceDate: 'last week' }), /year-month-day, e\.g\. 2026-09-29/); assert.match(stop({ sinceDate: '01/02/2026' }), /year-month-day/); assert.match(stop({ sinceDate: '2026-02-31' }), /year-month-day/);
    assert.match(stop({ sinceDate: '2027-06-01' }), /future/); assert.match(stop({ sinceDate: '2026-06-01', untilDate: '2026-01-01' }), /is after/);
    assert.match(stop({ minRating: 8, maxRating: 4 }), /higher than/); assert.match(stop({ languages: ['Klingon'] }), /"Klingon" is not known/);
    assert.match(checkSettings({}, NOW).stop.join(' '), /"hotels" is empty/);
    const fine = checkSettings({ hotels: ['A'], languages: ['English', 'DE', 'pt-BR', 'العربية', 'Deutsch'], sinceDate: '2026-12-28', untilDate: '2026-12-28', proxyConfiguration: {} }, NOW);
    assert.deepEqual(fine.stop, []); assert.deepEqual(fine.languages, ['en', 'de', 'pt', 'ar']); assert.match(fine.notes[0], /proxyConfiguration/);
    assert.deepEqual(checkSettings({ searchLocation: 'Dubai' }, NOW).stop, []);
    assert.equal(languageCode('xx'), null); assert.equal(readDate('2026-01-05T00:00:00.000Z'), '2026-01-05T00:00:00.000Z');
});

test('the maximum said at the start is never too low', () => {
    const channels = new Set(DEFAULT_CHANNELS);
    assert.equal(maxReviewsOf({ lines: ['A Hotel Rome', 'booking:1'], channels, perHotel: 10 }), 130);
    assert.equal(maxReviewsOf({ lines: ['A Hotel Rome'], channels, perHotel: 100, total: 50 }), 50);
    assert.equal(maxReviewsOf({ lines: ['agoda:1'], channels, perHotel: 10, filtered: true }), 20);
    assert.equal(maxReviewsOf({ lines: ['A Hotel Rome'], channels: new Set(['google']), perHotel: 10 }), 10);
    assert.equal(maxReviewsOf({ lines: [], places: 1, maxHotels: 5, channels, perHotel: 10 }), 600);
});

test('did you mean: typos find the hotel, strangers are not offered', () => {
    const hits = [{ name: 'Atlantis The Palm', city: 'Dubai' }, { name: 'Atlantis Paradise Island', city: 'Nassau' }, { name: 'The Palm Hotel', city: 'Lagos' }];
    assert.deepEqual(suggest('Atlantis The Plam Dubay', hits), ['Atlantis The Palm, Dubai']);
    assert.deepEqual(suggest('Zzyzx Grand Qwerty Hotel', [...hits, { name: 'Qwerty', city: 'St. Petersburg' }]), []); assert.deepEqual(suggest('Atlantis', hits), []);
});

test('text: HTML codes and control characters go, comparisons stay', () => {
    assert.equal(str('Tom &amp;#39;n&#39; Co<br/>next\u0000 &amp; <b>bold</b>'), "Tom 'n' Co\nnext & bold");
    assert.equal(str('room < 20 m2, <3 it, 2 > 1'), 'room < 20 m2, <3 it, 2 > 1'); assert.equal(str('R&D; AT&T'), 'R&D; AT&T'); assert.equal(str(' \u0000 '), null);
});

test('days stay the same day', () => {
    const d = (x) => makeReview({ source: 'x', hotelId: 1, reviewId: 1, stayDate: x }).stayDate;
    assert.equal(d('2026-01-25T00:00:00+07:00'), '2026-01-25T00:00:00.000Z'); assert.equal(d('2026-01-25'), '2026-01-25T00:00:00.000Z');
    assert.equal(d('2026-01-25T10:00:00+07:00'), '2026-01-25T03:00:00.000Z'); assert.equal(d('nonsense'), null);
});

test('names off: no profile link, no guest photos, no name in the reply', () => {
    const f = { source: 'google', hotelId: 1, reviewId: 'r', reviewerName: 'Maria Lopez', reviewUrl: 'https://www.google.com/maps/contrib/123/reviews', photos: ['p.jpg'], hotelReply: 'Dear Ms. Maria Lopez, thank you Maria for staying.' };
    const off = makeReview(f, { includeReviewerNames: false });
    assert.deepEqual([off.reviewerName, off.reviewUrl, off.photos, off.hotelReply], [null, null, null, 'Dear guest, thank you guest for staying.']);
    const on = makeReview(f); assert.equal(on.reviewUrl, f.reviewUrl); assert.match(on.hotelReply, /Maria/);
    assert.equal(withoutName('Dear Guest, thanks', null), 'Dear Guest, thanks'); assert.equal(withoutName('Sehr geehrter Herr Müller,\nvielen Dank', null), 'Sehr geehrter guest,\nvielen Dank');
});

test('numeric countries are dropped', () => {
    assert.equal(makeReview({ source: 'x', hotelId: 1, reviewId: 1, reviewerCountry: '186338' }).reviewerCountry, null);
    assert.equal(makeReview({ source: 'x', hotelId: 1, reviewId: 1, reviewerCountry: 'Italy' }).reviewerCountry, 'Italy');
});

test('tripadvisor: machine translation is not shown as the guest\'s own words, and still counts as text', () => {
    const r = mapReview({ id: 5, rating: 4, text: 'Nice hotel', language: 'en', translationInfo: { translationType: 'MACHINE', originalLanguage: 'it' } }, { hotelId: '1' });
    assert.deepEqual([r.text, r.textTranslated, r.language], [null, 'Nice hotel', 'it']);
    assert.equal(makeFilter({ onlyWithText: true }).pass(r), true);
    assert.equal(mapReview({ id: 5, rating: 4, text: 'Nice', language: 'en' }, { hotelId: '1' }).text, 'Nice');
});

test('slack: review text cannot call people or make links', () => {
    const t = digestText({ totalNewReviews: 1, alertBelowRating: 5, hotels: [{ input: 'x', hotelName: 'A & B <!channel>', newReviews: 1, sources: {} }], alerts: [{ hotelName: 'A', source: 'google', rating10: 2, text: '<!here> bad <http://x|y>', reviewUrl: 'https://a.b/c?x=1|2' }] });
    assert.doesNotMatch(t, /<!|<http:\/\/x/); assert.match(t, /A &amp; B/); assert.match(t, /<https:\/\/a\.b\/c\?x=1%7C2\|open>/);
});

test('daily check: names what is broken', () => {
    const h = createHealth({ sites: { booking: 2, naver: 2, hrs: 1 }, names: { 'A Hotel': 2 } });
    for (const s of ['booking', 'booking', 'hrs']) h.add({ source: s, input: s === 'hrs' ? 'hrs:1' : 'A Hotel', rating10: s === 'hrs' ? null : 8, reviewDate: 'd', hotelName: 'A' });
    h.info({ rowType: 'error', source: 'naver', input: 'naver:1', errorCode: 'BLOCKED', message: 'no' });
    const r = h.result();
    assert.equal(r.ok, false); assert.deepEqual(r.broken.map((x) => x.what), ['naver', 'hrs', 'A Hotel']); assert.match(r.broken[0].why, /BLOCKED/);
    assert.equal(createHealth(undefined), null);
});
