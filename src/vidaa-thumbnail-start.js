import { thumbnailHookRequired, upgradeResponseThumbnails } from './thumbnail-quality.js';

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
