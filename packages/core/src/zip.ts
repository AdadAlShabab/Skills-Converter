import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import type { VirtualFile } from './types.ts';
import { normalizePath } from './detect.ts';

const TEXT_EXTENSIONS = new Set([
  '.md',
  '.mdx',
  '.txt',
  '.json',
  '.jsonc',
  '.yaml',
  '.yml',
  '.toml',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.sh',
  '.bash',
  '.ps1',
  '.svg',
  '.css',
  '.html',
  '.xml',
  '.env',
]);

export function isProbablyText(path: string, bytes: Uint8Array): boolean {
  const lower = path.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot !== -1 && TEXT_EXTENSIONS.has(lower.slice(dot))) return true;
  if (lower.endsWith('makefile') || lower.endsWith('dockerfile') || lower.endsWith('.gitignore')) {
    return true;
  }
  const sampleLen = Math.min(bytes.length, 512);
  for (let i = 0; i < sampleLen; i++) {
    if (bytes[i] === 0) return false;
  }
  return true;
}

export function unzipFiles(zipBytes: Uint8Array): VirtualFile[] {
  const raw = unzipSync(zipBytes);
  const files: VirtualFile[] = [];
  for (const [rawPath, bytes] of Object.entries(raw)) {
    if (rawPath.endsWith('/')) continue;
    const path = normalizePath(rawPath);
    if (!path || path.startsWith('__MACOSX/')) continue;
    files.push({
      path,
      content: isProbablyText(path, bytes) ? strFromU8(bytes) : bytes,
    });
  }
  return files;
}

export function zipFiles(files: VirtualFile[], rootFolder?: string): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  const prefix = rootFolder ? `${normalizePath(rootFolder).replace(/\/+$/, '')}/` : '';
  for (const file of files) {
    const cleanPath = normalizePath(file.path);
    if (!cleanPath) continue;
    entries[`${prefix}${cleanPath}`] =
      typeof file.content === 'string' ? strToU8(file.content) : file.content;
  }
  return zipSync(entries, { level: 6 });
}
