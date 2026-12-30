// Runs the search of "hotelPages" again on Google answers saved by a run with the hidden input recordAnswers (record SITE_ANSWERS), offline and free.
// node tools/replay-pages.mjs <answers.json> <url> <city>
import { readFileSync } from 'node:fs';
import { createHttp } from '../src/http.js';
import { findByPage } from '../src/hotelpage.js';

const [file, url, city] = process.argv.slice(2);
const all = JSON.parse(readFileSync(file, 'utf8')); const saved = Object.entries(all.hotelPages || all);
const answer = (path) => saved.filter(([k]) => k.replace(/ #\d+$/, '').toLowerCase() === `google ${path}`.toLowerCase()).map(([, v]) => v).find((v) => v.pairs?.length || v.list?.length || v.address) || null;
const google = {
    async search(q) { const p = answer(`/travel/search?q=${encodeURIComponent(q)}&hl=en&gl=us`); console.log('search', q, p ? `${p.pairs.length} open, ${p.list.length} listed` : 'nothing saved'); return { hotel: p?.pairs[0] ? { ...p.pairs[0], p, http: null } : null, list: p?.list || [] }; },
    async hotel(e, name) { const p = answer(`/travel/hotels/entity/${e}?hl=en&gl=us`); if (process.env.SHOW) console.log('  open', name, p?.site, p?.address); return p ? { name: name || p.title, entity: e, p, http: null } : null; },
};
const r = await findByPage({ url, city }, { http: await createHttp({ useDatacenterProxy: false, minDelayMs: 0 }), resi: null, google, log: console });
console.log(JSON.stringify({ ...r, hub: undefined }, null, 1));
