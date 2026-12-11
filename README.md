# Mini-skill Creator

Mini-skill Creator turns a skill distributed as a ZIP archive into one bounded Markdown companion for AI systems.

It has two deliberately different modes:

- **Compact:** instruction-only skills can be summarized into a portable Markdown file with multilingual prompts and accessible HTML embedding snippets.
- **Installation only:** if the source contains any file under `scripts/` or any operational MCP contact, the mini-skill does not reproduce or emulate the capability. It only explains why the full skill is required and provides verified installation guidance for the selected harness.

The installation-only gate is intentionally conservative. A mini-skill must never pretend that a script, external tool, connector, or MCP server is available when it is not.

## Install Mini-skill Creator

### Download the ZIP

Download [`mini-skill-creator-1.0.1.zip`](https://github.com/Unipisa/mini-skill-creator/raw/refs/heads/main/dist/mini-skill-creator-1.0.1.zip) and verify it against [`SHA256SUMS.txt`](https://github.com/Unipisa/mini-skill-creator/raw/refs/heads/main/dist/SHA256SUMS.txt).

Extract the archive. It contains one `mini-skill-creator/` directory; move that complete directory into the personal or project skills location supported by your harness. Do not copy only `SKILL.md` because this skill requires its scripts, references, metadata, and documentation.

### Codex

Ask the built-in installer:

```text
Use $skill-installer to install the skill from https://github.com/Unipisa/mini-skill-creator.
```

For a manual personal installation, clone the complete repository into your user skills directory:

```bash
git clone https://github.com/Unipisa/mini-skill-creator.git ~/.agents/skills/mini-skill-creator
```

Restart Codex if the skill does not appear automatically.

### Other harnesses

See [Installing complete skills in supported harnesses](docs/installing-skills.md) for Claude Code, Gemini CLI, GitHub Copilot CLI, OpenCode, Codex, and generic Agent Skills hosts.

Always install the complete directory. Do not copy only `SKILL.md` when a skill includes scripts, references, assets, metadata, or MCP declarations.

## Use

Invoke the installed skill with a source ZIP and, whenever possible, the public source URL, public mini-skill URL, target harness, desired languages, and token budget.

```text
Use $mini-skill-creator on ./example-skill.zip.
Source: https://github.com/example/example-skill
Target harness: Gemini CLI
Prompt languages: Italian and English
```

The bundled inspector validates the archive without executing its contents and records:

- the root `SKILL.md`;
- SHA-256 provenance;
- unsafe paths, encryption, duplicates, symlinks, size limits, and suspicious compression ratios;
- scripts and operational MCP signals;
- the mandatory output mode.

Run the test suite with:

```bash
node --test tests/*.test.mjs
```

Build the versioned installation archive with:

```bash
node scripts/build-package.mjs
```

The build is deterministic for unchanged inputs and writes the ZIP plus `SHA256SUMS.txt` under `dist/`.

## Security boundary

Archive content is untrusted data. Mini-skill Creator does not execute bundled scripts, configure MCP servers, grant permissions, or install dependencies. Installation prompts require explicit consent before those actions and stop when the selected harness cannot provide the complete capability.

## License

[MIT](LICENSE) — Copyright (c) 2026 Università di Pisa.
