// Shared offset/page loop for the v0.2+ channels, and the one rule that decides when a list has nothing new left.
// fetchPage(pageIndex) -> { items: [...], done?: boolean }; toRow(item) -> normalized row (makeReview) or null
import { BlockedError } from '../http.js';

export const cutoffOf = (opts) => {
    const ds = [opts.sinceDate, opts.stopAtDate].filter(Boolean).map((d) => new Date(d).getTime()).filter((n) => !Number.isNaN(n));
    return ds.length ? Math.max(...ds) : null;
};

// A short page is not always the last one (TripAdvisor drops hidden reviews from a page): stop only at the known total.
export const isLast = (items, perPage, page, total) => (total ? (page + 1) * perPage >= total : items.length < perPage);

/**
 * Stop rule for every channel. Sites pin highlights, mix languages or sort loosely, so one old or already delivered review
 * proves nothing: reading ends only after `oldPages` full pages in a row hold nothing but old reviews.
 * opts.resume = the last run was cut short (limit, failed page): delivered reviews are skipped but do not count as old,
 * because the missing reviews lie below them; only the date (opts.stopAtDate) ends the reading.
 * Same when there is a date to stop at: sites add reviews days or weeks late, below the ones already delivered.
 * opts.recheck = hand out delivered reviews as well, so that the caller can see what changed (late hotel reply, edited text).
 */
export function stopRule(opts = {}, { oldPages = 1 } = {}) {
    const cutoff = cutoffOf(opts);
    const known = opts.knownIds instanceof Set ? opts.knownIds : new Set(opts.knownIds || []);
    let sawKnown = false; let current = 0; let streak = 0;
    const active = cutoff != null || known.size > 0;
    return {
        active,
        /** true = deliver this review */
        take(reviewId, date) {
            const ts = date ? new Date(date).getTime() : NaN;
            const isKnown = known.has(reviewId);
            sawKnown ||= isKnown;
            const tooOld = cutoff != null && ts < cutoff;
            // No date to judge by: below a delivered review it is an older one the customer did not ask for.
            const undatedOld = Number.isNaN(ts) && sawKnown && !opts.resume;
            const dated = cutoff != null && !Number.isNaN(ts);
            if (!tooOld && !undatedOld && (!isKnown || opts.resume || dated)) current++;
            return !(tooOld || undatedOld || (isKnown && !opts.recheck));
        },
        /** call after each page; true = stop reading */
        pageEnd() {
            streak = active && current === 0 ? streak + 1 : 0; // a page that only repeats earlier ones has nothing new either
            current = 0;
            return streak >= oldPages;
        },
    };
}

export async function* pageLoop({ fetchPage, toRow, opts = {}, ctx = {}, maxPages = 2000, name = 'channel' }) {
    const maxReviews = opts.maxReviews ?? Infinity;
    const rule = stopRule(opts);
    if (maxReviews <= 0) return;
    const seen = new Set();
    let yielded = 0; let ended = false;
    for (let p = 0; p < maxPages; p++) {
        let page;
        try { page = await fetchPage(p); } catch (e) {
            if (p === 0 || e instanceof BlockedError) {
                if (p > 0) { ctx.partial = true; ctx.partialReason = `${name}_blocked_page_${p + 1}`; }
                throw e;
            }
            ctx.partial = true; ctx.partialReason = `${name}_error_page_${p + 1}`;
            ctx.log?.warning?.(`${name}: page ${p + 1} failed: ${e.message}`);
            return;
        }
        const items = page?.items || [];
        if (!items.length) { ended = true; break; }
        let fresh = 0;
        for (const it of items) {
            const row = toRow(it);
            if (!row || seen.has(row.reviewId)) continue;
            seen.add(row.reviewId); fresh++;
            if (!rule.take(row.reviewId, row.reviewDate)) continue;
            yield row;
            if (++yielded >= maxReviews) return;
        }
        if (rule.pageEnd() || page.done || !fresh) { ended = true; break; }
    }
    if (!ended) { ctx.partial = true; ctx.partialReason = ctx.partialReason || `${name}_page_limit_${maxPages}`; }
    // The site says it has clearly more than it handed out: tell the customer instead of ending silently.
    const total = ctx.listTotal;
    if (total && !rule.active && seen.size < total * 0.9 && seen.size < maxReviews) {
        ctx.partial = true; ctx.partialReason = ctx.partialReason || `${name}_gave_${seen.size}_of_${total}`;
    }
}
