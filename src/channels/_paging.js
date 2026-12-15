// Shared offset/page loop for the v0.2+ channels.
// fetchPage(pageIndex) -> { items: [...], total?: number|null, done?: boolean }
// toRow(item) -> normalized row (makeReview) or null; idOf(row) / dateOf(row) used for stop rules.
import { BlockedError } from '../http.js';

export const cutoffOf = (opts) => {
    const ds = [opts.sinceDate, opts.stopAtDate].filter(Boolean).map((d) => new Date(d).getTime()).filter((n) => !Number.isNaN(n));
    return ds.length ? Math.max(...ds) : null;
};

export async function* pageLoop({ fetchPage, toRow, opts = {}, ctx = {}, maxPages = 2000, name = 'channel', sortedNewestFirst = true }) {
    const maxReviews = opts.maxReviews ?? Infinity;
    const knownIds = opts.knownIds || new Set();
    const cutoff = cutoffOf(opts);
    if (maxReviews <= 0) return;
    const seen = new Set();
    let yielded = 0;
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
        if (!items.length) return;
        let fresh = 0;
        for (const it of items) {
            const row = toRow(it);
            if (!row || seen.has(row.reviewId)) continue;
            seen.add(row.reviewId); fresh++;
            if (knownIds.has(row.reviewId)) return;
            const ts = row.reviewDate ? Date.parse(row.reviewDate) : NaN;
            if (cutoff != null && !Number.isNaN(ts) && ts < cutoff) { if (sortedNewestFirst) return; continue; }
            yield row;
            if (++yielded >= maxReviews) return;
        }
        if (page.done || !fresh) return;
    }
}
