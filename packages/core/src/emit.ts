import type {
  AgentEntry,
  AgentFormat,
  McpServerEntry,
  PluginBundle,
  SkillEntry,
  VirtualFile,
} from './types.ts';
import { toKebabCase } from './detect.ts';
import { serializeFrontmatter } from './frontmatter.ts';
import { mapClaudeToolsToAgy } from './parse.ts';

const AGY_TO_CLAUDE_TOOLS: Record<string, string> = {
  read_file: 'Read',
  edit_file: 'Edit',
  write_file: 'Write',
  run_command: 'Bash',
  manage_task: 'Bash',
  search_web: 'WebSearch',
};

function mapAgyToolsToClaude(tools: string[] | undefined): string[] | undefined {
  if (!tools || tools.length === 0) return undefined;
  const mapped = new Set<string>();
  for (const t of tools) {
    const lower = t.trim().toLowerCase();
    mapped.add(AGY_TO_CLAUDE_TOOLS[lower] ?? t);
  }
  return Array.from(mapped);
}

function rewritePathVars(text: string, target: AgentFormat, warnings: string[], contextLabel: string): string {
  let out = text;
  if (target === 'gemini-cli' && out.includes('${CLAUDE_PLUGIN_ROOT}')) {
    out = out.replace(/\$\{CLAUDE_PLUGIN_ROOT\}/g, '${extensionPath}');
    warnings.push(`${contextLabel}: rewrote \${CLAUDE_PLUGIN_ROOT} -> \${extensionPath}.`);
  } else if (target === 'claude' && out.includes('${extensionPath}')) {
    out = out.replace(/\$\{extensionPath\}/g, '${CLAUDE_PLUGIN_ROOT}');
    warnings.push(`${contextLabel}: rewrote \${extensionPath} -> \${CLAUDE_PLUGIN_ROOT}.`);
  } else if ((target === 'antigravity' || target === 'codex') &&
    (out.includes('${CLAUDE_PLUGIN_ROOT}') || out.includes('${extensionPath}'))) {
    warnings.push(
      `${contextLabel}: contains \${CLAUDE_PLUGIN_ROOT} or \${extensionPath}; verify relative script paths after conversion.`,
    );
  }
  return out;
}

function emitSkillFiles(
  skill: SkillEntry,
  target: AgentFormat,
  warnings: string[],
): VirtualFile[] {
  const out: VirtualFile[] = [];
  const fm: Record<string, unknown> = {
    name: toKebabCase(skill.name),
    description:
      target === 'codex' && skill.description.length > 1024
        ? skill.description.slice(0, 1021) + '...'
        : skill.description,
  };

  if (target === 'claude') {
    if (skill.frontmatter['allowed-tools']) fm['allowed-tools'] = skill.frontmatter['allowed-tools'];
    if (skill.frontmatter['disable-model-invocation'] !== undefined) {
      fm['disable-model-invocation'] = skill.frontmatter['disable-model-invocation'];
    }
    if (skill.frontmatter.context) fm.context = skill.frontmatter.context;
    if (skill.frontmatter.version) fm.version = skill.frontmatter.version;
    if (skill.frontmatter.author) fm.author = skill.frontmatter.author;
  } else if (target === 'codex') {
    if (skill.frontmatter.license) fm.license = skill.frontmatter.license;
    if (skill.frontmatter.compatibility) fm.compatibility = skill.frontmatter.compatibility;
    if (skill.frontmatter.metadata) fm.metadata = skill.frontmatter.metadata;
  } else {
    if (skill.frontmatter['allowed-tools']) {
      warnings.push(
        `Skill "${skill.name}": Claude "allowed-tools" has no ${target} equivalent and was omitted.`,
      );
    }
    if (skill.frontmatter['disable-model-invocation'] === true) {
      warnings.push(
        `Skill "${skill.name}": Claude "disable-model-invocation: true" is not enforced in ${target}.`,
      );
    }
  }

  const body = rewritePathVars(skill.body, target, warnings, `Skill "${skill.name}"`);
  out.push({
    path: `skills/${fm.name}/SKILL.md`,
    content: serializeFrontmatter(fm, body),
  });

  for (const extra of skill.extras) {
    const content =
      typeof extra.content === 'string'
        ? rewritePathVars(extra.content, target, warnings, `Skill "${skill.name}" (${extra.path})`)
        : extra.content;
    out.push({
      path: `skills/${fm.name}/${extra.path}`,
      content,
    });
  }

  return out;
}

