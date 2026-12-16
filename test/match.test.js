import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseGoogleSearch, partnerIdsFromReviews, matchScore, autoMatch } from '../src/match.js';
import { isNameInput } from '../src/resolve.js';
import { makeFilter } from '../src/filters.js';

const fx = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');

test('matchScore: strict but city-tolerant', () => {
    assert.ok(matchScore('Atlantis The Palm Dubai', 'Atlantis, The Palm', 'Dubai') >= 0.9);
    assert.ok(matchScore('Hilton London Metropole', 'Hilton London Metropole') === 1);
    assert.ok(matchScore('Atlantis The Palm Dubai', 'Atlantis The Royal', 'Dubai') < 0.6);
    assert.ok(matchScore('Atlantis The Palm Dubai', 'LUX The Atlantis Palm View Suite', 'Dubai') < 0.7);
    assert.ok(matchScore('Park Hyatt Tokyo', 'Hyatt Regency Tokyo') < 0.7);
    assert.ok(matchScore('Park Hyatt Tokyo', 'Hyatt Regency Tokyo', 'Tokyo') < 0.6);
    assert.ok(matchScore('Lotte Hotel Seoul', 'The Grand Lotte Seoul') >= 0.7);
    assert.ok(matchScore('Generator London Kings Cross', "Generator London - King's Cross", 'London') >= 0.9);
});

test('isNameInput', () => {
    assert.equal(isNameInput('Atlantis The Palm Dubai'), true);
    assert.equal(isNameInput('agoda:239394'), false);
    assert.equal(isNameInput('https://www.trip.com/hotels/dubai-hotel-detail-984964/x/'), false);
    assert.equal(isNameInput('google:402045504285854405'), false);
});

test('parseGoogleSearch: hotel panel + partner ids', () => {
    const a = parseGoogleSearch(fx('gsearch_atlantis.html'));
    assert.equal(a.detail, true);
    assert.equal(a.pairs[0].name, 'Atlantis The Palm');
    assert.equal(a.pairs[0].entity, 'ChYIxZWB1JjIlsoFGgovbS8wMnI5aDBqEAE');
    assert.equal(a.tripadvisor.id, '1022759'); // 12,036 reviews beats the 2,545-review listing
    assert.equal(a.expediaIds[0][0], '2235336');
    const l = parseGoogleSearch(fx('gsearch_lotte.html'));
    assert.equal(l.tripadvisor.id, '306130');
    assert.deepEqual(l.bookingIds.map((x) => x[0]), ['402390']);
    assert.equal(l.expediaIds[0][0], '445260');
});

test('partner ids from Google partner reviews', () => {
    assert.equal(partnerIdsFromReviews(fx('gocp_trip_atlantis.txt'), 84)[0][0], '984964');
    const ta = partnerIdsFromReviews(fx('gocp_ta_atlantis.txt'), 100532569);
    assert.ok(ta.some(([id]) => id === '1022759'));
});

function fakes() {
    const route = (url) => {
        if (url.includes('/travel/search')) return fx('gsearch_atlantis.html');
        if (url.includes('batchexecute')) return fx('gocp_trip_atlantis.txt');
        if (url.includes('expedia.net/api/v4/typeahead')) return fx('expedia_typeahead.json');
        if (url.includes('search-mixer')) return fx('holidaycheck_search.json');
        if (url.includes('hostelworld')) return '[]';
        if (url.includes('ostrovok')) return '{"hotels":[]}';
        throw new Error(`unexpected ${url}`);
    };
    const resp = (url) => { const text = route(url); let data = null; try { data = JSON.parse(text); } catch { /* html */ } return { status: 200, text, data }; };
    const resi = { client: () => ({ request: async (url) => resp(url) }) };
    const http = { request: async (url) => {
        if (url.includes('agoda')) return { status: 200, data: { ViewModelList: [{ ObjectTypeId: 32, ObjectId: 239394, Name: 'Atlantis, The Palm', CityName: 'Dubai' }, { ObjectTypeId: 32, ObjectId: 1, Name: 'Atlantis The Royal', CityName: 'Dubai' }] } };
        return resp(url);
    } };
    return { resi, http };
}

