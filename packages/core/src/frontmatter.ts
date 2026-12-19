export type ParsedFrontmatter = {
  data: Record<string, unknown>;
  body: string;
  hasFrontmatter: boolean;
};

/** Parse simple YAML frontmatter (supports strings, booleans, numbers, arrays, and 1-level nested maps). */
export function parseFrontmatter(raw: string): ParsedFrontmatter {
  const normalized = raw.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    return { data: {}, body: normalized, hasFrontmatter: false };
  }

  const yamlBlock = match[1];
  const body = match[2];
  const data: Record<string, unknown> = {};
  const lines = yamlBlock.split('\n');

  let currentKey: string | null = null;
  let currentMode: 'array' | 'map' | 'multiline' | null = null;
  let multilineLines: string[] = [];

  const flushMultiline = () => {
    if (currentKey && currentMode === 'multiline') {
      data[currentKey] = multilineLines.join('\n').trim();
      multilineLines = [];
      currentMode = null;
    }
  };

  for (const line of lines) {
    if (currentMode === 'multiline') {
      if (/^[ \t]+/.test(line) || line.trim() === '') {
        multilineLines.push(line.replace(/^[ \t]{2}/, ''));
        continue;
      }
      flushMultiline();
    }

    if (!line.trim() || line.trim().startsWith('#')) continue;

    // Array item: "  - value"
    const arrayMatch = line.match(/^[ \t]+-\s+(.*)$/);
    if (arrayMatch && currentKey) {
      if (!Array.isArray(data[currentKey])) data[currentKey] = [];
      (data[currentKey] as unknown[]).push(parseScalar(arrayMatch[1]));
      currentMode = 'array';
      continue;
    }

    // Nested map item: "  subkey: value"
    const nestedMatch = line.match(/^[ \t]+([A-Za-z0-9_.-]+):\s*(.*)$/);
    if (nestedMatch && currentKey) {
      if (typeof data[currentKey] !== 'object' || data[currentKey] === null || Array.isArray(data[currentKey])) {
        data[currentKey] = {};
      }
      (data[currentKey] as Record<string, unknown>)[nestedMatch[1]] = parseScalar(nestedMatch[2]);
      currentMode = 'map';
      continue;
    }

    // Top-level key: value
    const topMatch = line.match(/^([A-Za-z0-9_.-]+):\s*(.*)$/);
    if (topMatch) {
      currentKey = topMatch[1];
      const val = topMatch[2].trim();
      if (val === '|' || val === '>-' || val === '>') {
        currentMode = 'multiline';
        multilineLines = [];
      } else if (val === '') {
        currentMode = null;
        data[currentKey] = '';
      } else {
        currentMode = null;
        data[currentKey] = parseInlineValue(val);
      }
    }
  }
  flushMultiline();

  return { data, body, hasFrontmatter: true };
}

function parseInlineValue(val: string): unknown {
  if (val.startsWith('[') && val.endsWith(']')) {
    const inner = val.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(',').map((s) => parseScalar(s.trim()));
  }
  return parseScalar(val);
}

