// Plain HTTP client. No stealth/impersonation. Optional Apify DATACENTER proxy rotation.
import { Actor } from 'apify';
import { ProxyAgent } from 'undici';

export class BlockedError extends Error { constructor(msg, status) { super(msg); this.name = 'BlockedError'; this.status = status; } }
export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BLOCK_STATUS = new Set([401, 403, 405, 429, 430, 503]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function createHttp({ useDatacenterProxy = false, minDelayMs = 400 } = {}) {
    let proxyConfig = null;
    if (useDatacenterProxy) {
        try { proxyConfig = await Actor.createProxyConfiguration({ groups: ['AUTO'] }); } catch { proxyConfig = null; }
    }
    let last = 0; let session = 0;
    async function request(url, { method = 'GET', headers = {}, json, body, rotate = false, timeoutMs = 30000 } = {}) {
        const wait = last + minDelayMs - Date.now(); if (wait > 0) await sleep(wait); last = Date.now();
        let dispatcher;
        if (rotate && proxyConfig) dispatcher = new ProxyAgent(await proxyConfig.newUrl(`s${++session}`));
        const res = await fetch(url, { method, dispatcher, signal: AbortSignal.timeout(timeoutMs),
            headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9', ...(json ? { 'content-type': 'application/json' } : {}), ...headers },
            body: json ? JSON.stringify(json) : body });
        const text = await res.text();
        if (BLOCK_STATUS.has(res.status) || (res.status === 202 && text.length < 8000)) throw new BlockedError(`${new URL(url).host} returned ${res.status}`, res.status);
        if (res.status >= 400) throw new Error(`${new URL(url).host} HTTP ${res.status}: ${text.slice(0, 200)}`);
        let data = null; try { data = JSON.parse(text); } catch { /* html */ }
        return { status: res.status, text, data, url: res.url };
    }
    return { request, hasProxy: !!proxyConfig };
}
