// v0.6 monitor mode: a run digest (free) saved as KV record DIGEST, optional Slack / webhook post.
// Built from the reviews pushed in this run (with onlyNew: the NEW reviews since the last run).
const r1 = (n) => (n == null ? null : Math.round(n * 10) / 10);

export function createDigest({ alertBelowRating = null, maxAlerts = 30 } = {}) {
    const hotels = new Map(); // key input -> { input, hotelName, sources: {src: {count, sum, n}} }
    const alerts = [];
    const missed = new Map(); // site -> why: the customer must not read "0 new" as "nothing happened" there
    const first = new Set();
    const missedSite = (input, source, reason) => { missed.set(`${input}|${source || ''}`, { input, source: source || null, reason: reason || null }); };
    const firstRun = (input, source) => { first.add(`${input}|${source}`); };
    const updated = new Map(); // input -> reviews that changed after they were delivered
    const update = (row, input) => { updated.set(input, (updated.get(input) || 0) + 1); if (row.changedFields?.includes('rating')) alert(row, input); };
    function add(row, input) {
        const h = hotels.get(input) || { input, hotelName: row.hotelName || null, sources: {} };
        h.hotelName = h.hotelName || row.hotelName;
        const s = (h.sources[row.source] ||= { count: 0, sum: 0, n: 0, hotelUrl: row.hotelUrl || null });
        s.count++; if (row.rating10 != null) { s.sum += row.rating10; s.n++; }
        hotels.set(input, h);
        alert(row, input);
    }
    function alert(row, input) {
        if (alertBelowRating != null && row.rating10 != null && row.rating10 < alertBelowRating && alerts.length < maxAlerts) {
            alerts.push({ input, hotelName: row.hotelName, source: row.source, rating10: row.rating10, reviewDate: row.reviewDate,
                text: (row.textTranslated && !row.text ? row.textTranslated : row.text || row.negatives || row.title || '').slice(0, 300), reviewUrl: row.reviewUrl || row.hotelUrl || null });
        }
    }
    function build() {
        const list = [...hotels.values()].map((h) => {
            const sources = Object.fromEntries(Object.entries(h.sources).map(([k, s]) => [k, { newReviews: s.count, avgRating10: s.n ? r1(s.sum / s.n) : null, ...(first.has(`${h.input}|${k}`) ? { firstRun: true } : {}) }]));
            const tot = Object.values(h.sources).reduce((a, s) => ({ c: a.c + s.count, sum: a.sum + s.sum, n: a.n + s.n }), { c: 0, sum: 0, n: 0 });
            return { input: h.input, hotelName: h.hotelName, newReviews: tot.c, updatedReviews: updated.get(h.input) || 0, avgRating10: tot.n ? r1(tot.sum / tot.n) : null, sources };
        });
        for (const [input, n] of updated) if (!hotels.has(input)) list.push({ input, hotelName: null, newReviews: 0, updatedReviews: n, avgRating10: null, sources: {} });
        return { generatedAt: new Date().toISOString(), totalUpdatedReviews: [...updated.values()].reduce((a, n) => a + n, 0), totalNewReviews: list.reduce((a, h) => a + h.newReviews, 0), alertBelowRating, hotels: list, alerts, notRead: [...missed.values()] };
    }
    return { add, build, missed: missedSite, firstRun, update };
}

// Slack reads <...> and & as its own commands (<!channel> would call everyone): text from review sites must stay text.
const sl = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const link = (u) => String(u).replace(/[|<>\s]/g, encodeURIComponent);

export function digestText(d) {
    const lines = [`*Hotel reviews digest* (${d.totalNewReviews} new review${d.totalNewReviews === 1 ? '' : 's'})`];
    for (const h of d.hotels) {
        const per = Object.entries(h.sources).map(([s, v]) => `${s} ${v.newReviews}${v.firstRun ? ' latest, first check' : ''}${v.avgRating10 != null ? ` (${v.avgRating10}/10)` : ''}`).join(', ');
        lines.push(`• *${sl(h.hotelName || h.input)}*: ${h.newReviews} new${h.updatedReviews ? `, ${h.updatedReviews} changed` : ''}${h.avgRating10 != null ? `, avg ${h.avgRating10}/10` : ''}${per ? ` — ${per}` : ''}`);
    }
    if (!d.hotels.length) lines.push('No new reviews.');
    if (d.alerts.length) {
        lines.push('', `:warning: *${d.alerts.length} review${d.alerts.length === 1 ? '' : 's'} below ${d.alertBelowRating}/10*`);
        for (const a of d.alerts.slice(0, 15)) lines.push(`• ${sl(a.hotelName || a.input)} · ${a.source} · ${a.rating10}/10: “${sl(a.text.replace(/\s+/g, ' ').slice(0, 180))}”${a.reviewUrl ? ` <${link(a.reviewUrl)}|open>` : ''}`);
    }
    if (d.notRead?.length) {
        const sites = new Map();
        for (const x of d.notRead) sites.set(x.input, [...(sites.get(x.input) || []), x.source || 'all sites']);
        lines.push('', `Not fully read this time (${d.notRead.length}):`);
        for (const [hotel, list] of [...sites].slice(0, 15)) lines.push(`• ${sl(hotel)}: ${list.join(', ')}`);
    }
    return lines.join('\n');
}

const okUrl = (u, re) => { try { const x = new URL(u); return x.protocol === 'https:' && (!re || re.test(x.hostname)); } catch { return false; } };

export async function sendDigest(d, { slackWebhookUrl, webhookUrl, log, onlyIfNew = false }) {
    if (onlyIfNew && !d.totalNewReviews && !d.totalUpdatedReviews) { log?.info?.('Digest: no new reviews, nothing sent.'); return; }
    const post = async (url, body) => {
        const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
    };
    if (slackWebhookUrl) {
        if (!okUrl(slackWebhookUrl, /(^|\.)slack\.com$/i)) log?.warning?.('slackWebhookUrl must be an https://hooks.slack.com/... URL; skipped.');
        else try { await post(slackWebhookUrl, { text: digestText(d) }); log?.info?.('Digest sent to Slack.'); } catch (e) { log?.warning?.(`Slack digest failed: ${e.message}`); }
    }
    if (webhookUrl) {
        if (!okUrl(webhookUrl)) log?.warning?.('webhookUrl must be an https URL; skipped.');
        else try { await post(webhookUrl, d); log?.info?.('Digest sent to webhook.'); } catch (e) { log?.warning?.(`Webhook digest failed: ${e.message}`); }
    }
}
