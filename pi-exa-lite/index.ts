import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { search, readPage } from "./exa.js";

export default function exaLite(pi: ExtensionAPI) {
  pi.registerTool({
    name: "web_search_exa",
    label: "Exa Search",
    description: "Search the public web. Use sufficient snippets directly. Never send private data.",
    parameters: Type.Object({
      query: Type.String({ minLength: 1, maxLength: 4096 }),
      numResults: Type.Optional(Type.Integer({ minimum: 1, maximum: 8 })),
    }),
    async execute(_id, params, signal) {
      return search(params, signal);
    },
  });
  pi.registerTool({
    name: "web_fetch_exa",
    label: "Exa Excerpts",
    description: "Send a public URL to Exa for relevant excerpts. For full originals prefer web_fetch when available.",
    parameters: Type.Object({
      url: Type.String(),
      query: Type.Optional(Type.String({ maxLength: 4096 })),
    }),
    async execute(_id, params, signal) {
      return readPage(params, signal);
    },
  });
}
