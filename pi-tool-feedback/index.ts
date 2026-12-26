import type { ExtensionAPI, ToolResultEvent } from "@earendil-works/pi-coding-agent";

const ERROR_HEAD_BYTES = 1024;
const DIFF_LIMIT = 3000;

// Keep the first diagnostic and the final status. Avoid cutting a surrogate pair.
function excerpt(text: string, limit: number, marker: string) {
  if (text.length <= limit) return text;
  const head = Math.floor(limit / 3);
  const tail = text.length - limit + head;
  const left = text.lastIndexOf("\n", head);
  const right = text.indexOf("\n", tail);
  const a = left > head / 2 ? left : head;
  const b = right >= tail && right - tail < head ? right + 1 : tail;
  return text.slice(0, a).replace(/[\uD800-\uDBFF]$/, "") +
    "\n[" + marker + "]\n" + text.slice(b).replace(/^[\uDC00-\uDFFF]/, "");
}

function progress(text: string) {
  if (!text.includes("\r")) return text;
  return text.split("\n").map(line => {
    // Collapse only bare counters. Text next to a number may be a diagnostic.
    const frames = line.replace(/\r$/, "").split("\r");
    if (frames.length < 2) return line;
    if (frames.every(s => /^\s*\d+(?:\.\d+)?\s*%\s*$/.test(s))) return frames.at(-1)!;
    const denom = /^\s*\d+\s*\/\s*(\d+)\s*$/.exec(frames[0])?.[1];
    if (denom && frames.every(s => /^\s*\d+\s*\/\s*(\d+)\s*$/.exec(s)?.[1] === denom))
      return frames.at(-1)!;
    return line;
  }).join("\n");
}

function shellText(event: ToolResultEvent, text: string) {
  const data = event.structuredContent;
  if (!data || typeof data !== "object" || !("output" in data) ||
      typeof data.output !== "string" || typeof data.exit_code !== "number") return text;
  const details = event.details as {
    fullOutputPath?: string;
    truncation?: { truncated?: boolean; content?: string };
  } | undefined;
  const file = details?.fullOutputPath;
  const tail = details?.truncation?.content;
  const suffix = data.exit_code ? "\n\nCommand exited with code " + data.exit_code : "";
  let result = text;
  if (details?.truncation?.truncated) {
    // Keep the entire original tail, range, path and exit status. Only add context
    // to native failed results. Never read a path or undo an earlier text filter.
    if (data.exit_code && file && tail && text.startsWith(tail + "\n\n[Showing ") &&
        text.endsWith("Full output: " + file + "]" + suffix) &&
        (data.truncated === false || (data.truncated === true && data.full_output_path === file))) {
      // Pi may retain the final newline when its rolling buffer was clipped.
      const output = data.output.endsWith(tail) ? data.output : data.output.replace(/\n$/, "");
      if (output.endsWith(tail) && output.length > tail.length) {
        const beforeTail = output.slice(0, Math.min(ERROR_HEAD_BYTES, output.length - tail.length));
        const bytes = Buffer.from(beforeTail).subarray(0, ERROR_HEAD_BYTES);
        const head = new TextDecoder().decode(bytes, {stream: true});
        if (head.trim()) result = "[Start of failed command output]\n" + head + "\n[Pi tail follows]\n" + text;
      }
    }
  } else if (!data.truncated && text === data.output + suffix) {
    result = progress(data.output) + suffix;
  }
  if (typeof data.wall_time_seconds === "number" && data.wall_time_seconds >= 30)
    result += "\n[took " + data.wall_time_seconds + "s]";
  return result;
}

export function feedback(event: ToolResultEvent) {
  if (event.parentToolCallId || (event.isError && event.toolName !== "bash")) return;
  const first = event.content[0];
  if (first?.type !== "text") return;
  const { path, content } = event.input;
  const original = first.text;
  let text = original;
  if (event.toolName === "bash" && event.content.length === 1) {
    text = shellText(event, original);
  } else if (typeof path === "string") {
    if (event.toolName === "read" && original.startsWith("Read image file [") &&
        event.content.some(c => c.type === "image")) {
      text = "Image " + JSON.stringify(path) + " " + original.slice("Read image file ".length);
    } else if (event.toolName === "edit" && original.startsWith("Successfully replaced ")) {
      const diff = (event.details as {diff?: string} | undefined)?.diff;
      if (typeof diff === "string" && diff) text += "\n" + excerpt(diff, DIFF_LIMIT, "diff abbreviated");
    } else if (event.toolName === "write" && typeof content === "string" &&
               original === "Successfully wrote to " + path) {
      const lines = (content.match(/\n/g)?.length ?? 0) + Number(!!content && !content.endsWith("\n"));
      text += " (" + lines + " lines, " + Buffer.byteLength(content) + " bytes)";
    }
  }
  if (text === original) return;
  return { content: [{ ...first, text }, ...event.content.slice(1)], structuredContent: event.structuredContent };
}

export default function toolFeedback(pi: ExtensionAPI) {
  if (process.env.PI_TOOL_FEEDBACK === "0") return;
  pi.on("tool_result", feedback);
  if (process.env.PI_DEEPSEEK_GUIDANCE !== "1") return;
  pi.on("before_agent_start", (event, ctx) => {
    if (!ctx.model || !/(?:^|\/)deepseek(?:[-.:/]|$)/i.test(ctx.model.id)) return;
    const opts = event.systemPromptOptions;
    const visible = (name: string) => opts.selectedTools.includes(name) && !opts.hiddenTools.includes(name);
    const add = (rule: string) => {
      if (!opts.promptGuidelines.includes(rule)) opts.promptGuidelines.push(rule);
    };
    if (visible("edit")) add("小范围修改已读文件时，优先用 edit，按文件合并互不重叠的 edits。检查返回的 diff，只有需要更多上下文时再回读。避免用 shell 拼接替换脚本。");
    if (visible("codemode")) add("已有两个或更多互不依赖的读取或验证任务时，优先用 codemode 批量调用已注册工具，用 Promise.allSettled 收集结果，输出必要证据并报告失败。单项任务直接调工具，有依赖的步骤按顺序执行。");
  });
}
