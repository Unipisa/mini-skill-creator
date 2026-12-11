import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { deflateRawSync } from "node:zlib";

import { ArchiveValidationError, inspectArchive } from "../scripts/inspect-skill-zip.mjs";

const execFileAsync = promisify(execFile);
const SCRIPT = fileURLToPath(new URL("../scripts/inspect-skill-zip.mjs", import.meta.url));

let crcTable;
function crc32(buffer) {
  if (!crcTable) {
    crcTable = Array.from({ length: 256 }, (_, value) => {
      let current = value;
      for (let bit = 0; bit < 8; bit += 1) {
        current = (current & 1) ? (0xedb88320 ^ (current >>> 1)) : (current >>> 1);
      }
      return current >>> 0;
    });
  }
  let result = 0xffffffff;
  for (const byte of buffer) result = crcTable[(result ^ byte) & 0xff] ^ (result >>> 8);
  return (result ^ 0xffffffff) >>> 0;
}

function makeZip(members) {
  const localRecords = [];
  const centralRecords = [];
  let offset = 0;
  for (const [name, rawValue] of Object.entries(members)) {
    const specification = rawValue && typeof rawValue === "object" && !Buffer.isBuffer(rawValue)
      ? rawValue : { content: rawValue };
    const rawContent = specification.content;
    const nameBytes = Buffer.from(name, "utf8");
    const content = Buffer.isBuffer(rawContent) ? rawContent : Buffer.from(rawContent, "utf8");
    const compressed = deflateRawSync(content);
    const checksum = crc32(content);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800 | (specification.flags ?? 0), 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(content.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const localRecord = Buffer.concat([local, nameBytes, compressed]);
    localRecords.push(localRecord);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800 | (specification.flags ?? 0), 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(content.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE((0o100644 * 0x10000) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centralRecords.push(Buffer.concat([central, nameBytes]));
    offset += localRecord.length;
  }
  const centralDirectory = Buffer.concat(centralRecords);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(centralRecords.length, 8);
  end.writeUInt16LE(centralRecords.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localRecords, centralDirectory, end]);
}

async function withArchive(members, operation) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "mini-skill-test-"));
  try {
    const archive = path.join(directory, "skill.zip");
    await import("node:fs/promises").then(({ writeFile }) => writeFile(archive, makeZip(members)));
    await operation(archive, path.join(directory, "out"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("extracts text and records a binary asset", async () => {
  await withArchive({
    "sample/SKILL.md": "---\nname: sample\ndescription: Test.\n---\n# Sample\n",
    "sample/references/rules.md": "# Rules\nKeep this.\n",
    "sample/scripts/helper.js": "console.log('do not run');\n",
    "sample/assets/logo.png": Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  }, async (archive, output) => {
    const manifest = await inspectArchive(archive, output);
    assert.equal(manifest.entrypoint, "sample/SKILL.md");
    assert.match(await readFile(path.join(output, "text", "SKILL.md"), "utf8"), /name: sample/);
    assert.equal(manifest.omitted_files[0].path, "assets/logo.png");
    assert.equal(manifest.archive_sha256.length, 64);
    assert.equal(manifest.capability_gate.mode, "installation-only");
    assert.equal(manifest.capability_gate.has_scripts, true);
  });
});

test("accepts a small root skill", async () => {
  await withArchive({ "SKILL.md": "---\nname: small\ndescription: Small.\n---\n" }, async (archive, output) => {
    const manifest = await inspectArchive(archive, output);
    assert.equal(manifest.skill_root, "");
    assert.equal(manifest.text_files.length, 1);
    assert.equal(manifest.capability_gate.mode, "compact");
  });
});

test("command-line interface writes a manifest", async () => {
  await withArchive({ "SKILL.md": "---\nname: cli\ndescription: CLI.\n---\n" }, async (archive, output) => {
    const { stdout } = await execFileAsync(process.execPath, [SCRIPT, archive, "--output-dir", output]);
    const manifest = JSON.parse(stdout);
    assert.equal(manifest.entrypoint, "SKILL.md");
    assert.equal(JSON.parse(await readFile(path.join(output, "manifest.json"), "utf8")).archive_name, "skill.zip");
  });
});

test("rejects path traversal", async () => {
  await withArchive({ "sample/SKILL.md": "# Skill", "sample/../escape.md": "unsafe" }, async (archive, output) => {
    await assert.rejects(inspectArchive(archive, output), /unsafe archive path/);
  });
});

test("rejects ambiguous root entrypoints", async () => {
  await withArchive({ "one/SKILL.md": "# One", "two/SKILL.md": "# Two" }, async (archive, output) => {
    await assert.rejects(inspectArchive(archive, output), /ambiguous root/);
  });
});

test("rejects suspicious compression ratio", async () => {
  await withArchive({
    "sample/SKILL.md": "# Skill",
    "sample/references/zeros.txt": "0".repeat(100_000),
  }, async (archive, output) => {
    await assert.rejects(inspectArchive(archive, output, { maxRatio: 10 }), /compression-ratio/);
  });
});

test("rejects encrypted members", async () => {
  await withArchive({ "SKILL.md": { content: "# Skill", flags: 0x1 } }, async (archive, output) => {
    await assert.rejects(inspectArchive(archive, output), /encrypted member/);
  });
});

test("selects installation-only mode for an MCP dependency", async () => {
  await withArchive({
    "sample/SKILL.md": "---\nname: sample\ndescription: Uses a connected tool.\n---\n",
    "sample/agents/openai.yaml": "dependencies:\n  tools:\n    - type: mcp\n      value: example\n",
  }, async (archive, output) => {
    const manifest = await inspectArchive(archive, output);
    assert.equal(manifest.capability_gate.mode, "installation-only");
    assert.equal(manifest.capability_gate.has_scripts, false);
    assert.equal(manifest.capability_gate.has_mcp_contacts, true);
    assert.match(JSON.stringify(manifest.capability_gate.mcp_signals), /mcp-type-dependency/);
  });
});

test("rejects a missing entrypoint", async () => {
  await withArchive({ "README.md": "No skill here" }, async (archive, output) => {
    await assert.rejects(inspectArchive(archive, output), /no SKILL.md/);
  });
});
