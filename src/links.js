// Proven hotel links: pasted page + city -> the same hotel on every site. Kept in a named store in the customer's account, so the next
// run reads at once and always the same hotel. Only proven links are saved. Looked up again after 30 days, when a site is selected
// that was not searched, and when a site says the page is gone or shows another name.
import { createHash } from 'node:crypto';
import { matchScore } from './match.js';

export const LINK_STORE = 'hotels-reviews-links';
export const FRESH_MS = 30 * 24 * 3600 * 1000;
const VERSION = 1;
export function linkKey(url, city) {
    let u = url; try { const x = new URL(url); for (const k of [...x.searchParams.keys()]) if (/^(utm_|gclid|fbclid|msclkid|gad_|_ga)/i.test(k)) x.searchParams.delete(k); u = `${x.hostname.toLowerCase().replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '')}${x.search}`; } catch { /* as it is */ }
    return createHash('sha256').update(`${u}|${String(city || '').trim().toLowerCase().replace(/\s+/g, ' ')}`).digest('hex').slice(0, 40);
}
/** The hotel was not renamed and did not move. */
export const sameDetails = (a, b) => !!a && !!b && a.entity === b.entity && matchScore(a.name, b.name) >= 0.7 && (!a.address || !b.address || a.address === b.address);

export async function openLinks({ openStore, log, forget = false, now = Date.now }) {
    let store = null; try { store = await openStore(LINK_STORE); } catch (e) { log?.warning?.(`Saved hotel links are not available (${e.message}).`); }
    const cache = new Map(); let writing = Promise.resolve();
    const put = (key, rec) => { cache.set(key, rec); if (!store) return writing; const copy = JSON.parse(JSON.stringify(rec)); writing = writing.then(() => store.setValue(key, copy)).catch((e) => log?.warning?.(`Hotel link not saved: ${e.message}`)); return writing; };
    return {
        async get(url, city) {
            const key = linkKey(url, city); if (cache.has(key)) return cache.get(key);
            let rec = null;
            if (store && !forget) { try { rec = await store.getValue(key); } catch { /* looked up again */ } }
            if (rec?.v !== VERSION || !rec.hotel?.entity || !Array.isArray(rec.targets)) rec = null;
            cache.set(key, rec); return rec;
        },
        isFresh: (rec) => !rec.recheck && now() - Date.parse(rec.checkedAt) < FRESH_MS,
        save(url, city, { hotel, query, proof, targets, searched, before = null }) {
            const at = new Date(now()).toISOString();
            return put(linkKey(url, city), { v: VERSION, url, city: city || null, hotel, query, proof, targets, searched, names: before?.names || {}, savedAt: before?.savedAt || at, checkedAt: at });
        },
        /** After reading a site: a name that changed since the last run, or a page that is gone, makes the next run look again. */
        async seen(url, city, channel, { name = null, gone = false }) {
            const rec = await this.get(url, city); if (!rec) return false;
            const old = rec.names?.[channel]; const changed = gone || (!!old && !!name && matchScore(old, name) < 0.7);
            if (!changed && (old || !name)) return false;
            await put(linkKey(url, city), { ...rec, names: { ...rec.names, ...(name ? { [channel]: name } : {}) }, ...(changed ? { recheck: true } : {}) });
            return changed;
        },
    };
}
