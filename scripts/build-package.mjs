#!/usr/bin/env node

import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";

const PACKAGE_ROOT = "mini-skill-creator";
const INCLUDED_FILES = ["LICENSE", "README.md", "SKILL.md"];
const INCLUDED_DIRECTORIES = ["agents", "docs", "references", "scripts"];
const DOS_DATE_1980_01_01 = 0x0021;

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

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

async function collectFiles(rootDirectory, relativeDirectory) {
  const absoluteDirectory = path.join(rootDirectory, relativeDirectory);
  const entries = await readdir(absoluteDirectory, { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name, "en"))) {
    const relative = path.posix.join(relativeDirectory.replaceAll("\\", "/"), entry.name);
    const absolute = path.join(rootDirectory, ...relative.split("/"));
    const details = await lstat(absolute);
    if (details.isSymbolicLink()) throw new Error(`symbolic links are not packageable: ${relative}`);
    if (details.isDirectory()) files.push(...await collectFiles(rootDirectory, relative));
    else if (details.isFile()) files.push(relative);
  }
  return files;
}

function extractVersion(skillMarkdown) {
  const frontmatter = skillMarkdown.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1];
  if (!frontmatter) throw new Error("SKILL.md frontmatter is missing");
  const version = frontmatter.match(/^\s{2}version:\s*["']?([^"'\r\n]+)["']?\s*$/m)?.[1]?.trim();
  if (!version || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error("metadata.version must be a valid SemVer value");
  }
  return version;
}

function createZip(entries) {
  const localRecords = [];
  const centralRecords = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = Buffer.from(`${PACKAGE_ROOT}/${entry.path}`, "utf8");
    const compressed = deflateRawSync(entry.content, { level: 9 });
    const checksum = crc32(entry.content);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(DOS_DATE_1980_01_01, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.content.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const localRecord = Buffer.concat([local, nameBytes, compressed]);
    localRecords.push(localRecord);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(DOS_DATE_1980_01_01, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(entry.content.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE((0o100644 * 0x10000) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centralRecords.push(Buffer.concat([central, nameBytes]));
    offset += localRecord.length;
  }

  const centralDirectory = Buffer.concat(centralRecords);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localRecords, centralDirectory, end]);
}

export async function buildPackage(rootDirectory, outputDirectory) {
  const root = path.resolve(rootDirectory);
  const output = path.resolve(outputDirectory);
  const skillMarkdown = await readFile(path.join(root, "SKILL.md"), "utf8");
  const version = extractVersion(skillMarkdown);
  const paths = [...INCLUDED_FILES];
  for (const directory of INCLUDED_DIRECTORIES) paths.push(...await collectFiles(root, directory));
  paths.sort((left, right) => left.localeCompare(right, "en"));

  if (paths.some((entry) => /(?:^|\/)(?:\.git|tests|dist)(?:\/|$)/i.test(entry))) {
    throw new Error("package selection contains a forbidden build or test path");
  }

  const entries = await Promise.all(paths.map(async (relative) => ({
    path: relative.replaceAll("\\", "/"),
    content: await readFile(path.join(root, ...relative.split("/"))),
  })));
  const archive = createZip(entries);
  const archiveName = `${PACKAGE_ROOT}-${version}.zip`;
  const digest = sha256(archive);

  await mkdir(output, { recursive: true });
  await writeFile(path.join(output, archiveName), archive);
  await writeFile(path.join(output, "SHA256SUMS.txt"), `${digest}  ${archiveName}\n`, "utf8");
  return { archiveName, digest, files: paths, version, bytes: archive.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  try {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const output = path.join(root, "dist");
    const result = await buildPackage(root, output);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`error: ${error.message}\n`);
    process.exitCode = 2;
  }
}
