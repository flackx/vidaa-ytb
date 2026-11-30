# VIDAA watch history

**Watch history and progress.** The TV bootstrap associates Bearer authorization from the player request with the video ID and the playback nonce when supplied. It only reuses this authorization for matching same-origin watchtime and playback reports within one hour. The proxy sends those reports to the fixed YouTube origin, rejects upstream redirects, and marks the response private and non-cacheable. Keep the association in page memory and keep credential values out of diagnostics. A successful stats response alone does not establish an account history update. [Related TizenTube investigation](https://github.com/reisxd/TizenTube/pull/749)

Run the focused checks with `node --test bench/vidaa-history-test.mjs`. On a signed-in VIDAA TV, play a previously unwatched video, exit playback, and check that History and playback progress update on another device signed into the same account.
