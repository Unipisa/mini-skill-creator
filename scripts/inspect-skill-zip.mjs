#!/usr/bin/env node

import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

const TEXT_SUFFIXES = new Set([
  ".cfg", ".css", ".csv", ".html", ".ini", ".js", ".json", ".jsx",
  ".md", ".mjs", ".ps1", ".py", ".sh", ".toml", ".ts", ".tsv",
  ".tsx", ".txt", ".xml", ".yaml", ".yml",
]);

export const DEFAULT_LIMITS = Object.freeze({
  maxFiles: 2_000,
  maxTotalBytes: 50 * 1024 * 1024,
  maxFileBytes: 5 * 1024 * 1024,
  maxRatio: 200,
});

export class ArchiveValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ArchiveValidationError";
  }
}

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

function findEndOfCentralDirectory(buffer) {
  const minimumOffset = Math.max(0, buffer.length - 65_557);
  for (let offset = buffer.length - 22; offset >= minimumOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) return offset;
  }
  throw new ArchiveValidationError("ZIP end-of-central-directory record not found");
}

function decodeName(bytes) {
  if ([...bytes].some((value) => value >= 0x80)) {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    try {
      return decoder.decode(bytes);
    } catch {
      throw new ArchiveValidationError("archive contains a non-UTF-8 filename");
    }
  }
  return bytes.toString("ascii");
}

function normalizeMember(name) {
  if (name.includes("\0")) throw new ArchiveValidationError("archive member contains a NUL byte");
  const normalized = name.replaceAll("\\", "/");
  const parts = normalized.split("/");
  if (!normalized || normalized.startsWith("/") || parts.some((part) => ["", ".", ".."].includes(part))) {
    throw new ArchiveValidationError(`unsafe archive path: ${JSON.stringify(name)}`);
  }
  if (parts[0].includes(":")) {
    throw new ArchiveValidationError(`drive-qualified archive path: ${JSON.stringify(name)}`);
  }
  return { normalized, parts };
}

function parseCentralDirectory(buffer) {
  const eocd = findEndOfCentralDirectory(buffer);
  const diskNumber = buffer.readUInt16LE(eocd + 4);
  const centralDisk = buffer.readUInt16LE(eocd + 6);
  const entriesOnDisk = buffer.readUInt16LE(eocd + 8);
  const entryCount = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  const commentLength = buffer.readUInt16LE(eocd + 20);

  if (eocd + 22 + commentLength !== buffer.length) {
    throw new ArchiveValidationError("invalid ZIP end record or trailing data");
  }
  if (diskNumber !== 0 || centralDisk !== 0 || entriesOnDisk !== entryCount) {
    throw new ArchiveValidationError("multi-disk ZIP archives are not supported");
  }
  if (entryCount === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new ArchiveValidationError("ZIP64 archives are not supported");
  }
  if (centralOffset + centralSize > eocd) {
    throw new ArchiveValidationError("central directory exceeds archive bounds");
  }

  const entries = [];
  let cursor = centralOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new ArchiveValidationError("invalid central-directory entry");
    }
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const crc32 = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const entryCommentLength = buffer.readUInt16LE(cursor + 32);
    const externalAttributes = buffer.readUInt32LE(cursor + 38);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const end = cursor + 46 + nameLength + extraLength + entryCommentLength;
    if (end > buffer.length) throw new ArchiveValidationError("central-directory entry exceeds bounds");
    if ([compressedSize, uncompressedSize, localOffset].includes(0xffffffff)) {
      throw new ArchiveValidationError("ZIP64 entries are not supported");
    }
    const name = decodeName(buffer.subarray(cursor + 46, cursor + 46 + nameLength));
    entries.push({
      name, flags, method, crc32, compressedSize, uncompressedSize,
      externalAttributes, localOffset,
    });
    cursor = end;
  }
  if (cursor !== centralOffset + centralSize) {
    throw new ArchiveValidationError("central-directory size mismatch");
  }
  return entries;
}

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

