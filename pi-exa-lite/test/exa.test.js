import test from "node:test";
import assert from "node:assert/strict";
import { search, readPage } from "../exa.js";

const result = text => ({ id: 1, jsonrpc: "2.0", result: { content: [{type: "text", text}] } });

test("search supplies objective and requests only the search tool", async t => {
  const fn = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://mcp.exa.ai/mcp?tools=web_search_exa");
    const body = JSON.parse(options.body);
    assert.equal(body.method, "tools/call");
    assert.deepEqual(body.params.arguments, {query:"docs", objective:"docs", numResults:3});
    return Response.json(result("ok"));
  });
  assert.equal((await search({query:" docs "})).content[0].text, "ok");
  assert.equal(fn.mock.callCount(), 1);
});

test("query, split UTF-8 SSE, unrelated messages, early return and output limit", async t => {
  let cancelled = false;
  t.mock.method(globalThis, "fetch", async (_, options) => {
    assert.deepEqual(JSON.parse(options.body).params.arguments, {
      urls: ["https://example.com/"], query: "hi", maxCharacters: 5000,
    });
    const raw = ": ping\r\n\r\ndata: {\"id\":2}\r\n\r\ndata: " + JSON.stringify(result("例" + "x".repeat(4998) + "🍋")) + "\r\n\r\n";
    const bytes = Buffer.from(raw);
    const i = bytes.indexOf("例") + 1;
    return new Response(new ReadableStream({
      start(c) { c.enqueue(bytes.subarray(0, i)); c.enqueue(bytes.subarray(i)); },
      cancel() { cancelled = true; },
    }), {headers: {"Content-Type":"text/event-stream"}});
  });
  const r = await readPage({url:"https://example.com/#section",query:"hi"});
  assert.ok(r.details.truncated && cancelled);
  assert.equal(r.content[0].text, "例" + "x".repeat(4998) + "\n[Excerpt truncated]");
});

test("errors are bounded, never retried, and do not echo the response body", async t => {
  const cases = [
    [new Response("private", {status:429}), /rate limited/],
    [new Response("private"), /Invalid Exa/],
    [Response.json({id:1, error:{message:"private"}}), /tool failed/],
    [Response.json({id:1, result:{isError:true}}), /tool failed/],
    [Response.json(result("")), /No Exa text/],
    [Response.json({...result("no"),id:2}), /No matching/],
    [new Response("x".repeat(1048577)), /too large/],
  ];
  for (const [response, pattern] of cases) {
    const mock = t.mock.method(globalThis, "fetch", async () => response);
    await assert.rejects(search({query:"docs"}), pattern);
    assert.equal(mock.mock.callCount(), 1);
    mock.mock.restore();
  }
});

test("invalid arguments and pre-cancelled calls stay offline", async t => {
  const fn = t.mock.method(globalThis, "fetch", () => assert.fail());
  for (const url of ["file:///x","http://localhost/","https://example.internal/","http://127.1/","http://[::1]/","https://user:pw@example.org","https://example.org/?api_key=dummy"])
    assert.throws(() => readPage({url}));
  assert.throws(() => search({query:"  "}));
  await assert.rejects(search({query:"docs"}, AbortSignal.abort()), {name:"AbortError"});
  assert.equal(fn.mock.callCount(), 0);
});
