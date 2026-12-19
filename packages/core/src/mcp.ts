import type { McpServerEntry, McpVariable } from './types.ts';
import { parseSimpleToml } from './frontmatter.ts';

function normalizePlaceholder(val: string, vars: Map<string, McpVariable>): string {
  // Rewrite ${env:X}, $X, ${X:-default} -> ${X}
  let out = val.replace(/\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, '${$1}');
  out = out.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*):-([^}]*)\}/g, (_, name: string, def: string) => {
    if (!vars.has(name)) {
      vars.set(name, {
        name,
        title: name,
        description: `Value for ${name} (default: ${def})`,
      });
    }
    return `\${${name}}`;
  });
  out = out.replace(/(?<!\$)\$([A-Za-z_][A-Za-z0-9_]*)\b/g, '${$1}');
  // Collect any ${VAR} except path roots
  const matches = out.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g);
  for (const m of matches) {
    const name = m[1];
    if (name === 'CLAUDE_PLUGIN_ROOT' || name === 'extensionPath' || name === 'workspaceFolder') continue;
    if (!vars.has(name)) {
      vars.set(name, { name, title: name, description: `Environment/secret value for ${name}` });
    }
  }
  return out;
}

export function parseJsonMcpServers(
  rawJson: string,
  warnings: string[],
): Record<string, McpServerEntry> {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawJson) as Record<string, unknown>;
  } catch {
    warnings.push('Failed to parse MCP JSON configuration; skipping MCP servers.');
    return {};
  }

  const serversObj = (parsed.mcpServers ?? parsed) as Record<string, unknown>;
  if (!serversObj || typeof serversObj !== 'object' || Array.isArray(serversObj)) {
    return {};
  }

  const result: Record<string, McpServerEntry> = {};
  for (const [name, rawEntry] of Object.entries(serversObj)) {
    if (!rawEntry || typeof rawEntry !== 'object') continue;
    const entry = rawEntry as Record<string, unknown>;
    const vars = new Map<string, McpVariable>();

    if (entry.type === 'sse' || (typeof entry.url === 'string' && entry.url.endsWith('/sse'))) {
      warnings.push(
        `MCP server "${name}" uses legacy SSE transport; Antigravity prefers Streamable HTTP or stdio (e.g. npx -y mcp-remote <url>).`,
      );
    }

    const normalized: McpServerEntry = {};
    if (typeof entry.command === 'string') {
      normalized.command = normalizePlaceholder(entry.command, vars);
    }
    if (Array.isArray(entry.args)) {
      normalized.args = entry.args.map((a) => normalizePlaceholder(String(a), vars));
    }
    if (typeof entry.cwd === 'string') {
      normalized.cwd = entry.cwd;
    }

    const remoteUrl =
      typeof entry.url === 'string'
        ? entry.url
        : typeof entry.httpUrl === 'string'
          ? entry.httpUrl
          : undefined;
    if (remoteUrl) {
      normalized.url = normalizePlaceholder(remoteUrl, vars);
    }

    if (entry.env && typeof entry.env === 'object' && !Array.isArray(entry.env)) {
      const envOut: Record<string, string> = {};
      for (const [k, v] of Object.entries(entry.env as Record<string, unknown>)) {
        const s = String(v);
        // Drop redundant pass-throughs like "X": "${X}" or "X": "$X" or "X": "${env:X}"
        if (s === `\${${k}}` || s === `$${k}` || s === `\${env:${k}}`) continue;
        envOut[k] = normalizePlaceholder(s, vars);
      }
      if (Object.keys(envOut).length > 0) normalized.env = envOut;
    }

    if (entry.headers && typeof entry.headers === 'object' && !Array.isArray(entry.headers)) {
      const headersOut: Record<string, string> = {};
      for (const [k, v] of Object.entries(entry.headers as Record<string, unknown>)) {
        headersOut[k] = normalizePlaceholder(String(v), vars);
      }
      if (Object.keys(headersOut).length > 0) normalized.headers = headersOut;
    }

    if (typeof entry.disabled === 'boolean') {
      normalized.disabled = entry.disabled;
    }

    if (Array.isArray(entry.variables)) {
      for (const v of entry.variables) {
        if (v && typeof v === 'object' && 'name' in v) {
          const mv = v as McpVariable;
          vars.set(mv.name, mv);
        }
      }
    }

    if (vars.size > 0) {
      normalized.variables = Array.from(vars.values());
    }
    result[name] = normalized;
  }

  return result;
}

export function parseCodexTomlMcpServers(rawToml: string): Record<string, McpServerEntry> {
  const parsed = parseSimpleToml(rawToml);
  const mcpTable = parsed.mcp_servers;
  if (!mcpTable || typeof mcpTable !== 'object') return {};

  const result: Record<string, McpServerEntry> = {};
  for (const [name, rawEntry] of Object.entries(mcpTable as Record<string, unknown>)) {
    if (!rawEntry || typeof rawEntry !== 'object') continue;
    const entry = rawEntry as Record<string, unknown>;
    const vars = new Map<string, McpVariable>();
    const normalized: McpServerEntry = {};

    if (typeof entry.command === 'string') normalized.command = entry.command;
    if (Array.isArray(entry.args)) normalized.args = entry.args.map(String);
    if (typeof entry.cwd === 'string') normalized.cwd = entry.cwd;
    if (typeof entry.url === 'string') normalized.url = entry.url;
    if (entry.env && typeof entry.env === 'object') {
      normalized.env = Object.fromEntries(
        Object.entries(entry.env as Record<string, unknown>).map(([k, v]) => [k, String(v)]),
      );
    }

    const headers: Record<string, string> = {};
    if (entry.http_headers && typeof entry.http_headers === 'object') {
      for (const [k, v] of Object.entries(entry.http_headers as Record<string, unknown>)) {
        headers[k] = String(v);
      }
    }
    if (entry.env_http_headers && typeof entry.env_http_headers === 'object') {
      for (const [header, envVar] of Object.entries(entry.env_http_headers as Record<string, unknown>)) {
        const varName = String(envVar);
        headers[header] = `\${${varName}}`;
        vars.set(varName, { name: varName, title: varName, description: `Header value for ${header}` });
      }
    }
    if (typeof entry.bearer_token_env_var === 'string') {
      const varName = entry.bearer_token_env_var;
      headers.Authorization = `Bearer \${${varName}}`;
      vars.set(varName, { name: varName, title: varName, description: `Bearer token for ${name}` });
    }
    if (Object.keys(headers).length > 0) normalized.headers = headers;
    if (vars.size > 0) normalized.variables = Array.from(vars.values());

    result[name] = normalized;
  }

  return result;
}
