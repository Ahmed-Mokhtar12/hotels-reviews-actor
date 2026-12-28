// v0.5 review filters. Applied after reading, before charging: a filtered-out review is never pushed or charged.
// rating filters use rating10 (every channel mapped to /10). Language: rows with no language tag are kept (not all
// channels tag a language; see README). Keywords: any of them, case-insensitive, in title/text/positives/negatives.
const arr = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : String(v).split(',')).map((x) => String(x).trim()).filter(Boolean);
const lang2 = (l) => String(l || '').toLowerCase().replace('_', '-').split('-')[0];

// Every channel names traveler types differently ("Families", "家庭亲子" -> family, "Group of friends" -> group): one vocabulary.
export function travelerKind(t) {
    const s = String(t || '').toLowerCase();
    if (!s) return null;
    if (/famil|child|kid|家庭|亲子|家族|子連れ|가족/.test(s)) return 'family';
    if (/couple|partner|情侣|커플/.test(s)) return 'couple';
    if (/solo|alone|single|独自|혼자/.test(s)) return 'solo';
    if (/business|work|商务|출장/.test(s)) return 'business';
    if (/friend|group|朋友|친구/.test(s)) return 'group';
    return 'other';
}
const TRAVELER_KINDS = new Set(['family', 'couple', 'solo', 'business', 'group', 'other']);

export function makeFilter(input = {}) {
    const minR = input.minRating != null && input.minRating !== '' ? Number(input.minRating) : null;
    const maxR = input.maxRating != null && input.maxRating !== '' ? Number(input.maxRating) : null;
    const languages = [...new Set([...arr(input.languages), ...arr(input.language)].map(lang2))];
    const keywords = arr(input.keywords).map((k) => k.toLowerCase());
    const excludeKeywords = arr(input.excludeKeywords).map((k) => k.toLowerCase());
    const travelerTypes = [...new Set(arr(input.travelerTypes).map((x) => travelerKind(x)).filter((x) => TRAVELER_KINDS.has(x)))];
    const onlyWithText = input.onlyWithText === true;
    const onlyWithHotelReply = input.onlyWithHotelReply === true;
    const untilTs = input.untilDate ? Date.parse(input.untilDate) + (/^\d{4}-\d{2}-\d{2}$/.test(String(input.untilDate)) ? 86400e3 - 1 : 0) : null;
    const until = Number.isNaN(untilTs) ? null : untilTs;
    const active = minR != null || maxR != null || languages.length > 0 || keywords.length > 0 || excludeKeywords.length > 0 || travelerTypes.length > 0
        || onlyWithText || onlyWithHotelReply || until != null;
    const scanFactor = Math.min(Math.max(Number(input.filterScanFactor) || 20, 1), 100);
    function pass(row) {
        if (minR != null && !(row.rating10 != null && row.rating10 >= minR)) return false;
        if (maxR != null && !(row.rating10 != null && row.rating10 <= maxR)) return false;
        if (languages.length && row.language && !languages.includes(lang2(row.language))) return false;
        const hay = keywords.length || excludeKeywords.length ? [row.title, row.text, row.positives, row.negatives, row.textTranslated].filter(Boolean).join('\n').toLowerCase() : '';
        if (keywords.length && !keywords.some((k) => hay.includes(k))) return false;
        if (excludeKeywords.length && excludeKeywords.some((k) => hay.includes(k))) return false;
        if (travelerTypes.length && !travelerTypes.includes(travelerKind(row.travelerType))) return false;
        if (onlyWithText && !(row.text || row.textTranslated || row.positives || row.negatives || row.title)) return false;
        if (onlyWithHotelReply && !row.hotelReply) return false;
        if (until != null && row.reviewDate && Date.parse(row.reviewDate) > until) return false;
        return true;
    }
    const describe = [minR != null && `rating10 >= ${minR}`, maxR != null && `rating10 <= ${maxR}`, languages.length && `language in ${languages.join('/')}`,
        keywords.length && `keywords any of ${keywords.join(', ')}`, excludeKeywords.length && `none of ${excludeKeywords.join(', ')}`,
        travelerTypes.length && `traveler type in ${travelerTypes.join('/')}`, onlyWithText && 'with text', onlyWithHotelReply && 'with hotel reply',
        until != null && `published until ${new Date(until).toISOString().slice(0, 10)}`].filter(Boolean).join('; ');
    return { active, pass, languages, keywords, minR, maxR, scanFactor, describe };
}
