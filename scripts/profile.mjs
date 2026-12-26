import {
  cpSync,
  existsSync,
  mkdirSync,
  symlinkSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { hash, checkout, lookup, pins, root, run, json } from "./sources.mjs";

export const local = ["pi-exa-lite", "pi-web-lookup", "pi-skin/open-tui", "pi-skin/tidy", "pi-skin"].map(
  (n) => "./local/" + n,
);
export const packages = [...local, ...Object.keys(pins.npm).map((n) => "npm:" + n)];
export const source = (p) => (typeof p === "string" ? p : p?.source);
export const writeJson = (file, value) =>
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });

export function settings(current) {
  const list = current.packages ?? [];
  if (!Array.isArray(list) || list.some((p) => typeof source(p) !== "string"))
    throw Error("Invalid settings.packages");
  const conflicts = /^npm:(pi-web-access|pi-exa|pi-web-lookup|pi-open-tui|pi-tidy|pi-better-render)(@|$)/;
  for (const p of list) {
    const s = source(p);
    if (conflicts.test(s) || packages.some((n) => s.startsWith(n + "@")))
      throw Error("Resolve package conflict before installing: " + s);
  }
  const present = new Set(list.map(source));
  return {
    theme: "pi-slate",
    quietStartup: "header",
    tuiMode: "fullscreen",
    ...current,
    packages: [...list, ...packages.filter((n) => !present.has(n))],
  };
}

export function checkHost() {
  const actual = run(root, "pi", ["--version"]);
  if (actual !== pins.pi) throw Error("Expected Pi " + pins.pi + ", got " + actual);
}

export function prepare(temp, only, release = pins, base = root) {
  const stage = join(temp, "profile");
  mkdirSync(stage);
  const copy = (from, to) => {
    const dst = join(stage, to);
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(from, dst, { recursive: true });
  };
  for (const [name, item] of Object.entries(release.github)) {
    if (only && only !== name) continue;
    console.log("Preparing", name, item.ref.slice(0, 8));
    const dir = join(temp, name);
    checkout(dir, item, item.ref, base);
    if (name === "pi-skin") {
      run(dir, "bash", ["scripts/deploy.sh", "--install", "--agent-dir", stage], {
        timeout: 480000,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } else if (name === "pi-exa-lite") {
      run(dir, "node", ["--test", "test/exa.test.js"]);
      for (const file of ["index.ts", "exa.js", "package.json"])
        copy(join(dir, file), "local/" + name + "/" + file);
    } else if (name === "ask-user-question") {
      copy(join(dir, item.file), item.file);
    } else if (name === "pi-observational-memory") {
      for (const file of ["package.json", "LICENSE", "README.md", "agent", "src"])
        copy(join(dir, file), "extensions/" + name + "/" + file);
    } else throw Error("Unknown source " + name);
  }
  if (!only || only === "pi-web-lookup")
    lookup(join(stage, "local/pi-web-lookup"), release.lookup.version, release.lookup, base);
  for (const [name, path] of Object.entries(pins.extensions))
    if (!only || only === name) copy(join(base, path), "extensions/" + name);
  if (only) return stage;
  const npm = join(stage, "npm");
  mkdirSync(npm);
  writeJson(join(npm, "package.json"), { name: "pi-extensions", private: true, dependencies: pins.npm });
  run(npm, "npm", [
    "install",
    "--ignore-scripts",
    "--legacy-peer-deps",
    "--no-audit",
    "--no-fund",
    "--prefer-offline",
  ]);
  writeJson(join(stage, "settings.json"), settings({}));
  return stage;
}

export function verifyFiles(agent) {
  const expected = { ...pins.verifiedFiles };
  for (const [name, path] of Object.entries(pins.extensions))
    expected["extensions/" + name] = hash(readFileSync(join(root, path)));
  for (const [path, sha] of Object.entries(expected)) {
    const actual = hash(readFileSync(join(agent, path)));
    if (actual !== sha) throw Error("Extension drift: " + path + " (SHA-256 " + actual + ")");
  }
}

export function verify(agent) {
  checkHost();
  verifyFiles(agent);
  const conf = json(join(agent, "settings.json"));
  settings(conf);
  for (const p of packages)
    if (conf.packages?.filter((v) => source(v) === p).length !== 1)
      throw Error("Missing or duplicate package " + p);
  for (const [name, version] of Object.entries(pins.npm)) {
    if (json(join(agent, "npm/node_modules", name, "package.json")).version !== version)
      throw Error("Expected " + name + "@" + version);
  }
  if (readFileSync(join(agent, "local/pi-skin/.revision"), "utf8").trim() !== pins.github["pi-skin"].ref)
    throw Error("Pi Skin revision mismatch");
  probe(agent);
}

export function probe(agent, override) {
  const from = (name) => join(override?.path === name ? override.stage : agent, name);
  const files = [
    "extensions/ask-user-question.ts",
    "extensions/pi-observational-memory/src/index.ts",
    ...Object.keys(pins.extensions).map((n) => "extensions/" + n),
  ];
  for (const f of files) if (!existsSync(join(agent, f))) throw Error("Missing " + f);

  // Use the installed code, never the user's credentials, hooks, session history or model configuration.
  const home = mkdtempSync(join(tmpdir(), "pi-verify-"));
  try {
    const probe = join(home, "probe.ts");
    writeFileSync(
      probe,
      'import {writeFileSync} from "node:fs";export default function(pi){pi.on("session_start",()=>writeFileSync("tools.json",JSON.stringify(pi.getAllTools().map(t=>t.name))))}',
    );
    const isolated = join(home, ".pi/agent");
    mkdirSync(join(isolated, "extensions"), { recursive: true });
    mkdirSync(join(isolated, "local"));
    for (const item of [
      "npm",
      "local/pi-exa-lite",
      "local/pi-web-lookup",
      "local/pi-skin",
      "extensions/pi-observational-memory",
      ...files.filter((n) => n.endsWith(".ts") && !n.includes("/src/")),
    ])
      symlinkSync(from(item), join(isolated, item));
    writeJson(join(isolated, "settings.json"), settings({}));
    const stdout = run(
      home,
      "pi",
      ["--mode", "rpc", "--offline", "--no-session", "--no-mcp", "-na", "-nc", "-ns", "-e", probe],
      {
        input: '{"type":"get_commands"}\n',
        timeout: 45000,
        stdio: ["pipe", "pipe", "pipe"],
        env: {
          HOME: home,
          PATH: process.env.PATH,
          TMPDIR: home,
          LANG: "C.UTF-8",
          PI_CODING_AGENT_DIR: isolated,
          PI_OFFLINE: "1",
          PI_SKIP_VERSION_CHECK: "1",
          PI_BETTER_RENDER_FONT_DOWNLOAD: "0",
        },
      },
    );
    const commands =
      stdout
        .split("\n")
        .filter((l) => l.startsWith("{"))
        .map((l) => JSON.parse(l))
        .find((r) => r.command === "get_commands" && r.success)
        ?.data?.commands?.map((c) => c.name) ?? [];
    const tools = json(join(home, "tools.json"));
    for (const name of ["open-tui", "tidy", "better-render", "skin-settings", "om", "bg", "quota"])
      if (!commands.includes(name)) throw Error("Missing command " + name);
    for (const name of [
      "web_fetch",
      "web_fetch_exa",
      "web_search_exa",
      "ask_user_question",
      "bg_run",
      "subagent",
    ])
      if (tools.filter((t) => t === name).length !== 1) throw Error("Missing or duplicate tool " + name);
    console.log("Pi loaded the suite and registered the expected commands and tools.");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}
