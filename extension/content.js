// Runs on youtube.com. When a sync is due, it reads your history and subscriptions pages
// (as you, in this browser) and hands what it found to the background script.
(function () {
  "use strict";

  const ext = globalThis.browser ?? globalThis.chrome;

  const TIMEOUT_MS = 20 * 1000; // for each page

  // Same-origin requests from here carry your YouTube cookies, so YouTube sees you signed in.
  async function read(path) {
    try {
      const response = await fetch(new URL(path, location.origin).href, {
        credentials: "include",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return response.ok ? BYParse.extractInitialData(await response.text()) : null;
    } catch (error) {
      return null;
    }
  }

  async function run() {
    const [history, channels] = await Promise.all([read("/feed/history"), read("/feed/channels")]);
    const now = new Date();
    try {
      return await ext.runtime.sendMessage({
        type: "sync",
        history: history ? BYParse.historyItems(history, now) : null,
        channels: channels ? BYParse.channelList(channels) : null,
      });
    } catch (error) {
      return { error: `Sync failed: ${error.message || error}` };
    }
  }

  // "Sync now" from the extension's page runs it at once in an open YouTube tab. The answer
  // goes through sendResponse, which Chrome needs (see lib/compat.js).
  ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type !== "runSync") return false;
    run().then(sendResponse);
    return true;
  });

  if (window.top === window) {
    ext.runtime.sendMessage({ type: "due" }).then((due) => (due ? run() : null));
  }
})();
