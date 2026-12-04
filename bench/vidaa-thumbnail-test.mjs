import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import fs from 'node:fs';
import proxy from '../api/proxy.js';

function request(url, method = 'GET') {
  const headers = new Headers();
  const response = {
    setHeader: (name, value) => headers.set(name, value),
    end(body) { this.body = body; },
    headers
  };
  return proxy({ url, method, headers: {} }, response).then(() => response);
}

test('VIDAA starts the thumbnail hook ahead of the YouTube bootstrap', async (t) => {
  const body = '<head></head><body><script src="/s/_/kabuki/_/js/base.js"></script></body>';
  t.mock.method(globalThis, 'fetch', async () => new Response(body));
  const result = await request('/tv');
  const html = result.body;
  assert.ok(html.indexOf('vidaaThumbnailStart.js') >= 0);
  assert.ok(html.indexOf('vidaaThumbnailStart.js') < html.indexOf('src="/s/_/kabuki/_/js/base.js"'));
  assert.ok(html.indexOf('src="/s/_/kabuki/_/js/base.js"') < html.indexOf('vidaaUserScript.js'));
});

test('image HEAD keeps the upstream image length without a response body', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, {
    headers: { 'content-type': 'image/jpeg', 'content-length': '65324' }
  }));
  const path = '/cors-bypass/' + encodeURIComponent('https://i.ytimg.com/vi/fixture/maxresdefault.jpg');
  const result = await request(path, 'HEAD');
  assert.equal(result.headers.get('content-length'), '65324');
  assert.equal(result.body, undefined);
});

test('saved quality, legacy cache migration, and mixed thumbnail formats', async () => {
  const code = fs.readFileSync(new URL('../src/thumbnail-quality.js', import.meta.url), 'utf8')
    .replace(/^import .*$/m, '').replaceAll('export function ', 'function ');
  const cache = new Map([['ytaf-thumb-quality', 'fixture:2,known:5']]);
  const requests = [];
  const idle = [];
  const context = {
    configRead: (key) => key === 'upgradeThumbnails',
    configAddChangeListener() {},
    document: { addEventListener() {} },
    window: {
      addEventListener() {},
      requestIdleCallback(callback) { idle.push(callback); return idle.length; },
      localStorage: { getItem: (key) => cache.get(key) ?? null, setItem: (key, value) => cache.set(key,value) }
    },
    setTimeout() { return 1; },
    clearTimeout() {},
    XMLHttpRequest: class {
      open(method, url) { this.url = url; requests.push([method, url]); }
      getResponseHeader() { return this.length; }
      send() {
        this.status = this.url.includes('/missing/') ? 404 : this.url.includes('/transient/') ? 503 : 200;
        this.length = '65324';
        this.onload();
      }
    }
  };
  vm.createContext(context);
  vm.runInContext(code, context);
  const fixture = { url: '//i9.ytimg.com/vi_webp/fixture/mqdefault.webp' };
  const known = { url: 'https://i.ytimg.com/vi/known/hqdefault.jpg' };
  const alreadyCanonical = { url: 'https://i.ytimg.com/vi/lazy/hqdefault.jpg' };
  const untouched = { url: 'https://i.ytimg.com/vi/custom/hq720_2.jpg' };
  const lockup = { contentImage: { thumbnailViewModel: { image: { sources: [fixture, untouched, alreadyCanonical] } } },
    rendererContext: { commandContext: { onLongPress: { innertubeCommand: { showMenuCommand: { thumbnail: { thumbnails: [known] } } } } } } };
  const data = { contents: { sectionListRenderer: { contents: [{ lockupViewModel: lockup }] } } };
  assert.equal(context.upgradeResponseThumbnails(data, 'SEARCH'), 2);
  assert.match(fixture.url, /hqdefault\.jpg$/);
  assert.match(known.url, /maxresdefault\.jpg$/);
  assert.match(untouched.url, /hq720_2\.jpg$/);
  idle.shift()();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests, [
    ['HEAD', 'https://i.ytimg.com/vi/fixture/maxresdefault.jpg'],
    ['HEAD', 'https://i.ytimg.com/vi/lazy/maxresdefault.jpg']
  ]);
  assert.match(fixture.url, /maxresdefault\.jpg$/);
  assert.match(alreadyCanonical.url, /maxresdefault\.jpg$/);
  context.upgradeResponseThumbnails(data, 'SEARCH');
  assert.equal(requests.length, 2);

  const missing = { url: 'https://i.ytimg.com/vi/missing/hqdefault.jpg' };
  const transient = { url: 'https://i.ytimg.com/vi/transient/hqdefault.jpg' };
  const more = { contents: { sectionListRenderer: { contents: [{
    videoRenderer: { thumbnail: { thumbnails: [missing, transient] } }
  }] } } };
  context.upgradeResponseThumbnails(more, 'SEARCH');
  idle.shift()();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(missing.url, /hqdefault\.jpg$/);
  assert.match(transient.url, /hqdefault\.jpg$/);
  context.saveCache();
  assert.match(cache.get('ytaf-thumb-quality-v2'), /missing:2/);
  assert.doesNotMatch(cache.get('ytaf-thumb-quality-v2'), /transient:/);
});

