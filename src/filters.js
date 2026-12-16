// v0.5 review filters. Applied after reading, before charging: a filtered-out review is never pushed or charged.
// rating filters use rating10 (every channel mapped to /10). Language: rows with no language tag are kept (not all
// channels tag a language; see README). Keywords: any of them, case-insensitive, in title/text/positives/negatives.
const arr = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : String(v).split(',')).map((x) => String(x).trim()).filter(Boolean);
const lang2 = (l) => String(l || '').toLowerCase().replace('_', '-').split('-')[0];

export function makeFilter(input = {}) {
    const minR = input.minRating != null && input.minRating !== '' ? Number(input.minRating) : null;
    const maxR = input.maxRating != null && input.maxRating !== '' ? Number(input.maxRating) : null;
    const languages = [...new Set([...arr(input.languages), ...arr(input.language)].map(lang2))];
    const keywords = arr(input.keywords).map((k) => k.toLowerCase());
    const active = minR != null || maxR != null || languages.length > 0 || keywords.length > 0;
    const scanFactor = Math.min(Math.max(Number(input.filterScanFactor) || 20, 1), 100);
    function pass(row) {
        if (minR != null && !(row.rating10 != null && row.rating10 >= minR)) return false;
        if (maxR != null && !(row.rating10 != null && row.rating10 <= maxR)) return false;
        if (languages.length && row.language && !languages.includes(lang2(row.language))) return false;
        if (keywords.length) {
            const hay = [row.title, row.text, row.positives, row.negatives, row.textTranslated].filter(Boolean).join('\n').toLowerCase();
            if (!keywords.some((k) => hay.includes(k))) return false;
        }
        return true;
    }
    const describe = [minR != null && `rating10 >= ${minR}`, maxR != null && `rating10 <= ${maxR}`, languages.length && `language in ${languages.join('/')}`,
        keywords.length && `keywords any of ${keywords.join(', ')}`].filter(Boolean).join('; ');
    return { active, pass, languages, keywords, minR, maxR, scanFactor, describe };
}
