// onlyNew state: named KV store, one record per channel + hotel.
// Record: { ids, newest: {source: date}, base?, open?, run? }. Older builds read only ids + newest, so records may gain
// fields but never change these two: rolling back to the previous build must keep working.
//   base[source] = oldest review of the very first run when that run was cut by the limit. Reviews below it are not "new".
//   open[source] = a later run was cut short (limit, failed page): the next run reads down to this date again.
//   run = the state as it was before the run that wrote the record, so the same run can go on after a restart.
import { Actor } from 'apify';

const BASE = 'hotels-reviews-state';
let STORE = BASE;
// stateKey: separate memory per task/schedule (e.g. one per client), so two tasks with the same hotel don't share "already seen".
export function setStateKey(k) { const c = String(k || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40); STORE = c ? `${BASE}-${c}` : BASE; return STORE; }
export const GRACE_MS = 3 * 24 * 3600 * 1000; // sites publish some reviews a few days late
const KEEP = 5000;
const KEEP_OPEN = 20000;
let store;
const keyOf = (channel, hotelId) => `${channel}-${hotelId}`.replace(/[^a-zA-Z0-9!\-_.'()]/g, '_').slice(0, 250);
export async function openState() { store = await Actor.openKeyValueStore(STORE); return store; }

export async function loadState(channel, hotelId, runId) {
    return readState(await store.getValue(keyOf(channel, hotelId)), runId);
}

export function readState(v, runId) {
    const same = !!runId && v?.run?.id === runId;
    const b = same ? v.run : v;
    return { ids: new Set(v?.ids || []), newest: b?.newest || {}, base: b?.base || {}, open: b?.open || {} };
}

// Reviews of this source before this time (ms) are not new. null = first run for the source: everything counts.
export function cutoffFor(state, source) {
    if (state.open[source]) return Date.parse(state.open[source]);
    const newest = Date.parse(state.newest[source] || '');
    if (Number.isNaN(newest)) return null;
    return Math.max(newest - GRACE_MS, Date.parse(state.base[source] || '') || 0);
}

// rows: reviews delivered in this run for this hotel. complete(source) = everything newer than the cutoff was read.
export function nextState(prev, rows, { complete, runId = null, sources = [] }) {
    const newest = { ...prev.newest }; const base = { ...prev.base }; const open = { ...prev.open };
    for (const src of new Set([...sources, ...Object.keys(prev.newest), ...rows.map((r) => r.source)])) {
        const dates = rows.filter((r) => r.source === src && r.reviewDate).map((r) => r.reviewDate).sort();
        const cutoff = cutoffFor(prev, src);
        if (complete(src)) delete open[src];
        else if (cutoff != null) open[src] = new Date(cutoff).toISOString();
        else if (dates.length) base[src] = dates[0];
        if (dates.length && (!newest[src] || dates.at(-1) > newest[src])) newest[src] = dates.at(-1);
    }
    const ids = [...new Set([...rows.map((r) => r.reviewId), ...prev.ids])].slice(0, Object.keys(open).length ? KEEP_OPEN : KEEP);
    return { ids, newest, base, open, run: { id: runId, newest: prev.newest, base: prev.base, open: prev.open }, updatedAt: new Date().toISOString() };
}

export async function saveState(channel, hotelId, prev, rows, how) {
    await store.setValue(keyOf(channel, hotelId), nextState(prev, rows, how));
}
export async function resetState() {
    const s = await Actor.openKeyValueStore(STORE);
    const keys = []; await s.forEachKey(async (k) => { keys.push(k); });
    for (const k of keys) await s.setValue(k, null); // delete records; keep the store (dropping breaks the cached handle)
    store = s;
}
