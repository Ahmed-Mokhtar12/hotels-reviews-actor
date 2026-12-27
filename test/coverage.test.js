// Finding more hotels by name (0.16) without taking another one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkedElsewhere, swappedCity, plainNames, headName, couldBe, provenByAddress, listedAs, rankHits, tokens, matchScore } from '../src/match.js';

const on = (...sites) => (name, city) => Object.fromEntries(sites.map((s) => [s, [{ id: '1', name, city }]]));
const three = on('agoda', 'expedia', 'ostrovok');

test('a hotel listed with its owner in front is found when three sites agree', () => {
    assert.equal(listedAs('Victoria Hotel Oslo', three('Scandic Victoria', 'Oslo')).name, 'Scandic Victoria');
    assert.equal(listedAs('Hotel Europa Innsbruck', { agoda: [{ name: 'Grand Hotel Europa - Since 1869', city: 'Innsbruck' }], ostrovok: [{ name: 'Grand Hotel Europa', city: 'Innsbruck' }], holidaycheck: [{ name: 'Grand Hotel Europa', city: 'Innsbruck Tirol Österreich' }] }).name, 'Grand Hotel Europa');
});
test('no guess when it could be another hotel', () => {
    assert.equal(listedAs('Victoria Hotel Oslo', on('agoda', 'expedia')('Scandic Victoria', 'Oslo')), null); // two sites only
    assert.equal(listedAs('Victoria Hotel Oslo', { ...three('Scandic Victoria', 'Oslo'), booking: [{ name: 'Victoria Park Hotel', city: 'Oslo' }] }), null); // two candidates
    assert.equal(listedAs('Hotel Splendid Paris', three('Hotel Splendid Etoile', 'Paris')), null); // a word behind the name
    assert.equal(listedAs('Palace Hotel Bucharest', three('Crystal Palace Hotel', 'Bucharest')), null); // common word
    assert.equal(listedAs('Grand Hotel Amsterdam', three('Grand Hotel Amrath Amsterdam', 'Amsterdam')), null);
    assert.equal(listedAs('Hilton Prague', three('Hilton Prague Atrium', 'Prague')), null); // a brand alone
    assert.equal(listedAs('Hotel Venezia Trieste', three('Grand Hotel Venezia', 'Trento')), null); // other city
    assert.equal(listedAs('Hotel Bristol Geneva', three('Villa Bristol', 'Geneva')), null);
});
test('star marks are not part of the name', () => {
    assert.deepEqual(tokens('Hotel Milano & SPA***S'), ['milan']);
    assert.deepEqual(tokens('Majestic Hotel & Spa Barcelona GL'), ['majestic', 'barcelona']);
    assert.deepEqual(tokens('Hotel Sacher ****'), ['sacher']);
    assert.deepEqual(tokens('Hotel Praha'), tokens('Hotel Prague'));
    assert.equal(matchScore('Hotel Milano Verona', 'Hotel Milano & SPA***S', 'Verona', { strict: true }), 1);
});
test('an airport hotel in a suburb is the typed one only with the same words', () => {
    const ctx = { area: ['collinstown', 'cloghran', 'dublin'].slice(0, 2), place: [] };
    assert.ok(rankHits(['Carlton Hotel Dublin Airport'], [{ id: 1, name: 'Carlton Hotel Dublin Airport', city: 'Santry Leinster Irland' }], ctx)[0].score >= 0.7);
    assert.ok(rankHits(['Palace Hotel Tokyo'], [{ id: 1, name: 'Hotel Tokyo Palace', city: 'Jaisalmer' }], ctx)[0].score < 0.7);
});
test('"Hotel & Apartments" and "a Portfolio Hotel" are the same hotel', () => {
    const top = (q, name, city) => rankHits([q], [{ id: 1, name, city }], { area: [] })[0].score;
    assert.ok(top("Rufi's Hotel Innsbruck", "Rufi's Hotel & Apartments", 'Innsbruck') >= 0.7);
    assert.ok(top('Stages Hotel Prague', 'STAGES HOTEL Prague, a Tribute Portfolio Hotel', 'Prague') >= 0.7);
    assert.ok(top('Pickalbatros Aqua Fun Club Marrakech', 'Pickalbatros Aqua Fun Club All Inclusive', 'Marrakech') >= 0.7);
    assert.ok(top('Imperial Hotel Vienna', 'Imperial Apartments Vienna', 'Vienna') < 0.7);
    assert.ok(top('Imperial Hotel Vienna', 'Imperial Suites', 'Vienna') < 0.7);
});
test('a hotel on Google\'s list is taken only when its address proves it', () => {
    assert.ok(couldBe('Riu Tikida Garden Marrakech', 'Hotel Riu Tikida Garden'));
    assert.ok(!couldBe('Riu Tikida Garden Marrakech', 'Palais Tikida'));
    assert.ok(!couldBe('Palace Hotel Bucharest', 'Palace Hotel'));
    assert.ok(!couldBe('Hotel Vienna Prague', 'Hotel Vienna'));
    assert.ok(provenByAddress('Riu Tikida Garden Marrakech', 'Hotel Riu Tikida Garden', 'Circuit de la Palmeraie, Marrakesh 40000, Morocco'));
    assert.ok(!provenByAddress('Riu Tikida Garden Marrakech', 'Hotel Riu Tikida', 'Agadir 80000, Morocco'));
    assert.ok(!provenByAddress('Gevora Hotel Dubai', 'Hotel Gevora', 'Pipli Road, Thanesar, Haryana 136118, India'));
    assert.ok(!provenByAddress('ibis Styles London Kensington', 'ibis Styles London', '1 Other Rd, London SW5, UK'));
});
test('the owner behind "by" and a left-out last word', () => {
    assert.equal(headName('L7 WEST LAKE HANOI by LOTTE HOTELS'), 'L7 WEST LAKE HANOI');
    assert.equal(headName('Aloft by Marriott Istanbul Karakoy'), 'Aloft by Marriott Istanbul Karakoy');
    assert.ok(rankHits(['L7 West Lake Hanoi'], [{ id: 1, name: 'L7 WEST LAKE HANOI by LOTTE HOTELS', city: 'Hanoi' }], { area: [] })[0].score >= 0.7);
    assert.ok(listedAs('Washington R&B Hotel Kyoto Station', three('Washington R&B Hotel Kyoto Station Hachijoguchi', 'Kyoto')));
    assert.equal(listedAs('ibis Paris Montmartre', three('ibis Paris Montmartre Sacre', 'Paris')), null); // one own word only
    assert.equal(listedAs('Hilton Garden Inn Frankfurt', three('Hilton Garden Inn Frankfurt Airport', 'Frankfurt')), null);
});
test('the residences next to the hotel are another listing', () => {
    const names = ['The Gardens Hotel Kuala Lumpur', ...plainNames('The Gardens Hotel Kuala Lumpur', ['The Gardens Hotel & Residences'])];
    const ctx = { area: ['kuala', 'lumpur'], place: ['kuala', 'lumpur'] };
    assert.ok(rankHits(names, [{ id: 1, name: 'The Gardens Residences Kuala Lumpur', city: 'Kuala Lumpur' }], ctx)[0].score < 0.7);
    assert.ok(rankHits(names, [{ id: 1, name: 'The Gardens Residences - St Giles Gardens Residences Kuala Lumpur', city: 'Kuala Lumpur' }], ctx)[0].score < 0.7);
    assert.ok(rankHits(['L7 West Lake Hanoi'], [{ id: 1, name: 'L7 WEST LAKE HANOI by LOTTE HOTELS', city: 'Hanoi' }, { id: 2, name: 'L7 West Lake Hanoi By Lotte - L7 Residences', city: 'Hanoi' }], { area: [] })[0].id === 1);
});
test('two cities typed: the last one is the place', () => {
    const ctx = { area: [], place: [] };
    assert.ok(rankHits(['Hotel Venezia Trieste'], [{ id: 1, name: 'Hotel Trieste', city: 'Venice' }], ctx)[0].score < 0.7);
    assert.ok(rankHits(['Hotel Venezia Smallville'], [{ id: 1, name: 'Hotel Smallville', city: 'Venice' }], ctx)[0].score < 0.7);
    assert.ok(rankHits(['Hotel Rome Cavalieri'], [{ id: 1, name: 'Rome Cavalieri', city: 'Rome' }], ctx)[0].score >= 0.7);
    assert.ok(rankHits(['Hotel Milano Verona'], [{ id: 1, name: 'Hotel Milano & SPA***S', city: 'Verona' }], ctx)[0].score >= 0.7);
    assert.equal(swappedCity('Hotel Milano Rome', 'Via Manzoni 5, 20090 Assago MI, Italy'), true);
    assert.equal(swappedCity('Hotel Milano Rome', ''), false);
    assert.equal(swappedCity('Hotel Paris Prague', 'U Obecniho domu 1, 110 00 Stare Mesto, Czechia', 'Hotel Paris Prague'), false);
    assert.equal(swappedCity('Hotel Milano Rome', 'Via Manzoni 5, 20090 Assago MI, Italy', 'Hotel Roma in Milan'), true);
});
test('a bare common name beside a hotel with that name is not taken', () => {
    const ctx = { area: [], place: [] }; const loft = { id: 1, name: 'Astoria', city: 'Budapest' };
    const r = rankHits(['Hotel Astoria Budapest'], [loft, { id: 2, name: 'Danubius Hotel Astoria', city: 'Budapest' }], ctx);
    assert.ok(r.find((x) => x.id === 1).score < 0.7);
    assert.ok(rankHits(['Savoy Hotel Berlin'], [{ id: 1, name: 'Savoy Berlin', city: 'Berlin' }, { id: 2, name: 'Hotel-Pension Savoy', city: 'Berlin' }], ctx)[0].score >= 0.7);
    assert.ok(rankHits(['Windsor Hotel Cairo'], [{ id: 1, name: 'Windsor', city: 'Cairo' }], ctx)[0].score >= 0.7);
});
test('a link to the hotel next door is not used', () => {
    assert.equal(linkedElsewhere('Meininger Hotel Edinburgh Haymarket', { name: 'Haymarket Hotel' }), true);
    assert.equal(linkedElsewhere('Meininger Hotel Edinburgh Haymarket', { name: 'MEININGER Hotel Edinburgh Haymarket' }), false);
    assert.equal(linkedElsewhere('Hotel Savoy Florence', { name: 'Savoy', lat: 43.77, lng: 11.25 }, { lat: 43.78, lng: 11.25 }), true);
    assert.equal(linkedElsewhere('Hotel Savoy Florence', undefined), false);
});
test('a word all names of the hotel share must be in the hit', () => {
    const area = ['buenos', 'aires']; const ctx = { area, place: ['av', 'de', 'mayo', 'buenos', 'aires'] };
    const names = ['Tango de Mayo Hotel Buenos Aires', 'Tango de Mayo Hotel'];
    assert.ok(rankHits(names, [{ id: 1, name: 'NH Buenos Aires Tango', city: 'Buenos Aires' }], ctx)[0].score < 0.7);
    assert.ok(rankHits(names, [{ id: 1, name: 'Tango de Mayo Hotel', city: 'Buenos Aires' }], ctx)[0].score >= 0.9);
    // Typed with the area, but no site has it in the name.
    assert.ok(rankHits(['The Royal Orchid Hotel Chembur Mumbai', 'The Royal Orchid'], [{ id: 1, name: 'The Royal Orchid', city: 'Mumbai' }], { area: ['chembur', 'mumbai'], place: ['chembur', 'mumbai'] })[0].score >= 0.7);
});
test('the hotel next door without the typed brand is not taken for its coordinates', () => {
    const geo = { lat: 55.946, lng: -3.218 }; const near = { lat: 55.9465, lng: -3.2185 };
    const ctx = { geo, area: ['edinburgh'], place: ['edinburgh'] }; const names = ['Meininger Hotel Edinburgh Haymarket'];
    assert.ok(rankHits(names, [{ id: 1, name: 'Haymarket Hotel', city: 'Edinburgh', ...near }], ctx)[0].score < 0.7);
    assert.ok(rankHits(names, [{ id: 1, name: 'MEININGER Hotel Edinburgh', city: 'Edinburgh', ...near }], ctx)[0].score >= 0.9);
});
test('a shortened name learned later does not switch the shared-word rule off', () => {
    const names = ['Embassy Suites Chicago Downtown River North', 'Embassy Suites by Hilton Chicago Downtown River North', 'Embassy Suites Chicago'];
    assert.ok(rankHits(names, [{ id: 1, name: 'Embassy Suites Chicago - Downtown', city: 'Chicago' }], { area: ['chicago'], place: ['chicago'] })[0].score < 0.7);
});
