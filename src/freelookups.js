// Finding a hotel is free for the customer and paid by us, so it has a daily limit per customer (all runs of a day together).
// Counted in a named store in the customer's account: one record per day and run, so parallel runs do not overwrite each other.
// A hotel whose reviews were then read (and paid) does not count.
import { createHash } from 'node:crypto';

export const LOOKUP_STORE = 'hotels-reviews-free-lookups';
export const LOOKUPS_PER_DAY = 50;
const id = (s) => createHash('sha256').update(String(s)).digest('hex').slice(0, 12);

export async function openLookups({ openStore, runId, log, max = LOOKUPS_PER_DAY, now = Date.now }) {
    const day = new Date(now()).toISOString().slice(0, 10); const mine = `${day}.${runId || 'local'}`;
    let store = null; let others = 0; const used = new Map(); const waiting = new Set(); let writing = Promise.resolve();
    const count = async () => {
        const keys = []; await store.forEachKey(async (k) => { keys.push(k); });
        others = 0;
        for (const k of keys) {
            if (k === mine) continue;
            if (k.startsWith(`${day}.`)) others += Object.keys((await store.getValue(k))?.hotels || {}).length;
            else if (k < day) await store.setValue(k, null);
        }
    };
    try {
        store = await openStore(LOOKUP_STORE); await count();
        for (const k of Object.keys((await store.getValue(mine))?.hotels || {})) used.set(k, 1); // this run was started again
    } catch (e) { log?.warning?.(`Free lookups are counted for this run only (${e.message}).`); store = null; }
    const save = () => { if (!store) return writing; const hotels = Object.fromEntries(used); writing = writing.then(() => store.setValue(mine, { hotels })).catch(() => {}); return writing; };
    let taken = 0;
    return {
        max,
        get left() { return Math.max(0, max - others - used.size); },
        /** true = this hotel may be looked up; the same hotel counts once in a run */
        async take(line) {
            const k = id(line); if (used.has(k)) return true;
            if (store && ++taken % 10 === 0) await count().catch(() => {});
            if (others + used.size >= max) return false;
            used.set(k, 1); waiting.add(k); await save(); return true;
        },
        /** its reviews were read, so it was no free lookup */
        async paid(line) { if (used.delete(id(line))) await save(); },
    };
}
