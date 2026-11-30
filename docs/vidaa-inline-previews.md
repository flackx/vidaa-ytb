# VIDAA inline previews

**Home tile previews.** The bootstrap applies the saved Force Previews preference before YouTube starts. For the initial TVHTML5 Home feed, identified by parameterless `default` or `FEwhat_to_watch`, the proxy sets the device make and chipset to LG and o18 in the request body. This makes YouTube return its native inline preview commands. Keep the device fields scoped to Home browse requests. [Upstream issue #125](https://github.com/NicholasBly/youtube-webos/issues/125)

**Full-screen playback by selection.** Browse and search responses preserve the inline preview, clip duration, preview endpoint, and tile selection action. They omit the inline command's `autotransitionDelayMs` and turn off `forceSeamlessAutotransition`. Check these fields after major YouTube TV updates.

Run the focused checks with `node --test bench/vidaa-inline-previews-test.mjs`. On VIDAA, focus a regular Home tile for at least 45 seconds, check that the clip stays inline, and press OK to verify that explicit selection still opens full-screen playback.
