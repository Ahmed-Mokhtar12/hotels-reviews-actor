import { test } from 'node:test';
import assert from 'node:assert/strict';
import { againstTyped, compare, countryCode, lineFor, oneHotel, placeOf, readAddress, typedPlace } from '../src/identity.js';
import { holidaycheckPlace, inTypedPlace, km, matchScore, ostrovokPlace, rankHits, settle, tokens } from '../src/match.js';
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
    for (const s of ['Atlantis The Palm Dubai', 'HOTEL MIRAMAR LA', 'Hotel Washington', 'Fairmont Washington']) assert.equal(typedPlace(s), null, s);
    // "LA" without a comma: Los Angeles or Louisiana, so no state is chosen, but no other state is possible either.
    assert.deepEqual(typedPlace('Hotel Miramar LA'), { country: 'US', states: ['US-LA', 'US-CA'] });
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
    assert.equal(compare({ city: 'Athen' }, { address: 'Petraki 6, Athina 105 63, Greece', city: 'Athens' }, km, tokens).proof, 'city');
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
    const one = (typed) => settle(typed, { targets: [T('agoda', hampton, tn)], report: [{ channel: 'agoda', status: 'matched' }] }, { agoda: [{ id: '1', name: hampton, city: 'Springfield (TN)' }] });
    const m = one(`${hampton}, Tennessee`); assert.equal(m.targets[0].proof, 'name_only'); assert.equal(m.ask, null);
    assert.deepEqual(one(hampton).ask, ['Hampton Inn Springfield, Tennessee']); // Google shows nothing: other states have one too
});

test('the state was typed: the only hotel of the brand in that town, or a choice', () => {
    const h = (name, city, state = 'NH') => ({ id: name, name, city, state, country: 'US' });
    const garden = 'Hilton Garden Inn Manchester, New Hampshire';
    assert.equal(inTypedPlace(garden, { booking: [h('Hilton Garden Inn Manchester Downtown', 'Manchester'), h('Hilton Garden Inn Manchester', 'Manchester', 'CT')], expedia: [h('Hilton Garden Inn Manchester Downtown', 'Manchester')] })[0].sites, 2);
    assert.equal(inTypedPlace('Hampton Inn Oxford, Mississippi', { booking: [h('Hampton Inn Oxford-West', 'Oxford', 'MS'), h('Hampton Inn Oxford/Conference Center', 'Oxford', 'MS')] }).length, 2);
    assert.equal(inTypedPlace('Holiday Inn Oxford, Mississippi', { booking: [h('Holiday Inn Express Oxford', 'Oxford', 'MS')] }).length, 0);
    assert.equal(inTypedPlace('Hampton Inn Oxford', { booking: [h('Hampton Inn Oxford-West', 'Oxford', 'MS')] }), null);
});

test('another branch in the next town, another town with the same first word', () => {
    const inn = 'Comfort Inn Lancaster'; const hub = { name: `${inn} County`, score: 0.86, place: readAddress('3903 Abel Dr, Columbia, PA 17512') };
    const r = oneHotel(inn, { targets: [{ channel: 'holidaycheck', matchedHotelName: `${inn} - Rockvale Outlets`, matchConfidence: 0.9, place: { city: 'Ronks', state: 'US-PA', country: 'US' } }], hub, km });
    assert.equal(r.drop.length, 1);
    assert.ok(matchScore('Premier Inn Newcastle', 'Premier Inn Newcastle Under Lyme', 'Newcastle-Under-Lyme') < 0.7);
    assert.equal(matchScore('Premier Inn Newcastle Under Lyme', 'Premier Inn Newcastle Under Lyme', 'Newcastle-Under-Lyme'), 1);
});

test('own code in front of a line', () => {
    assert.deepEqual(splitCode('HOTEL-17 | Atlantis The Palm Dubai'), { code: 'HOTEL-17', rest: 'Atlantis The Palm Dubai' });
    assert.equal(checkLine('17 | booking:123456').value, 'booking:123456');
    assert.equal(splitCode('Atlantis The Palm Dubai').code, null);
});

