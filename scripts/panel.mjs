// Pi Skin starts this helper only for an explicit Check or Update. No project scripts or shell commands.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { checkout, latestGit, latestNpm, lookup, pins, json, hash, root, run } from "./sources.mjs";
import { activate, locked, manager, digest } from "./install.mjs";
import { prepare, probe, writeJson } from "./profile.mjs";

const collection = { repo: "Asanilo/pi-extensions" };
const inventory = manager + "/inventory.json";
const targets = {
  "pi-skin": "local/pi-skin",
  "pi-exa-lite": "local/pi-exa-lite",
  "pi-web-lookup": "local/pi-web-lookup",
  "ask-user-question": "extensions/ask-user-question.ts",
  "pi-observational-memory": "extensions/pi-observational-memory",
  ...Object.fromEntries(Object.keys(pins.extensions).map((key) => [key, "extensions/" + key])),
};
function info(key, release, base) {
  const path = targets[key];
  const own = pins.extensions[key];
  const git = release.github[key];
  const lookupItem = key === "pi-web-lookup" ? release.lookup : undefined;
  const kind = git?.patch || lookupItem ? "Patched" : git ? "Git" : "Local";
  if (own && release.extensions[key] !== own) throw Error("Extension layout changed");
  if (
    git &&
    (git.repo !== pins.github[key]?.repo ||
      git.file !== pins.github[key]?.file ||
      git.patch !== pins.github[key]?.patch)
  )
    throw Error("Source changed");
  if (
    lookupItem &&
    (lookupItem.name !== pins.lookup.name ||
      lookupItem.patch !== pins.lookup.patch ||
      !/^\d+\.\d+\.\d+$/.test(lookupItem.version))
  )
    throw Error("Lookup source changed");
  const files = own
    ? { [path]: hash(readFileSync(join(base, own))) }
    : Object.fromEntries(
        Object.entries(release.verifiedFiles).filter(
          ([file]) => file === path || file.startsWith(path + "/"),
        ),
      );
  const ref = own ? files[path] : (lookupItem?.version ?? git?.ref);
  if (!ref || (!Object.keys(files).length && key !== "pi-skin")) throw Error("Missing release data");
  return { path, kind, ref, version: lookupItem ? ref : ref.slice(0, 8), files };
}
export function stageManager(stage, agent = stage) {
  const dir = join(stage, manager);
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(dir, "scripts"));
  for (const file of [
    "upstream.json",
    "scripts/panel.mjs",
    "scripts/profile.mjs",
    "scripts/sources.mjs",
    "scripts/install.mjs",
  ])
    cpSync(join(root, file), join(dir, file));
  const items = {};
  for (const key of Object.keys(targets)) {
    const item = info(key, pins, root);
    items[key] = { ...item, digest: digest(join(agent, item.path)) };
  }
  writeJson(join(stage, inventory), items);
}

export function assess(agent, current, next) {
  if (
    !current ||
    current.path !== next.path ||
    !current.digest ||
    digest(join(agent, next.path)) !== current.digest
  )
    return "modified";
  return current.ref === next.ref && hash(JSON.stringify(current.files)) === hash(JSON.stringify(next.files))
    ? "current"
    : "ready";
}

function check(agent, base, release, dir) {
  const installed = json(join(agent, inventory));
  const results = {};
  for (const key of Object.keys(targets)) {
    try {
      const item = info(key, release, base);
      let status = assess(agent, installed[key], item);
      if (status === "ready" && release.pi !== run(root, "pi", ["--version"])) status = "host";
      if (status === "current" && item.kind !== "Local") {
        const src = release.github[key];
        const latest = src ? latestGit(dir, src) : latestNpm(dir, key);
        if (latest !== item.ref) {
          status = "review";
          if (item.kind === "Patched") {
            try {
              const test = join(dir, key);
              if (src) checkout(test, src, latest, base);
              else lookup(test, latest, release.lookup, base);
            } catch {
              status = "conflict";
            }
          }
        }
      }
      results[item.path] = { status, version: item.version };
    } catch {
      results[targets[key]] = { status: "error" };
    }
  }
  return results;
}

export function installOne(agent, base, release, dir, key) {
  if (!Object.hasOwn(targets, key)) throw Error("Unknown managed extension");
  if (release.pi !== run(root, "pi", ["--version"])) throw Error("Incompatible Pi release");
  const installed = json(join(agent, inventory));
  const next = info(key, release, base),
    path = next.path;
  if (assess(agent, installed[key], next) !== "ready") throw Error("Not eligible for update. Check again.");
  const stage = prepare(dir, key, release, base);
  for (const [file, sha] of Object.entries(next.files)) {
    if (file.split("/").includes("..") || hash(readFileSync(join(stage, file))) !== sha)
      throw Error("Release verification failed");
  }
  if (key === "pi-skin" && readFileSync(join(stage, path, ".revision"), "utf8").trim() !== next.ref)
    throw Error("Skin revision mismatch");
  probe(agent, { stage, path });
  mkdirSync(join(stage, manager), { recursive: true });
  const after = digest(join(stage, path));
  writeJson(join(stage, inventory), { ...installed, [key]: { ...next, digest: after } });
  const changes = [
    { name: path, before: installed[key].digest, after },
    { name: inventory, before: digest(join(agent, inventory)), after: digest(join(stage, inventory)) },
  ];
  activate(agent, stage, changes, probe);
  return { updated: path, version: next.version };
}

function main() {
  const [action, profile, key, revision] = process.argv.slice(2);
  const agent = resolve(profile);
  const update = action === "update";
  if (!update && action !== "check") throw Error("Unknown action");
  const perform = () => {
    const dir = mkdtempSync(join(update ? agent : tmpdir(), ".pi-check-"));
    try {
      const base = join(dir, "collection");
      const ref = latestGit(dir, collection);
      if (update && ref !== revision) throw Error("Collection changed. Check again.");
      checkout(base, collection, ref);
      const release = json(join(base, "upstream.json"));
      const result = update
        ? installOne(agent, base, release, dir, key)
        : { ref, items: check(agent, base, release, dir) };
      console.log(JSON.stringify(result));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  return update ? locked(agent, perform) : perform();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077);
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
