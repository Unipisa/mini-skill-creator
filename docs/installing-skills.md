# Installing complete skills in supported harnesses

Last verified: 11 December 2026.

This guide is for complete Agent Skills directories, especially skills that contain scripts or operational MCP dependencies. Harness behavior changes over time: verify the linked primary documentation before publishing generated instructions.

Mini-skill Creator itself is available as a complete [versioned ZIP](https://github.com/Unipisa/mini-skill-creator/raw/refs/heads/main/dist/mini-skill-creator-1.0.1.zip) with a published [SHA-256 checksum](https://github.com/Unipisa/mini-skill-creator/raw/refs/heads/main/dist/SHA256SUMS.txt). After verification, extract its single root directory and follow the harness-specific placement below.

## Safety baseline

Before installation:

1. verify the repository or archive URL and review its `SKILL.md`, scripts, metadata, and license;
2. install the entire skill directory, not only `SKILL.md`;
3. do not execute scripts merely to install or inspect the skill;
4. identify external packages, permissions, credentials, connectors, and MCP dependencies;
5. obtain explicit user consent before configuring MCP, installing external dependencies, granting access, or executing a script;
6. verify that the harness discovers the installed skill before claiming success.

If the harness cannot install the complete directory or provide a required MCP capability, report that the skill remains unavailable. Do not simulate it with a mini-skill.

## Codex and the ChatGPT desktop app

Official documentation: [Build skills](https://learn.chatgpt.com/docs/build-skills).

Codex includes `$skill-installer`, which can download skills from repositories. Give it a verified repository URL and require installation of the complete directory:

```text
Use $skill-installer to install the complete skill from <repository-url>. Review the source first. Do not execute bundled scripts during installation. List script and MCP dependencies, and ask before configuring MCP, installing dependencies, granting permissions, or running anything. Verify that Codex discovers the installed skill.
```

Manual locations:

| Scope | Directory |
|---|---|
| Personal | `~/.agents/skills/<skill-name>/` |
| Repository | `<repository>/.agents/skills/<skill-name>/` |

Copy or clone the complete skill folder into the selected location. Codex normally detects changes automatically; restart it if the skill does not appear. Invoke a skill with `$skill-name` or inspect available skills with `/skills` where supported.

Codex-specific MCP dependencies may be declared under `dependencies.tools` in `agents/openai.yaml`. Treat an installation or connection prompt as a separate consent step.

## Claude Code

Official documentation: [Extend Claude with skills](https://code.claude.com/docs/en/skills).

Claude Code loads complete skill folders from:

| Scope | Directory |
|---|---|
| Personal | `~/.claude/skills/<skill-name>/` |
| Project | `<repository>/.claude/skills/<skill-name>/` |

Download or clone the full directory into the appropriate location. Start Claude Code in the project and verify the skill with `/skills` or invoke it as `/skill-name`.

Suggested installation prompt:

```text
Install the complete skill from <repository-url> for Claude Code. Review the repository first, then place the whole skill directory under ~/.claude/skills/<skill-name>/ for personal use or .claude/skills/<skill-name>/ for this project. Do not execute scripts during installation. Report every script and MCP dependency and ask before configuring or running it. Verify the skill appears in /skills.
```

Installing a skill does not by itself configure a required MCP server. Follow Claude Code's official MCP documentation and preserve the user's approval and credential boundaries.

## Gemini CLI

Official documentation: [Managing Agent Skills](https://geminicli.com/docs/cli/using-agent-skills/).

Install from a verified remote repository:

```bash
gemini skills install <repository-url>
```

The default scope is the user profile. For the current workspace:

```bash
gemini skills install <repository-url> --scope workspace
```

Verify with `/skills list`; use `/skills reload` if the skill was added during a running session. Gemini CLI asks for installation consent for remote skills and activation consent when a skill needs access to its resources. Review scripts and MCP dependencies before granting either.

Suggested prompt:

```text
Install the complete skill from <repository-url> with Gemini CLI for <user-or-workspace> scope. Do not execute scripts during installation. Show script and MCP dependencies before requesting consent, then verify the skill with /skills list.
```

## GitHub Copilot CLI

Official documentation: [Adding agent skills for GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills) and [Copilot CLI command reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference).

For skills with supporting files, first download or clone the complete directory. Personal and project locations include:

| Scope | Directory |
|---|---|
| Personal | `~/.copilot/skills/<skill-name>/` or `~/.agents/skills/<skill-name>/` |
| Project | `<repository>/.github/skills/<skill-name>/`, `.agents/skills/<skill-name>/`, or `.claude/skills/<skill-name>/` |

The CLI can also register a cloned directory:

```bash
copilot skill add <complete-local-skill-directory>
```

After installation, run `/skills reload` in a session and `/skills get <skill-name>` to verify the loaded source. Avoid installing only a remote `SKILL.md` URL when the skill depends on sibling files.

Suggested prompt:

```text
Clone or download the complete skill from <repository-url>, review it, and install the whole directory for GitHub Copilot CLI. Do not execute scripts during installation. List scripts and MCP dependencies and obtain consent before configuring or running them. Reload skills and verify with /skills get <skill-name>.
```

## OpenCode

Official documentation: [Skills](https://opencode.ai/docs/skills/).

OpenCode discovers complete skill directories from:

| Scope | Directory |
|---|---|
| Personal | `~/.config/opencode/skills/<skill-id>/` |
| Personal compatibility | `~/.claude/skills/<skill-id>/` or `~/.agents/skills/<skill-id>/` |
| Project | `<repository>/.opencode/skills/<skill-id>/` |
| Project compatibility | `<repository>/.claude/skills/<skill-id>/` or `.agents/skills/<skill-id>/` |

Clone or copy the complete skill directory into one location, restart or reload the OpenCode session as appropriate, and invoke it with `@skill-id`. Check the selected agent's `skill` permission if it is not discovered.

OpenCode also supports explicitly configured local directories and versioned same-origin HTTP catalogs. A normal GitHub repository URL is not automatically an OpenCode catalog, so do not present it as one unless the repository publishes the required `index.json` structure.

## Generic Agent Skills hosts

Specification: [Agent Skills overview](https://agentskills.io/home) and [Agent Skills specification](https://agentskills.io/specification).

For an unknown harness:

1. confirm that it supports the Agent Skills standard and complete directory-based skills;
2. find its official personal or project skill location;
3. copy the whole directory containing `SKILL.md` and all supporting files;
4. use only an officially documented reload, discovery, or invocation mechanism;
5. configure MCP separately and only with explicit consent.

If official documentation cannot establish those steps, leave `HARNESS_REQUIRED` in the generated mini-skill and direct the user to this guide. Never invent a command or directory.
