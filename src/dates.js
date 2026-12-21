// Shared parsers for text dates on Russian and German sites (v1.2). All return 'YYYY-MM-DD' / 'YYYY-MM' strings or null.
const RU_MONTHS = [
    ['янв'], ['фев'], ['мар'], ['апр'], ['мая', 'май'], ['июн'], ['июл'], ['авг'], ['сен'], ['окт'], ['ноя'], ['дек'],
];
const DE_MONTHS = [
    ['jan'], ['feb'], ['mär', 'mar', 'maer'], ['apr'], ['mai'], ['jun'], ['jul'], ['aug'], ['sep'], ['okt'], ['nov'], ['dez'],
];
const pad = (n) => String(n).padStart(2, '0');

function monthIndex(word, table) {
    const w = String(word || '').toLowerCase().replace(/[.,]/g, '').trim();
    if (!w) return -1;
    return table.findIndex((alts) => alts.some((a) => w.startsWith(a)));
}

function valid(y, m, d) {
    if (!(y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : null;
}

function year4(y) {
    const n = Number(y);
    if (String(y).length === 2) return n + (n > 69 ? 1900 : 2000);
    return n;
}

// '14.07.2017', '01.06.17', '2017-07-14'
export function parseNumericDate(s) {
    const t = String(s || '').trim();
    let m = t.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (m) return valid(+m[1], +m[2], +m[3]);
    m = t.match(/\b(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})\b/);
    if (m) return valid(year4(m[3]), +m[2], +m[1]);
    return null;
}

// '11 авг. 2026 г.', '3 мая 2025', '14.07.2017'
export function parseRuDate(s) {
    const n = parseNumericDate(s);
    if (n) return n;
    const m = String(s || '').match(/(\d{1,2})\s+([А-Яа-яЁё]+)\.?\s+(\d{4})/);
    if (!m) return null;
    const mi = monthIndex(m[2], RU_MONTHS);
    return mi < 0 ? null : valid(+m[3], mi + 1, +m[1]);
}

// 'июнь 2017' / ('июнь', 2017) -> '2017-06'
export function parseRuMonthYear(monthWord, year) {
    let w = monthWord; let y = year;
    if (y === undefined) {
        const m = String(monthWord || '').match(/([А-Яа-яЁё]+)\s+(\d{4})/);
        if (!m) return null;
        [, w, y] = m;
    }
    const mi = monthIndex(w, RU_MONTHS);
    const yy = Number(y);
    return mi < 0 || !(yy >= 1990 && yy <= 2100) ? null : `${yy}-${pad(mi + 1)}`;
}

// '21. Dezember 2026', '3. Mär. 2025', '21.12.2026'
export function parseDeDate(s) {
    const n = parseNumericDate(s);
    if (n) return n;
    const m = String(s || '').match(/(\d{1,2})\.?\s+([A-Za-zÄÖÜäöü]+)\.?\s+(\d{4})/);
    if (!m) return null;
    const mi = monthIndex(m[2], DE_MONTHS);
    return mi < 0 ? null : valid(+m[3], mi + 1, +m[1]);
}
