// Regressions from the 20-hotel reliability test (22 Dec 2026). Names, cities and coordinates are the live answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchScore, rankHits, areaOf, panelGeo, headName, swappedCity, namedByStreet, englishName } from '../src/match.js';
import { pageLoop, isLast } from '../src/channels/_paging.js';

const strict = (q, n, c, place) => matchScore(q, n, c, { strict: true, place });
const top = (names, hits, ctx) => rankHits(names, hits, ctx)[0];

test('wrong hotels are refused', () => {
    // Agoda returned the Egyptian sister for the Turkish one.
    assert.ok(strict('Rixos Premium Belek', 'Rixos Premium Alamein', 'El Alamein') < 0.7);
    // HolidayCheck: Fullerton Bay is a different hotel, 300 m from The Fullerton.
    assert.ok(strict('The Fullerton Hotel Singapore', 'The Fullerton Bay Hotel Singapore', 'Singapur Central District Singapur') < 0.7);
    assert.ok(strict('ibis Paris Montmartre 18ème', 'ibis Paris Ornano Montmartre Nord 18ème', 'Paris') < 0.7);
    assert.ok(strict('Riad Yasmine Marrakech', 'Riad Yasmine yassir', 'Marrakech') < 0.7);
    assert.ok(strict('Lotte Hotel Seoul', 'Lotte Hotel World', 'Seoul (Seoul-si)') < 0.7);
    assert.ok(strict('Lub d Bangkok Siam', 'Lub d Bangkok Chinatown', 'Bangkok') < 0.7);
    assert.ok(strict('Hotel Granvia Kyoto', 'Hotel Vischio Kyoto by GRANVIA', 'Kioto/Kyoto Kansai Japan') < 0.7);
    assert.ok(strict('The Plaza New York', 'Hotel Riu Plaza New York Times Square', 'New York - Manhattan') < 0.7);
});

test('right hotels are no longer missed', () => {
    assert.equal(strict('citizenM Tower of London', 'citizenM Tower of London', 'London Borough of Tower Hamlets London England'), 1);
    assert.equal(strict('The Savoy London', 'Hotel The Savoy', 'City of Westminster London England'), 1);
    assert.equal(strict('Steigenberger Al Dau Beach Hotel Hurghada', 'Steigenberger ALDAU Beach Hotel', 'Hurghada'), 1);
    assert.ok(strict('Generator Rome', 'Hostel Generator Rome', 'Rome') >= 0.9);
});

test('German place names and Google address words', () => {
    assert.equal(strict('The Fullerton Hotel Singapore', 'Hotel The Fullerton', 'Singapur Central District Singapur'), 1);
    assert.ok(strict('The Plaza New York', 'Hotel Plaza', 'Hannover Niedersachsen Deutschland', ['768', '5th', 'ave', 'new', 'york', 'ny']) < 0.7);
});

test('advertising tail after a dash is ignored, unless two hits share the head', () => {
    assert.equal(headName('Rixos Premium Belek - The Land of Legends Access'), 'Rixos Premium Belek');
    assert.equal(headName('Motel One Berlin-Alexanderplatz'), 'Motel One Berlin-Alexanderplatz');
    assert.ok(top(['Rixos Premium Belek'], [{ id: '1', name: 'Rixos Premium Belek - The Land of Legends Access', city: 'Serik' }]).score >= 0.9);
    assert.ok(top(['Lub d Bangkok Siam'], [{ id: '1', name: 'Lub d Bangkok Siam – New Look, Across from MBK & Skytrain Access', city: 'Bangkok' }, { id: '2', name: 'Lub d Bangkok Chinatown', city: 'Bangkok' }]).score >= 0.9);
    assert.ok(top(['Hilton Garden Inn Dubai'], [{ id: '1', name: 'Hilton Garden Inn Dubai - Al Mina', city: 'Dubai' }, { id: '2', name: 'Hilton Garden Inn Dubai - Al Muraqabat', city: 'Dubai' }]).score < 0.7);
    assert.ok(top(['Atlantis The Palm Dubai'], [{ id: '1', name: 'Atlantis The Palm - Private Apartment', city: 'Dubai' }]).score < 0.7);
});

