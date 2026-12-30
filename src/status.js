// The one line a customer sees on top of the run: what it will cost at most, how far it is, and what came out.
const n = (x) => Number(x).toLocaleString('en-US');
const plural = (x, word) => `${n(x)} ${word}${x === 1 ? '' : 's'}`;
const EVERY_MS = 10000;

export function createStatus({ set, log }) {
    const read = new Set(); const matched = new Map(); const problems = new Map(); const finished = new Set();
    let reviews = 0; let total = 0; let last = 0; let sending = false; let failed = false;
    async function say(message) {
        try { await set(message); } catch (e) { if (!failed) { failed = true; log?.warning?.(`Status message not saved: ${e.message}`); } }
    }
    function progress() {
        if (sending || !total || Date.now() - last < EVERY_MS) return; // never slows the reading down
        sending = true; last = Date.now();
        say(`${finished.size} of ${plural(total, 'hotel')} done, ${plural(reviews, 'review')} so far.`).finally(() => { sending = false; });
    }
    return {
        review(input) { reviews++; read.add(input); progress(); },
        /** Error rows about a whole line (no site in them) are what the customer has to change. */
        info(row) { if (row.rowType === 'hotelMatch') matched.set(row.input, (matched.get(row.input) || 0) + 1); if (row.rowType === 'error' && !row.source && row.input) problems.set(row.input, row); },
        done(input) { finished.add(input); progress(); },
        async begin({ hotels, places = [], maxReviews, maxUsd, note = null }) {
            total = hotels; last = Date.now();
            const what = [hotels ? plural(hotels, 'hotel') : null, places.length ? `hotels in ${places.join(', ')}` : null].filter(Boolean).join(' and ');
            const cost = maxUsd > 0 ? `, at most $${maxUsd < 0.1 ? maxUsd.toFixed(3) : maxUsd.toFixed(2)}` : ', free of charge';
            const message = (maxReviews === 0 ? `Looking up ${what || 'the hotels'} on the sites. No reviews are read and nothing is charged for them.` : `Reading ${what || 'the hotels'}: up to ${plural(maxReviews, 'review')}${cost}. You pay only for the reviews you get.`) + (note ? ` ${note}` : '');
            log?.info?.(message); await say(message);
        },
        endMatch({ hotels }) {
            const sites = [...matched.values()].reduce((a, b) => a + b, 0);
            return this.end({ hotels, first: `Found ${n(matched.size)} of ${plural(hotels, 'hotel')} (${plural(sites, 'page')} on the sites). See the table "summaries". No reviews were read.` });
        },
        end({ reviews: got, hotels, first = null }) {
            // Apify shows about 500 characters.
            const short = (s, max) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
            const list = [...problems.values()].filter((r) => !read.has(r.input));
            const parts = [first || `${plural(got, 'review')} from ${n(read.size)} of ${plural(hotels, 'hotel')}.`];
            for (const r of list.slice(0, 2)) parts.push(`${short(String(r.input), 50)}: ${short(r.message, 150)}`);
            if (list.length > 2) parts.push(`${n(list.length - 2)} more with a problem: see the table "summaries".`);
            return parts.join(' ').slice(0, 490);
        },
    };
}
