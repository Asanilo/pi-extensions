import { isIP } from "node:net";

const limit = 5000;
const maxBytes = 1024 * 1024;

export function search({ query, numResults = 3 }, signal) {
  query = query.trim();
  if (!query || query.length > 4096 || !Number.isInteger(numResults) || numResults < 1 || numResults > 8)
    throw new Error("Expected a search query and 1–8 results.");
  return call("web_search_exa", { query, objective: query, numResults }, signal);
}

export function readPage({ url, query }, signal) {
  const u = new URL(url);
  const host = u.hostname.replace(/\.$/, "");
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password ||
      !host.includes(".") || isIP(host) || host.startsWith("[") ||
      /(?:^|\.)(localhost|local|internal|lan|home|test|invalid)$/.test(host) ||
      [...u.searchParams.keys()].some(k => /token|auth|signature|password|api[-_]?key|^key$|^sig$/i.test(k)))
    throw new Error("Use a public page URL without credentials.");
  u.hash = "";
  return call("web_fetch_exa", { urls: [u.href], query: query?.trim() || undefined, maxCharacters: limit }, signal);
}

// Exa's hosted endpoint currently accepts a single stateless tools/call.
// Keep the protocol surface small. No discovery, retries or persistent session.
async function call(name, args, signal) {
  const timeout = AbortSignal.timeout(15000);
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
  stop.throwIfAborted();
  const response = await fetch("https://mcp.exa.ai/mcp?tools=" + name, {
    method: "POST", redirect: "error", signal: stop,
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error("Exa HTTP " + response.status + (response.status === 429 ? " (rate limited)" : ""));
  }
  const sse = response.headers.get("content-type")?.includes("text/event-stream");
  let bytes = 0, buffer = "";
  const decoder = new TextDecoder();
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > maxBytes) throw new Error("Exa response too large.");
    buffer += decoder.decode(chunk, { stream: true });
    if (!sse) continue;
    const events = buffer.split(/\r?\n\r?\n/);
    buffer = events.pop();
    for (const event of events) {
      const result = decode(event, true);
      if (result) return result;
    }
  }
  const result = decode(buffer + decoder.decode(), sse);
  if (!result) throw new Error("No matching Exa response.");
  return result;
}

function decode(raw, sse) {
  const data = sse ? raw.split(/\r?\n/).filter(l => l.startsWith("data:")).map(l => l.slice(5)).join("\n") : raw;
  if (!data.trim()) return;
  let message;
  try { message = JSON.parse(data); } catch { throw new Error("Invalid Exa response."); }
  if (message.id !== 1) return;
  if (message.error || message.result?.isError) throw new Error("Exa tool failed. Try another source.");
  const text = message.result?.content?.filter(c => c.type === "text").map(c => c.text).join("\n").trim();
  if (!text) throw new Error("No Exa text returned.");
  const truncated = text.length > limit;
  const output = truncated ? text.slice(0, limit).replace(/[\uD800-\uDBFF]$/, "") + "\n[Excerpt truncated]" : text;
  return { content: [{ type: "text", text: output }], details: { truncated } };
}
