// What this run has already delivered. Apify can move a run to another server and start it again from the beginning, with the
// same storage. The ledger is rebuilt from the datasets then, so finished sites are not read twice and no review is charged twice.
import { Actor, log } from 'apify';

export const INFO_DATASET = 'summaries'; // alias in .actor/actor.json: summary, AI summary and error rows (never charged)
const PAGE = 5000;
const reviewKey = (r) => `${r.source}|${r.hotelId}|${r.reviewId}`;
const infoKey = (r) => [r.rowType, r.source, r.input, r.hotelId, r.errorCode].map((x) => x ?? '').join('|');
const hotelKey = (source, hotelId) => `${source}|${hotelId}`;
// Notes about the run, not the result of reading a site.
const NOT_A_RESULT = new Set(['NOT_READ_LIMIT_REACHED', 'SAME_HOTEL_ALREADY_READ', 'FREE_OFFER_USED_UP']);

async function* readAll(dataset) {
    for (let offset = 0; ; offset += PAGE) {
        const { items } = await dataset.getData({ offset, limit: PAGE });
        yield* items;
        if (items.length < PAGE) return;
    }
}

// onReview / onInfo see every row of an earlier start of this run, oldest first.
export async function openLedger({ onReview = () => {}, onUpdate = () => {}, onInfo = () => {} } = {}) {
    let info;
    try { info = await Actor.openDataset({ alias: INFO_DATASET }); } catch (e) {
        log.warning(`Summary dataset not available (${e.message}); summary and error rows go to the main dataset.`);
        info = await Actor.openDataset();
    }
    const reviews = new Set(); const earlier = new Map(); const infoKeys = new Set(); const finished = new Set(); const claimed = new Map(); const readInputs = new Set();
    let count = 0;
    for await (const r of readAll(await Actor.openDataset())) {
        if (r.rowType !== 'review') continue;
        const k = reviewKey(r);
        if (reviews.has(k)) continue;
        reviews.add(k);
        if (r.changeType === 'updated') { onUpdate(r); continue; } // free, and not a new review
        count++;
        const h = hotelKey(r.source, r.hotelId);
        if (!earlier.has(h)) earlier.set(h, []);
        // Only what a summary row needs: a big run must fit in memory again.
        earlier.get(h).push({ source: r.source, via: r.via, hotelId: r.hotelId, hotelName: r.hotelName, reviewId: r.reviewId, rating10: r.rating10, reviewDate: r.reviewDate });
        onReview(r);
    }
    for await (const r of readAll(info)) {
        if (r.rowType === 'review') continue;
        infoKeys.add(infoKey(r));
        if (r.hotelId && r.source && !NOT_A_RESULT.has(r.errorCode)) { finished.add(hotelKey(r.source, r.hotelId)); readInputs.add(r.input); }
        onInfo(r);
    }
    return {
        restarted: count > 0 || infoKeys.size > 0,
        count,
        earlierReviews: (source, hotelId) => earlier.get(hotelKey(source, hotelId)) || [],
        isFinished: (source, hotelId) => finished.has(hotelKey(source, hotelId)),
        /** an earlier start of this run already read this input line on at least one site */
        wasRead: (input) => readInputs.has(input),
        hasInfo: (row) => infoKeys.has(infoKey(row)),
        /** false = this review was already delivered in this run */
        addReview(row) { const k = reviewKey(row); if (reviews.has(k)) return false; reviews.add(k); return true; },
        /** One hotel on one site is read once per run. Returns the input line that reads it already, or null. */
        claim(source, hotelId, input) {
            const h = hotelKey(source, hotelId);
            if (claimed.has(h)) return claimed.get(h);
            claimed.set(h, input); return null;
        },
        async pushInfo(rows) {
            const fresh = [rows].flat().filter((r) => !infoKeys.has(infoKey(r)));
            for (const r of fresh) infoKeys.add(infoKey(r));
            if (!fresh.length) return;
            await info.pushData(fresh);
            fresh.forEach(onInfo);
        },
    };
}
