import type { ConvertOptions, ConvertResult, VirtualFile } from './types.ts';
import { detectFormat, stripCommonRoot } from './detect.ts';
import { parseToBundle } from './parse.ts';
import { emitBundle } from './emit.ts';

export * from './types.ts';
export { detectFormat, normalizePath, stripCommonRoot, toKebabCase } from './detect.ts';
export { parseFrontmatter, serializeFrontmatter, parseSimpleToml } from './frontmatter.ts';
export { isProbablyText, unzipFiles, zipFiles } from './zip.ts';

export function convertFiles(rawFiles: VirtualFile[], options: ConvertOptions): ConvertResult {
  const cleaned = stripCommonRoot(rawFiles);
  const detectedSource =
    !options.source || options.source === 'auto' ? detectFormat(cleaned) : options.source;
  const warnings: string[] = [];

  const bundle = parseToBundle(cleaned, detectedSource, options.pluginName, warnings);
  const files = emitBundle(bundle, options.target, warnings);

  return {
    detectedSource,
    target: options.target,
    files,
    warnings,
    summary: {
      pluginName: bundle.manifest.name,
      skillsCount: bundle.skills.length,
      agentsCount: bundle.agents.length,
      rulesCount: bundle.rules.length,
      mcpServersCount: Object.keys(bundle.mcpServers).length,
      hasHooks: Boolean(bundle.hooksJson),
    },
  };
}
