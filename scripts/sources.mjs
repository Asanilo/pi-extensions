import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

export const root = dirname(dirname(fileURLToPath(import.meta.url)));
export const json = (path) => JSON.parse(readFileSync(path, "utf8"));
export const pins = json(join(root, "upstream.json"));
export const hash = (value) => createHash("sha256").update(value).digest("hex");
export function run(cwd, command, args, options = {}) {
  return execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    timeout: 120000,
    maxBuffer: 8 << 20,
    ...options,
  })?.trim();
}
const url = (item) => "https://github.com/" + item.repo + ".git";
const git = (cwd, ...args) =>
  run(cwd, "git", args, {
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_CEILING_DIRECTORIES: dirname(cwd) },
  });
export function patch(dir, item, base = root) {
  if (!item.patch) return;
  const file = join(base, "patches", item.patch);
  if (item.patch.endsWith(".patch")) {
    git(dir, "apply", "--check", file);
    git(dir, "apply", file);
    return;
  }
  // Store only replacement text for the single-file extension. Check each original span first.
  const src = join(dir, item.file);
  const lines = readFileSync(src, "utf8").split(/(?<=\n)/);
  for (const { line, count, sha256, replacement } of json(file).reverse()) {
    const start = line - 1;
    if (hash(lines.slice(start, start + count).join("")) !== sha256)
      throw Error(item.file + " changed at line " + line);
    lines.splice(start, count, ...replacement);
  }
  writeFileSync(src, lines.join(""));
}

export function checkout(dir, item, ref = item.ref, base = root) {
  if (!/^[a-f0-9]{40}$/.test(ref)) throw Error("Expected a full commit ID");
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q");
  git(dir, "fetch", "--quiet", "--depth=1", url(item), ref);
  git(dir, "checkout", "--quiet", "--detach", ref);
  if (git(dir, "rev-parse", "HEAD") !== ref) throw Error("Unexpected revision");
  patch(dir, item, base);
}

export function lookup(dir, version = pins.lookup.version, item = pins.lookup, base = root) {
  mkdirSync(dir, { recursive: true });
  const archive = join(
    dir,
    run(dir, "npm", ["pack", item.name + "@" + version, "--ignore-scripts", "--silent"]),
  );
  if (version === item.version && hash(readFileSync(archive)) !== item.sha256)
    throw Error("Lookup checksum mismatch");
  run(dir, "tar", [
    "-xzf",
    archive,
    "--strip-components=1",
    "package/extensions",
    "package/LICENSE",
    "package/package.json",
  ]);
  rmSync(archive);
  if (json(join(dir, "package.json")).version !== version) throw Error("Lookup version mismatch");
  patch(dir, item, base);
}

// Never run new upstream code during a check. Apply patches to disposable sources only.
export const latestGit = (temp, item) =>
  git(temp, "ls-remote", "--exit-code", url(item), "HEAD").split(/\s+/)[0];
export const latestNpm = (temp, name) =>
  run(temp, "npm", ["view", name, "version", "--prefer-online", "--fetch-retries=1"]);
export function upstream() {
  const temp = mkdtempSync(join(tmpdir(), "pi-upstream-"));
  let failed = false;
  function check(name, current, latest, probe) {
    try {
      const version = latest();
      if (!version) throw Error("No version returned");
      const status = current === version ? "current" : "update → " + version;
      console.log(name, current, status);
      if (probe) {
        probe(version);
        console.log("  patch OK");
      }
    } catch (err) {
      failed = true;
      console.error(name, err.message);
    }
  }
  try {
    for (const [name, item] of Object.entries(pins.github))
      check(
        name,
        item.ref,
        () => latestGit(temp, item),
        item.patch ? (ref) => checkout(join(temp, name), item, ref) : undefined,
      );
    check(
      pins.lookup.name,
      pins.lookup.version,
      () => latestNpm(temp, pins.lookup.name),
      (v) => lookup(join(temp, "lookup"), v),
    );
    for (const [name, version] of Object.entries({ ...pins.npm, "@earendil-works/pi-coding-agent": pins.pi }))
      check(name, version, () => latestNpm(temp, name));
    if (failed) process.exitCode = 1;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
