import {
  mkdirSync,
  readdirSync,
  readFileSync,
  lstatSync,
  readlinkSync,
  renameSync,
  rmSync,
  mkdtempSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { pins, hash, json } from "./sources.mjs";
import { settings, writeJson, verify } from "./profile.mjs";

const stat = (p) => lstatSync(p, { throwIfNoEntry: false });
export function digest(path) {
  const st = stat(path);
  if (!st) return null;
  if (st.isSymbolicLink()) return hash("link:" + readlinkSync(path));
  if (st.isFile()) return hash(readFileSync(path));
  if (!st.isDirectory()) throw Error("Unexpected file " + path);
  return hash(
    JSON.stringify(
      readdirSync(path)
        .sort()
        .map((n) => [n, digest(join(path, n))]),
    ),
  );
}
function guard(agent) {
  for (const part of ["", "extensions", "local", "local/.pi-extensions"]) {
    const path = join(agent, part);
    const st = stat(path);
    if (st && !st.isDirectory()) throw Error("Expected a regular directory: " + path);
  }
}
const config = ["settings.json", "open-tui.json", "pi-skin.json", "local/.pi-skin-install.json"];
export const manager = "local/.pi-extensions/manager";
const paths = new Set([
  ...config,
  "npm",
  manager,
  "local/pi-skin",
  "local/pi-exa-lite",
  "local/pi-web-lookup",
  "extensions/ask-user-question.ts",
  "extensions/pi-observational-memory",
  ...Object.keys(pins.extensions).map((n) => "extensions/" + n),
]);

export function plan(agent, stage) {
  guard(agent);
  for (const name of paths)
    if (stat(join(agent, name))?.isSymbolicLink()) throw Error("Refusing symlink: " + name);
  const changes = [];
  const add = (name) => {
    const before = digest(join(agent, name)),
      after = digest(join(stage, name));
    if (!after) throw Error("Incomplete staging directory: " + name);
    if (before !== after) changes.push({ name, before, after });
  };
  // Never swap an existing npm tree. It may contain unrelated user packages.
  if (stat(join(agent, "npm"))) {
    for (const [name, version] of Object.entries(pins.npm)) {
      const file = join(agent, "npm/node_modules", name, "package.json");
      if (!stat(file) || json(file).version !== version)
        throw Error(
          "Existing npm tree must already contain " +
            name +
            "@" +
            version +
            ". Use a fresh profile or align versions first.",
        );
    }
  } else add("npm");
  for (const name of paths)
    if (name !== "npm" && !config.includes(name) && (name !== manager || stat(join(stage, manager))))
      add(name);
  for (const name of ["open-tui.json", "pi-skin.json"]) if (!stat(join(agent, name))) add(name);
  const file = join(agent, "settings.json");
  const current = stat(file) ? json(file) : {};
  if (!current || Array.isArray(current) || typeof current !== "object") throw Error("Invalid settings.json");
  const receipt = "local/.pi-skin-install.json";
  if (!stat(join(agent, receipt)) && !stat(join(agent, "local/pi-skin"))) {
    const saved = json(join(stage, receipt));
    for (const key of Object.keys(saved.keys["settings.json"]))
      if (key in current) delete saved.keys["settings.json"][key];
    if (stat(join(agent, "open-tui.json"))) delete saved.keys["open-tui.json"];
    writeJson(join(stage, receipt), saved);
    add(receipt);
  }
  const desired = settings(current);
  if (!isDeepStrictEqual(current, desired)) {
    writeJson(join(stage, "settings.json"), desired);
    add("settings.json");
  }
  return changes;
}

function move(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  renameSync(from, to);
}

function store(agent) {
  return join(agent, "local/.pi-extensions");
}
function restore(agent, dir, changes) {
  // Preflight the entire batch before moving any live path.
  for (const { name, before, after } of changes) {
    if (!paths.has(name) && name !== manager + "/inventory.json") throw Error("Unexpected receipt path");
    const current = digest(join(agent, name));
    const original = digest(join(dir, "before", name));
    if (current === before) continue;
    if (original !== before || (current !== null && current !== after))
      throw Error("Changed since install, refusing to overwrite " + name);
  }
  for (const { name, before } of changes.toReversed()) {
    const path = join(agent, name);
    if (digest(path) === before) continue;
    if (stat(path)) move(path, join(dir, "removed", name));
    if (before) move(join(dir, "before", name), path);
  }
  renameSync(join(dir, "manifest.json"), join(dir, "rolled-back.json"));
}

export function rollback(agent) {
  guard(agent);
  const base = store(agent);
  const last =
    stat(base) &&
    readdirSync(base)
      .filter(
        (n) =>
          /^\d+-[\w-]+$/.test(n) &&
          stat(join(base, n))?.isDirectory() &&
          stat(join(base, n, "manifest.json"))?.isFile(),
      )
      .sort()
      .at(-1);
  if (!last) throw Error("No active installation backup");
  const dir = join(base, last);
  restore(agent, dir, json(join(dir, "manifest.json")));
  console.log("Restored previous files from", dir);
}

export function activate(agent, stage, changes, check = verify) {
  const base = store(agent);
  mkdirSync(base, { recursive: true, mode: 0o700 });
  const dir = mkdtempSync(join(base, Date.now() + "-"));
  writeJson(join(dir, "manifest.json"), changes);
  console.log("Backup:", dir);
  try {
    for (const { name, before } of changes) {
      const live = join(agent, name);
      if (digest(live) !== before) throw Error("Target changed: " + name);
      if (before) move(live, join(dir, "before", name));
      move(join(stage, name), live);
    }
    check(agent);
  } catch (error) {
    restore(agent, dir, changes);
    throw error;
  }
}

export function locked(agent, fn) {
  guard(agent);
  mkdirSync(agent, { recursive: true, mode: 0o700 });
  const path = join(agent, ".pi-extensions.lock");
  mkdirSync(path);
  try {
    return fn();
  } finally {
    rmSync(path, { recursive: true, force: true });
  }
}