function readEntry(buffer, entry) {
  const offset = entry.localOffset;
  if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) {
    throw new ArchiveValidationError(`invalid local header: ${entry.name}`);
  }
  const nameLength = buffer.readUInt16LE(offset + 26);
  const extraLength = buffer.readUInt16LE(offset + 28);
  const start = offset + 30 + nameLength + extraLength;
  const end = start + entry.compressedSize;
  if (end > buffer.length) throw new ArchiveValidationError(`member exceeds archive bounds: ${entry.name}`);
  const compressed = buffer.subarray(start, end);
  let content;
  if (entry.method === 0) content = Buffer.from(compressed);
  else if (entry.method === 8) {
    try {
      content = inflateRawSync(compressed, { maxOutputLength: entry.uncompressedSize });
    } catch {
      throw new ArchiveValidationError(`cannot decompress member safely: ${entry.name}`);
    }
  } else {
    throw new ArchiveValidationError(`unsupported compression method ${entry.method}: ${entry.name}`);
  }
  if (content.length !== entry.uncompressedSize) {
    throw new ArchiveValidationError(`uncompressed-size mismatch: ${entry.name}`);
  }
  if (crc32(content) !== entry.crc32) throw new ArchiveValidationError(`CRC mismatch: ${entry.name}`);
  return content;
}

function classify(relativePath) {
  const lower = relativePath.toLowerCase();
  if (path.posix.basename(lower) === "skill.md") return "skill-entrypoint";
  if (`/${lower}`.includes("/references/")) return "reference";
  if (`/${lower}`.includes("/scripts/")) return "script-source";
  if (`/${lower}`.includes("/agents/")) return "agent-metadata";
  return "text-resource";
}

