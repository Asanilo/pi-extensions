import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const instructionsPath = join(homedir(), ".pi", "agent", "deepseek-instructions.md");

const isDeepSeek = /(?:^|\/)deepseek(?:[-.:/]|$)/i;

export default function deepseekInstructions(pi: ExtensionAPI) {
  pi.on("before_agent_start", async (event, ctx) => {
    const model = ctx.model;
    if (!model || (!isDeepSeek.test(model.id) && !isDeepSeek.test(model.provider))) return;

    const files = event.systemPromptOptions.contextFiles;
    if (files.some((file) => file.path === instructionsPath)) return;

    try {
      const content = await readFile(instructionsPath, "utf8");
      if (content.trim()) files.unshift({ path: instructionsPath, content });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  });
}
