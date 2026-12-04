# VIDAA inline previews

**TV feed previews.** The bootstrap applies the saved Force Previews preference before YouTube starts. The proxy supplies the LG and o18 capability fields on TVHTML5 Home, Search, Subscriptions, and channel feeds, including paginated requests. YouTube supplies the playback command for each eligible tile. [Upstream issue #125](https://github.com/NicholasBly/youtube-webos/issues/125)

**Full-screen playback by selection.** Browse and search responses preserve the inline preview, clip duration, preview endpoint, and tile selection action. They omit the inline command's `autotransitionDelayMs` and turn off `forceSeamlessAutotransition`. Playlist rows drop their preview command while keeping the normal selection action. Those rows can play unseen video behind the page. [Upstream issue #227](https://github.com/NicholasBly/youtube-webos/issues/227)

Run the focused checks with `node --test bench/vidaa-inline-previews-test.mjs`. On VIDAA, test a later Home row, a Search result, and a channel tile. Focus a regular tile for at least 45 seconds, check that the clip stays inline, and press OK to verify that explicit selection still opens full-screen playback.
