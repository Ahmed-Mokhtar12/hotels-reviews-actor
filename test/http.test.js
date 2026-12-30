import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHttp } from '../src/http.js';

test('pause: a site that asks for less is left alone for a while, longer the second time, and not for ever', async () => {
    const times = []; const server = http.createServer((q, s) => { times.push(Date.now()); s.end('{}'); });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${server.address().port}/`;
    const h = await createHttp({ hostDelays: { '127.0.0.1': 20 } }); const o = { stepMs: 150, maxMs: 300, budgetMs: 400 };
    await h.request(url);
    const t0 = Date.now(); assert.equal(h.pause('127.0.0.1', o), true); assert.equal(h.pause('127.0.0.1', o), true); // the second does not add to it
    await Promise.all([h.request(url), h.request(url), h.request(url)]);
    assert.ok(times[1] - t0 >= 145 && times[1] - t0 < 290, `${times[1] - t0} ms`); assert.ok(times[3] - times[1] >= 30);
    const t1 = Date.now(); h.pause('127.0.0.1', o); await h.request(url);
    assert.ok(times[4] - t1 >= 290, `${times[4] - t1} ms`);
    assert.equal(h.pause('127.0.0.1', o), false);
    server.close(); server.closeAllConnections?.();
});
