import { isProbablyText, type VirtualFile } from '../../core/src/index.ts';

export type ParsedGitHubUrl = {
  owner: string;
  repo: string;
  branch?: string;
  subpath?: string;
};

export function parseGitHubUrl(rawUrl: string): ParsedGitHubUrl {
  const trimmed = rawUrl.trim().replace(/\.git$/, '').replace(/\/+$/, '');
  let u: URL;
  try {
    u = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL. Expected https://github.com/owner/repo');
  }
  if (u.hostname !== 'github.com' && u.hostname !== 'www.github.com') {
    throw new Error('Only github.com URLs are supported.');
  }
  const parts = u.pathname.split('/').filter(Boolean);
  if (parts.length < 2) {
    throw new Error('GitHub URL must include owner and repository name.');
  }
  const [owner, repo] = parts;
  if (parts[2] === 'tree' && parts.length >= 4) {
    const branch = parts[3];
    const subpath = parts.slice(4).join('/') || undefined;
    return { owner, repo, branch, subpath };
  }
  return { owner, repo };
}

type GitTreeItem = {
  path: string;
  type: 'blob' | 'tree';
  sha: string;
  size?: number;
};

export async function fetchGitHubRepoFiles(
  rawUrl: string,
  pat?: string,
  onProgress?: (msg: string) => void,
): Promise<VirtualFile[]> {
  const { owner, repo, branch: explicitBranch, subpath } = parseGitHubUrl(rawUrl);
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };
  if (pat?.trim()) {
    headers.Authorization = `Bearer ${pat.trim()}`;
  }

  let branch = explicitBranch;
  if (!branch) {
    onProgress?.(`Fetching repository metadata for ${owner}/${repo}...`);
    const repoRes = await fetch(`https://api.github.com/repos/${owner}/${repo}`, { headers });
    if (!repoRes.ok) {
      throw new Error(`GitHub API error (${repoRes.status}): ${await repoRes.text()}`);
    }
    const repoJson = (await repoRes.json()) as { default_branch?: string };
    branch = repoJson.default_branch ?? 'main';
  }

  onProgress?.(`Fetching file tree (${branch})...`);
  const treeRes = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    { headers },
  );
  if (!treeRes.ok) {
    throw new Error(`Failed to fetch tree (${treeRes.status}): ${await treeRes.text()}`);
  }
  const treeJson = (await treeRes.json()) as { tree: GitTreeItem[]; truncated?: boolean };

  if (treeJson.truncated) {
    throw new Error(
      'Repository tree was truncated by GitHub API. Point the URL to a specific subfolder via /tree/<branch>/<subpath>.',
    );
  }
  const prefix = subpath ? `${subpath.replace(/^\/+|\/+$/g, '')}/` : '';
  const blobs = treeJson.tree.filter((item) => {
    if (item.type !== 'blob') return false;
    if (item.path.includes('node_modules/') || item.path.startsWith('.git/')) return false;
    if (item.size && item.size > 2 * 1024 * 1024) return false;
    if (prefix && !item.path.startsWith(prefix)) return false;
    return true;
  });

  if (blobs.length === 0) {
    throw new Error('No matching files found in the specified repository/subpath.');
  }
  if (blobs.length > 200) {
    throw new Error(
      `Found ${blobs.length} files (limit 200). Point the URL to a specific plugin/skill subfolder via /tree/${branch}/<subpath>.`,
    );
  }

  onProgress?.(`Downloading ${blobs.length} files...`);
  const files: VirtualFile[] = [];
  const batchSize = 8;

  for (let i = 0; i < blobs.length; i += batchSize) {
    const batch = blobs.slice(i, i + batchSize);
    const downloaded = await Promise.all(
      batch.map(async (blob) => {
        const relPath = prefix ? blob.path.slice(prefix.length) : blob.path;
        let bytes: Uint8Array;
        if (pat?.trim()) {
          const blobRes = await fetch(
            `https://api.github.com/repos/${owner}/${repo}/git/blobs/${blob.sha}`,
            { headers },
          );
          if (!blobRes.ok) throw new Error(`Failed to fetch ${blob.path} (${blobRes.status})`);
          const blobJson = (await blobRes.json()) as { content: string; encoding: string };
          const bin = atob(blobJson.content.replace(/\n/g, ''));
          bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
        } else {
          const encodedPath = blob.path.split('/').map(encodeURIComponent).join('/');
          const rawRes = await fetch(
            `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${encodedPath}`,
          );
          if (!rawRes.ok) throw new Error(`Failed to download ${blob.path} (${rawRes.status})`);
          bytes = new Uint8Array(await rawRes.arrayBuffer());
        }
        return {
          path: relPath,
          content: isProbablyText(relPath, bytes) ? new TextDecoder().decode(bytes) : bytes,
        };
      }),
    );
    files.push(...downloaded);
  }

  return files;
}