function parseScalar(raw: string): unknown {
  const s = raw.trim();
  if (s.startsWith('"') && s.endsWith('"')) {
    return s.slice(1, -1).replace(/\\(["\\])/g, '$1');
  }
  if (s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1);
  }
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s !== '' && !Number.isNaN(Number(s)) && /^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s;
}

export function serializeFrontmatter(data: Record<string, unknown>, body: string): string {
  const entries = Object.entries(data).filter(([, v]) => v !== undefined && v !== null && v !== '');
  if (entries.length === 0) return body;

  const lines: string[] = ['---'];
  for (const [key, val] of entries) {
    if (Array.isArray(val)) {
      if (val.length === 0) continue;
      if (val.every((item) => typeof item === 'string' && !item.includes(','))) {
        lines.push(`${key}: [${val.join(', ')}]`);
      } else {
        lines.push(`${key}:`);
        for (const item of val) lines.push(`  - ${formatScalar(item)}`);
      }
    } else if (typeof val === 'object') {
      const subEntries = Object.entries(val as Record<string, unknown>);
      if (subEntries.length === 0) continue;
      lines.push(`${key}:`);
      for (const [sk, sv] of subEntries) {
        lines.push(`  ${sk}: ${formatScalar(sv)}`);
      }
    } else if (typeof val === 'string' && val.includes('\n')) {
      lines.push(`${key}: >-`);
      for (const l of val.split('\n')) lines.push(`  ${l}`);
    } else {
      lines.push(`${key}: ${formatScalar(val)}`);
    }
  }
  lines.push('---', '');
  const cleanBody = body.replace(/^\n+/, '');
  return lines.join('\n') + cleanBody;
}

function formatScalar(val: unknown): string {
  if (typeof val === 'boolean' || typeof val === 'number') return String(val);
  const s = String(val);
  if (/[:#\[\]{}&*!|>'"%@`]/.test(s) || s.startsWith(' ') || s.endsWith(' ')) {
    return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return s;
}

/** Minimal TOML parser for Gemini CLI commands (*.toml) and Codex config.toml [mcp_servers.*]. */
export function parseSimpleToml(raw: string): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  let currentTable: Record<string, unknown> = root;
  const lines = raw.replace(/\r\n/g, '\n').split('\n');

  let multilineKey: string | null = null;
  let multilineQuote = '';
  let multilineBuf: string[] = [];

  for (const line of lines) {
    if (multilineKey) {
      const endIdx = line.indexOf(multilineQuote);
      if (endIdx !== -1) {
        multilineBuf.push(line.slice(0, endIdx));
        currentTable[multilineKey] = multilineBuf.join('\n').replace(/^\n/, '');
        multilineKey = null;
        multilineBuf = [];
      } else {
        multilineBuf.push(line);
      }
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const sectionMatch = trimmed.match(/^\[([^\]]+)\]$/);
    if (sectionMatch) {
      const parts = sectionMatch[1].split('.').map((p) => p.trim().replace(/^["']|["']$/g, ''));
      let cursor: Record<string, unknown> = root;
      for (const part of parts) {
        if (typeof cursor[part] !== 'object' || cursor[part] === null) {
          cursor[part] = {};
        }
        cursor = cursor[part] as Record<string, unknown>;
      }
      currentTable = cursor;
      continue;
    }

    const kvMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.*)$/);
    if (!kvMatch) continue;
    const key = kvMatch[1];
    const rhs = kvMatch[2].trim();

    if (rhs.startsWith('"""') || rhs.startsWith("'''")) {
      const quote = rhs.slice(0, 3);
      const rest = rhs.slice(3);
      const endIdx = rest.indexOf(quote);
      if (endIdx !== -1) {
        currentTable[key] = rest.slice(0, endIdx);
      } else {
        multilineKey = key;
        multilineQuote = quote;
        multilineBuf = rest ? [rest] : [];
      }
      continue;
    }

    currentTable[key] = parseTomlValue(rhs);
  }

  return root;
}

function parseTomlValue(rhs: string): unknown {
  if (rhs.startsWith('[') && rhs.endsWith(']')) {
    const inner = rhs.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(',').map((s) => parseTomlValue(s.trim()));
  }
  if (rhs.startsWith('{') && rhs.endsWith('}')) {
    const obj: Record<string, unknown> = {};
    const inner = rhs.slice(1, -1).trim();
    if (!inner) return obj;
    for (const pair of inner.split(',')) {
      const eq = pair.indexOf('=');
      if (eq !== -1) {
        const k = pair.slice(0, eq).trim().replace(/^["']|["']$/g, '');
        obj[k] = parseTomlValue(pair.slice(eq + 1).trim());
      }
    }
    return obj;
  }
  return parseScalar(rhs);
}