test('coordinates confirm or refuse a hit', () => {
    const geo = { lat: 40.76451, lng: -73.97443 };
    const plaza = { id: '1', name: 'The Plaza, A Fairmont Managed Hotel', city: 'Manhattan', lat: 40.7646, lng: -73.9744 };
    assert.ok(top(['The Plaza New York', 'The Plaza'], [plaza], { geo }).score >= 0.7);
    assert.ok(top(['Rixos Premium Belek'], [{ id: '1', name: 'Rixos Premium Belek', city: '', lat: 30.8, lng: 28.9 }], { geo: { lat: 36.84, lng: 31.09 } }).score < 0.7);
    // Two sister hotels in one building stay apart.
    assert.ok(top(['ibis Paris Bercy Village'], [{ id: '1', name: 'ibis budget Paris Bercy Village', city: 'Paris', lat: 48.83, lng: 2.38 }], { geo: { lat: 48.8301, lng: 2.3801 } }).score < 0.7);
});

test('panelGeo reads the hotel box, not the city map', () => {
    const html = '[[36.876,31.143],[36.75,30.80]] x [[36.84225792010728,31.095237220107272],[36.84495757989272,31.097936879892718]] y';
    const g = panelGeo(html); assert.ok(Math.abs(g.lat - 36.84361) < 1e-4 && Math.abs(g.lng - 31.09659) < 1e-4);
    assert.equal(panelGeo('none'), null);
});

test('a short page is not the end when the site says there is more; a real shortfall is reported', async () => {
    const run = async (sizes, total) => {
        const ctx = { listTotal: total }; let n = 0; const rows = [];
        for await (const r of pageLoop({ name: 'x', opts: { maxReviews: 1000 }, ctx, fetchPage: async (p) => {
            const items = Array.from({ length: sizes[p] || 0 }, () => ({ reviewId: String(n++) }));
            return { items, done: isLast(items, 20, p, total) };
        }, toRow: (r) => r })) rows.push(r);
        return { n: rows.length, ctx };
    };
    const a = await run([20, 19, 20, 5], 65); assert.equal(a.n, 64); assert.equal(a.ctx.partial, undefined);
    const b = await run([20, 20, 0], 462); assert.equal(b.n, 40); assert.equal(b.ctx.partialReason, 'x_gave_40_of_462');
});

test('operator names and local city spellings', () => {
    assert.ok(strict('Burj Al Arab Dubai', 'Jumeirah Burj Al Arab Dubai', 'Dubai') >= 0.9);
    assert.ok(matchScore('Burj Al Arab Dubai', 'Jumeirah Burj Al Arab', 'Dubai - United Arab Emirates') >= 0.9);
    assert.ok(strict('Hotel Danieli Venice', 'Danieli, Venezia, A Four Seasons Hotel', 'Venice') >= 0.9);
    assert.ok(strict('Hotel Danieli Venice', 'Hotel Danieli Bibione', 'Bibione Venetien Italien') < 0.7);
    assert.equal(strict('Novotel München Messe', 'Novotel Muenchen Messe', 'Munich'), 1);
    assert.equal(strict('Meininger Hotel Wien Downtown Franz', 'MEININGER Hotel Vienna Downtown Franz', 'Vienna'), 1);
    assert.equal(englishName('Meininger Hotel Wien Downtown Franz'), 'Meininger Hotel Vienna Downtown Franz');
    assert.ok(strict('The Plaza New York', 'Sheraton Plaza', 'New York') < 0.7);
    assert.ok(strict('Burj Al Arab Jumeirah Dubai', 'Jumeirah Marsa Al Arab Dubai', 'Dubai') < 0.7);
    assert.ok(strict('Atlantis The Palm Dubai', 'Atlantis The Royal', 'Dubai') < 0.7);
});

test('two sister hotels: the literal name wins over the one with a street in its tail', () => {
    const t = top(['Hotel Indigo Edinburgh'], [{ id: 'princes', name: 'Hotel Indigo Edinburgh - Princes Street by IHG', city: 'Edinburgh' }, { id: 'york', name: 'Hotel Indigo Edinburgh by IHG', city: 'Edinburgh' }]);
    assert.equal(t.id, 'york'); assert.ok(t.score >= 0.9);
});

