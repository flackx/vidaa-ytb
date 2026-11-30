import assert from 'node:assert/strict';
import test from 'node:test';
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
