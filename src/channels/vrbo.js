// Vrbo (and its sister brands Abritel, Fewo-direkt, Stayz, Bookabach, HomeAway) run on the Expedia Group stack.
// vrbo.com itself answers 429 (Akamai) to every request, so reviews are read through the Expedia channel
// (euro.expedia.net GraphQL, residential proxy + TLS impersonation, owner-approved 16 Dec 2026) with the listing's
// Expedia property id, which Vrbo links carry as ?expediaPropertyId=<id>. Rows: source 'vrbo', via 'expedia'.
import * as expedia from './expedia.js';

export const id = 'vrbo';
export const transport = 'resi';
const VRBO_HOST = /(^|\.)(vrbo\.com|abritel\.fr|fewo-direkt\.de|stayz\.com\.au|bookabach\.co\.nz|homeaway\.[a-z.]+)$/i;

export function parseTarget(input) {
    const s = String(input ?? '').trim();
    const m = /^vrbo:(\d+)$/i.exec(s);
    if (m) return { channel: id, hotelId: m[1], extra: {} };
    let u; try { u = new URL(s); } catch { return null; }
    if (!VRBO_HOST.test(u.hostname)) return null;
    const q = u.searchParams.get('expediaPropertyId');
    if (q && /^\d+$/.test(q)) return { channel: id, hotelId: q, extra: { url: s } };
    return { channel: id, hotelId: null, extra: { url: s, missingExpediaId: true } };
}

export async function* fetchReviews(target, opts = {}, ctx = {}) {
    for await (const row of expedia.fetchReviews(target, opts, ctx)) {
        yield { ...row, source: 'vrbo', via: 'expedia', hotelUrl: target.extra?.url || row.hotelUrl };
    }
}
