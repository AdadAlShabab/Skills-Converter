export type AgentFormat = 'claude' | 'codex' | 'antigravity' | 'gemini-cli';

export type VirtualFile = {
  path: string;
  content: string | Uint8Array;
};

export type ConvertOptions = {
  source?: AgentFormat | 'auto';
  target: AgentFormat;
  pluginName?: string;
};

export type SkillEntry = {
  name: string;
  description: string;
  body: string;
  frontmatter: Record<string, unknown>;
  /** Extra files inside the skill directory (scripts/, references/, assets/, etc.) */
  extras: VirtualFile[];
};

export type AgentEntry = {
  name: string;
  description: string;
  body: string;
  tools?: string[];
  frontmatter: Record<string, unknown>;
};

export type RuleEntry = {
  name: string;
  content: string;
  trigger?: 'always_on' | 'glob' | 'model_decision' | 'manual';
  globs?: string;
  description?: string;
};

export type McpVariable = {
  name: string;
  title: string;
  description: string;
};

export type McpServerEntry = {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  url?: string;
  headers?: Record<string, string>;
  disabled?: boolean;
  variables?: McpVariable[];
};

export type PluginManifest = {
  name: string;
  displayName?: string;
  version?: string;
  description?: string;
  author?: string | { name: string; url?: string; email?: string };
  homepage?: string;
  repository?: string | { type: string; url: string };
  license?: string;
  keywords?: string[];
};

export type PluginBundle = {
  sourceFormat: AgentFormat;
  manifest: PluginManifest;
  skills: SkillEntry[];
  agents: AgentEntry[];
  rules: RuleEntry[];
  mcpServers: Record<string, McpServerEntry>;
  hooksJson?: string;
  assets: VirtualFile[];
  readme?: string;
};

export type ConversionSummary = {
  pluginName: string;
  skillsCount: number;
  agentsCount: number;
  rulesCount: number;
  mcpServersCount: number;
  hasHooks: boolean;
};

export type ConvertResult = {
  detectedSource: AgentFormat;
  target: AgentFormat;
  files: VirtualFile[];
  warnings: string[];
  summary: ConversionSummary;
};
