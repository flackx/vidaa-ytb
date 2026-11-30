import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import proxy from '../api/proxy.js';

async function request(url, { body, headers = {} } = {}) {
  const res = {
    headers: {},
    setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
    removeHeader(key) { delete this.headers[key.toLowerCase()]; },
    end(body) { this.body = body; }
  };
  await proxy({
    url, headers, method: body ? 'POST' : 'GET', body: body && JSON.stringify(body)
  }, res);
  return res;
}

test('history credentials stay on the matching playback and fixed YouTube origin', async (t) => {
  let destination;
  let redirect = false;
  t.mock.method(globalThis, 'fetch', async (url) => {
    destination = new URL(url);
    if (destination.pathname === '/tv') return new Response('<head></head><body></body>');
    if (redirect) return new Response(null, { status: 302, headers: { location: 'https://elsewhere.example' } });
    return new Response(null, { status: 204 });
  });
  const page = await request('/tv');
  const script = page.body.match(/<script>([\s\S]*?)<\/script>/)[1];
  const location = new URL('https://vidaa.example/tv');
  const calls = [];
  const record = (url, init) => { calls.push({ url, init }); return Promise.resolve(); };
  const window = { location, fetch: record, addEventListener() {} };
  const navigator = { sendBeacon: record };
  const preference = new Map();
  const localStorage = { getItem: (key) => preference.get(key), setItem: (key, value) => preference.set(key, value) };
  const document = { documentElement: { classList: { add() {} } } };
  vm.runInNewContext(script, { window, navigator, URL, Headers, localStorage, document });
  const authorization = 'Bearer synthetic-fixture';
  await window.fetch('/youtubei/v1/player', {
    method: 'POST', headers: { authorization },
    body: '{"videoId":"fixture","contentPlaybackNonce":"nonce"}'
  });
  const report = '/api/stats/watchtime?docid=fixture&cpn=nonce';
  assert.equal(navigator.sendBeacon('https://www.youtube.com' + report, 'sample'), true);
  assert.equal(new Headers(calls.at(-1).init.headers).get('authorization'), authorization);
  for (const other of [report.replace('nonce', 'wrong'), report.replace('fixture', 'wrong'), 'https://elsewhere.example' + report]) {
    await window.fetch(other);
    assert.equal(calls.at(-1).init, undefined);
  }
  const forwarded = await request(report, { headers: { authorization } });
  assert.equal(destination.origin, 'https://www.youtube.com');
  assert.equal(forwarded.headers['cache-control'], 'private, no-store');
  await request('/a/..//elsewhere.example' + report, { headers: { authorization } });
  assert.equal(destination.origin, 'https://www.youtube.com');
  redirect = true;
  const denied = await request(report, { headers: { authorization } });
  assert.equal(denied.statusCode, 502);
  assert.equal(denied.headers.location, undefined);
});