test('hotels the sites list a little differently', () => {
    const hershey = { ...readAddress('100 Hotel Rd, Hershey, PA 17033') };
    const hit = (h, names, at = null, typed = typedPlace(names[0])) => rankHits(names, [h], { at, typed, area: at ? tokens(at.city) : [], place: at ? tokens(at.address) : [] })[0].score;
    assert.ok(hit({ id: '1', name: 'The Hotel Hershey', city: 'Hershey' }, ['The Hotel Hershey'], hershey) >= 0.9);
    assert.ok(hit({ id: '1', name: 'Hershey Lodge', city: 'Hershey' }, ['The Hotel Hershey'], hershey) < 0.7);
    const betsy = readAddress('1440 Ocean Dr, Miami Beach, FL 33139'); const typed = ['The Betsy Hotel Miami Beach', 'The Betsy Hotel'];
    assert.ok(hit({ id: '1', name: 'The Betsy Hotel, South Beach', city: 'Miami Beach', cc: 'us', address: '1440 Ocean Drive' }, typed, betsy) >= 0.9);
    assert.ok(hit({ id: '1', name: 'The Betsy Suites', city: 'Miami Beach', cc: 'us', address: '1440 Ocean Drive' }, typed, betsy) < 0.7);
    assert.ok(hit({ id: '1', name: 'The Betsy Hotel, South Beach', city: 'Miami Beach', cc: 'us', address: '900 Ocean Drive' }, typed, betsy) < 0.7);
    assert.ok(hit({ id: '1', name: 'Relais & Châteaux Hotel Orfila', city: 'Madrid', cc: 'es' }, ['Hotel Orfila Madrid']) >= 0.9);
    assert.ok(hit({ id: '1', name: 'The Merchant House', city: 'Manama', cc: 'bh' }, ['The Merchant House Bahrain']) >= 0.8);
    assert.ok(hit({ id: '1', name: 'The Merchant House', city: 'Exeter', cc: 'gb' }, ['The Merchant House Bahrain']) < 0.7);
    const two = [{ id: '1', name: 'Hotel Santa Maria', city: 'Iquique', country: 'CL' }, { id: '2', name: 'Hotel Santa Maria', city: 'Arica', country: 'CL' }];
    assert.ok(rankHits(['Hotel Santa Maria Chile'], two, { typed: typedPlace('Hotel Santa Maria Chile'), area: [] })[0].score < 0.7);
});

test('the typed state is not the typed town', () => {
    const typed = typedPlace('Hampton Inn Albany, New York');
    const [h] = rankHits(['Hampton Inn Albany, New York'], [{ id: '1', name: 'Hampton Inn Clifton Park', city: 'Clifton Park (New York)', cc: 'us' }], { area: [], typed });
    assert.ok(h.score < 0.7, String(h.score));
    const one = (line, hit) => rankHits([line], [{ id: '1', country: 'US', ...hit }], { area: [], typed: typedPlace(line) })[0].score;
    assert.ok(one('Days Inn Marion, Ohio, USA', { name: 'Days Inn by Wyndham Batavia Ohio', city: 'Batavia Ohio USA', town: 'Batavia', state: 'OH' }) < 0.7);
    assert.ok(one('Holiday Inn Express Auburn, New York, USA', { name: 'Holiday Inn Express New York - Manhattan West Side by IHG', city: 'New York', state: 'NY' }) < 0.7);
    assert.ok(one('Days Inn Marion, Ohio, USA', { name: 'Days Inn by Wyndham Marion', city: 'Marion', state: 'OH' }) >= 0.9);
    assert.ok(matchScore('Hotel Park, Naples', 'Park Hotel', 'Nauplia (Napoli di Romania)', { strict: true }) < 0.7);
    // Only a brand and a town: the "Whitney Peak Hotel, Tapestry Collection by Hilton" is not the Hilton Reno.
    assert.deepEqual(inTypedPlace('Hilton Reno, Nevada', { booking: [{ id: '2', name: 'Whitney Peak Hotel Reno, Tapestry Collection by Hilton', city: 'Reno', state: 'NV', country: 'US' }] }), []);
});

test('the branch in the next town', () => {
    const typed = 'Residence Inn Monroe LA'; const la = { state: 'US-LA', country: 'US' };
    const t = (channel, name, city, more = {}) => ({ channel, matchedHotelName: name, matchConfidence: 1, place: { city, ...la, ...more } });
    const r = oneHotel(typed, { km, words: tokens, brand: true, hub: { name: 'Residence Inn by Marriott Monroe', score: 1, place: readAddress('4960 Millhaven Rd, Monroe, LA 71203') },
        targets: [t('booking', 'Residence Inn by Marriott Monroe', 'Monroe'), t('expedia', 'Residence Inn by Marriott Monroe', 'Monroe'), t('holidaycheck', 'Residence Inn by Marriott West Monroe', 'West Monroe')] });
    assert.deepEqual(r.drop.map((x) => x.channel), ['holidaycheck']);
});

