// onlyNew state: named KV store, one record per channel + hotel.
// Record: { ids, newest: {source: date}, base?, open?, run? }. Older builds read only ids + newest, so records may gain
// fields but never change these two: rolling back to the previous build must keep working.
//   base[source] = oldest review of the very first run when that run was cut by the limit. Reviews below it are not "new".
//   open[source] = a later run was cut short (limit, failed page): the next run reads down to this date again.
//   sigs = [[id, short fingerprint of a delivered review (rating | texts | hotel reply)]], to notice a late reply or an edited text.
//   run = the state as it was before the run that wrote the record, so the same run can go on after a restart.
import { createHash } from 'node:crypto';
import { Actor } from 'apify';

const BASE = 'hotels-reviews-state';
let STORE = BASE;
// stateKey: separate memory per task/schedule (e.g. one per client), so two tasks with the same hotel don't share "already seen".
export function setStateKey(k) { const c = String(k || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40); STORE = c ? `${BASE}-${c}` : BASE; return STORE; }
const DAY = 24 * 3600 * 1000;
const OLD_GRACE_MS = 3 * DAY;
export const GRACE_MS = 30 * DAY; // sites publish some reviews days or weeks late (Expedia, Agoda, Trip.com)
// Google says "2 weeks ago", so a date older than a week can be days off: an old review could look new.
const GRACE_BY_SOURCE = { google: 6 * DAY };
export const RECHECK_MS = 30 * DAY; // includeUpdates: how far back delivered reviews are compared again
const KEEP = 5000;
const KEEP_OPEN = 20000;
const KEEP_SIGS = 6000;
const VERSION = 2; // 2 = 30-day window (0.20). Records without it were kept with a window of 3 days.
let store;
const keyOf = (channel, hotelId) => `${channel}-${hotelId}`.replace(/[^a-zA-Z0-9!\-_.'()]/g, '_').slice(0, 250);
export async function openState() { store = await Actor.openKeyValueStore(STORE); return store; }

export async function loadState(channel, hotelId, runId) {
    return readState(await store.getValue(keyOf(channel, hotelId)), runId);
}

export function readState(v, runId) {
    const same = !!runId && v?.run?.id === runId;
    const b = same ? v.run : v;
    return { ids: new Set(v?.ids || []), newest: b?.newest || {}, base: b?.base || {}, open: b?.open || {}, sigs: new Map(Array.isArray(v?.sigs) ? v.sigs : []), legacy: v ? (same ? !!b.legacy : v.v !== VERSION) : false };
}

// Reviews of this source before this time (ms) are not new. null = first run for the source: everything counts.
export function cutoffFor(state, source) {
    if (state.open[source]) return Date.parse(state.open[source]);
    const newest = Date.parse(state.newest[source] || '');
    if (Number.isNaN(newest)) return null;
    // A record of an older build does not know which reviews of the last 30 days it left out: they must not arrive as new now.
    return Math.max(newest - (state.legacy ? OLD_GRACE_MS : GRACE_BY_SOURCE[source] ?? GRACE_MS), Date.parse(state.base[source] || '') || 0);
}

// includeUpdates: from which time (ms) on delivered reviews are compared again. null = nothing delivered yet.
export function recheckFrom(state, source) {
    const newest = Date.parse(state.newest[source] || '');
    return Number.isNaN(newest) ? null : newest - RECHECK_MS;
}

const hash = (...parts) => { const t = parts.filter(Boolean).join('\n').replace(/\s+/g, ' ').trim(); return t ? createHash('sha1').update(t).digest('base64').slice(0, 8) : ''; };
// A TripAdvisor text that came with a translation is left out: the original is fetched apart and can be missing in one run, which is no edit.
const textPart = (r) => (r.source === 'tripadvisor' && r.textTranslated ? '' : hash(r.title, r.text, r.positives, r.negatives));
export const signature = (r) => [r.rating10 ?? '', textPart(r), hash(r.hotelReply)].join('|');
const PARTS = ['rating', 'text', 'hotelReply'];
/** What changed since the review was delivered: ['hotelReply'], ... A value that is missing now is not a change: sites leave fields out at times. */
export function changesOf(before, now) {
    if (!before) return [];
    const a = before.split('|'); const b = now.split('|');
    return PARTS.filter((_, i) => b[i] && a[i] !== b[i]);
}
const merged = (before, now) => { if (!before) return now; const a = before.split('|'); return now.split('|').map((x, i) => x || a[i]).join('|'); };

// rows: reviews delivered in this run for this hotel. complete(source) = everything newer than the cutoff was read.
export function nextState(prev, rows, { complete, runId = null, sources = [], sigs = new Map() }) {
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
    if (prev.legacy) for (const src of Object.keys(prev.newest)) base[src] = new Date(cutoffFor({ ...prev, open: {} }, src)).toISOString(); // the window grows from here
    const all = new Map(sigs); // this run's first: the oldest are dropped
    for (const [id, s] of prev.sigs || []) all.set(id, all.has(id) ? merged(s, all.get(id)) : s);
    return { ids, newest, base, open, sigs: [...all].slice(0, KEEP_SIGS), v: VERSION, run: { id: runId, legacy: !!prev.legacy, newest: prev.newest, base: prev.base, open: prev.open }, updatedAt: new Date().toISOString() };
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
