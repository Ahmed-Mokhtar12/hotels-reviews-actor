// Plain HTTP client. No stealth/impersonation. Optional Apify DATACENTER proxy rotation.
import { Actor } from 'apify';
import { ProxyAgent } from 'undici';

export class BlockedError extends Error { constructor(msg, status) { super(msg); this.name = 'BlockedError'; this.status = status; } }
export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BLOCK_STATUS = new Set([401, 403, 405, 429, 430, 503]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function createHttp({ useDatacenterProxy = false, minDelayMs = 400, hostDelays = {} } = {}) {
    let proxyConfig = null;
    if (useDatacenterProxy) {
        try { proxyConfig = await Actor.createProxyConfiguration({ groups: ['AUTO'] }); } catch { proxyConfig = null; }
    }
    let last = 0; let session = 0; // eslint-disable-line no-unused-vars
    const hostNext = new Map();
    const paused = new Map(); // host -> { until, streak, total }
    // The site shows that it is asked too much: nobody asks it for a while, longer each time it happens again soon after.
    function pause(host, { stepMs = 20000, maxMs = 60000, budgetMs = 240000 } = {}) {
        const p = paused.get(host) || { until: 0, streak: 0, total: 0 };
        if (p.until > Date.now()) return true; // already resting; this answer was still on its way
        if (p.total >= budgetMs) return false;
        p.streak = Date.now() - p.until < 15000 ? p.streak + 1 : 1;
        const ms = Math.min(stepMs * p.streak, maxMs); p.until = Date.now() + ms; p.total += ms; paused.set(host, p);
        return true;
    }
    const jar = new Map(); // host -> Map(name -> value); plain cookie handling like any HTTP client
    const cookieHeader = (host) => { const m = jar.get(host); return m && m.size ? [...m].map(([k, v]) => `${k}=${v}`).join('; ') : null; };
    const storeCookies = (host, res) => {
        const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
        if (!list.length) return;
        const m = jar.get(host) || new Map();
        for (const c of list) { const [kv] = c.split(';'); const i = kv.indexOf('='); if (i > 0) m.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim()); }
        jar.set(host, m);
    };
    async function request(url, { method = 'GET', headers = {}, json, body, rotate = false, cookies = true, timeoutMs = 30000 } = {}) {
        const h = new URL(url).hostname;
        // Per-host pacing shared by all parallel hotels (polite: one request per interval per host).
        const gap = hostDelays[h] ?? minDelayMs;
        const slot = Math.max(Date.now(), (hostNext.get(h) || 0));
        hostNext.set(h, slot + gap);
        if (slot > Date.now()) await sleep(slot - Date.now());
        while ((paused.get(h)?.until || 0) > Date.now()) {
            await sleep(paused.get(h).until - Date.now());
            const again = Math.max(Date.now(), hostNext.get(h) || 0); hostNext.set(h, again + gap);
            if (again > Date.now()) await sleep(again - Date.now());
        }
        last = Date.now();
        let dispatcher;
        if (rotate && proxyConfig) dispatcher = new ProxyAgent(await proxyConfig.newUrl(`s${++session}`));
        const host = new URL(url).hostname;
        const ck = cookies ? cookieHeader(host) : null;
        const send = async () => {
            const r = await fetch(url, { method, dispatcher, signal: AbortSignal.timeout(timeoutMs),
                headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9', ...(json ? { 'content-type': 'application/json' } : {}), ...(ck ? { cookie: ck } : {}), ...headers },
                body: json ? JSON.stringify(json) : body });
            return [r, Buffer.from(await r.arrayBuffer())];
        };
        // A dropped connection is not an answer from the site: ask once more after a short pause.
        let res; let buf;
        try { [res, buf] = await send(); } catch { await sleep(1500); [res, buf] = await send(); }
        if (cookies) storeCookies(host, res);
        const cs = ((res.headers.get('content-type') || '').match(/charset=([^;\s]+)/i) || [])[1] || 'utf-8';
        let text; try { text = new TextDecoder(/31j|sjis|shift/i.test(cs) ? 'shift_jis' : cs).decode(buf); } catch { text = buf.toString('utf8'); }
        if (BLOCK_STATUS.has(res.status) || (res.status === 202 && text.length < 8000)) throw new BlockedError(`${new URL(url).host} returned ${res.status}`, res.status);
        if (res.status >= 400) throw new Error(`${new URL(url).host} HTTP ${res.status}: ${text.replace(/<(script|style)[\s\S]*?<\/\1>|<[^>]*>?/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)}`);
        let data = null; try { data = JSON.parse(text); } catch { /* html */ }
        return { status: res.status, text, data, url: res.url };
    }
    return { request, pause, hasProxy: !!proxyConfig };
}
