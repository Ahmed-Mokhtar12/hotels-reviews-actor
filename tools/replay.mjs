// Runs the hotel matching again on saved site answers, without asking any site: node tools/replay.mjs <SITE_ANSWERS.json> [name]
// The file is the record SITE_ANSWERS of a run with the hidden input "recordAnswers". Prints one JSON line per name.
import { readFileSync } from 'node:fs';
import { autoMatch, NAME_SEARCH } from '../src/match.js';
import { createTape } from '../src/tape.js';

const saved = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const none = async () => { throw new Error('not on the tape'); };
const client = { request: none };
for (const name of Object.keys(saved).filter((n) => !process.argv[3] || n === process.argv[3])) {
    let missing = 0; const tape = createTape(saved).of(name);
    const watched = { ...tape, get: (k) => { const v = tape.get(k); if (v === undefined) missing++; return v; } };
    const m = await autoMatch(name, { channels: new Set(NAME_SEARCH), http: client, getResi: async () => ({ client: () => client }), tape: watched });
    console.log(JSON.stringify({ name, ask: m.ask || null, missing, hub: m.hub?.ok ? [m.hub.name, m.hub.score, m.hub.page?.address] : null,
        sites: Object.fromEntries(m.targets.map((t) => [t.channel, [t.hotelId, t.matchedHotelName, t.matchConfidence, t.proof, t.distanceKm == null ? null : +t.distanceKm.toFixed(2), t.place?.city, t.place?.state || t.place?.country]])),
        missed: Object.fromEntries(m.report.filter((r) => r.status !== 'matched' && NAME_SEARCH.includes(r.channel)).map((r) => [r.channel, r.message])) }));
}