function formatMcpServersForTarget(
  servers: Record<string, McpServerEntry>,
  target: AgentFormat,
  warnings: string[],
): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const [name, s] of Object.entries(servers)) {
    const entry: Record<string, unknown> = {};
    if (s.command) entry.command = rewritePathVars(s.command, target, warnings, `MCP "${name}"`);
    if (s.args) entry.args = s.args.map((a) => rewritePathVars(a, target, warnings, `MCP "${name}"`));
    if (s.env) {
      entry.env = Object.fromEntries(
        Object.entries(s.env).map(([k, v]) => [k, rewritePathVars(v, target, warnings, `MCP "${name}"`)]),
      );
    }
    if (s.cwd) entry.cwd = rewritePathVars(s.cwd, target, warnings, `MCP "${name}"`);
    if (s.url) {
      if (target === 'gemini-cli') {
        entry.httpUrl = s.url;
      } else {
        entry.url = s.url;
      }
    }
    if (s.headers) entry.headers = s.headers;
    if (s.disabled !== undefined && target === 'antigravity') entry.disabled = s.disabled;
    if (s.variables && s.variables.length > 0 && target === 'antigravity') {
      entry.variables = s.variables;
    }
    out[name] = entry;
  }
  return out;
}

function emitAgentFile(
  agent: AgentEntry,
  target: AgentFormat,
  warnings: string[],
): VirtualFile | null {
  if (target === 'antigravity') {
    const fm: Record<string, unknown> = {
      name: toKebabCase(agent.name),
      description: agent.description,
      subagent: true,
      mainAgent: false,
      tools: mapClaudeToolsToAgy(agent.tools, warnings, agent.name),
    };
    return {
      path: `agents/${fm.name}.md`,
      content: serializeFrontmatter(fm, agent.body),
    };
  }
  if (target === 'claude') {
    const fm: Record<string, unknown> = {
      name: toKebabCase(agent.name),
      description: agent.description,
    };
    const tools = mapAgyToolsToClaude(agent.tools);
    if (tools) fm.tools = tools;
    return {
      path: `agents/${fm.name}.md`,
      content: serializeFrontmatter(fm, agent.body),
    };
  }
  warnings.push(`Agent "${agent.name}": ${target} plugins do not natively bundle agents/*.md; skipped.`);
  return null;
}

