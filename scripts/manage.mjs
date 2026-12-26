import { parseArgs } from "node:util";
import { homedir, tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { upstream } from "./sources.mjs";
import { prepare, verify, checkHost } from "./profile.mjs";
import { stageManager } from "./panel.mjs";
import { activate, locked, plan, rollback, manager, digest } from "./install.mjs";

process.umask(0o077);
function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      "agent-dir": { type: "string" },
      "dry-run": { type: "boolean" },
      replace: { type: "boolean" },
    },
  });
  const [cmd] = positionals;
  if (positionals.length !== 1 || !["install", "rollback", "verify", "upstream", "panel"].includes(cmd))
    throw Error("Expected install, rollback, verify or upstream");
  if (cmd !== "install" && (values["dry-run"] || values.replace))
    throw Error("Install flags only apply to install");
  if (cmd === "upstream") return upstream();
  const agent = resolve(
    values["agent-dir"] ?? (process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi/agent")),
  );
  if (agent === dirname(agent) || agent === homedir() || values["agent-dir"] === "")
    throw Error("Unsafe profile directory");
  console.log("Pi profile:", agent);
  if (cmd === "verify") return verify(agent);
  if (cmd === "rollback") return locked(agent, () => rollback(agent));
  checkHost();
  const dry = values["dry-run"];
  const install = () => {
    const temp = mkdtempSync(join(dry ? tmpdir() : agent, ".extensions-build-"));
    try {
      if (cmd === "panel") {
        verify(agent);
        stageManager(temp, agent);
        const before = digest(join(agent, manager)),
          after = digest(join(temp, manager));
        if (before !== after) activate(agent, temp, [{ name: manager, before, after }]);
        return console.log("Panel manager ready.");
      }
      const stage = prepare(temp);
      stageManager(stage);
      verify(stage);
      const changes = plan(agent, stage);
      for (const { name, before } of changes) console.log(before ? "Replace" : "Add", name);
      if (dry) return console.log("Dry run complete. Profile unchanged.");
      if (!changes.length) {
        verify(agent);
        return console.log("Already installed. No changes.");
      }
      if (!values.replace && changes.some((c) => c.before && c.name !== "settings.json"))
        throw Error("Existing code differs. Inspect changes and use --replace to back it up and replace it.");
      activate(agent, stage, changes);
      console.log("Installed. Restart Pi.");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  };
  return dry ? install() : locked(agent, install);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
