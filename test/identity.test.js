import { test } from 'node:test';
import assert from 'node:assert/strict';
import { againstTyped, compare, countryCode, lineFor, oneHotel, placeOf, readAddress, typedPlace } from '../src/identity.js';
import { holidaycheckPlace, km, matchScore, ostrovokPlace, rankHits, settle, tokens } from '../src/match.js';
import { splitCode, checkLine } from '../src/inputcheck.js';

test('places: every site writes them another way', () => {
    assert.deepEqual(['USA', 'united_states_of_america', 'Vereinigte Arabische Emirate', 'UAE', 'England', 'Großbritannien', 'Türkei', 'TR', 'GB', 'Springfield', ''].map(countryCode), ['US', 'US', 'AE', 'AE', 'GB', 'GB', 'TR', 'TR', 'GB', null, null]);
    const tn = { city: 'Springfield', state: 'US-TN', country: 'US' };
    for (const h of [{ city: 'Springfield (TN)', country: 'United States' }, { city: 'Springfield (TN)' }, { city: 'Springfield', state: 'TN', cc: 'us' }, { city: 'Springfield (Tennessee)', cc: 'us' }]) { const { city, state, country } = placeOf(h); assert.deepEqual({ city, state, country }, tn); }
    assert.equal(placeOf({ city: 'Seoul (Seoul-si)', country: 'KR' }).state, null);
    assert.equal(ostrovokPlace({ slug: 'united_states_of_america/tennessee_springfield', country_code: 'US' }).state, 'US-TN');
    assert.equal(ostrovokPlace({ slug: 'united_states_of_america/north_carolina_jacksonville', country_code: 'US' }).state, 'US-NC');
    assert.equal(ostrovokPlace({ slug: 'united_states_of_america/new_york', country_code: 'US' }).state, null); // the town
    assert.deepEqual(holidaycheckPlace(['Hershey', 'Pennsylvania', 'USA']), { town: 'Hershey', country: 'US', state: 'US-PA' });
    assert.deepEqual(['state', 'country', 'city'].map((k) => readAddress('3185 S Dirksen Pkwy, Springfield, IL 62703')[k]), ['US-IL', 'US', 'Springfield']);
    assert.equal(readAddress('Crescent Rd - The Palm Jumeirah - Dubai - United Arab Emirates').country, 'AE');
});

test('typed state or country', () => {
    assert.equal(typedPlace('Hampton Inn Springfield, Ohio').state, 'US-OH');
    assert.equal(typedPlace('Hampton Inn Springfield Ohio').rest, 'Hampton Inn Springfield');
    assert.equal(typedPlace('Hampton Inn Springfield OH').state, 'US-OH');
    assert.equal(typedPlace('Hampton Inn Springfield, OH, USA').state, 'US-OH');
    assert.equal(typedPlace('Hampton Inn Jacksonville North Carolina').state, 'US-NC');
    for (const s of ['Atlantis The Palm Dubai', 'HOTEL MIRAMAR LA', 'Hotel Miramar LA', 'Hotel Washington', 'Fairmont Washington']) assert.equal(typedPlace(s), null, s);
    const tp = typedPlace('Rosewood Hotel Georgia');
    assert.equal(againstTyped(tp, { country: 'CA', state: 'CA-BC' }, 'Rosewood Hotel Georgia'), false);
    assert.equal(againstTyped(typedPlace('Hampton Inn Springfield Ohio'), { country: 'US', state: 'US-TN' }, 'Hampton Inn Springfield'), true);
    assert.equal(againstTyped(typedPlace('Hotel Tbilisi Georgia'), { country: 'GE' }, 'Hotel Tbilisi'), false);
});

const T = (channel, name, place, more = {}) => ({ channel, hotelId: channel, matchedHotelName: name, matchConfidence: 1, place, linked: false, ...more });
const hampton = 'Hampton Inn Springfield';
const oh = { city: 'Springfield', state: 'US-OH', country: 'US', lat: 39.93, lng: -83.75 }; const tn = { city: 'Springfield', state: 'US-TN', country: 'US' };

test('one name in two states: asked, not read', () => {
    const r = oneHotel(hampton, { targets: [T('expedia', hampton, oh), T('agoda', hampton, tn), T('ostrovok', hampton, tn)], km });
    assert.equal(r.keep.length, 0);
    assert.deepEqual(r.ask, ['Hampton Inn Springfield, Ohio', 'Hampton Inn Springfield, Tennessee']);
    const hub = { name: hampton, score: 1, place: { ...readAddress('101 W Leffel Ln, Springfield, OH 45506'), lat: 39.9, lng: -83.8 } };
    // Google picked one of them by itself: still nobody typed which one.
    assert.ok(oneHotel(hampton, { targets: [T('google', hampton, null, { linked: true })], hub, twins: [{ name: hampton, place: tn, exact: true }], km }).ask);
    // With the state typed the right ones stay.
    const s = oneHotel(`${hampton}, Ohio`, { targets: [T('google', hampton, null, { linked: true }), T('expedia', hampton, { ...oh, lat: 39.9, lng: -83.8 }), T('agoda', hampton, tn)], hub, km });
    assert.deepEqual(s.keep.map((t) => [t.channel, t.proof]), [['google', 'google'], ['expedia', 'coordinates']]);
    assert.equal(s.ask, null);
});

