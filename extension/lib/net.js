// Plain requests to YouTube's public pages, with a few retries.
//
// No cookies are sent (credentials: "omit"): the feeds are public, and requests made in
// the background should not act as your signed-in account.

const ATTEMPTS = 3;
const TIMEOUT_MS = 15 * 1000;
const MARGIN = 4096;
const LIMIT = 4_000_000;

// { status, text }. A dropped or timed-out connection gets another try; HTTP errors
// such as 404 do not, and come back as they are.
export async function getText(url, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetchImpl(url, request(timeoutMs));
      return { status: response.status, text: await response.text() };
    } catch (error) {
      if (attempt >= ATTEMPTS) throw error;
    }
  }
}

// The start of a large page: stops reading soon after `marker` appears.
export async function getStart(url, marker, { fetchImpl = fetch, timeoutMs = 30 * 1000 } = {}) {
  const response = await fetchImpl(url, request(timeoutMs));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return readUntil(response.body.getReader(), marker);
}

export async function readUntil(reader, marker) {
  const decoder = new TextDecoder();
  let text = "";
  while (text.length < LIMIT) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    text += decoder.decode(value, { stream: true });
    const index = text.indexOf(marker);
    if (index >= 0 && text.length >= index + MARGIN) break;
  }
  await reader.cancel();
  return text;
}

function request(timeoutMs) {
  return { credentials: "omit", headers: { "accept-language": "en" }, signal: AbortSignal.timeout(timeoutMs) };
}
