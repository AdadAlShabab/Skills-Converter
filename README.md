# Skills & Plugins Converter

**A TypeScript toolkit for converting AI coding-agent skills, plugins, rules, agents, hooks, and MCP configurations across the Claude Code, OpenAI Codex, Antigravity, and Gemini CLI ecosystems.**

Skills & Plugins Converter provides:

- a reusable conversion core,
- a Node.js command-line interface,
- a Chrome Manifest V3 extension with a graphical interface,
- and a bundled **Skill & Plugin Converter** plugin definition.

The project accepts local directories, ZIP archives, Git repository URLs, GitHub repository URLs, and GitHub `tree` URLs. It produces a ready-to-package target bundle and reports conversions that require manual review.

## Table of Contents

- [Why this project exists](#why-this-project-exists)
- [Supported platforms](#supported-platforms)
- [Features](#features)
- [Conversion overview](#conversion-overview)
- [Getting started](#getting-started)
- [CLI usage](#cli-usage)
- [Browser extension](#browser-extension)
- [Output layouts](#output-layouts)
- [Conversion details](#conversion-details)
- [Core library API](#core-library-api)
- [Repository structure](#repository-structure)
- [Development](#development)
- [Testing](#testing)
- [Security and compatibility](#security-and-compatibility)
- [Limitations](#limitations)
- [Troubleshooting](#troubleshooting)
- [License](#license)

---

## Why this project exists

Claude Code, Codex, Antigravity, and Gemini CLI share many concepts—skills, prompt instructions, tool configuration, MCP servers—but organize and serialize those concepts differently. Moving a plugin manually means rebuilding manifests, frontmatter, directory layouts, command definitions, tool names, environment variables, and path variables.

This repository implements a normalized intermediate bundle and then emits target-specific files. It is designed to automate the mechanical parts while surfacing lossy or ambiguous conversions as warnings.

## Supported platforms

| Platform identifier | Recognized source layout | Generated target layout |
| --- | --- | --- |
| `claude` | `.claude-plugin/plugin.json`, `.claude/`, `CLAUDE.md`, `hooks/hooks.json`, `commands/*.md` | `.claude-plugin/plugin.json`, `.mcp.json`, `skills/`, `agents/`, `CLAUDE.md`, `hooks/hooks.json` |
| `codex` | `.codex-plugin/plugin.json`, `.agents/skills/`, `AGENTS.md`, `prompts/`, `config.toml` | `.codex-plugin/plugin.json`, `.mcp.json`, `skills/`, `AGENTS.md` |
| `antigravity` | `plugin.json`, `mcp_config.json`, `hooks.json`, `rules/`, `agents/*.md` | `plugin.json`, `mcp_config.json`, `skills/`, `agents/`, `rules/`, `hooks.json` |
| `gemini-cli` | `gemini-extension.json`, `.gemini/`, `GEMINI.md`, `commands/*.toml` | `gemini-extension.json`, `skills/`, `GEMINI.md`, `hooks/hooks.json` |

## Features

- Automatic source-format detection with optional manual override.
- Cross-platform conversion for skill directories and plugin metadata.
- Markdown and TOML command/prompt conversion.
- Claude, Antigravity, Codex, and Gemini skill frontmatter normalization.
- Subagent conversion where the target format supports agents.
- Rule aggregation and Antigravity rule trigger/frontmatter emission.
- MCP JSON and Codex TOML parsing.
- Environment variable and secret-placeholder normalization.
- Claude `${CLAUDE_PLUGIN_ROOT}` and Gemini `${extensionPath}` path-variable rewriting.
- Claude/Antigravity tool-name mapping.
- Hooks copying with target-specific placement and compatibility warnings.
- README and asset preservation.
- ZIP import/export.
- GitHub repository, branch, and subfolder import.
- Optional private-GitHub access through a personal access token.
- Direct CLI installation into platform-specific user directories.
- ZIP Slip and CLI output escape protection.
- Conversion previews and warnings in the browser extension.

## Conversion overview

```text
Input
  ├── local directory
  ├── ZIP archive
  ├── Git URL
  ├── GitHub URL
  └── GitHub branch/subfolder URL
                  │
                  ▼
          format detection
          (or --from / source)
                  │
                  ▼
       normalize into PluginBundle
       ├── manifest
       ├── skills
       ├── agents
       ├── rules
       ├── MCP servers
       ├── hooks
       ├── README
       └── assets
                  │
                  ▼
       emit target bundle
                  │
                  ▼
      directory or ZIP output
```

The core entry point is [`convertFiles()`](packages/core/src/index.ts). Detection, parsing, and emission are intentionally separate so the browser and CLI use the same conversion behavior.

## Getting started

### Requirements

- Node.js 20 or newer
- npm 10 or newer
- Git, for Git URL conversion
- Chrome or a compatible Chromium browser, for the browser extension
- TypeScript and esbuild are installed as workspace development dependencies

### Install dependencies

From the repository root:

```bash
npm install
```

### Build all packages

```bash
npm run build
```

This creates:

- `packages/cli/dist/cli.mjs`
- `packages/extension/dist/app.html`
- `packages/extension/dist/app.js`
- `packages/extension/dist/background.js`
- `packages/extension/dist/manifest.json`
- `packages/extension/dist/styles.css`

## CLI usage

### Build the CLI

```bash
npm run build -w @skills-converter/cli
```

Run it directly:

```bash
node packages/cli/dist/cli.mjs convert <input> --to <target> [options]
```

The package can also expose the `skills-converter` executable when installed as a workspace package or built/linked locally.

### Syntax

```text
skills-converter convert <dir|zip|git-url> --to <target> [options]
```

### Options

| Option | Values | Default | Description |
| --- | --- | --- | --- |
| `--from` | `auto`, `claude`, `codex`, `antigravity`, `gemini-cli` | `auto` | Override source-format detection. |
| `--to` | `antigravity`, `gemini-cli`, `claude`, `codex` | Required | Target format. |
| `--out` | Directory or `.zip` path | `<name>-<target>` | Output location. |
| `--name` | Plugin name | Detected or `converted-plugin` | Override the generated plugin name. |
| `--install` | No value | Disabled | Install the output into the current user's platform directory. |
| `-h`, `--help` |  |  | Print command help. |

### Convert a local directory

```bash
node packages/cli/dist/cli.mjs convert ./my-claude-plugin \
  --to antigravity \
  --out ./dist/my-antigravity-plugin
```

### Convert a ZIP archive

```bash
node packages/cli/dist/cli.mjs convert ./my-plugin.zip \
  --to gemini-cli \
  --out ./dist/my-plugin-gemini.zip
```

### Convert a GitHub repository or subfolder

```bash
# Repository default branch
node packages/cli/dist/cli.mjs convert https://github.com/owner/repository \
  --to claude

# Specific branch and subfolder
node packages/cli/dist/cli.mjs convert \
  https://github.com/owner/repository/tree/main/plugins/my-plugin \
  --to codex \
  --out ./dist/my-plugin
```

For private repositories, configure Git credentials in the environment before cloning. The CLI uses `git clone`; it does not accept a token flag.

### Force the source format

```bash
node packages/cli/dist/cli.mjs convert ./src \
  --from claude \
  --to codex \
  --name code-review
```

If `--from` is omitted or set to `auto`, the converter inspects manifests, known roots, common instructions, commands, and skill frontmatter.

### Install directly

```bash
node packages/cli/dist/cli.mjs convert ./my-plugin \
  --to antigravity \
  --install
```

The default install locations are:

| Target | Default location |
| --- | --- |
| Antigravity | `~/.gemini/config/plugins/<name>` |
| Gemini CLI | `~/.gemini/extensions/<name>` |
| Claude Code | `~/.claude/plugins/<name>` |
| Codex | `~/.codex/plugins/<name>` |

On Windows, `~` resolves through the Node.js `homedir()` implementation.

## Browser extension

The browser extension is built as a Chrome Manifest V3 extension.

### Load for development

1. Run `npm run build -w @skills-converter/extension`.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked**.
5. Select `packages/extension/dist`.
6. Open the extension from the Chrome toolbar.

The extension UI supports:

- GitHub repository or subfolder URLs,
- uploaded ZIP files,
- local folder selection,
- source and target format selection,
- optional plugin-name override,
- conversion warnings,
- generated-file previews,
- clipboard copying,
- downloadable ZIP export.

GitHub input is read through the GitHub REST API. Optional personal access tokens are stored in Chrome extension local storage. Public repositories can be downloaded through `raw.githubusercontent.com`; private-repository or authenticated requests use the GitHub API.

Browser import limits:

- repository trees that GitHub reports as truncated are rejected,
- at most 200 files are imported,
- individual files larger than 2 MiB are skipped,
- `.git` and `node_modules` content is skipped.

## Output layouts

### Claude Code

```text
<output>/
├── .claude-plugin/
│   └── plugin.json
├── .mcp.json               # when MCP servers are present
├── skills/
│   └── <skill-name>/
│       ├── SKILL.md
│       └── <extras>
├── agents/
│   └── <agent-name>.md     # where an agent source is available
├── CLAUDE.md               # when rules are present
└── hooks/
    └── hooks.json
```

### OpenAI Codex

```text
<output>/
├── .codex-plugin/
│   └── plugin.json
├── .mcp.json               # when MCP servers are present
├── skills/
│   └── <skill-name>/
│       ├── SKILL.md
│       └── <extras>
└── AGENTS.md               # when rules are present
```

### Antigravity

```text
<output>/
├── plugin.json
├── mcp_config.json         # when MCP servers are present
├── skills/
│   └── <skill-name>/
│       └── SKILL.md
├── agents/
│   └── <agent-name>.md
├── rules/
│   ├── AGENTS.md           # always-on rules
│   └── <rule-name>.md      # triggered rules
└── hooks.json
```

### Gemini CLI

```text
<output>/
├── gemini-extension.json
├── skills/
│   └── <skill-name>/
│       ├── SKILL.md
│       └── <extras>
├── GEMINI.md               # when rules are present
└── hooks/
    └── hooks.json
```

ZIP output is named with the normalized plugin name as the root folder.

## Conversion details

### Format detection

Detection checks known manifests and roots in this order:

1. Claude manifests, Claude directories, `CLAUDE.md`, Claude hooks, or Markdown commands.
2. Codex manifests, OpenAI metadata, TOML config, or prompts.
3. Gemini manifests, Gemini directories, `GEMINI.md`, or TOML commands.
4. Antigravity manifests, MCP configuration, hooks, or rules.
5. Codex `AGENTS.md` or `.agents/skills`.
6. Claude or Codex-specific skill frontmatter keys.

When detection is inconclusive, it defaults to Claude Code. Use `--from` or the browser's **Source Format** control when this would be ambiguous.

### Skills

The converter discovers skills under:

- `SKILL.md` at the repository root,
- `skills/<name>/SKILL.md`,
- `.claude/skills/<name>/SKILL.md`,
- `.agents/skills/<name>/SKILL.md`,
- `.gemini/skills/<name>/SKILL.md`.

All files beneath a skill directory are preserved as extras, including scripts, references, and assets. Missing frontmatter is synthesized from the skill name and first paragraph. Codex descriptions are truncated to 1024 characters.

### Commands and prompts

- Claude-style `commands/*.md` and Codex-style `prompts/*.md` are emitted as skills.
- Gemini `commands/**/*.toml` files are parsed as skill prompts.
- `$ARGUMENTS`, `$1`, and `{{args}}` placeholders are converted to `the user request`.

### Rules

Always-on instruction files (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`) are carried into the target instruction file. Antigravity targets also understand:

- `always_on`,
- `glob`,
- `model_decision`,
- `manual`.

Antigravity always-on rules are combined into `rules/AGENTS.md`; triggered rules retain frontmatter.

### Agents

Markdown agents under `agents/*.md` are converted to Antigravity or Claude agent frontmatter when supported.

Codex and Gemini targets do not natively emit bundled `agents/*.md` files in this implementation, so agents are skipped and reported as warnings. `agents/openai.yaml` is also reported for manual review.

### MCP servers

The parser supports JSON MCP configuration in standard `mcpServers` form and Codex `config.toml` `[mcp_servers.*]` sections.

Remote URLs are emitted as `url` by most targets and `httpUrl` for Gemini CLI. Codex and Antigravity MCP variables are preserved where applicable. Environment placeholders are normalized as `${VAR}` and Antigravity variable metadata is generated.

Legacy SSE endpoints produce warnings. The converter does not transform an SSE endpoint into a proxy or Streamable HTTP endpoint.

### Tool mapping

Claude tools are mapped to Antigravity tools:

| Claude | Antigravity |
| --- | --- |
| `Read`, `Glob`, `Grep` | `read_file` |
| `Edit`, `MultiEdit` | `edit_file` |
| `Write` | `write_file` |
| `Bash` | `run_command`, `manage_task` |
| `WebSearch`, `WebFetch` | `search_web` |

Antigravity tools are mapped back to Claude tool names when emitting Claude agent files. Unknown tools are omitted or preserved with warnings where target-specific behavior is ambiguous.

### Path variables

| Conversion | Result |
| --- | --- |
| Claude → Gemini CLI | `${CLAUDE_PLUGIN_ROOT}` becomes `${extensionPath}` |
| Gemini CLI → Claude | `${extensionPath}` becomes `${CLAUDE_PLUGIN_ROOT}` |
| Claude/Gemini path variables → Antigravity or Codex | A warning is added for manual relative-path review |

### Hooks

Hooks are copied without rewriting their event schemas or tool matchers:

- Antigravity: `hooks.json`
- Claude: `hooks/hooks.json`
- Gemini CLI: `hooks/hooks.json`
- Codex: omitted with a warning

Target-specific matcher compatibility must be reviewed manually.

## Core library API

The core package exports from [`packages/core/src/index.ts`](packages/core/src/index.ts).

### `convertFiles`

```ts
import { convertFiles } from '@skills-converter/core';

const result = convertFiles(files, {
  source: 'auto',
  target: 'antigravity',
  pluginName: 'my-plugin',
});

console.log(result.detectedSource);
console.log(result.summary);
console.log(result.warnings);
console.log(result.files);
```

### Virtual file input

```ts
type VirtualFile = {
  path: string;
  content: string | Uint8Array;
};
```

Paths are normalized to forward slashes and rejected if they contain `..` path segments.

### Result

```ts
type ConvertResult = {
  detectedSource: AgentFormat;
  target: AgentFormat;
  files: VirtualFile[];
  warnings: string[];
  summary: {
    pluginName: string;
    skillsCount: number;
    agentsCount: number;
    rulesCount: number;
    mcpServersCount: number;
    hasHooks: boolean;
  };
};
```

### Other exports

- `detectFormat`
- `normalizePath`
- `stripCommonRoot`
- `toKebabCase`
- `parseFrontmatter`
- `serializeFrontmatter`
- `parseSimpleToml`
- `isProbablyText`
- `unzipFiles`
- `zipFiles`

## Repository structure

```text
.
├── package.json                 # npm workspaces and root scripts
├── tsconfig.base.json           # shared strict TypeScript configuration
├── packages/
│   ├── core/
│   │   ├── src/
│   │   │   ├── index.ts         # public conversion API
│   │   │   ├── detect.ts        # path normalization and format detection
│   │   │   ├── parse.ts         # normalized PluginBundle parsing
│   │   │   ├── emit.ts          # target bundle emission
│   │   │   ├── frontmatter.ts   # YAML frontmatter and TOML parsing
│   │   │   ├── mcp.ts           # MCP JSON/TOML normalization
│   │   │   ├── zip.ts           # ZIP and text/binary handling
│   │   │   └── types.ts         # shared type definitions
│   │   └── test/
│   │       └── convert.test.ts
│   ├── cli/
│   │   ├── src/index.ts         # CLI argument parsing and filesystem output
│   │   ├── build.mjs            # esbuild configuration
│   │   └── package.json
│   └── extension/
│       ├── src/
│       │   ├── app.ts           # extension UI workflow
│       │   ├── background.ts    # extension action and tab behavior
│       │   └── github.ts        # GitHub API repository loader
│       ├── app.html
│       ├── styles.css
│       ├── manifest.json
│       └── build.mjs
└── plugin/
    ├── plugin.json
    └── skills/skill-converter/
        └── SKILL.md
```

## Development

### Available scripts

| Command | Description |
| --- | --- |
| `npm test` | Run Node.js test files for the core package. |
| `npm run typecheck` | Type-check all source and test TypeScript files without emitting output. |
| `npm run build` | Build the CLI and Chrome extension. |
| `npm run build -w @skills-converter/cli` | Build only the CLI. |
| `npm run build -w @skills-converter/extension` | Build only the browser extension. |

### TypeScript conventions

- strict TypeScript,
- ES2022 target,
- NodeNext module resolution,
- no emitted build artifacts from `tsc`,
- esbuild for runtime bundles.

## Testing

Core tests use Node's built-in `node:test` runner.

```bash
npm test
```

Run type-checking before submitting changes:

```bash
npm run typecheck
```

The current test suite covers:

- Claude → Antigravity conversion,
- Codex → Gemini CLI conversion,
- Gemini TOML commands → Claude conversion,
- missing skill frontmatter synthesis,
- ZIP round trips,
- path-traversal rejection.

Run the complete build after source changes:

```bash
npm run build
```

## Security and compatibility

- Input paths containing `..` are rejected.
- CLI output paths are checked against the resolved output root.
- GitHub subpaths are checked against the cloned temporary repository.
- ZIP entries are normalized and traversal segments are rejected during ZIP handling.
- `.git` and `node_modules` directories are excluded from directory and browser imports.
- GitHub browser requests use the optional PAT only for GitHub API metadata/blob calls.
- MCP headers and environment variables may contain secrets; they are preserved as references or variables and are not printed or stored in generated source except when already present in the input.
- The browser stores an optional GitHub PAT in Chrome local extension storage. Clear or replace it in the extension UI before using an account or machine you do not control.

## Limitations

- Frontmatter and TOML support is intentionally lightweight, not a complete YAML or TOML implementation.
- Target ecosystems evolve independently; generated bundles should be validated against the installed platform version.
- Codex and Gemini do not currently emit all agent formats supported by Claude or Antigravity.
- Codex hooks are omitted.
- Hooks are copied; event names and tool matchers are not translated.
- Unknown tool names cannot be mapped reliably and may be omitted.
- MCP transports are normalized rather than fully translated.
- The browser GitHub loader is limited to 200 files and a 2 MiB per-file limit.
- GitHub URLs containing branch names with slashes may require a repository subpath URL that does not become ambiguous.
- No remote conversion service is used; conversion runs locally or in the browser.

## Troubleshooting

### Source format detected incorrectly

Set `--from <format>` in the CLI or choose a source explicitly in the browser.

### Output name differs from expected

Pass `--name <plugin-name>` or set **Plugin Name Override** in the browser. Names are normalized to lowercase kebab case and limited to 64 characters.

### ZIP import fails

Confirm that the archive contains files rather than a nested archive and that entries do not contain absolute or `..` path segments.

### GitHub tree is truncated

Provide a more specific `/tree/<branch>/<subpath>` URL. This is a GitHub API response limit, not a converter parser limit.

### Private GitHub repository is inaccessible

In the browser, provide a PAT with repository read access. For the CLI, ensure Git has credentials that permit cloning the repository.

### MCP environment variables remain unresolved

Review the generated MCP configuration and supply the variables in the target application's supported secret/environment configuration.

### Warning is reported for hooks or agents

Review the target platform's current documentation and generated files before installation. Warnings indicate lossy or target-specific fields, not that the complete conversion failed.

## License

No root `LICENSE` or `LICENSE.md` file is currently present in this repository. Copyright and redistribution terms should be confirmed with the repository owner before distribution or reuse.
#   S k i l l s - C o n v e r t e r  
 