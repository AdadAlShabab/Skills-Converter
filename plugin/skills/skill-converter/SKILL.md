---
name: skill-converter
description: >-
  Convert any Claude Code, OpenAI Codex, Antigravity, or Gemini CLI skill,
  plugin, or Git repository into a ready-to-use target skill or plugin.
  Use when the user asks to convert, port, import, or export skills or plugins
  between Claude, Codex, Antigravity, and Gemini CLI.
---

# Skill & Plugin Converter

Use the bundled CLI (`packages/cli/dist/cli.mjs` in the converter workspace, or `npx skills-converter`) to convert skills, plugins, `.zip` archives, or Git repositories deterministically.

## Quick Usage

```bash
node "<converter-repo>/packages/cli/dist/cli.mjs" convert "<input-dir-zip-or-git-url>" \
  --to <antigravity|gemini-cli|claude|codex> \
  [--from <auto|claude|codex|antigravity|gemini-cli>] \
  [--name <plugin-name>] \
  [--out <output-dir-or-zip>] \
  [--install]
```

## Workflow

1. Run `convert` with `--to antigravity` (or the user's requested target). Use `--install` to write directly into `~/.gemini/config/plugins/<name>/` (or `--out` for a custom directory or `.zip`).
2. Review any printed `Warnings:` (for example, unmapped Claude `allowed-tools`, legacy `sse` MCP transports, or `hooks.json` tool-matcher differences) and report them clearly to the user.
3. If installed as an Antigravity plugin, give the user a link to review and toggle it: `[<plugin-name>](customization://<plugin-name>)`.
