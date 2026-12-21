import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRuDate, parseRuMonthYear, parseDeDate, parseNumericDate } from '../src/dates.js';

test('numeric dates', () => {
    assert.equal(parseNumericDate('14.07.2017'), '2017-07-14');
    assert.equal(parseNumericDate('01.06.17'), '2017-06-01');
    assert.equal(parseNumericDate('2026-12-21T10:00:00Z'), '2026-12-21');
    assert.equal(parseNumericDate('31.02.2020'), null);
});
test('russian dates (votpusk, tophotels)', () => {
    assert.equal(parseRuDate('11 авг. 2026 г.'), '2026-08-11');
    assert.equal(parseRuDate('3 мая 2025'), '2025-05-03');
    assert.equal(parseRuDate('1 сент. 2024 г.'), '2024-09-01');
    assert.equal(parseRuDate('14.07.2017'), '2017-07-14');
    assert.equal(parseRuDate('вчера'), null);
});
test('russian month + year', () => {
    assert.equal(parseRuMonthYear('июнь', '2017'), '2017-06');
    assert.equal(parseRuMonthYear('Май 2023'), '2023-05');
    assert.equal(parseRuMonthYear('декабрь', 2026), '2026-12');
    assert.equal(parseRuMonthYear('xyz', 2026), null);
});
test('german dates', () => {
    assert.equal(parseDeDate('21. Dezember 2026'), '2026-12-21');
    assert.equal(parseDeDate('3. Mär. 2025'), '2025-03-03');
    assert.equal(parseDeDate('21.12.2026'), '2026-12-21');
});
