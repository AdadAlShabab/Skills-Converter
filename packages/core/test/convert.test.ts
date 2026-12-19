import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  convertFiles,
  detectFormat,
  parseFrontmatter,
  serializeFrontmatter,
  zipFiles,
  unzipFiles,
} from '../src/index.ts';

describe('skills-converter core', () => {
  it('detects Claude Code plugin and converts to Antigravity', () => {
    const claudeFiles = [
      {
        path: 'my-repo-main/.claude-plugin/plugin.json',
        content: JSON.stringify({
          name: 'Code Review Kit',
          version: '1.2.0',
          description: 'Review helper',
          keywords: ['review'],
        }),
      },
      {
        path: 'my-repo-main/skills/pr-review/SKILL.md',
        content: [
          '---',
          'name: pr-review',
          'description: Review pull requests',
          'allowed-tools: [Read, Bash]',
          '---',
          'Run `${CLAUDE_PLUGIN_ROOT}/scripts/check.sh`.',
        ].join('\n'),
      },
      {
        path: 'my-repo-main/skills/pr-review/scripts/check.sh',
        content: '#!/bin/sh\necho ok\n',
      },
      {
        path: 'my-repo-main/commands/quick-lint.md',
        content: '---\ndescription: Run quick lint\n---\nLint $ARGUMENTS now.',
      },
      {
        path: 'my-repo-main/agents/reviewer.md',
        content: '---\nname: reviewer\ndescription: Security reviewer\ntools: [Read, Grep, Bash]\n---\nAudit code.',
      },
      {
        path: 'my-repo-main/.mcp.json',
        content: JSON.stringify({
          mcpServers: {
            github: {
              url: 'https://api.github.com/mcp',
              headers: { Authorization: 'Bearer ${GITHUB_TOKEN}' },
            },
          },
        }),
      },
      {
        path: 'my-repo-main/hooks/hooks.json',
        content: '{"PreToolUse":[]}',
      },
      {
        path: 'my-repo-main/CLAUDE.md',
        content: '# Rules\nAlways write tests.',
      },
    ];

    const res = convertFiles(claudeFiles, { target: 'antigravity' });
    assert.equal(res.detectedSource, 'claude');
    assert.equal(res.summary.pluginName, 'code-review-kit');
    assert.equal(res.summary.skillsCount, 2);
    assert.equal(res.summary.agentsCount, 1);
    assert.equal(res.summary.mcpServersCount, 1);

    const byPath = new Map(res.files.map((f) => [f.path, f.content]));
    const agyManifest = JSON.parse(String(byPath.get('plugin.json')));
    assert.equal(agyManifest.name, 'code-review-kit');
    assert.equal(agyManifest.keywords, undefined);

    assert.ok(byPath.has('skills/pr-review/SKILL.md'));
    assert.ok(byPath.has('skills/pr-review/scripts/check.sh'));
    assert.ok(byPath.has('skills/quick-lint/SKILL.md'));
    assert.match(String(byPath.get('skills/quick-lint/SKILL.md')), /the user request/);

    const agentMd = String(byPath.get('agents/reviewer.md'));
    assert.match(agentMd, /subagent: true/);
    assert.match(agentMd, /read_file/);
    assert.match(agentMd, /run_command/);

    const mcp = JSON.parse(String(byPath.get('mcp_config.json')));
    assert.equal(mcp.mcpServers.github.variables[0].name, 'GITHUB_TOKEN');
    assert.ok(byPath.has('hooks.json'));
    assert.ok(byPath.has('rules/AGENTS.md'));
  });

  it('converts Codex skill repo to Gemini CLI extension', () => {
    const codexFiles = [
      {
        path: '.codex-plugin/plugin.json',
        content: JSON.stringify({ name: 'codex-helper', version: '0.1.0', description: 'Codex tools' }),
      },
      {
        path: '.agents/skills/pdf-tools/SKILL.md',
        content: '---\nname: pdf-tools\ndescription: Process PDFs\ncompatibility: Python 3.10+\n---\n# PDF\nExtract text.',
      },
      {
        path: 'AGENTS.md',
        content: 'Use strict mode.',
      },
      {
        path: '.mcp.json',
        content: JSON.stringify({ mcpServers: { docs: { url: 'https://docs.example.com/mcp' } } }),
      },
    ];

    const res = convertFiles(codexFiles, { target: 'gemini-cli' });
    assert.equal(res.detectedSource, 'codex');
    const byPath = new Map(res.files.map((f) => [f.path, f.content]));
    const ext = JSON.parse(String(byPath.get('gemini-extension.json')));
    assert.equal(ext.mcpServers.docs.httpUrl, 'https://docs.example.com/mcp');
    assert.ok(byPath.has('skills/pdf-tools/SKILL.md'));
    assert.ok(byPath.has('GEMINI.md'));
  });

  it('converts Gemini CLI TOML commands and Antigravity plugin back to Claude Code', () => {
    const geminiFiles = [
      {
        path: 'gemini-extension.json',
        content: JSON.stringify({
          name: 'git-helper',
          version: '1.0.0',
          description: 'Git helpers',
          mcpServers: { remote: { httpUrl: 'https://example.com/mcp' } },
        }),
      },
      {
        path: 'commands/git/commit.toml',
        content: 'description = "Draft a commit message"\nprompt = """Draft commit for {{args}}."""',
      },
      {
        path: 'GEMINI.md',
        content: 'Follow conventional commits.',
      },
    ];

    assert.equal(detectFormat(geminiFiles), 'gemini-cli');
    const res = convertFiles(geminiFiles, { target: 'claude' });
    const byPath = new Map(res.files.map((f) => [f.path, f.content]));

    assert.ok(byPath.has('.claude-plugin/plugin.json'));
    assert.ok(byPath.has('skills/git-commit/SKILL.md'));
    assert.match(String(byPath.get('skills/git-commit/SKILL.md')), /the user request/);
    assert.ok(byPath.has('CLAUDE.md'));
    const mcp = JSON.parse(String(byPath.get('.mcp.json')));
    assert.equal(mcp.mcpServers.remote.url, 'https://example.com/mcp');
  });

  it('synthesizes frontmatter for bare SKILL.md and round-trips through zip', () => {
    const bareFiles = [
      {
        path: 'skills/bare-skill/SKILL.md',
        content: '# Bare Skill\n\nHelps format SQL queries cleanly.\n',
      },
    ];
    const res = convertFiles(bareFiles, { target: 'antigravity' });
    const zipped = zipFiles(res.files, res.summary.pluginName);
    const unzipped = unzipFiles(zipped);
    const skill = unzipped.find((f) => f.path.endsWith('skills/bare-skill/SKILL.md'));
    if (!skill) assert.fail('Expected skills/bare-skill/SKILL.md in unzipped output');
    assert.match(String(skill.content), /name: bare-skill/);
    assert.match(String(skill.content), /Helps format SQL queries cleanly/);
  });

  it('rejects path traversal (Zip Slip) segments', () => {
    assert.throws(
      () => convertFiles([{ path: '../../evil.txt', content: 'x' }], { target: 'antigravity' }),
      /Unsafe path traversal/,
    );
  });

  it('round-trips escaped quotes and backslashes in frontmatter', () => {
    const description = 'A "quoted" path: C:\\skills\\README.md';
    const serialized = serializeFrontmatter({ description }, 'Skill body.');
    assert.equal(parseFrontmatter(serialized).data.description, description);
  });
});
