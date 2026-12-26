import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// Edit the prompt contributions only. pi-background still owns all four tools.
export default function backgroundPrompt(pi: ExtensionAPI) {
  pi.on("before_agent_start", ({ systemPromptOptions: opts }) => {
    const rules = opts.toolGuidelines;
    const owned = new Set(pi.getAllTools()
      .filter(t => t.sourceInfo.source === "npm:pi-background")
      .map(t => t.name));
    const visible = (name: string) => owned.has(name)
      && opts.selectedTools.includes(name) && !opts.hiddenTools.includes(name);

    if (visible("bash") && rules.bash) {
      rules.bash = rules.bash.map(line => {
        const match = /^A bash command still running after (\d+) seconds, or after its timeout if that is shorter, moves to the background/.exec(line);
        return match
          ? `Use bash for short commands. After ${match[1]}s or a shorter timeout, the command continues in the background and returns a job ID.`
          : line;
      });
    }

    const bg = rules.bg_run;
    if (!visible("bg_run") || !bg) return;
    // Keep any rules appended by other extensions. Leave unfamiliar versions alone.
    const start = bg.findIndex(s => s.startsWith("Use bg_run instead of bash for any command"));
    if (start < 0 || !bg[start + 9]?.startsWith("Unless the user explicitly asks otherwise, start long-running processes")) return;
    const replacement = [
      "Use bg_run for jobs expected to exceed 30s and for servers. Jobs start after other calls in the same reply. Keep output attached for logging and notifications.",
      "Set wake_on only for an event requiring action before exit. Exit code and log tail arrive automatically. Continue other work or end your turn. Avoid polling, sleeping and detached shell jobs.",
    ];
    if (visible("bg_status")) replacement.push("Use bg_status for on-demand progress checks.");
    if (visible("bg_kill")) replacement.push("Use bg_kill to stop a job.");
    bg.splice(start, 10, ...replacement);
  });
}
