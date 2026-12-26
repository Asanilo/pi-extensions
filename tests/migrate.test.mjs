import test from "node:test";
import { assess, stageManager, installOne } from "../scripts/panel.mjs";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  rmSync,
  existsSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { activate, plan, rollback, locked } from "../scripts/install.mjs";
import { packages, settings, writeJson } from "../scripts/profile.mjs";
import { pins, json, patch } from "../scripts/sources.mjs";

function fixture(t) {
  const work = mkdtempSync(join(tmpdir(), "extensions-test-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const agent = join(work, "agent"),
    stage = join(work, "stage");
  for (const name of [
    "npm",
    "local/pi-exa-lite",
    "local/pi-web-lookup",
    "local/pi-skin",
    "extensions/pi-observational-memory",
  ])
    mkdirSync(join(stage, name), { recursive: true });
  for (const name of [...Object.keys(pins.extensions), "ask-user-question.ts"])
    writeFileSync(join(stage, "extensions", name), "fixture");
  for (const [name, version] of Object.entries(pins.npm)) {
    const dir = join(stage, "npm/node_modules", name);
    mkdirSync(dir, { recursive: true });
    writeJson(join(dir, "package.json"), { version });
  }
  for (const name of ["settings.json", "pi-skin.json", "open-tui.json"]) writeJson(join(stage, name), {});
  writeJson(join(stage, "local/.pi-skin-install.json"), {
    keys: { "settings.json": { theme: { value: "pi-slate" } } },
  });
  mkdirSync(agent);
  const file = join(agent, "settings.json");
  const before = {
    theme: "system",
    custom: 42,
    packages: [{ source: "./mine", tools: ["read"] }],
    "observational-memory": { passive: true },
  };
  writeJson(file, before);
  return { agent, stage, file, before };
}

test("preserve existing settings, avoid duplicates, restore originals", (t) => {
  const { agent, stage, file, before } = fixture(t);
  const changes = plan(agent, stage);
  activate(agent, stage, changes, () => {});
  const result = json(file);
  assert.deepEqual(result, {
    quietStartup: "header",
    tuiMode: "fullscreen",
    ...before,
    packages: [...before.packages, ...packages],
  });
  assert.deepEqual(settings(result), result);
  assert.deepEqual(json(join(agent, "local/.pi-skin-install.json")).keys["settings.json"], {});
  rollback(agent);
  assert.deepEqual(json(file), before);
  assert.ok(!existsSync(join(agent, "local/pi-skin")));
  assert.throws(() => rollback(agent), /No active/);
});

test("failure after activation rolls back the entire batch", (t) => {
  const { agent, stage, file, before } = fixture(t);
  assert.throws(
    () =>
      activate(agent, stage, plan(agent, stage), () => {
        throw Error("probe failed");
      }),
    /probe failed/,
  );
  assert.deepEqual(json(file), before);
  assert.ok(!existsSync(join(agent, "npm")));
});

test("mid-install failure also restores already replaced paths", (t) => {
  const { agent, stage, file, before } = fixture(t);
  const changes = plan(agent, stage);
  rmSync(join(stage, "settings.json"));
  assert.throws(() => activate(agent, stage, changes, () => {}), /ENOENT/);
  assert.deepEqual(json(file), before);
  assert.ok(!existsSync(join(agent, "npm")));
});

test("rollback refuses drift before touching other files", (t) => {
  const { agent, stage, file } = fixture(t);
  activate(agent, stage, plan(agent, stage), () => {});
  writeFileSync(file, "changed");
  assert.throws(() => rollback(agent), /Changed since/);
  assert.equal(readFileSync(file, "utf8"), "changed");
  assert.ok(existsSync(join(agent, "npm")));
});

test("old providers, unsafe paths and incomplete npm trees are rejected", (t) => {
  const { agent, stage } = fixture(t);
  assert.throws(() => settings({ packages: [{ source: "npm:pi-web-access@0.49.0" }] }), /conflict/);
  assert.throws(() => settings({ packages: ["npm:@eggmasonvalue/pi-subagent@1"] }), /conflict/);
  mkdirSync(join(agent, "npm"));
  assert.throws(() => plan(agent, stage), /npm tree/);
  symlinkSync(stage, join(agent, "local"));
  assert.throws(() => plan(agent, stage), /regular directory/);
});

test("concurrent activation is rejected and releases the lock on error", (t) => {
  const { agent } = fixture(t);
  assert.throws(() => locked(agent, () => locked(agent, () => {})), /EEXIST/);
  assert.equal(
    locked(agent, () => 42),
    42,
  );
});

test("changed single-file upstream stops before writing", (t) => {
  const { stage } = fixture(t);
  const item = pins.github["ask-user-question"];
  assert.throws(() => patch(stage, item), /changed at line/);
  assert.equal(readFileSync(join(stage, item.file), "utf8"), "fixture");
});

test("lost patch is detected without executing the modified extension", async (t) => {
  const { stage } = fixture(t);
  const { verifyFiles } = await import("../scripts/profile.mjs");
  assert.throws(() => verifyFiles(stage), /Extension drift: extensions\/ask-user-question.ts/);
});

test("panel uses installed path identities and blocks local edits and unknown update targets", (t) => {
  const { stage } = fixture(t);
  stageManager(stage);
  const items = json(join(stage, "local/.pi-extensions/manager/inventory.json"));
  const key = "ask-user-question";
  const current = items[key];
  assert.equal(current.kind, "Patched");
  assert.equal(current.path, "extensions/ask-user-question.ts");
  assert.equal(assess(stage, current, current), "current");
  assert.equal(assess(stage, current, { ...current, ref: "new" }), "ready");
  writeFileSync(join(stage, current.path), "local change");
  assert.equal(assess(stage, current, { ...current, ref: "new" }), "modified");
  assert.throws(() => installOne(stage, stage, pins, stage, "unknown.ts"), /Unknown managed/);
});
