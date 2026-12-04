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

test('Home capability and inline-only commands are active without a test URL', async (t) => {
  const watchEndpoint = { videoId: 'fixture' };
  const command = {
    playbackEndpoint: { watchEndpoint }, durationMs: 40000,
    autotransitionDelayMs: 39000, forceSeamlessAutotransition: true
  };
  const tile = { onSelect: { watchEndpoint }, onFocus: { startInlinePlaybackCommand: command } };
  const context = { client: { clientName: 'TVHTML5', deviceMake: 'Generic' } };
  let upstreamBody;
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    upstreamBody = JSON.parse(init.body);
    return new Response(JSON.stringify(tile), { headers: { etag: '"fixture"' } });
  });
  for (const browseId of ['default', 'FEwhat_to_watch']) {
    const result = await request('/youtubei/v1/browse', { body: { browseId, context } });
    assert.equal(upstreamBody.context.client.chipset, 'o18');
    assert.equal(upstreamBody.context.client.deviceMake, 'LG');
    const edited = JSON.parse(result.body);
    assert.deepEqual(edited.onSelect, tile.onSelect);
    assert.deepEqual(edited.onFocus.startInlinePlaybackCommand, {
      playbackEndpoint: command.playbackEndpoint, durationMs: 40000, forceSeamlessAutotransition: false
    });
    assert.equal(result.headers.etag, undefined);
  }
  await request('/youtubei/v1/browse', { body: { browseId: 'FEhistory', context } });
  assert.deepEqual(upstreamBody.context, context);
  const player = await request('/youtubei/v1/player', { body: { context } });
  assert.equal(upstreamBody.context.client.chipset, undefined);
  assert.deepEqual(JSON.parse(player.body), tile);
});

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
  const preference = new Map([['ytaf-configuration', '{"forcePreviews":"force_on"}']]);
  const localStorage = { getItem: (key) => preference.get(key), setItem: (key, value) => preference.set(key, value) };
  const document = { documentElement: { classList: { add() {} } } };
  vm.runInNewContext(script, { window, navigator, URL, Headers, localStorage, document });
  assert.equal(preference.get('yt.leanback.default::inline-playback-enabled'), '{"data":true}');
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

test('preview capability follows TV grids and continuations without changing playback requests', async (t) => {
  const tv = { client: {clientName:'TVHTML5',deviceMake:'Generic',chipset:'fixture'} };
  const expected = { client: {clientName:'TVHTML5',deviceMake:'LG',chipset:'o18'} };
  const watchEndpoint = {videoId:'fixture'};
  const command = {
    playbackEndpoint:{watchEndpoint},durationMs:40000,
    autotransitionDelayMs:39000,forceSeamlessAutotransition:true
  };
  const card = {onSelect:{watchEndpoint},onFocusCommand:{startInlinePlaybackCommand:command}};
  const response = {card};
  let upstream;
  t.mock.method(globalThis,'fetch',async (_url, init)=>{
    upstream = JSON.parse(init.body);
    return new Response(JSON.stringify(response));
  });
  const capable = [
    ['/youtubei/v1/search',{query:'fixture'}],
    ['/youtubei/v1/search',{continuation:'fixture'}],
    ['/youtubei/v1/browse',{continuation:'fixture'}],
    ['/youtubei/v1/browse',{browseId:'FEsubscriptions'}],
    ['/youtubei/v1/browse',{browseId:'UCtyjKSJa-3kMbCSjjOCLq2A'}]
  ];
  for (const [url, body] of capable) {
    const result = await request(url,{body:{...body,context:tv}});
    assert.deepEqual(upstream.context,expected);
    const {card:edited} = JSON.parse(result.body);
    assert.deepEqual(edited.onSelect,card.onSelect);
    assert.deepEqual(edited.onFocusCommand.startInlinePlaybackCommand,{
      playbackEndpoint:command.playbackEndpoint,durationMs:40000,forceSeamlessAutotransition:false
    });
  }
  for (const endpoint of ['player','next']) {
    await request('/youtubei/v1/'+endpoint,{body:{context:tv,videoId:'fixture'}});
    assert.equal(upstream.context.client.chipset,'fixture');
  }
  await request('/youtubei/v1/browse',{body:{context:tv,browseId:'FEhistory'}});
  assert.deepEqual(upstream.context,tv);
  const web = {client:{clientName:'WEB',deviceMake:'Generic'}};
  await request('/youtubei/v1/search',{body:{context:web,query:'fixture'}});
  assert.deepEqual(upstream.context,web);
});

test('playlist rows drop inline playback while keeping OK and other focus commands', async (t) => {
  const watchEndpoint = {videoId:'fixture'};
  const tileRenderer = {onSelect:{watchEndpoint},onFocusCommand:{
    startInlinePlaybackCommand:{playbackEndpoint:{watchEndpoint},autotransitionDelayMs:39000},
    updateActivePanelCommand:{}
  }};
  let payload = {tileRenderer};
  t.mock.method(globalThis,'fetch',async ()=>new Response(JSON.stringify(payload)));
  const context = {client:{clientName:'TVHTML5'}};
  const explicit = await request('/youtubei/v1/browse',{body:{context,browseId:'VLWL'}});
  const withoutPreview = {onSelect:{watchEndpoint},onFocusCommand:{updateActivePanelCommand:{}}};
  assert.deepEqual(JSON.parse(explicit.body),{tileRenderer:withoutPreview});

  payload = {
    continuationContents:{playlistVideoListContinuation:{contents:[{tileRenderer}]}},
    adjacent:{tileRenderer}
  };
  const continuation = await request('/youtubei/v1/browse',{body:{context,continuation:'fixture'}});
  const data = JSON.parse(continuation.body);
  assert.deepEqual(data.continuationContents.playlistVideoListContinuation.contents,[{tileRenderer:withoutPreview}]);
  assert.equal(data.adjacent.tileRenderer.onFocusCommand.startInlinePlaybackCommand.forceSeamlessAutotransition,false);
});
