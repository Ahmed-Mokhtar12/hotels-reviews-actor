// Fill `language` when the channel gives none (Google, some others). Offline detector; only for texts >= 20 chars.
import { detect } from 'tinyld';
export function fillLanguage(row) {
    if (!row || row.rowType !== 'review' || row.language) return row;
    const t = [row.title, row.text].filter(Boolean).join('. ');
    if (t.length < 20) return row;
    const l = detect(t);
    if (l) { row.language = l; row.languageDetected = true; }
    return row;
}
