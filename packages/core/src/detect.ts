import type { AgentFormat, VirtualFile } from './types.ts';
import { parseFrontmatter } from './frontmatter.ts';

export function normalizePath(p: string): string {
  const cleaned = p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  const parts = cleaned.split('/').filter((seg) => seg !== '' && seg !== '.');
  if (parts.some((seg) => seg === '..')) {
    throw new Error(`Unsafe path traversal segment in "${p}"`);
  }
  return parts.join('/');
}

/** Strip a single common top-level wrapper folder (e.g. GitHub zip archive `repo-main/`). */
export function stripCommonRoot(files: VirtualFile[]): VirtualFile[] {
  const normalized = files
    .map((f) => ({ path: normalizePath(f.path), content: f.content }))
    .filter((f) => f.path.length > 0);

  if (normalized.length === 0) return normalized;

  const firstSegments = new Set(
    normalized.map((f) => {
      const idx = f.path.indexOf('/');
      return idx === -1 ? '' : f.path.slice(0, idx);
    }),
  );

  // Only strip if every file sits inside the exact same top-level folder and it isn't a known root folder
  const knownRoots = new Set([
    '.claude-plugin',
    '.codex-plugin',
    '.claude',
    '.agents',
    '.gemini',
    'skills',
    'commands',
    'agents',
    'rules',
    'hooks',
    'assets',
  ]);
  const [onlyRoot] = Array.from(firstSegments);
  if (firstSegments.size === 1 && onlyRoot && !knownRoots.has(onlyRoot)) {
    const hasRootManifest = normalized.some(
      (f) => f.path === `${onlyRoot}/plugin.json` ||
        f.path === `${onlyRoot}/.claude-plugin/plugin.json` ||
        f.path === `${onlyRoot}/.codex-plugin/plugin.json` ||
        f.path === `${onlyRoot}/gemini-extension.json` ||
        f.path === `${onlyRoot}/SKILL.md` ||
        f.path.startsWith(`${onlyRoot}/skills/`) ||
        f.path.startsWith(`${onlyRoot}/.agents/skills/`) ||
        f.path.startsWith(`${onlyRoot}/.claude/skills/`) ||
        f.path.startsWith(`${onlyRoot}/.gemini/skills/`),
    );
    if (hasRootManifest) {
      return normalized.map((f) => ({
        path: f.path.slice(onlyRoot.length + 1),
        content: f.content,
      }));
    }
  }

  return normalized;
}

export function detectFormat(files: VirtualFile[]): AgentFormat {
  const paths = new Set(files.map((f) => normalizePath(f.path)));
  const pathList = Array.from(paths);
  const hasPrefix = (prefix: string) => pathList.some((p) => p.startsWith(prefix));
  const hasMatch = (prefix: string, suffix: string) =>
    pathList.some((p) => p.startsWith(prefix) && p.endsWith(suffix));

  if (
    paths.has('.claude-plugin/plugin.json') ||
    hasPrefix('.claude/') ||
    paths.has('CLAUDE.md') ||
    paths.has('hooks/hooks.json') ||
    hasMatch('commands/', '.md')
  ) {
    return 'claude';
  }

  if (
    paths.has('.codex-plugin/plugin.json') ||
    paths.has('agents/openai.yaml') ||
    paths.has('config.toml') ||
    hasPrefix('prompts/')
  ) {
    return 'codex';
  }

  if (
    paths.has('gemini-extension.json') ||
    hasPrefix('.gemini/') ||
    paths.has('GEMINI.md') ||
    hasMatch('commands/', '.toml')
  ) {
    return 'gemini-cli';
  }

  if (
    paths.has('plugin.json') ||
    paths.has('mcp_config.json') ||
    paths.has('hooks.json') ||
    hasPrefix('rules/')
  ) {
    return 'antigravity';
  }

  if (paths.has('AGENTS.md') || hasPrefix('.agents/skills/')) {
    return 'codex';
  }

  // Fallback: inspect any SKILL.md frontmatter for platform-specific keys
  const skillFile = files.find((f) => normalizePath(f.path).endsWith('SKILL.md') && typeof f.content === 'string');
  if (skillFile && typeof skillFile.content === 'string') {
    const { data } = parseFrontmatter(skillFile.content);
    if ('allowed-tools' in data || 'disable-model-invocation' in data || 'context' in data) {
      return 'claude';
    }
    if ('compatibility' in data || 'metadata' in data) {
      return 'codex';
    }
  }

  return 'claude';
}

export function toKebabCase(input: string): string {
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
  return cleaned.slice(0, 64) || 'converted-plugin';
}
