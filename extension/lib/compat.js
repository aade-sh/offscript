// The one place that knows which browser this is. Firefox has `browser`, Chrome has
// `chrome`; both return promises in Manifest V3.
export const ext = globalThis.browser ?? globalThis.chrome;

// Answer messages from the extension's pages and content scripts. handler(message) returns
// the answer (or a promise of it), or undefined for messages it does not handle.
//
// Chrome sends an answer only through sendResponse, after the listener returns true;
// returning a promise is not enough there. Firefox accepts this form too.
export function onMessage(handler) {
  ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const answer = handler(message, sender);
    if (answer === undefined) return false;
    Promise.resolve(answer).then(sendResponse, (error) => sendResponse({ error: String((error && error.message) || error) }));
    return true;
  });
}
