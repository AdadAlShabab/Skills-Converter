import type {
  AgentEntry,
  AgentFormat,
  McpServerEntry,
  PluginBundle,
  PluginManifest,
  RuleEntry,
  SkillEntry,
  VirtualFile,
} from './types.ts';
import { normalizePath, stripCommonRoot, toKebabCase } from './detect.ts';
import { parseFrontmatter, parseSimpleToml } from './frontmatter.ts';
import { parseCodexTomlMcpServers, parseJsonMcpServers } from './mcp.ts';

function asText(file: VirtualFile): string {
  if (typeof file.content === 'string') return file.content;
  return new TextDecoder().decode(file.content);
}

function firstParagraph(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const buf: string[] = [];
  for (const line of lines) {
    const t = line.trim();
    if (!t) {
      if (buf.length > 0) break;
      continue;
    }
    if (t.startsWith('#')) continue;
    buf.push(t);
  }
  return buf.join(' ').slice(0, 240) || 'Converted agent skill.';
}

const CLAUDE_TO_AGY_TOOLS: Record<string, string[]> = {
  read: ['read_file'],
  glob: ['read_file'],
  grep: ['read_file'],
  edit: ['edit_file'],
  multiedit: ['edit_file'],
  write: ['write_file'],
  bash: ['run_command', 'manage_task'],
  websearch: ['search_web'],
  webfetch: ['search_web'],
};

export function mapClaudeToolsToAgy(tools: string[] | undefined, warnings: string[], agentName: string): string[] {
  if (!tools || tools.length === 0) {
    return ['read_file', 'edit_file', 'write_file', 'run_command', 'manage_task', 'search_web'];
  }
  const mapped = new Set<string>();
  for (const t of tools) {
    const key = t.trim().toLowerCase();
    const targets = CLAUDE_TO_AGY_TOOLS[key];
    if (targets) {
      for (const target of targets) mapped.add(target);
    } else if (['read_file', 'edit_file', 'write_file', 'run_command', 'manage_task', 'search_web'].includes(key)) {
      mapped.add(key);
    } else {
      warnings.push(`Agent "${agentName}": tool "${t}" has no direct Antigravity equivalent and was omitted.`);
    }
  }
  return mapped.size > 0 ? Array.from(mapped) : ['read_file'];
}

