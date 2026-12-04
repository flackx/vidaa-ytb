import { resolveVidaaThumbnailUrl, thumbnailHookRequired, upgradeResponseThumbnails } from './thumbnail-quality.js';

// Kabuki's first response can arrive before the full userscript runs.
if (thumbnailHookRequired()) {
  const parse = JSON.parse;
  const earlyParse = function (text, reviver) {
    const data = parse.call(this, text, reviver);
    if (typeof text !== 'string' || text.length < 500 || !data ||
        typeof data !== 'object' || (!data.responseContext && !data.continuationContents)) return data;
    const content = data.contents?.tvBrowseRenderer?.content;
    if (!content && !data.continuationContents) return data;
    const type = content?.tvSecondaryNavRenderer ? 'BROWSE_TABS' : content ? 'HOME_BROWSE' : 'CONTINUATION';
    try { upgradeResponseThumbnails(data, type); } catch { /* Leave the response usable. */ }
    return data;
  };
  JSON.parse = earlyParse;
  window.__finishVidaaThumbnailBootstrap = () => {
    if (JSON.parse === earlyParse) JSON.parse = parse;
    delete window.__finishVidaaThumbnailBootstrap;
  };
}

// Cached or dynamically created tiles can bypass JSON.parse. Resolve their
// background URL before it reaches the browser's image loader.
if (window.__VIDAA_THUMBNAIL_RESOLVER__ && typeof CSSStyleDeclaration !== 'undefined') {
  const styles = CSSStyleDeclaration.prototype;
  const rewriteBackground = value => {
    if (typeof value !== 'string' || value.indexOf('.ytimg.com/vi') === -1) return value;
    return value.replace(/url\(\s*(["']?)([^"')\s]+)\1\s*\)/gi, (whole, quote, url) => {
      const resolved = resolveVidaaThumbnailUrl(url);
      return resolved === url ? whole : 'url("' + resolved + '")';
    });
  };
  const property = Object.getOwnPropertyDescriptor(styles, 'backgroundImage');
  if (property?.configurable && typeof property.set === 'function') {
    Object.defineProperty(styles, 'backgroundImage', {
      ...property,
      set(value) { property.set.call(this, rewriteBackground(value)); }
    });
  }
  const setProperty = styles.setProperty;
  if (typeof setProperty === 'function') {
    styles.setProperty = function (name, value, priority) {
      return setProperty.call(this, name, name === 'background-image' ? rewriteBackground(value) : value, priority);
    };
  }
}
