// Free offer for invited accounts: their reviews are saved without the paid 'review' event, up to a cap and an end date.
// The list of invited accounts is one record in the owner's key-value store, so adding a hotel needs no new build (tools/offer.py).
// Keys are SHA-256 of the Apify user id: the record can be read by its id, and must not show who was invited.
// Reviews already used are counted in a named store in the invited account, one record per run.
import { createHash } from 'node:crypto';

export const OFFER_URL = 'https://api.apify.com/v2/key-value-stores/p5ka53Zyo0aaVXceq/records/offers';
export const OFFER_STORE = 'hotels-reviews-free-offer';
const LAST_KNOWN = 'offer';
export const offerKey = (userId) => createHash('sha256').update(`hotel-reviews-offer:${userId}`).digest('hex');

async function fetchOffers(url, { fetchFn, tries, waitMs }) {
    for (let i = 1; ; i++) {
        try {
            const r = await fetchFn(url, { signal: AbortSignal.timeout(10000) });
            if (r.status === 404) return {}; // no list: nobody is invited
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return (await r.json()) || {};
        } catch (e) {
            if (i >= tries) throw e;
            await new Promise((ok) => { setTimeout(ok, waitMs * i); });
        }
    }
}

// Returns null for everyone who was not invited. openStore opens the named store in the account that runs the Actor.
export async function loadOffer({ userId, runId, openStore, log, url = OFFER_URL, fetchFn = fetch, now = Date.now, tries = 4, waitMs = 1000 }) {
    if (!userId) return null;
    let entry; let store;
    try {
        entry = (await fetchOffers(url, { fetchFn, tries, waitMs }))[offerKey(userId)];
        if (!entry) return null;
        store = await openStore(OFFER_STORE);
        await store.setValue(LAST_KNOWN, entry);
    } catch (e) {
        if (entry) throw e; // invited, but the count cannot be kept: stop instead of charging by mistake
        store = await openStore(OFFER_STORE); // the list cannot be read: use the offer this account had last time
        entry = await store.getValue(LAST_KNOWN);
        if (!entry) return null;
        log.warning(`Free offer list not readable (${e.message}); using the offer saved in this account.`);
    }
    const maxReviews = Number(entry.maxReviews); const until = Date.parse(entry.until);
    if (!(maxReviews > 0) || Number.isNaN(until)) { log.warning('Free offer entry is not valid; this run is charged as usual.'); return null; }
    const myKey = `run-${runId}`;
    let used = 0; let mine = 0; const keys = [];
    await store.forEachKey(async (k) => { if (k.startsWith('run-')) keys.push(k); });
    for (const k of keys) { const n = Math.max(0, Number((await store.getValue(k))?.reviews) || 0); used += n; if (k === myKey) mine = n; }
    // A run that began free stays free, also when it is started again after the last free review.
    const status = mine > 0 ? 'active' : now() > until ? 'ended' : used >= maxReviews ? 'used_up' : 'active';
    let reserved = 0; let writing = Promise.resolve();
    return {
        status, maxReviews, until: entry.until, usedBefore: used,
        get used() { return used; },
        get full() { return used + reserved >= maxReviews; },
        // How many of n reviews still fit. Reserved before saving, so parallel sites never pass the cap together.
        take(n) { const ok = Math.max(0, Math.min(n, maxReviews - used - reserved)); reserved += ok; return ok; },
        async commit(n) {
            reserved -= n; used += n; mine += n;
            writing = writing.then(() => store.setValue(myKey, { reviews: mine, at: new Date(now()).toISOString() }));
            await writing;
        },
    };
}