test('two branches of a chain in one town, a branch in the next town without Google, a region called Centre', () => {
    const nd = { city: 'Fargo', state: 'US-ND', country: 'US' }; const t = (channel, matchedHotelName, place) => ({ channel, matchedHotelName, matchConfidence: 0.9, place });
    const r = oneHotel('Holiday Inn Express Fargo', { km, words: tokens, brand: true, hub: { name: 'Holiday Inn Express', score: 0.9, place: readAddress('4711 19th Ave S, Fargo, ND 58103') },
        targets: [t('booking', 'Holiday Inn Express Fargo - West Acres by IHG', nd), t('ostrovok', 'Holiday Inn Express Fargo SW - I-94 Medical Center by IHG', { city: 'Fargo', country: 'US', address: '4711 19th Avenue South, Fargo' })] });
    assert.equal(r.keep.length, 0); assert.equal(r.ask.length, 2);
    const oh = oneHotel('SpringHill Suites Dayton OH', { km, words: tokens, brand: true, targets: [t('expedia', 'SpringHill Suites by Marriott Dayton Beavercreek', { city: 'Dayton', state: 'US-OH', country: 'US', lat: 39.7, lng: -84.1 }), t('agoda', 'SpringHill Suites by Marriott Troy Dayton', { city: 'Troy OH' })] });
    assert.deepEqual(oh.drop.map((x) => x.channel), ['agoda']);
    assert.ok(matchScore('ibis budget Bristol Centre', 'ibis budget Hotel Blois Centre', 'Blois Loir-et-Cher Centre Frankreich') < 0.7);
});

test('chains: branches without Google, "LA" that is Indiana, B&B Hotels, an airport hotel in the city', () => {
    const nc = { city: 'Asheville', state: 'US-NC', country: 'US' }; const t = (channel, matchedHotelName, place) => ({ channel, matchedHotelName, matchConfidence: 0.9, place });
    const run = (typed, targets, more = {}) => oneHotel(typed, { km, words: tokens, brand: true, targets, ...more });
    assert.equal(run('Days Inn Asheville NC', [t('expedia', 'Days Inn by Wyndham Asheville/Mall', { ...nc, lat: 35.5, lng: -82.5 }), t('agoda', 'Days Inn by Wyndham Asheville North', { city: 'Asheville NC' })]).ask.length, 2);
    const tx = { city: 'Amarillo', state: 'US-TX', country: 'US' };
    assert.deepEqual(run('Super 8 Amarillo TX', [t('expedia', 'Super 8 by Wyndham Amarillo', { ...tx, lat: 35.2, lng: -101.8 }), t('agoda', 'Super 8 By Wyndham Amarillo West', tx)]).keep.map((x) => x.channel), ['expedia']);
    const at = (state) => againstTyped(typedPlace('Courtyard by Marriott Lafayette LA'), { country: 'US', state });
    assert.deepEqual(['US-IN', 'US-LA', 'US-CA'].map(at), [true, false, false]);
    assert.ok(rankHits(['B&B Hotel Adelaide'], [{ id: 1, name: 'B&B Adelaide', city: 'Trieste', country: 'IT' }])[0].score < 0.7);
    const air = (name) => settle('Radisson Blu Cardiff Airport', { hub: null, report: [], targets: [t('booking', name, { city: 'Cardiff', country: 'GB' })] }).targets.length;
    assert.deepEqual([air('Radisson Blu Hotel, Cardiff'), air('Radisson Blu Hotel Cardiff Airport')], [0, 1]);
});

test('"Central" and an apartment are not the "Hotel Central"', () => {
    for (const name of ['Central', 'Central Ghent | Modern 6BR Apt. w/ WIFI']) assert.ok(rankHits(['Hotel Central Ghent'], [{ id: 1, name, city: 'Ghent', country: 'BE' }])[0].score < 0.7, name);
    assert.ok(rankHits(['Hotel Central Ghent'], [{ id: 1, name: 'Hotel Central', city: 'Ghent', country: 'BE' }])[0].score >= 0.7);
});

test('"Gulf Hotel Convention and SPA" is the Gulf Hotel', () => {
    const score = (name, city) => rankHits(['Gulf Hotel Bahrain'], [{ id: 1, name, city, country: 'BH' }])[0].score;
    assert.ok(score('Gulf Hotel Bahrain Convention and SPA', 'Manama') >= 0.7);
    assert.ok(score('Jumeirah Gulf of Bahrain', 'Zallaq') < 0.7);
});