function detectMcpSignals(text, relativePath) {
  const checks = [
    ["mcp-tool-name", /\bmcp__[a-z0-9_-]+__[a-z0-9_-]+\b/i],
    ["mcp-server-config", /["']?mcpServers["']?\s*[:=]/i],
    ["mcp-type-dependency", /\btype\s*:\s*["']?mcp\b/i],
    ["mcp-allowed-tool", /\ballowed-tools\b[^\n]*\bmcp\b/i],
    ["mcp-operational-reference", /\bMCP\s+(?:server|connector|dependency|tool)\b/i],
  ];
  return checks
    .filter(([, expression]) => expression.test(text))
    .map(([signal]) => ({ path: relativePath, signal }));
}

function isSymlink(externalAttributes) {
  const mode = externalAttributes >>> 16;
  return (mode & 0xf000) === 0xa000;
}

export async function inspectArchive(archivePath, outputDirectory, customLimits = {}) {
  const limits = { ...DEFAULT_LIMITS, ...customLimits };
  const archive = path.resolve(archivePath);
  const output = path.resolve(outputDirectory);
  let existing = [];
  try { existing = await readdir(output); } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (existing.length) throw new ArchiveValidationError("output directory must be absent or empty");

  const bundle = await readFile(archive);
  const rawEntries = parseCentralDirectory(bundle);
  const entries = [];
  const seen = new Set();
  let totalUncompressedBytes = 0;

  for (const entry of rawEntries) {
    const directory = entry.name.endsWith("/");
    if (directory) continue;
    const member = normalizeMember(entry.name);
    const key = member.normalized.toLowerCase();
    if (seen.has(key)) throw new ArchiveValidationError(`duplicate archive path: ${member.normalized}`);
    seen.add(key);
    if (entry.flags & 0x1) throw new ArchiveValidationError(`encrypted member is not supported: ${member.normalized}`);
    if (isSymlink(entry.externalAttributes)) {
      throw new ArchiveValidationError(`symbolic link is not supported: ${member.normalized}`);
    }
    if (entry.uncompressedSize > limits.maxFileBytes) {
      throw new ArchiveValidationError(`member exceeds size limit: ${member.normalized}`);
    }
    const ratio = entry.uncompressedSize === 0 ? 1
      : entry.compressedSize === 0 ? Number.POSITIVE_INFINITY
        : entry.uncompressedSize / entry.compressedSize;
    if (ratio > limits.maxRatio) {
      throw new ArchiveValidationError(`member exceeds compression-ratio limit (${ratio.toFixed(1)}:1): ${member.normalized}`);
    }
    totalUncompressedBytes += entry.uncompressedSize;
    if (totalUncompressedBytes > limits.maxTotalBytes) {
      throw new ArchiveValidationError("archive exceeds total uncompressed-size limit");
    }
    entries.push({ ...entry, ...member });
  }
  if (entries.length > limits.maxFiles) throw new ArchiveValidationError("archive exceeds file-count limit");

  const candidates = entries.filter((entry) => path.posix.basename(entry.normalized).toLowerCase() === "skill.md");
  if (!candidates.length) throw new ArchiveValidationError("archive contains no SKILL.md entry point");
  const minimumDepth = Math.min(...candidates.map((entry) => entry.parts.length));
  const roots = candidates.filter((entry) => entry.parts.length === minimumDepth);
  if (roots.length !== 1) {
    throw new ArchiveValidationError(`ambiguous root SKILL.md entries: ${roots.map((entry) => entry.normalized).join(", ")}`);
  }
  const entrypoint = roots[0].normalized;
  const skillRoot = path.posix.dirname(entrypoint) === "." ? "" : path.posix.dirname(entrypoint);
  const rootPrefix = skillRoot ? `${skillRoot}/` : "";
  const textRoot = path.join(output, "text");
  const textFiles = [];
  const omittedFiles = [];
  const scriptFiles = [];
  const mcpSignals = [];
  await mkdir(textRoot, { recursive: true });

  for (const entry of entries) {
    if (skillRoot && !entry.normalized.startsWith(rootPrefix)) {
      omittedFiles.push({ path: entry.normalized, bytes: entry.uncompressedSize, reason: "outside-skill-root" });
      continue;
    }
    const relative = skillRoot ? entry.normalized.slice(rootPrefix.length) : entry.normalized;
    if (relative.split("/")[0].toLowerCase() === "scripts") scriptFiles.push(relative);
    if (!TEXT_SUFFIXES.has(path.posix.extname(relative).toLowerCase())) {
      omittedFiles.push({ path: relative, bytes: entry.uncompressedSize, reason: "non-text-resource" });
      continue;
    }
    const content = readEntry(bundle, entry);
    if (content.includes(0)) {
      omittedFiles.push({ path: relative, bytes: entry.uncompressedSize, reason: "binary-content" });
      continue;
    }
    let text;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(content); } catch {
      omittedFiles.push({ path: relative, bytes: entry.uncompressedSize, reason: "non-utf8-text" });
      continue;
    }
    mcpSignals.push(...detectMcpSignals(text, relative));
    const destination = path.join(textRoot, ...relative.split("/"));
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, text.replaceAll("\r\n", "\n"), "utf8");
    textFiles.push({
      path: relative, bytes: entry.uncompressedSize, sha256: sha256(content),
      classification: classify(relative),
    });
  }

  const uniqueMcpSignals = [...new Map(mcpSignals.map((item) => [`${item.path}\0${item.signal}`, item])).values()];
  const hasScripts = scriptFiles.length > 0;
  const hasMcpContacts = uniqueMcpSignals.length > 0;
  const manifest = {
    format_version: 1,
    archive_name: path.basename(archive),
    archive_sha256: sha256(bundle),
    entrypoint,
    skill_root: skillRoot,
    file_count: entries.length,
    total_uncompressed_bytes: totalUncompressedBytes,
    limits,
    capability_gate: {
      mode: hasScripts || hasMcpContacts ? "installation-only" : "compact",
      has_scripts: hasScripts,
      has_mcp_contacts: hasMcpContacts,
      reasons: [
        ...(hasScripts ? ["scripts-present"] : []),
        ...(hasMcpContacts ? ["mcp-contact-present"] : []),
      ],
      script_files: scriptFiles,
      mcp_signals: uniqueMcpSignals,
    },
    text_files: textFiles,
    omitted_files: omittedFiles,
  };
  await writeFile(path.join(output, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return manifest;
}

function parseArguments(argv) {
  const options = { limits: {} };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (!value.startsWith("-") && !options.archive) options.archive = value;
    else if (value === "--output-dir") options.output = argv[++index];
    else if (value === "--max-files") options.limits.maxFiles = Number(argv[++index]);
    else if (value === "--max-total-bytes") options.limits.maxTotalBytes = Number(argv[++index]);
    else if (value === "--max-file-bytes") options.limits.maxFileBytes = Number(argv[++index]);
    else if (value === "--max-ratio") options.limits.maxRatio = Number(argv[++index]);
    else throw new ArchiveValidationError(`unknown or misplaced argument: ${value}`);
  }
  if (!options.archive || !options.output) {
    throw new ArchiveValidationError("usage: inspect-skill-zip.mjs SOURCE.zip --output-dir EMPTY_DIR");
  }
  for (const [name, value] of Object.entries(options.limits)) {
    if (!Number.isFinite(value) || value <= 0) throw new ArchiveValidationError(`invalid ${name} limit`);
  }
  return options;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  try {
    const options = parseArguments(process.argv.slice(2));
    const manifest = await inspectArchive(options.archive, options.output, options.limits);
    process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`error: ${error.message}\n`);
    process.exitCode = 2;
  }
}
