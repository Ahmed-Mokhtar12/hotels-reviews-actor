// Preloaded with --import: answers Hostelworld's review API from memory, so main.js runs end to end without a network.
// FAKE = JSON { total, extra, replied: [k with a hotel reply], hidden: [k not on the site yet], fail: [pages answering 502], blocked: [hotel ids], killAfterReviews }
import fs from 'node:fs';

const cfg = JSON.parse(process.env.FAKE || '{}');
const real = globalThis.fetch;
globalThis.fetch = async (url, o) => {
    const m = /properties\/(\d+)\/reviews\/\?page=(\d+).*per-page=(\d+)/.exec(String(url));
    if (!m) return real(url, o);
    const [hotel, page, size] = m.slice(1).map(Number);
    if (cfg.blocked?.includes(hotel)) return new Response('no', { status: 403 });
    if (cfg.fail?.includes(page)) return new Response('bad gateway', { status: 502 });
    const total = (cfg.total ?? 200) + (cfg.extra ?? 0);
    const reviews = [];
    // Review k (1 = oldest) was written k * 12 hours after 1 Jan 2026.
    for (let i = (page - 1) * size; i < Math.min(total, page * size); i++) {
        const k = total - i;
        if (cfg.hidden?.includes(k)) continue;
        reviews.push({ id: hotel * 100000 + k, date: new Date(Date.UTC(2026, 0, 1) + k * 432e5).toISOString().slice(0, 10), rating: { overall: k % 2 ? 90 : 50 }, notes: `review ${k}`, languageCode: 'en', user: { nickname: 'x' }, ...(cfg.replied?.includes(k) ? { ownerComment: `Thank you ${k}` } : {}) });
    }
    return Response.json({ reviews, pagination: { totalNumberOfItems: total, numberOfPages: Math.ceil(total / size), next: page * size < total ? {} : null } });
};

// Dies like a server that disappears: no clean-up, at a chosen moment of saving to the storage.
if (cfg.killAtWrite) {
    let n = 0;
    const { writeFile } = fs.promises;
    const boom = () => { if (++n === cfg.killAtWrite) process.kill(process.pid, 'SIGKILL'); };
    fs.promises.writeFile = async (...a) => { boom(); return writeFile.apply(fs.promises, a); };
}
if (cfg.killAfterMs) setTimeout(() => process.kill(process.pid, 'SIGKILL'), cfg.killAfterMs);
