// Helpers for running the composer on your own Ollama server instead of `agy`.

export const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';

// Accepts what people actually type: "my-server", "my-server:11434", "https://host/v1/".
export function normalizeOllamaUrl(input) {
  const text = String(input || '').trim();
  if (!text) return DEFAULT_OLLAMA_URL;
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  let url;
  try {
    url = new URL(hasScheme ? text : `http://${text}`);
  } catch {
    throw new Error(`Not a valid Ollama address: ${text}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('The Ollama address must start with http:// or https://');
  }
  if (url.username || url.password) {
    throw new Error('Leave user names and passwords out of the Ollama address.');
  }
  // A bare host means a stock Ollama server. A typed scheme keeps its own default port.
  if (!url.port && !hasScheme) url.port = '11434';
  const base = url.pathname.replace(/\/+$/, '').replace(/\/(?:api|v1)$/, '');
  return `${url.origin}${base}`;
}

// Lists the models that can call tools. Never throws: the setup screen shows `error`.
export async function probeOllama(address, { timeoutMs = 4000 } = {}) {
  let url = '';
  try {
    url = normalizeOllamaUrl(address);
    const res = await fetch(`${url}/api/tags`, {
      redirect: 'error', // Only talk to the address the user typed.
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`the server answered ${res.status}`);
    const { models } = await res.json();
    if (!Array.isArray(models)) throw new Error('that address is not an Ollama server');
    const names = models
      // Older Ollama versions do not report capabilities. Offer those models too.
      .filter((m) => !Array.isArray(m.capabilities) || m.capabilities.includes('tools'))
      .map((m) => m.name)
      .sort((a, b) => a.localeCompare(b));
    return names.length
      ? { ok: true, url, models: names, error: null }
      : { ok: false, url, models: [], error: `No model on ${url} supports tools.` };
  } catch (err) {
    if (!url) return { ok: false, url, models: [], error: err.message };
    const why = err.name === 'TimeoutError'
      ? 'no answer'
      : err instanceof SyntaxError
        ? 'that address is not an Ollama server'
        : err.cause?.code || err.cause?.message || err.message;
    return { ok: false, url, models: [], error: `Could not reach Ollama at ${url} (${why}).` };
  }
}