export function emitBundle(bundle: PluginBundle, target: AgentFormat, warnings: string[]): VirtualFile[] {
  const files: VirtualFile[] = [];
  const { manifest, skills, agents, rules, mcpServers, hooksJson, assets, readme } = bundle;
  const hasMcp = Object.keys(mcpServers).length > 0;

  // 1. Manifest + MCP
  if (target === 'antigravity') {
    const agyManifest: Record<string, unknown> = {
      name: manifest.name,
      version: manifest.version ?? '1.0.0',
      description: manifest.description ?? `Converted ${bundle.sourceFormat} plugin (${manifest.name}).`,
    };
    if (manifest.displayName) agyManifest.displayName = manifest.displayName;
    if (manifest.author) {
      agyManifest.author =
        typeof manifest.author === 'object' && manifest.author.name
          ? { name: manifest.author.name, ...(manifest.author.url ? { url: manifest.author.url } : {}) }
          : manifest.author;
    }
    if (manifest.homepage) agyManifest.homepage = manifest.homepage;
    if (manifest.repository) agyManifest.repository = manifest.repository;
    files.push({ path: 'plugin.json', content: JSON.stringify(agyManifest, null, 2) + '\n' });

    if (hasMcp) {
      const formatted = formatMcpServersForTarget(mcpServers, target, warnings);
      files.push({
        path: 'mcp_config.json',
        content: JSON.stringify({ mcpServers: formatted }, null, 2) + '\n',
      });
    }
  } else if (target === 'gemini-cli') {
    const ext: Record<string, unknown> = {
      name: manifest.name,
      version: manifest.version ?? '1.0.0',
      description: manifest.description ?? `Converted ${bundle.sourceFormat} extension (${manifest.name}).`,
    };
    if (manifest.author) {
      ext.author = typeof manifest.author === 'object' ? manifest.author.name : manifest.author;
    }
    if (hasMcp) {
      ext.mcpServers = formatMcpServersForTarget(mcpServers, target, warnings);
    }
    files.push({ path: 'gemini-extension.json', content: JSON.stringify(ext, null, 2) + '\n' });
  } else if (target === 'claude') {
    const claudeManifest: Record<string, unknown> = {
      name: manifest.name,
      version: manifest.version ?? '1.0.0',
      description: manifest.description ?? `Converted ${bundle.sourceFormat} plugin (${manifest.name}).`,
    };
    if (manifest.author) claudeManifest.author = manifest.author;
    if (manifest.homepage) claudeManifest.homepage = manifest.homepage;
    if (manifest.repository) claudeManifest.repository = manifest.repository;
    if (manifest.license) claudeManifest.license = manifest.license;
    if (manifest.keywords) claudeManifest.keywords = manifest.keywords;
    files.push({
      path: '.claude-plugin/plugin.json',
      content: JSON.stringify(claudeManifest, null, 2) + '\n',
    });

    if (hasMcp) {
      files.push({
        path: '.mcp.json',
        content: JSON.stringify({ mcpServers: formatMcpServersForTarget(mcpServers, target, warnings) }, null, 2) + '\n',
      });
    }
  } else if (target === 'codex') {
    const codexManifest: Record<string, unknown> = {
      name: manifest.name,
      version: manifest.version ?? '1.0.0',
      description: manifest.description ?? `Converted ${bundle.sourceFormat} plugin (${manifest.name}).`,
      skills: './skills/',
    };
    if (hasMcp) codexManifest.mcpServers = './.mcp.json';
    files.push({
      path: '.codex-plugin/plugin.json',
      content: JSON.stringify(codexManifest, null, 2) + '\n',
    });

    if (hasMcp) {
      files.push({
        path: '.mcp.json',
        content: JSON.stringify({ mcpServers: formatMcpServersForTarget(mcpServers, target, warnings) }, null, 2) + '\n',
      });
    }
  }

  // 2. Skills
  for (const skill of skills) {
    files.push(...emitSkillFiles(skill, target, warnings));
  }

  // 3. Agents
  for (const agent of agents) {
    const emitted = emitAgentFile(agent, target, warnings);
    if (emitted) files.push(emitted);
  }

  // 4. Rules
  if (rules.length > 0) {
    if (target === 'antigravity') {
      const alwaysOn = rules.filter((r) => !r.trigger || r.trigger === 'always_on');
      const triggered = rules.filter((r) => r.trigger && r.trigger !== 'always_on');
      if (alwaysOn.length > 0) {
        files.push({
          path: 'rules/AGENTS.md',
          content: alwaysOn.map((r) => r.content.trim()).join('\n\n---\n\n') + '\n',
        });
      }
      for (const r of triggered) {
        const fm: Record<string, unknown> = { trigger: r.trigger };
        if (r.globs) fm.globs = r.globs;
        if (r.description) fm.description = r.description;
        files.push({
          path: `rules/${toKebabCase(r.name.replace(/\.md$/, ''))}.md`,
          content: serializeFrontmatter(fm, r.content),
        });
      }
    } else {
      const ruleFile =
        target === 'claude' ? 'CLAUDE.md' : target === 'codex' ? 'AGENTS.md' : 'GEMINI.md';
      files.push({
        path: ruleFile,
        content: rules.map((r) => r.content.trim()).join('\n\n---\n\n') + '\n',
      });
    }
  }

  // 5. Hooks
  if (hooksJson) {
    if (target === 'antigravity') {
      files.push({ path: 'hooks.json', content: hooksJson });
      if (bundle.sourceFormat !== 'antigravity') {
        warnings.push(
          'Copied hooks to plugin-root "hooks.json". Review tool matchers (e.g. Bash/Edit) for Antigravity compatibility.',
        );
      }
    } else if (target === 'claude' || target === 'gemini-cli') {
      files.push({ path: 'hooks/hooks.json', content: hooksJson });
      if (bundle.sourceFormat !== target) {
        warnings.push('Copied hooks to "hooks/hooks.json". Review tool matchers for target compatibility.');
      }
    } else {
      warnings.push('Codex plugins do not standardize hooks.json; hooks were omitted.');
    }
  }

  // 6. Assets & README
  for (const asset of assets) files.push(asset);
  if (readme) files.push({ path: 'README.md', content: readme });

  return files;
}