test('verified thumbnails update on-screen backgrounds and responsive images without a reload', () => {
  const code = fs.readFileSync(new URL('../src/thumbnail-quality.js', import.meta.url), 'utf8')
    .replace(/^import .*$/m, '').replaceAll('export function ', 'function ');
  const base = 'https://i.ytimg.com/vi/fixture/';
  const low = base + 'hqdefault.jpg';
  const high = base + 'maxresdefault.jpg';
  const background = { tagName: 'DIV', style: { backgroundImage: 'url("' + low + '")' } };
  const makeImage = (source) => {
    const attributes = new Map([['src', low], ['srcset', source]]);
    const changes = [];
    return {
      tagName: 'IMG', currentSrc: low, changes,
      getAttribute: name => attributes.get(name) ?? null,
      setAttribute(name, value) { attributes.set(name, value); changes.push([name, value]); }
    };
  };
  const responsive = makeImage(low + ' 480w, ' + base + 'sddefault.jpg 640w');
  const custom = makeImage(low + ' 480w, ' + base + 'hq720_2.jpg 1280w');
  const document = { addEventListener() {}, querySelectorAll: () => [background,responsive,custom] };
  const context = vm.createContext({
    configRead: key => key === 'upgradeThumbnails', configAddChangeListener() {},
    document, window: { addEventListener() {}, localStorage: { getItem: () => null } },
    setTimeout() { return 1; }, clearTimeout() {}
  });
  vm.runInContext(code,context);
  vm.runInContext("pendingPromotions.set('fixture', 5); runPromotionSweep(); runPromotionSweep();",context);
  assert.equal(background.style.backgroundImage, 'url("' + high + '"), url("' + low + '")');
  assert.deepEqual(responsive.changes,[['srcset',high],['src',high]]);
  assert.deepEqual(custom.changes,[]);
});

test('VIDAA returns the best CDN derivative in one browser response', async (t) => {
  const calls = [];
  const image = Buffer.alloc(8000);
  image[0] = 0xff;
  image[1] = 0xd8;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(url);
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers, undefined);
    if (url.endsWith('maxresdefault.jpg')) return new Response(null, {status:404});
    return new Response(image, {headers:{'content-type':'image/jpeg'}});
  });
  const result = await request('/__vidaa_thumbnail/AbCdEf_1234.jpg');
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body, image);
  assert.equal(result.headers.get('cache-control'), 'private, max-age=86400');
  assert.deepEqual(calls, [
    'https://i.ytimg.com/vi/AbCdEf_1234/maxresdefault.jpg',
    'https://i.ytimg.com/vi/AbCdEf_1234/hq720.jpg'
  ]);
  assert.equal((await request('/__vidaa_thumbnail/not-valid.jpg')).statusCode,404);
  assert.equal(calls.length,2);
});