export function parseToBundle(
  rawFiles: VirtualFile[],
  sourceFormat: AgentFormat,
  pluginNameOverride: string | undefined,
  warnings: string[],
): PluginBundle {
  const files = stripCommonRoot(rawFiles);
  const byPath = new Map<string, VirtualFile>(files.map((f) => [normalizePath(f.path), f]));

  const manifest: PluginManifest = {
    name: toKebabCase(pluginNameOverride ?? 'converted-plugin'),
  };
  let mcpServers: Record<string, McpServerEntry> = {};
  let hooksJson: string | undefined;
  let readme: string | undefined;
  const skillsMap = new Map<string, SkillEntry>();
  const agents: AgentEntry[] = [];
  const rules: RuleEntry[] = [];
  const assets: VirtualFile[] = [];

  // 1. Parse manifests
  const claudeManifest = byPath.get('.claude-plugin/plugin.json');
  const codexManifest = byPath.get('.codex-plugin/plugin.json');
  const rootManifest = byPath.get('plugin.json');
  const geminiExt = byPath.get('gemini-extension.json');

  const manifestFile = claudeManifest ?? codexManifest ?? rootManifest ?? geminiExt;
  if (manifestFile) {
    try {
      const parsed = JSON.parse(asText(manifestFile)) as Record<string, unknown>;
      if (typeof parsed.name === 'string' && !pluginNameOverride) {
        manifest.name = toKebabCase(parsed.name);
      }
      if (typeof parsed.displayName === 'string') manifest.displayName = parsed.displayName;
      if (typeof parsed.version === 'string') manifest.version = parsed.version;
      if (typeof parsed.description === 'string') manifest.description = parsed.description;
      if (parsed.author) manifest.author = parsed.author as PluginManifest['author'];
      if (typeof parsed.homepage === 'string') manifest.homepage = parsed.homepage;
      if (parsed.repository) manifest.repository = parsed.repository as PluginManifest['repository'];
      if (typeof parsed.license === 'string') manifest.license = parsed.license;
      if (Array.isArray(parsed.keywords)) manifest.keywords = parsed.keywords.map(String);

      if (geminiExt && parsed.mcpServers && typeof parsed.mcpServers === 'object') {
        mcpServers = {
          ...mcpServers,
          ...parseJsonMcpServers(JSON.stringify({ mcpServers: parsed.mcpServers }), warnings),
        };
      }
    } catch {
      warnings.push(`Could not parse manifest "${manifestFile.path}" as JSON; using defaults.`);
    }
  }

  // 2. Parse MCP configs
  for (const mcpPath of ['.mcp.json', 'mcp_config.json']) {
    const f = byPath.get(mcpPath);
    if (f) {
      mcpServers = { ...mcpServers, ...parseJsonMcpServers(asText(f), warnings) };
    }
  }
  const codexToml = byPath.get('config.toml');
  if (codexToml) {
    mcpServers = { ...mcpServers, ...parseCodexTomlMcpServers(asText(codexToml)) };
  }

  // 3. Parse hooks
  const hooksFile = byPath.get('hooks/hooks.json') ?? byPath.get('hooks.json');
  if (hooksFile) {
    hooksJson = asText(hooksFile);
  }

  // 4. Parse README
  const readmeFile = byPath.get('README.md') ?? byPath.get('readme.md');
  if (readmeFile) readme = asText(readmeFile);

  // 5. Discover skills across all standard roots:
  //    skills/<name>/SKILL.md, .claude/skills/<name>/SKILL.md, .agents/skills/<name>/SKILL.md, .gemini/skills/<name>/SKILL.md, or root SKILL.md
  const skillRootPrefixes = ['skills/', '.claude/skills/', '.agents/skills/', '.gemini/skills/'];
  const skillDirs = new Map<string, { skillMd?: VirtualFile; extras: VirtualFile[] }>();

  for (const file of files) {
    const p = normalizePath(file.path);
    if (p === 'SKILL.md') {
      const key = toKebabCase(manifest.name);
      const entry = skillDirs.get(key) ?? { extras: [] };
      entry.skillMd = file;
      skillDirs.set(key, entry);
      continue;
    }

    let matched = false;
    for (const prefix of skillRootPrefixes) {
      if (p.startsWith(prefix)) {
        const rest = p.slice(prefix.length);
        const slashIdx = rest.indexOf('/');
        if (slashIdx !== -1) {
          const dirName = rest.slice(0, slashIdx);
          const relPath = rest.slice(slashIdx + 1);
          const entry = skillDirs.get(dirName) ?? { extras: [] };
          if (relPath === 'SKILL.md') {
            entry.skillMd = file;
          } else {
            entry.extras.push({ path: relPath, content: file.content });
          }
          skillDirs.set(dirName, entry);
          matched = true;
          break;
        }
      }
    }
    if (matched) continue;

    // Standalone root skill support files (scripts/, references/, assets/) when root SKILL.md exists
    if (byPath.has('SKILL.md') && (p.startsWith('scripts/') || p.startsWith('references/'))) {
      const key = toKebabCase(manifest.name);
      const entry = skillDirs.get(key) ?? { extras: [] };
      entry.extras.push({ path: p, content: file.content });
      skillDirs.set(key, entry);
    }
  }

  for (const [dirName, { skillMd, extras }] of skillDirs.entries()) {
    if (!skillMd) continue;
    const raw = asText(skillMd);
    const { data, body, hasFrontmatter } = parseFrontmatter(raw);
    const name = toKebabCase(typeof data.name === 'string' && data.name ? data.name : dirName);
    const description =
      typeof data.description === 'string' && data.description.trim()
        ? data.description.trim()
        : firstParagraph(body);
    if (!hasFrontmatter || !data.description) {
      warnings.push(`Skill "${name}": synthesized missing frontmatter/description from content.`);
    }
    skillsMap.set(name, {
      name,
      description,
      body: body.trimStart(),
      frontmatter: data,
      extras,
    });
  }

  // If no plugin manifest was present and there's a single skill, derive plugin name from it
  if (!manifestFile && !pluginNameOverride && skillsMap.size === 1) {
    const [onlySkill] = Array.from(skillsMap.values());
    manifest.name = onlySkill.name;
    manifest.description = manifest.description ?? onlySkill.description;
  }

  // 6. Parse slash commands & prompts -> skills (commands/*.md, prompts/*.md, commands/**/*.toml)
  for (const file of files) {
    const p = normalizePath(file.path);
    if ((p.startsWith('commands/') || p.startsWith('prompts/')) && p.endsWith('.md')) {
      const base = p.replace(/^(commands|prompts)\//, '').replace(/\.md$/, '').replace(/\//g, '-');
      const name = toKebabCase(base);
      const { data, body } = parseFrontmatter(asText(file));
      const cleanedBody = body
        .replace(/\$ARGUMENTS|\$1/g, 'the user request')
        .trimStart();
      if (!skillsMap.has(name)) {
        skillsMap.set(name, {
          name,
          description:
            typeof data.description === 'string' && data.description.trim()
              ? data.description.trim()
              : firstParagraph(cleanedBody),
          body: cleanedBody,
          frontmatter: { ...data, _fromCommand: true },
          extras: [],
        });
      }
    } else if (p.startsWith('commands/') && p.endsWith('.toml')) {
      const base = p.replace(/^commands\//, '').replace(/\.toml$/, '').replace(/\//g, '-');
      const name = toKebabCase(base);
      const parsed = parseSimpleToml(asText(file));
      const prompt = typeof parsed.prompt === 'string' ? parsed.prompt : '';
      const cleanedBody = prompt.replace(/\{\{args\}\}/g, 'the user request').trimStart();
      const desc =
        typeof parsed.description === 'string' && parsed.description.trim()
          ? parsed.description.trim()
          : firstParagraph(cleanedBody);
      if (!skillsMap.has(name)) {
        skillsMap.set(name, {
          name,
          description: desc,
          body: cleanedBody,
          frontmatter: { _fromTomlCommand: true },
          extras: [],
        });
      }
    }
  }

  // 7. Parse subagents (agents/*.md) and warn on agents/openai.yaml
  for (const file of files) {
    const p = normalizePath(file.path);
    if (p === 'agents/openai.yaml') {
      warnings.push('Found "agents/openai.yaml" (Codex runtime metadata); review any custom interface bindings manually.');
      continue;
    }
    if (p.startsWith('agents/') && p.endsWith('.md')) {
      const base = p.slice('agents/'.length, -3);
      const { data, body } = parseFrontmatter(asText(file));
      const name = toKebabCase(typeof data.name === 'string' && data.name ? data.name : base);
      const description =
        typeof data.description === 'string' && data.description.trim()
          ? data.description.trim()
          : firstParagraph(body);
      const rawTools = Array.isArray(data.tools)
        ? data.tools.map(String)
        : typeof data.tools === 'string' && data.tools.trim()
          ? data.tools.split(',').map((s) => s.trim())
          : undefined;
      agents.push({
        name,
        description,
        body: body.trimStart(),
        tools: rawTools,
        frontmatter: data,
      });
    }
  }

  // 8. Parse rules (CLAUDE.md, AGENTS.md, GEMINI.md, rules/*.md)
  for (const file of files) {
    const p = normalizePath(file.path);
    if (p === 'CLAUDE.md' || p === 'AGENTS.md' || p === 'GEMINI.md') {
      rules.push({
        name: p,
        content: asText(file),
        trigger: 'always_on',
      });
    } else if (p.startsWith('rules/') && p.endsWith('.md')) {
      const { data, body } = parseFrontmatter(asText(file));
      rules.push({
        name: p.slice('rules/'.length),
        content: body.trimStart(),
        trigger: (data.trigger as RuleEntry['trigger']) ?? 'always_on',
        globs: typeof data.globs === 'string' ? data.globs : undefined,
        description: typeof data.description === 'string' ? data.description : undefined,
      });
    } else if (p.startsWith('assets/')) {
      assets.push({ path: p, content: file.content });
    }
  }

  return {
    sourceFormat,
    manifest,
    skills: Array.from(skillsMap.values()),
    agents,
    rules,
    mcpServers,
    hooksJson,
    assets,
    readme,
  };
}
