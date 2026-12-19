import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import {
  convertFiles,
  isProbablyText,
  unzipFiles,
  zipFiles,
  type AgentFormat,
  type VirtualFile,
} from '../../core/src/index.ts';

function printUsage(): void {
  console.log(`skills-converter — Convert Claude, Codex, Antigravity, and Gemini CLI skills/plugins

Usage:
  skills-converter convert <dir|zip|git-url> --to <antigravity|gemini-cli|claude|codex> [options]

Options:
  --from <auto|claude|codex|antigravity|gemini-cli>  Source format (default: auto)
  --to <antigravity|gemini-cli|claude|codex>         Target format (required)
  --out <path>                                       Output directory or .zip file
  --name <plugin-name>                               Override output plugin/skill name
  --install                                          Install directly (Antigravity -> ~/.gemini/config/plugins/<name>, Gemini CLI -> ~/.gemini/extensions/<name>)
  -h, --help                                         Show this help
`);
}

function walkDir(rootDir: string, prefix = ''): VirtualFile[] {
  const results: VirtualFile[] = [];
  for (const entry of readdirSync(rootDir)) {
    if (entry === '.git' || entry === 'node_modules') continue;
    const full = join(rootDir, entry);
    const rel = prefix ? `${prefix}/${entry}` : entry;
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkDir(full, rel));
    } else if (st.isFile()) {
      const buf = new Uint8Array(readFileSync(full));
      results.push({
        path: rel,
        content: isProbablyText(rel, buf) ? new TextDecoder().decode(buf) : buf,
      });
    }
  }
  return results;
}

function parseArgs(argv: string[]) {
  const args = argv.slice(2);
  if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
    return null;
  }
  let cmd = 'convert';
  let idx = 0;
  if (args[0] === 'convert') idx = 1;

  const input = args[idx++];
  if (!input) throw new Error('Missing <input> path, .zip, or git URL.');

  let from: AgentFormat | 'auto' = 'auto';
  let to: AgentFormat | undefined;
  let out: string | undefined;
  let name: string | undefined;
  let install = false;

  const validTargets = new Set<AgentFormat>(['claude', 'codex', 'antigravity', 'gemini-cli']);
  const requireVal = (flag: string, i: number): string => {
    if (i + 1 >= args.length) throw new Error(`Missing value for ${flag}`);
    return args[i + 1];
  };

  for (let i = idx; i < args.length; i++) {
    const flag = args[i];
    if (flag === '--from') {
      const val = requireVal(flag, i++);
      if (val !== 'auto' && !validTargets.has(val as AgentFormat)) {
        throw new Error(`Invalid --from format: ${val}`);
      }
      from = val as AgentFormat | 'auto';
    } else if (flag === '--to') {
      const val = requireVal(flag, i++);
      if (!validTargets.has(val as AgentFormat)) {
        throw new Error(`Invalid --to format: ${val}`);
      }
      to = val as AgentFormat;
    } else if (flag === '--out') out = requireVal(flag, i++);
    else if (flag === '--name') name = requireVal(flag, i++);
    else if (flag === '--install') install = true;
    else throw new Error(`Unknown option: ${flag}`);
  }

  if (!to) throw new Error('Missing required --to <antigravity|gemini-cli|claude|codex> option.');
  return { cmd, input, from, to, out, name, install };
}

function loadInputFiles(input: string): { files: VirtualFile[]; cleanup?: () => void } {
  if (/^https?:\/\/|^git@/.test(input)) {
    const tmp = mkdtempSync(join(tmpdir(), 'skills-conv-'));
    // Normalize GitHub tree URL (e.g. https://github.com/owner/repo/tree/branch/subpath)
    const treeMatch = input.match(/^(https:\/\/github\.com\/[^/]+\/[^/]+)\/tree\/([^/]+)(?:\/(.*))?$/);
    const cloneUrl = treeMatch ? `${treeMatch[1]}.git` : input;
    const cloneArgs = ['clone', '--depth', '1'];
    if (treeMatch?.[2]) cloneArgs.push('--branch', treeMatch[2]);
    cloneArgs.push(cloneUrl, tmp);
    execFileSync('git', cloneArgs, { stdio: 'inherit' });
    const tmpRoot = resolve(tmp);
    const targetDir = treeMatch?.[3] ? resolve(tmpRoot, treeMatch[3]) : tmpRoot;
    if (targetDir !== tmpRoot && !targetDir.startsWith(tmpRoot + sep)) {
      throw new Error('Unsafe subpath in GitHub URL.');
    }
    return {
      files: walkDir(targetDir),
      cleanup: () => rmSync(tmp, { recursive: true, force: true }),
    };
  }

  const abs = resolve(input);
  if (!existsSync(abs)) throw new Error(`Input not found: ${abs}`);
  if (abs.toLowerCase().endsWith('.zip')) {
    return { files: unzipFiles(new Uint8Array(readFileSync(abs))) };
  }
  return { files: walkDir(abs) };
}

function writeOutputFiles(outDir: string, files: VirtualFile[]): void {
  const root = resolve(outDir);
  mkdirSync(root, { recursive: true });
  for (const file of files) {
    const dest = resolve(root, file.path);
    if (!dest.startsWith(root + sep)) {
      throw new Error(`Refusing to write outside output directory: ${file.path}`);
    }
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, file.content);
  }
}

function main(): void {
  const parsed = parseArgs(process.argv);
  if (!parsed) {
    printUsage();
    return;
  }

  const loaded = loadInputFiles(parsed.input);
  try {
    const result = convertFiles(loaded.files, {
      source: parsed.from,
      target: parsed.to,
      pluginName: parsed.name,
    });

    let outPath = parsed.out;
    if (parsed.install && !outPath) {
      if (parsed.to === 'antigravity') {
        outPath = join(homedir(), '.gemini', 'config', 'plugins', result.summary.pluginName);
      } else if (parsed.to === 'gemini-cli') {
        outPath = join(homedir(), '.gemini', 'extensions', result.summary.pluginName);
      } else if (parsed.to === 'claude') {
        outPath = join(homedir(), '.claude', 'plugins', result.summary.pluginName);
      } else {
        outPath = join(homedir(), '.codex', 'plugins', result.summary.pluginName);
      }
    }
    const finalOutPath = outPath ?? resolve(`${result.summary.pluginName}-${parsed.to}`);

    if (finalOutPath.toLowerCase().endsWith('.zip')) {
      const zipBytes = zipFiles(result.files, result.summary.pluginName);
      mkdirSync(dirname(resolve(finalOutPath)), { recursive: true });
      writeFileSync(resolve(finalOutPath), zipBytes);
    } else {
      writeOutputFiles(resolve(finalOutPath), result.files);
    }

    console.log(
      `Converted ${result.detectedSource} -> ${result.target} (${result.summary.pluginName}): ` +
        `${result.summary.skillsCount} skill(s), ${result.summary.agentsCount} agent(s), ` +
        `${result.summary.rulesCount} rule(s), ${result.summary.mcpServersCount} MCP server(s).`,
    );
    console.log(`Output: ${resolve(finalOutPath)}`);

    if (result.warnings.length > 0) {
      console.log('\nWarnings:');
      for (const w of result.warnings) console.log(`  - ${w}`);
    }
  } finally {
    loaded.cleanup?.();
  }
}

main();