test('a typed sub-brand word missing in the hit is the sister hotel', () => {
    const b = top(['ibis budget Berlin Kurfürstendamm'], [{ id: 'x', name: 'ibis Berlin Kurfuerstendamm - newly renovated', city: 'Berlin' }]);
    assert.ok(b.score < 0.7);
    const g = top(['Hilton Garden Inn Frankfurt Airport'], [{ id: 'x', name: 'Hilton Frankfurt Airport', city: 'Frankfurt' }]);
    assert.ok(g.score < 0.7);
    assert.ok(top(['Holiday Inn Express Singapore Clarke Quay'], [{ id: 'ok', name: 'Holiday Inn Express Singapore Clarke Quay by IHG', city: 'Singapore' }]).score >= 0.9);
});

test('Google page: list of cards and TripAdvisor price offer', async () => {
    const { parseGoogleSearch } = await import('../src/match.js');
    const card = (n, e) => `<a jscontroller="Nt9mXe" aria-label="${n}" data-suffix="" href="/travel/hotels/entity/${e}?q=x">`;
    const p = parseGoogleSearch(card('Hotel Indigo Edinburgh by IHG', 'ChgIl5yrtauM7ufhARoL') + card('Hotel Indigo Edinburgh - Princes Street by IHG', 'ChcIipjMx8OMnM1tGgsv'));
    assert.deepEqual(p.pairs, []); assert.equal(p.list.length, 2);
    assert.equal(top(['Hotel Indigo Edinburgh'], p.list).name, 'Hotel Indigo Edinburgh by IHG');
    const q = parseGoogleSearch('<a aria-label="Open Radisson Blu Hotel in a new tab." href="/travel/hotels/entity/Chg1?q=x"><a href="x?pcurl=https://www.tripadvisor.com/HotelHighlight?detail%3D4562615%26m%3D1">');
    assert.equal(q.tripadvisor.id, '4562615');
});

test('same brand name in another city, city only in the address', () => {
    assert.ok(strict('Radisson Blu Royal Hotel Copenhagen', 'Radisson Blu Royal Hotel', 'Bergen Hordaland Norwegen') < 0.7);
    assert.ok(strict('Radisson Blu Royal Hotel Copenhagen', 'Radisson Blu Royal Hotel', 'Kopenhagen Dänemark') >= 0.9);
    assert.ok(strict('Radisson Blu Royal Hotel Copenhagen', 'Radisson Blu Royal Hotel', '') < 0.7);
});

test('British and American spelling are the same word', () => {
    assert.ok(strict('Hampton by Hilton Liverpool City Center', 'Hampton by Hilton Liverpool City Centre', 'Liverpool') >= 0.9);
    assert.ok(strict('Hampton by Hilton Liverpool City Center', 'Hampton by Hilton Liverpool John Lennon Airport', 'Liverpool') < 0.7);
    assert.ok(strict('Sofitel Sydney Darling Harbor', 'Sofitel Sydney Darling Harbour', 'Sydney') >= 0.9);
});

test('a match on the city-less Google name needs the right city', () => {
    const area = areaOf('Sheikh Zayed Rd - Trade Centre - DIFC - Dubai - United Arab Emirates');
    const f = (typed, hit, ctx = {}) => rankHits([typed, 'Gevora Hotel'], [hit], { area, ...ctx })[0].score;
    assert.ok(f('Gevora Hotel Dubai', { name: 'Hotel Gevora', city: 'Thanesar' }) < 0.7);
    assert.ok(f('Gevora Hotel', { name: 'Hotel Gevora', city: 'Thanesar' }) < 0.7);
    assert.ok(f('Gevora Hotel Dubai', { name: 'Hotel Gevora', city: '' }) < 0.7);
    assert.ok(f('Gevora Hotel Dubai', { name: 'Hotel Gevora', city: 'Thanesar' }, { area: [] }) < 0.7);
    assert.equal(f('Gevora Hotel Dubai', { name: 'Gevora Hotel', city: 'Dubai' }), 1);
    assert.equal(f('Gevora Hotel', { name: 'Gevora Hotel', city: 'Dubai' }), 1);
});

