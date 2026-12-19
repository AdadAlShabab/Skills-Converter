import {
  convertFiles,
  isProbablyText,
  unzipFiles,
  zipFiles,
  type AgentFormat,
  type ConvertResult,
  type VirtualFile,
} from '../../core/src/index.ts';
import { fetchGitHubRepoFiles } from './github.ts';

type InputMode = 'github' | 'zip' | 'folder';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
};

let currentMode: InputMode = 'github';
let uploadedFiles: VirtualFile[] = [];
let lastResult: ConvertResult | null = null;
let selectedFilePath: string | null = null;

function setStatus(msg: string, isError = false): void {
  const el = $<HTMLDivElement>('status');
  el.textContent = msg;
  el.className = isError ? 'status error' : 'status';
}

function switchTab(mode: InputMode): void {
  currentMode = mode;
  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });
  document.querySelectorAll<HTMLDivElement>('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.dataset.mode === mode);
  });
}

async function readZipInput(file: File): Promise<VirtualFile[]> {
  const buf = new Uint8Array(await file.arrayBuffer());
  return unzipFiles(buf);
}

async function readFolderInput(fileList: FileList): Promise<VirtualFile[]> {
  const files: VirtualFile[] = [];
  for (const file of Array.from(fileList)) {
    const rel = (file.webkitRelativePath || file.name).replace(/\\/g, '/');
    if (rel.includes('/.git/') || rel.includes('/node_modules/')) continue;
    const bytes = new Uint8Array(await file.arrayBuffer());
    files.push({
      path: rel,
      content: isProbablyText(rel, bytes) ? new TextDecoder().decode(bytes) : bytes,
    });
  }
  return files;
}

function renderResult(result: ConvertResult): void {
  lastResult = result;
  $<HTMLElement>('results').classList.remove('hidden');

  $<HTMLSpanElement>('badge-summary').textContent =
    `${result.detectedSource} → ${result.target} | ${result.summary.pluginName} ` +
    `(${result.summary.skillsCount} skills, ${result.summary.agentsCount} agents, ` +
    `${result.summary.rulesCount} rules, ${result.summary.mcpServersCount} MCP)`;

  const warnBox = $<HTMLUListElement>('warnings');
  warnBox.innerHTML = '';
  if (result.warnings.length > 0) {
    warnBox.classList.remove('hidden');
    for (const w of result.warnings) {
      const li = document.createElement('li');
      li.textContent = w;
      warnBox.appendChild(li);
    }
  } else {
    warnBox.classList.add('hidden');
  }

  const list = $<HTMLUListElement>('file-list');
  list.innerHTML = '';
  const sorted = [...result.files].sort((a, b) => a.path.localeCompare(b.path));
  for (const f of sorted) {
    const li = document.createElement('li');
    li.textContent = f.path;
    li.dataset.path = f.path;
    li.onclick = () => selectPreview(f.path);
    list.appendChild(li);
  }

  if (sorted.length > 0) {
    selectPreview(sorted[0].path);
  }
}

function selectPreview(path: string): void {
  if (!lastResult) return;
  selectedFilePath = path;
  document.querySelectorAll<HTMLLIElement>('#file-list li').forEach((li) => {
    li.classList.toggle('active', li.dataset.path === path);
  });
  const file = lastResult.files.find((f) => f.path === path);
  const pre = $<HTMLPreElement>('file-preview');
  if (!file) {
    pre.textContent = '';
    return;
  }
  pre.textContent =
    typeof file.content === 'string'
      ? file.content
      : `[Binary file: ${file.content.byteLength} bytes]`;
}

async function runConvert(): Promise<void> {
  try {
    const source = $<HTMLSelectElement>('source-format').value as AgentFormat | 'auto';
    const target = $<HTMLSelectElement>('target-format').value as AgentFormat;
    const pluginName = $<HTMLInputElement>('plugin-name').value.trim() || undefined;

    let inputFiles: VirtualFile[] = [];
    if (currentMode === 'github') {
      const url = $<HTMLInputElement>('github-url').value.trim();
      if (!url) throw new Error('Enter a GitHub repository URL.');
      const pat = $<HTMLInputElement>('github-pat').value.trim();
      if (pat && typeof chrome !== 'undefined' && chrome.storage?.local) {
        await chrome.storage.local.set({ githubPat: pat });
      }
      inputFiles = await fetchGitHubRepoFiles(url, pat, (msg) => setStatus(msg));
    } else {
      if (uploadedFiles.length === 0) {
        throw new Error(
          currentMode === 'zip' ? 'Select a .zip file first.' : 'Select a local folder first.',
        );
      }
      inputFiles = uploadedFiles;
    }

    setStatus('Converting...');
    const result = convertFiles(inputFiles, { source, target, pluginName });
    renderResult(result);
    setStatus(`Converted ${result.files.length} files (${result.detectedSource} → ${result.target}).`);
  } catch (err) {
    setStatus(err instanceof Error ? err.message : String(err), true);
  }
}

function downloadZip(): void {
  if (!lastResult) return;
  const bytes = zipFiles(lastResult.files, lastResult.summary.pluginName);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${lastResult.summary.pluginName}-${lastResult.target}.zip`;
  a.click();
  URL.revokeObjectURL(url);
}

async function init(): Promise<void> {
  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
    btn.onclick = () => switchTab(btn.dataset.mode as InputMode);
  });

  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const saved = await chrome.storage.local.get('githubPat');
    if (typeof saved.githubPat === 'string') {
      $<HTMLInputElement>('github-pat').value = saved.githubPat;
    }
  }

  $<HTMLInputElement>('zip-input').onchange = async (e) => {
    try {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      uploadedFiles = await readZipInput(file);
      setStatus(`Loaded ${uploadedFiles.length} files from ${file.name}.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err), true);
    }
  };

  $<HTMLInputElement>('folder-input').onchange = async (e) => {
    try {
      const list = (e.target as HTMLInputElement).files;
      if (!list || list.length === 0) return;
      uploadedFiles = await readFolderInput(list);
      setStatus(`Loaded ${uploadedFiles.length} files from folder.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err), true);
    }
  };

  $<HTMLButtonElement>('convert-btn').onclick = runConvert;
  $<HTMLButtonElement>('download-btn').onclick = downloadZip;
  $<HTMLButtonElement>('copy-btn').onclick = async () => {
    if (!lastResult || !selectedFilePath) return;
    const f = lastResult.files.find((x) => x.path === selectedFilePath);
    if (f && typeof f.content === 'string') {
      await navigator.clipboard.writeText(f.content);
      setStatus(`Copied ${f.path} to clipboard.`);
    }
  };
}

init();
