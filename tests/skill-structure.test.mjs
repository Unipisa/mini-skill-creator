import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("SKILL.md has valid minimal frontmatter", async () => {
  const content = await readFile(path.join(ROOT, "SKILL.md"), "utf8");
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  assert.ok(match, "frontmatter is missing");
  const name = match[1].match(/^name:\s*(.+)$/m)?.[1]?.trim();
  const description = match[1].match(/^description:\s*(.+)$/m)?.[1]?.trim();
  assert.equal(name, "mini-skill-creator");
  assert.match(name, /^[a-z0-9-]+$/);
  assert.ok(description && description.length <= 1024);
  assert.doesNotMatch(description, /[<>]/);
  assert.doesNotMatch(content, /^\s*\[TODO:[^\n]*\]\s*$/m);
  assert.match(match[1], /^\s{2}version:\s*"1\.0\.1"$/m);
});

test("UI metadata is consistent with the skill", async () => {
  const content = await readFile(path.join(ROOT, "agents", "openai.yaml"), "utf8");
  const shortDescription = content.match(/^\s*short_description:\s*"([^"]+)"/m)?.[1];
  assert.ok(shortDescription && shortDescription.length >= 25 && shortDescription.length <= 64);
  assert.match(content, /\$mini-skill-creator/);
});

test("the output template provides prompt and accessible HTML patterns", async () => {
  const content = await readFile(path.join(ROOT, "references", "output-template.md"), "utf8");
  assert.match(content, /answer in the language used in that question/);
  assert.match(content, /installation-only because the full skill contains scripts or operational MCP contacts/);
  assert.match(content, /do not execute any bundled script during installation/);
  assert.match(content, /type="button"/);
  assert.match(content, /role="status"/);
  assert.match(content, /navigator\.clipboard\.writeText/);
  assert.doesNotMatch(content, /innerHTML/);
});

test("the public installation guide covers supported harnesses", async () => {
  const content = await readFile(path.join(ROOT, "docs", "installing-skills.md"), "utf8");
  for (const harness of ["Codex", "Claude Code", "Gemini CLI", "GitHub Copilot CLI", "OpenCode", "Generic Agent Skills"]) {
    assert.match(content, new RegExp(harness));
  }
  assert.match(content, /Last verified: 11 December 2026/);
  assert.match(content, /explicit user consent/);
});

test("the repository carries the UniPi MIT license identity", async () => {
  const content = await readFile(path.join(ROOT, "LICENSE"), "utf8");
  assert.match(content, /^MIT License/);
  assert.match(content, /Copyright \(c\) 2026 Università di Pisa/);
});
