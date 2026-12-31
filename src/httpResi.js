// Residential transport (owner-approved 15 Dec 2026) for: Booking.com direct, TripAdvisor, HolidayCheck, Expedia, Traveloka.
// impit = TLS/HTTP2 browser impersonation (Apify library) + Apify RESIDENTIAL proxy, one sticky session per hotel.
// NOT done here, ever: CAPTCHA solving, JS-challenge solving, stealth browsers, unblocker services, logins.
// The standard (datacenter) proxy is asked first, because it costs next to nothing; the residential one only after the site
// refused it (31 Dec 2026: same reviews on 10 hotels for a quarter of the cost). Some sites always refuse it: RESI_ONLY.
// A blocked request is retried at most `maxTries` times, each on a NEW residential session, then BlockedError.
import { Actor } from 'apify';
import crypto from 'node:crypto';
import { BlockedError } from './http.js';

export class BudgetError extends BlockedError { constructor(msg) { super(msg, 0); this.name = 'BudgetError'; this.code = 'PROXY_BUDGET_REACHED'; } }

const BLOCK_STATUS = new Set([401, 403, 405, 407, 429, 430, 503]);
const CHALLENGE = ['captcha-delivery.com', 'geo.captcha', 'awswaf', 'aws-waf-token', 'px-captcha', 'bot or not', 'just a moment', 'cf-chl', 'verify you are human'];
// Sites that refused the standard proxy in every test.
const RESI_ONLY = /(^|\.)(expedia\.net|expedia\.com|traveloka\.com)$/i;
const PLAIN_MISSES = 3; // refusals in a row before a site is asked through the residential proxy only, for the rest of the run
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function isChallenge(status, text) {
    if (BLOCK_STATUS.has(status)) return true;
    if (status === 202 && (text || '').length < 20000) return true;
    const low = (text || '').slice(0, 20000).toLowerCase();
    return !/^\s*[[{]/.test(low) && CHALLENGE.some((m) => low.includes(m));
}

// deps injectable for tests: { Impit, CookieJar, newProxyUrl(country, sessionId) }
export async function createResiHttp({ maxProxyMB = 300, maxTries = 3, minDelayMs = 900, plainFirst = true, deps = null } = {}) {
    let Impit; let CookieJar; let newProxyUrl;
    if (deps) ({ Impit, CookieJar, newProxyUrl } = deps);
    else {
        ({ Impit } = await import('impit'));
        ({ CookieJar } = await import('tough-cookie'));
        const cfgs = {};
        newProxyUrl = async (country, sid, plain = false) => {
            if (plain) return (cfgs.plain ||= await Actor.createProxyConfiguration()).newUrl(sid);
            if (!cfgs[country]) cfgs[country] = await Actor.createProxyConfiguration({ groups: ['RESIDENTIAL'], countryCode: country });
            return cfgs[country].newUrl(sid);
        };
    }
    const stats = { bytes: 0, requests: 0, sessions: 0, blocked: 0, plain: 0, plainRefused: 0 }; // bytes, sessions, blocked: residential only
    const misses = new Map(); // site -> refusals of the standard proxy in a row
    const plainOk = (h) => plainFirst && !RESI_ONLY.test(h) && (misses.get(h) || 0) < PLAIN_MISSES;
    const budget = maxProxyMB * 1024 * 1024;
    const hostNext = new Map();

    async function openSession(country, plain = false) {
        const id = `r${crypto.randomBytes(6).toString('hex')}`;
        const jar = new CookieJar();
        const impit = new Impit({ browser: 'chrome', proxyUrl: await newProxyUrl(country, id, plain), cookieJar: jar, timeout: 45000, followRedirects: true, maxRedirects: 6 });
        if (!plain) stats.sessions++;
        return { id, jar, impit, plain, warmed: false };
    }

    async function raw(s, url, { method = 'GET', headers = {}, json, body } = {}) {
        if (!s.plain && stats.bytes > budget) throw new BudgetError(`Proxy budget of ${maxProxyMB} MB reached (input maxProxyMB)`);
        const h = new URL(url).hostname;
        const slot = Math.max(Date.now(), hostNext.get(h) || 0);
        hostNext.set(h, slot + minDelayMs);
        if (slot > Date.now()) await sleep(slot - Date.now());
        const res = await s.impit.fetch(url, { method, headers: { ...(json ? { 'content-type': 'application/json' } : {}), ...headers },
            body: json !== undefined ? JSON.stringify(json) : body, timeout: 45000 });
        const text = await res.text();
        stats.requests++;
        if (s.plain) stats.plain++;
        else stats.bytes += Buffer.byteLength(text) + 1500; // decoded size + headers: an over-estimate of the wire (compressed) bytes
        return { status: res.status, text };
    }

    const answer = (r, url) => { let data = null; try { data = JSON.parse(r.text); } catch { /* html */ } return { status: r.status, text: r.text, data, url }; };

    // One client per hotel: keeps one sticky session, rotates it on a block.
    // tries: how many sessions one request may use; a short pause that grows goes before each new one.
    function client({ country = 'US', warmup = null, tries = maxTries, altCountry = null } = {}) {
        let s = null;
        async function ensure(fresh, alt = false, plain = false) {
            if (!s || fresh) s = await openSession(alt && altCountry ? altCountry : country, plain);
            if (warmup && !s.warmed) {
                s.warmed = true;
                try { await raw(s, warmup.url, { method: warmup.method || 'GET', json: warmup.json, headers: { accept: warmup.json !== undefined ? '*/*' : 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', ...(warmup.headers || {}) } }); }
                catch (e) { if (e instanceof BudgetError) throw e; } // warm-up only collects cookies the site sets; its status is ignored
            }
            return s;
        }
        async function request(url, opts = {}) {
            let last = null;
            const host = new URL(url).hostname;
            // Standard proxy: one try. A hotel that was refused once stays on the residential proxy.
            if (s ? s.plain : plainOk(host)) {
                let r = null; let sess = null;
                try { sess = await ensure(false, false, true); r = await raw(sess, url, opts); } catch { /* no standard proxy, or no answer */ }
                if (r && !isChallenge(r.status, r.text) && r.status < 400) { misses.set(host, 0); return answer(r, url); }
                misses.set(host, (misses.get(host) || 0) + 1); stats.plainRefused++; s = null;
            }
            for (let t = 0; t < tries; t++) {
                if (t >= maxTries) await new Promise((ok) => setTimeout(ok, 3000 * (t - maxTries + 1)));
                const sess = await ensure(t > 0, t >= maxTries);
                let r;
                try { r = await raw(sess, url, opts); } catch (e) {
                    if (e instanceof BudgetError) throw e;
                    last = { status: 0, text: String(e?.message || e) };
                    continue;
                }
                if (isChallenge(r.status, r.text)) { stats.blocked++; last = r; continue; }
                // A server error or an empty "bad request" is a hiccup of this session, not an answer: ask again on a new one.
                if (t < tries - 1 && (r.status >= 500 || (r.status === 400 && !r.text.trim()))) { last = r; continue; }
                if (r.status >= 400) throw new Error(`${new URL(url).host} HTTP ${r.status}: ${r.text.replace(/<(script|style)[\s\S]*?<\/\1>|<[^>]*>?/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)}`);
                return answer(r, url);
            }
            throw new BlockedError(`${new URL(url).host} returned ${last?.status ?? 'no response'} on ${tries} residential sessions`, last?.status);
        }
        return { request };
    }
    return { client, stats };
}
