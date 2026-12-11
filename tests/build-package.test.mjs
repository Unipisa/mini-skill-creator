import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { buildPackage } from "../scripts/build-package.mjs";
import { inspectArchive } from "../scripts/inspect-skill-zip.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("builds a deterministic installable archive", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "mini-skill-package-"));
  try {
    const firstOutput = path.join(temporary, "first");
    const secondOutput = path.join(temporary, "second");
    const first = await buildPackage(ROOT, firstOutput);
    const second = await buildPackage(ROOT, secondOutput);

    assert.equal(first.archiveName, "mini-skill-creator-1.0.1.zip");
    assert.equal(first.digest, second.digest);
    assert.ok(first.files.includes("SKILL.md"));
    assert.ok(first.files.includes("scripts/inspect-skill-zip.mjs"));
    assert.ok(first.files.includes("docs/installing-skills.md"));
    assert.ok(first.files.every((file) => !/(?:^|\/)(?:\.git|tests|dist)(?:\/|$)/i.test(file)));

    const archive = path.join(firstOutput, first.archiveName);
    const manifest = await inspectArchive(archive, path.join(temporary, "inspection"));
    assert.equal(manifest.entrypoint, "mini-skill-creator/SKILL.md");
    assert.equal(manifest.capability_gate.mode, "installation-only");
    assert.equal(manifest.capability_gate.has_scripts, true);

    const checksumFile = await readFile(path.join(firstOutput, "SHA256SUMS.txt"), "utf8");
    assert.equal(checksumFile, `${first.digest}  ${first.archiveName}\n`);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