test('VIDAA resolves cached tile backgrounds before they are assigned', () => {
  const clean = code => code.replace(/^import .*$/m, '').replaceAll('export function ', 'function ');
  const quality = clean(fs.readFileSync(new URL('../src/thumbnail-quality.js', import.meta.url), 'utf8'));
  const early = clean(fs.readFileSync(new URL('../src/vidaa-thumbnail-start.js', import.meta.url), 'utf8'));
  class Style {
    set backgroundImage(value) { this.background = value; }
    setProperty(name, value) { this[name] = value; }
  }
  const context = vm.createContext({
    configRead: key => key === 'upgradeThumbnails', configAddChangeListener() {},
    document: { addEventListener() {} }, CSSStyleDeclaration: Style,
    URL, atob,
    window: { addEventListener() {}, __VIDAA_THUMBNAIL_RESOLVER__: true,
      location: { origin: 'http://vidaa.example' }, localStorage: { getItem: () => null } },
    setTimeout() { return 1; }, clearTimeout() {}
  });
  vm.runInContext(quality + early, context);
  const original = 'https://i.ytimg.com/vi/AbCdEf_1234/hqdefault.jpg';
  const custom = 'https://i.ytimg.com/vi/AbCdEf_1234/hq720_2.jpg';
  const expected = 'url("http://vidaa.example/__vidaa_thumbnail/AbCdEf_1234.jpg")';
  const style = new Style();
  style.backgroundImage = 'url("' + original + '")';
  assert.equal(style.background, expected);
  style.setProperty('background-image', 'url(' + original + ')');
  assert.equal(style['background-image'], expected);
  style.backgroundImage = 'url("' + custom + '")';
  assert.equal(style.background, 'url("' + custom + '")');
  const resize = width => Buffer.from([250,134,178,155,1,3,8,(width & 127) | 128,width >> 7]).toString('base64url');
  style.backgroundImage = 'url("' + custom + '?sqp=' + resize(320) + '")';
  assert.equal(style.background, expected);
  const larger = custom + '?sqp=' + resize(720);
  style.backgroundImage = 'url("' + larger + '")';
  assert.equal(style.background, 'url("' + larger + '")');
});

test('VIDAA reuses the largest original URL for each custom thumbnail variant', () => {
  const code = fs.readFileSync(new URL('../src/thumbnail-quality.js', import.meta.url), 'utf8')
    .replace(/^import .*$/m, '').replaceAll('export function ', 'function ');
  const ctx = vm.createContext({
    configRead: key => key === 'upgradeThumbnails', configAddChangeListener() {},
    document: { addEventListener() {} },
    window: { addEventListener() {}, __VIDAA_THUMBNAIL_RESOLVER__: true, location: { origin: 'http://vidaa.example' }, localStorage: { getItem: () => null } },
    setTimeout() { return 1; }, clearTimeout() {}
  });
  vm.runInContext(code, ctx);
  const base = 'https://i.ytimg.com/vi/AbCdEf_1234/hq720_custom_';
  const low = { width: 360, url: base + '2.jpg?sqp=originalSmall' };
  const high = { width: 720, url: base + '2.jpg?sqp=originalLarge' };
  const other = { width: 720, url: base + '1.jpg?sqp=differentArtwork' };
  assert.equal(ctx.upgradeContainer({ sources: [low, high, other] }), 1);
  assert.equal(low.url, high.url);
  assert.equal(other.url, base + '1.jpg?sqp=differentArtwork');
  const onlySmall = { width: 320, url: base + '3.jpg?sqp=singleSmallVariant' };
  assert.equal(ctx.upgradeContainer({ sources: [onlySmall] }), 1);
  assert.equal(onlySmall.url, 'http://vidaa.example/__vidaa_thumbnail/AbCdEf_1234.jpg');
});