test('city check: suburbs, other languages, city states', () => {
    const f = (names, name, city, address, more = []) => rankHits(names, [{ name, city }], { area: [...areaOf(address), ...more] })[0].score;
    assert.ok(f(['Hilton Garden Inn Frankfurt Airport'], 'Hilton Garden Inn Frankfurt Airport', 'Kelsterbach', 'The Squaire, Am Flughafen, 60549 Frankfurt am Main, Germany') >= 0.9);
    assert.ok(f(['La Mamounia'], 'La Mamounia', 'Marrakesch Marokko', 'Avenue Bab Jdid, Marrakesh 40040, Morocco') >= 0.9);
    assert.ok(f(['The Fullerton Hotel'], 'The Fullerton Hotel', 'Singapore', '1 Fullerton Square, Singapore 049178') >= 0.9);
    assert.ok(f(['The Fullerton Hotel'], 'The Fullerton Hotel', 'Sydney', '1 Fullerton Square, Singapore 049178') < 0.7);
    assert.ok(f(['Hotel Metropole Geneva', 'Hotel Metropole'], 'Hotel Metropole', 'Interlaken', 'Quai du General-Guisan 34, 1204 Geneve, Switzerland') < 0.7);
    // Booking.com says "Belek" at Google's coordinates; the address only says Serik.
    assert.ok(f(['Rixos Premium', 'Rixos Premium Belek'], 'Rixos Premium Belek', 'Belek', 'Ileribasi Mevkii, 07525 Serik/Antalya, Turkey', ['belek']) >= 0.9);
});

test('the airport hotel is not the city hotel of the same brand', () => {
    assert.ok(strict('Hilton Garden Inn Krakow Airport', 'Hilton Garden Inn Kraków', 'Krakau Kleinpolen Polen') < 0.7);
    assert.ok(strict('Hilton Garden Inn Krakow Airport', 'Hilton Garden Inn Krakow Airport', 'Balice') >= 0.9);
});

test('long exact name in a suburb, and "High St." = "High Street"', () => {
    const k = rankHits(['Hilton Garden Inn Krakow Airport'], [{ name: 'Hilton Garden Inn Krakow Airport', city: 'Morawica Kleinpolen Polen' }], { area: areaOf('Medweckiego 3, 32-083 Balice, Poland') })[0];
    assert.ok(k.score >= 0.9);
    assert.ok(strict('Holiday Inn London Kensington High Street', 'Holiday Inn London Kensington High St. by IHG', 'London') >= 0.9);
});

test('a hostel is not the hotel of the same name', () => {
    assert.ok(strict('Central Hotel Dublin', 'Hostel The Dublin Central', 'Dublin Leinster Irland') < 0.7);
    assert.ok(strict('Queens Hotel London', 'The Queens Hostel', 'London') < 0.7);
    assert.ok(strict('Generator Rome', 'Hostel Generator Rome', 'Rom Latium Italien') >= 0.9);
});

test('city: a hotel abroad that carries the typed city in its name is another hotel', () => {
    const area = areaOf('1-chome-1-1 Marunouchi, Chiyoda City, Tokyo 100-0005, Japan');
    const s = (q, name, city) => rankHits([q, q], [{ id: '1', name, city }], { area, place: area })[0].score;
    assert.ok(s('Palace Hotel Tokyo', 'Hotel Tokyo Palace', 'Jaisalmer') < 0.7);
    assert.ok(s('Palace Hotel Tokyo', 'Hotel Tokyo Palace', 'Indien Rajasthan Jaisalmer') < 0.7);
    assert.ok(s('Imperial Hotel Tokyo', 'Hotel Imperial Tokyo', 'Jaipur') < 0.7);
    assert.equal(s('Palace Hotel Tokyo', 'Palace Hotel Tokyo', 'Tokyo'), 1);
    assert.ok(s('Hilton Tokyo Bay', 'Hilton Tokyo Bay', 'Urayasu') >= 0.9);
});