test('Google is not sure and a site has exactly the typed name elsewhere: asked', () => {
    const hub = { name: 'Quality Inn Lexington - Horse Park', score: 0.75, place: { ...readAddress('1950 Newtown Pike, Lexington, KY 40511'), lat: 38.09, lng: -84.49 } };
    const r = oneHotel('Quality Inn Lexington', { targets: [T('google', hub.name, null, { linked: true }), T('booking', 'Quality Inn Lexington', { city: 'Lexington', country: 'US', lat: 37.83, lng: -79.38 })], hub, km });
    assert.ok(r.ask && !r.keep.length);
});

test('one site with another hotel is left out when Google shows which one is meant', () => {
    const hub = { name: 'Gevora Hotel', score: 1, place: { ...readAddress('Sheikh Zayed Rd - Trade Centre - Dubai - United Arab Emirates'), lat: 25.21, lng: 55.27 } };
    const r = oneHotel('Gevora Hotel Dubai', { targets: [T('google', 'Gevora Hotel', null, { linked: true }), T('agoda', 'Hotel Gevora', { city: 'Thanesar', country: 'IN' }), T('booking', 'Gevora Hotel', { city: 'Dubai', country: 'AE', lat: 25.21, lng: 55.271 }), T('ostrovok', 'Gevora Hotel', { city: 'Dubai', country: 'AE' })], hub, km });
    assert.deepEqual(r.drop.map((t) => t.channel), ['agoda']); assert.equal(r.ask, null);
    assert.deepEqual(r.keep.map((t) => t.proof), ['google', 'coordinates', 'city']);
});

test('ranking: the state decides between two hits of one name', () => {
    const hits = [{ id: '1', name: hampton, city: 'Springfield (TN)', country: 'United States' }, { id: '2', name: hampton, city: 'Springfield (OH)', country: 'United States' }];
    assert.equal(rankHits([`${hampton} Ohio`], hits, { typed: typedPlace(`${hampton} Ohio`), area: ['springfield'] })[0].id, '2');
    assert.equal(rankHits([hampton], hits, { at: readAddress('101 W Leffel Ln, Springfield, OH 45506'), area: ['springfield'] })[0].id, '2');
});

test('compare', () => {
    assert.equal(compare({ address: 'Kleistpark 5, Berlin' }, { address: 'Kleistpark 5' }, km).proof, 'address');
    assert.equal(compare({ country: 'HK' }, { country: 'CN' }, km).proof, 'name_only');
    assert.equal(compare({ country: 'FR' }, { country: 'DE' }, km).proof, 'other');
    assert.equal(lineFor('Gulf Hotel Bahrain', { city: 'Manama', country: 'BH' }), 'Gulf Hotel Bahrain, Manama');
});

test('Gulf Hotel Bahrain is not the Jumeirah Gulf of Bahrain', () => {
    for (const c of ['Zallaq', 'Bahrain', 'Manama']) assert.ok(matchScore('Gulf Hotel Bahrain', 'Jumeirah Gulf of Bahrain', c) < 0.7);
    assert.ok(matchScore('Jumeirah Gulf of Bahrain', 'Jumeirah Gulf of Bahrain Resort and Spa', 'Zallaq') >= 0.9);
});

test('letters that are not a letter with a mark', () => {
    assert.deepEqual(tokens('Føroyar Łódź Straße Işık'), tokens('Foroyar Lodz Strasse Isik'));
});

test('settle: nothing to check when nothing was found; one site alone is kept', () => {
    const none = { targets: [], report: [] }; assert.equal(settle('x', none), none);
    const m = settle(hampton, { targets: [T('agoda', hampton, tn)], report: [{ channel: 'agoda', status: 'matched' }] }, { agoda: [{ id: '1', name: hampton, city: 'Springfield (TN)' }] });
    assert.equal(m.targets[0].proof, 'name_only'); assert.equal(m.ask, null);
});

test('own code in front of a line', () => {
    assert.deepEqual(splitCode('HOTEL-17 | Atlantis The Palm Dubai'), { code: 'HOTEL-17', rest: 'Atlantis The Palm Dubai' });
    assert.equal(checkLine('17 | booking:123456').value, 'booking:123456');
    assert.equal(splitCode('Atlantis The Palm Dubai').code, null);
});