test('autoMatch: one name -> many channels, strict', async () => {
    const { resi, http } = fakes();
    const channels = new Set(['google', 'tripadvisor', 'tripcom', 'booking', 'expedia', 'agoda', 'hostelworld', 'ostrovok', 'holidaycheck', 'airbnb']);
    const m = await autoMatch('Atlantis The Palm Dubai', { channels, http, getResi: async () => resi });
    const by = Object.fromEntries(m.targets.map((t) => [t.channel, t.hotelId]));
    assert.equal(by.google, '402045504285854405');
    assert.equal(by.tripadvisor, '1022759');
    assert.equal(by.tripcom, '984964');
    assert.equal(by.expedia, '2235336');
    assert.equal(by.holidaycheck, '1ef956a0-8fe5-3f0e-bfcc-810256316b96');
    assert.equal(by.hostelworld, undefined);
    const st = Object.fromEntries(m.report.map((r) => [r.channel, r.status]));
    assert.equal(st.hostelworld, 'not_found');
    assert.equal(st.airbnb, 'no_name_search');
    assert.ok(m.targets.every((t) => t.matchConfidence >= 0.7 && t.matchVia));
});

test('filters', () => {
    const f = makeFilter({ minRating: 8, languages: ['en'], keywords: ['pool'] });
    assert.equal(f.active, true);
    assert.equal(f.pass({ rating10: 9, language: 'en-US', text: 'Great POOL' }), true);
    assert.equal(f.pass({ rating10: 7, language: 'en', text: 'pool' }), false);
    assert.equal(f.pass({ rating10: 9, language: 'de', text: 'pool' }), false);
    assert.equal(f.pass({ rating10: 9, language: null, text: 'nice pool' }), true);
    assert.equal(f.pass({ rating10: 9, language: 'en', text: 'nice gym' }), false);
    assert.equal(makeFilter({}).active, false);
    assert.equal(makeFilter({ language: 'en' }).languages[0], 'en');
});

test('matchScore: swapped words and generic single words stay below 0.7', () => {
    assert.ok(matchScore('Burj Al Arab Jumeirah Dubai', 'Jumeirah Marsa Al Arab Dubai', 'Dubai') < 0.7);
    assert.ok(matchScore('Burj Al Arab Jumeirah Dubai', 'Jumeirah Burj Al Arab Dubai', 'Dubai') >= 0.9);
    assert.ok(matchScore('The Plaza New York', 'The Plaza Hotel', 'New York') >= 0.7); // same words once the city is counted
    assert.ok(matchScore('Riu Plaza Espana Madrid', 'Hotel Riu Plaza España') >= 0.7);
    assert.ok(matchScore('Riu Plaza Espana Madrid', 'RIU PLAZA ESPANA', 'Madrid') >= 0.9);
});

test('matchScore: listing types and exact same words', () => {
    assert.ok(matchScore('Shangri-La Bangkok', 'Shangri-La Bangkok Serviced Apartments', 'Bangkok') < 0.7);
    assert.ok(matchScore('Burj Al Arab Jumeirah Dubai', 'Burj Al Arab View 1BR Madinat Jumeirah Living', 'Dubai') < 0.7);
    assert.ok(matchScore('The Ritz London', 'The Ritz London', 'London') === 1);
    assert.ok(matchScore('Hotel Arts Barcelona', 'Hotel Arts Barcelona', 'Barcelona') === 1);
    assert.ok(matchScore('Hotel Arts Barcelona', 'ARTS HOUSE - Cabrils, Maresme, Barcelona', 'Cabrils') < 0.7);
    assert.ok(matchScore('The Plaza New York', 'The Ritz Plaza', 'New York') < 0.7);
});