test('city: "Palace Hotel London" is not the "Hotel London Palace" somewhere else, also when Google finds nothing', () => {
    const s = (q, name, city) => rankHits([q], [{ id: '1', name, city }], { area: [] })[0].score;
    assert.ok(s('Palace Hotel London', 'Hotel London Palace', 'Montevideo') < 0.7);
    assert.ok(s('Palace Hotel London', 'London Palace Hotel', 'Tbilisi') < 0.7);
    assert.ok(s('Palace Hotel London', 'Palace Hotel', 'London') >= 0.9);
    assert.ok(s('Hilton Garden Inn Frankfurt Airport', 'Hilton Garden Inn Frankfurt Airport', 'Kelsterbach') >= 0.9);
    assert.ok(s('Rixos Premium Belek', 'Rixos Premium Belek', 'Serik') >= 0.9);
});
test('city: with two cities typed, the last one is the place', () => {
    const s = (q, name, city) => rankHits([q], [{ id: '1', name, city }], { area: [] })[0].score;
    assert.ok(s('Hotel Milano Rome', 'Hotel Roma', 'Milan') < 0.7);
    assert.ok(s('Hotel London Rome', 'Hotel Rome', 'London') < 0.7);
    assert.ok(s('Hotel Paris Prague', 'Hotel Paris Prague', 'Prague') >= 0.9);
    assert.equal(swappedCity('Hotel Milano Rome', 'Via Roma 1, 20100 Milano MI, Italy'), true);
    assert.equal(swappedCity('Hotel Paris Prague', 'U Obecniho domu 1, 110 00 Praha 1, Czechia'), false);
    assert.equal(swappedCity('Marriott Mena House Cairo', '6 Pyramids Road, Giza, Egypt'), false);
    assert.equal(swappedCity('Hotel Berlin Berlin', 'Lutzowplatz 17, 10785 Berlin, Germany'), false);
});
test('"City Hotel Vienna" is not the "NH Wien City"', () => {
    assert.ok(matchScore('City Hotel Vienna', 'Hotel NH Wien City') < 0.7);
    assert.ok(matchScore('Hotel Indigo Edinburgh', 'Hotel Indigo Edinburgh by IHG') >= 0.9);
});
test('city: "Le Touquet-Paris-Plage" is not Paris', () => {
    const s = (q, name, city) => rankHits([q], [{ id: '1', name, city }], { area: [] })[0].score;
    assert.ok(s('Hotel Bristol Paris', 'Hôtel Bristol', 'Le Touquet-Paris-Plage') < 0.7);
    assert.ok(s('Hotel Bristol Paris', 'Hotel Bristol', 'Paris') >= 0.9);
    assert.ok(s('Hotel Bristol Berlin', 'Hotel Bristol', 'Berlin-Mitte') >= 0.9);
});
test('the street of a hotel does not make it the hotel of that area', () => {
    const area = areaOf('110 Cromwell Rd, Gloucester Rd, South Kensington, London SW7 4ES, United Kingdom');
    const street = areaOf('Gloucester Rd, South Kensington, London SW7 4ES, United Kingdom').join(' ');
    assert.ok(matchScore('ibis Styles London Kensington', 'ibis Styles London Gloucester Road', street) < 0.7);
    assert.ok(area.includes('kensington'));
});
test('typed by its street, listed by its area', () => {
    const mina = 'Al Mina Rd - Jumeirah - Dubai - United Arab Emirates';
    assert.equal(namedByStreet('Hilton Garden Inn Dubai Al Mina', 'Hilton Garden Inn Dubai Jumeirah', mina), true);
    assert.equal(namedByStreet('Hilton Garden Inn Dubai Al Mina', 'Hilton Garden Inn Dubai Jumeirah', 'Al Mina Rd - Dubai - United Arab Emirates'), true);
    assert.equal(namedByStreet('Hilton Garden Inn Dubai Deira', 'Hilton Garden Inn Dubai Jumeirah', mina), false);
    assert.equal(namedByStreet('ibis Styles London Kensington', 'ibis Styles London Gloucester Road', '110 Gloucester Rd, South Kensington, London SW7 4ES, United Kingdom'), false);
});
