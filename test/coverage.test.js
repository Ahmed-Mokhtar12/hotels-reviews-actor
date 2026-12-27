// Finding more hotels by name (0.16) without taking another one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plainNames, headName, couldBe, provenByAddress, listedAs, rankHits, tokens, matchScore } from '../src/match.js';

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
