// The daily check judges itself. Input healthCheck (ours, not shown to customers):
// { "sites": { "booking": 5, ... }, "names": { "Rixos Premium Belek": 5 } }
// sites: reviews a site must return in this run; names: sites a typed hotel name must be found on.
const FULL = 0.8; // part of a site's reviews that must carry a rating, a date and a hotel name

export function createHealth(expected) {
    if (!expected || typeof expected !== 'object') return null;
    const bySite = new Map(); const byName = new Map(); const why = new Map();
    return {
        add(row) {
            const s = bySite.get(row.source) || { reviews: 0, rating: 0, date: 0, name: 0 };
            s.reviews++; if (row.rating10 != null) s.rating++; if (row.reviewDate) s.date++; if (row.hotelName) s.name++;
            bySite.set(row.source, s);
            if (!byName.has(row.input)) byName.set(row.input, new Set());
            byName.get(row.input).add(row.source);
        },
        info(row) { if (row.rowType === 'error') for (const k of [row.source, row.input]) if (k && !why.has(k)) why.set(k, `${row.errorCode}: ${row.message}`.slice(0, 200)); },
        result() {
            const broken = [];
            for (const [site, min] of Object.entries(expected.sites || {})) {
                const s = bySite.get(site) || { reviews: 0 };
                if (s.reviews < min) { broken.push({ what: site, problem: `${s.reviews} of ${min} reviews`, why: why.get(site) || null }); continue; }
                const thin = ['rating', 'date', 'name'].filter((k) => s[k] / s.reviews < FULL);
                if (thin.length) broken.push({ what: site, problem: `reviews without ${thin.join(', ')}`, why: null });
            }
            for (const [name, min] of Object.entries(expected.names || {})) {
                const got = byName.get(name)?.size || 0;
                if (got < min) broken.push({ what: name, problem: `found on ${got} sites, expected ${min}`, why: why.get(name) || null });
            }
            return { ok: !broken.length, checkedAt: new Date().toISOString(), broken, sites: Object.fromEntries([...bySite].map(([k, v]) => [k, v.reviews])) };
        },
    };
}
