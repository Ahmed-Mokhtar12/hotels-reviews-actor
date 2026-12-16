// onlyNew state: named KV store, key per channel+hotel. Keeps last N review ids + newest date per source.
import { Actor } from 'apify';
const BASE = 'hotels-reviews-state';
let STORE = BASE;
// stateKey: separate memory per task/schedule (e.g. one per client), so two tasks with the same hotel don't share "already seen".
export function setStateKey(k) { const c = String(k || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40); STORE = c ? `${BASE}-${c}` : BASE; return STORE; }
const KEEP = 400;
let store;
const keyOf = (channel, hotelId) => `${channel}-${hotelId}`.replace(/[^a-zA-Z0-9!\-_.'()]/g, '_').slice(0, 250);
export async function openState() { store = await Actor.openKeyValueStore(STORE); return store; }
export async function loadState(channel, hotelId) {
    const v = await store.getValue(keyOf(channel, hotelId));
    return { ids: new Set(v?.ids || []), newest: v?.newest || {} };
}
export async function saveState(channel, hotelId, prev, newRows) {
    const ids = [...newRows.map((r) => r.reviewId), ...prev.ids].slice(0, KEEP);
    const newest = { ...prev.newest };
    for (const r of newRows) if (r.reviewDate && (!newest[r.source] || r.reviewDate > newest[r.source])) newest[r.source] = r.reviewDate;
    await store.setValue(keyOf(channel, hotelId), { ids, newest, updatedAt: new Date().toISOString() });
}
export async function resetState() {
    const s = await Actor.openKeyValueStore(STORE);
    const keys = []; await s.forEachKey(async (k) => { keys.push(k); });
    for (const k of keys) await s.setValue(k, null); // delete records; keep the store (dropping breaks the cached handle)
    store = s;
}
