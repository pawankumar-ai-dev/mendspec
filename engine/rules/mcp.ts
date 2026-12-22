import type { DriftRule, RulePack } from '../types.ts';

export const MCP_RULES_VERSION = 'compatibility-heuristics';

/**
 * Conservative compatibility heuristic rules for Model Context Protocol (MCP)
 * and agent-tool integrations.
 *
 * Provenance note:
 * These rules flag potential schema, required-parameter, and content-block
 * compatibility risks during integration changes. They are NOT confirmed
 * protocol deprecations and do not assert specific release dates or removed
 * protocol versions. Always confirm against your installed MCP SDK version or
 * supply an explicit migration document under Custom Changelog Text.
 */
export const MCP_RULES: DriftRule[] = [
  {
    id: 'mcp-tool-input-schema-properties',
    api: 'MCP / Agent Tools',
    title: 'Heuristic: tool inputSchema property rename or removal risk',
    description:
      'Compatibility heuristic (not a confirmed deprecation): modifying, renaming, or removing keys inside a tool `inputSchema.properties` definition can break existing tool callers that still send legacy argument names.',
    severity: 'medium',
    sourceUrl: '',
    version: 'compatibility-heuristic',
    publishedAt: '',
    patterns: [
      { source: '\\binputSchema\\s*:\\s*\\{' },
      { source: '\\binput_schema\\s*[:=]\\s*\\{' },
    ],
    replacementGuidance:
      'Manual review needed: verify that every property name, type, and alias inside `inputSchema` remains backward compatible with callers, or provide explicit migration notes under Custom Changelog Text.',
    testHint:
      'Validate that existing tool-call payloads still match the declared inputSchema properties and types.',
  },
  {
    id: 'mcp-tool-caller-arguments-drift',
    api: 'MCP / Agent Tools',
    title: 'Heuristic: tool caller argument name or type mismatch risk',
    description:
      'Compatibility heuristic (not a confirmed deprecation): client invocations via `callTool` / `tools/call` rely on exact parameter names and value types matching the target server schema; renamed or retyped properties fail validation at runtime.',
    severity: 'medium',
    sourceUrl: '',
    version: 'compatibility-heuristic',
    publishedAt: '',
    patterns: [
      { source: '\\.callTool\\s*\\(' },
      { source: '\\bcall_tool\\s*\\(' },
      { source: '[\'"]tools/call[\'"]' },
    ],
    replacementGuidance:
      'Manual review needed: compare each argument key and runtime value type sent by this caller against the target tool server\'s current `inputSchema`.',
    testHint:
      'Add a contract test asserting the outgoing tool name and arguments pass server schema validation.',
  },
  {
    id: 'mcp-required-parameters-constraint-risk',
    api: 'MCP / Agent Tools',
    title: 'Heuristic: required parameter or schema constraint change risk',
    description:
      'Compatibility heuristic (not a confirmed deprecation): adding entries to `required` arrays or tightening JSON Schema constraints (`enum`, `additionalProperties`, `minLength`, `maxLength`, `minimum`, `maximum`, `pattern`) can reject requests from existing integrations.',
    severity: 'medium',
    sourceUrl: '',
    version: 'compatibility-heuristic',
    publishedAt: '',
    patterns: [
      { source: '\\brequired\\s*:\\s*\\[' },
      { source: '\\badditionalProperties\\s*:\\s*false' },
      { source: '[\'"]required[\'"]\\s*:\\s*\\[' },
    ],
    replacementGuidance:
      'Manual review needed: confirm newly required fields provide defaults or remain optional for legacy callers, and document any tightened validation constraints before rollout.',
    testHint:
      'Verify legacy caller payloads lacking optional fields still succeed or fail gracefully with clear validation errors.',
  },
  {
    id: 'mcp-tool-response-content-block-risk',
    api: 'MCP / Agent Tools',
    title: 'Heuristic: tool response content-block shape risk',
    description:
      'Compatibility heuristic (not a confirmed deprecation): changing `content` block array structures or block `type` values (`text`, `image`, `audio`, `resource`, etc.) returned by tool handlers can break downstream consumers expecting a specific block format.',
    severity: 'medium',
    sourceUrl: '',
    version: 'compatibility-heuristic',
    publishedAt: '',
    patterns: [
      { source: '\\bcontent\\s*:\\s*\\[\\s*\\{\\s*type\\s*:' },
      { source: '\\.content\\s*\\[\\s*0\\s*\\]' },
      { source: '\\bisError\\s*:' },
    ],
    replacementGuidance:
      'Manual review needed: check that tool responses keep expected `content` block types and fields, and that consumers guard against missing, reordered, or additional content blocks.',
    testHint:
      'Assert tool response parsing handles both expected content-block types and unexpected block variants safely.',
  },
  {
    id: 'mcp-structured-content-field-risk',
    api: 'MCP / Agent Tools',
    title: 'Heuristic: structuredContent field compatibility risk',
    description:
      'Compatibility heuristic (not a confirmed deprecation): renaming, nesting, or removing fields inside `structuredContent` or `outputSchema` breaks agent consumers that read structured tool output directly.',
    severity: 'low',
    sourceUrl: '',
    version: 'compatibility-heuristic',
    publishedAt: '',
    patterns: [
      { source: '\\bstructuredContent\\b' },
      { source: '\\bstructured_content\\b' },
      { source: '\\boutputSchema\\b' },
      { source: '\\boutput_schema\\b' },
    ],
    replacementGuidance:
      'Manual review needed: verify `structuredContent` matches the declared `outputSchema` and remains compatible with existing agent parsers.',
    testHint:
      'Verify consumers handle missing or updated fields in structuredContent without throwing runtime errors.',
  },
];

export function getMcpRulePack(): RulePack {
  return {
    api: 'MCP / Agent Tools',
    version: MCP_RULES_VERSION,
    retrievedAt: '',
    sourceUrl: '',
    sourceMode: 'versioned-catalog',
    notice:
      'Using conservative compatibility heuristics for MCP / Agent Tools (schema, required parameter, and content-block checks). These are not confirmed protocol deprecations—verify against your MCP SDK documentation or paste an explicit changelog under Custom Changelog Text.',
    rules: MCP_RULES,
  };
}

export const MCP_PACKAGE_PREFIX = '@modelcontextprotocol/';

export interface McpVersionSkewEntry {
  name: string;
  version: string;
  major: number;
}

export interface McpVersionSkewResult {
  manifestPath: string;
  directory: string;
  packages: McpVersionSkewEntry[];
  note: string;
}

const RELIABLE_MAJOR_VERSION_RE =
  /^[~^=v\s]*(\d+)(?:\.(?:\d+|x|X|\*)(?:\.(?:\d+|x|X|\*)(?:-[0-9A-Za-z.-]+)?)?)?$/;

/**
 * Reliably extracts the major version number from an unambiguous declared
 * version spec (e.g., "1.x", "^1.4.0", "~2.0.1", "2.0.0", "1.*").
 * Returns null for open-ended ranges, unions, tags, or protocol references.
 */
export function parseMcpMajorVersion(versionSpec: string): number | null {
  const cleaned = versionSpec.trim();
  if (!cleaned || cleaned.includes('||')) return null;
  if (/^(latest|next|canary|beta|alpha|workspace|catalog|file:|link:|git\+|https?:|npm:)/i.test(cleaned)) {
    return null;
  }
  const match = cleaned.match(RELIABLE_MAJOR_VERSION_RE);
  if (!match) return null;
  const major = Number(match[1]);
  return Number.isSafeInteger(major) ? major : null;
}

function formatSkewPackageList(packages: McpVersionSkewEntry[]): string {
  const formatted = packages.map((p) => `${p.name} (${p.version})`);
  if (formatted.length === 2) {
    return `${formatted[0]} and ${formatted[1]}`;
  }
  return `${formatted.slice(0, -1).join(', ')}, and ${formatted[formatted.length - 1]}`;
}

/**
 * Checks a single manifest for two or more @modelcontextprotocol/* dependencies
 * declaring different reliably parseable major versions.
 * Produces a factual VERSION SKEW note without claiming confirmed breakage.
 */
export function detectMcpVersionSkewInManifest(
  manifestPath: string,
  dependencies: ReadonlyArray<{ name: string; version: string }>
): McpVersionSkewResult | null {
  const seen = new Set<string>();
  const mcpPackages: McpVersionSkewEntry[] = [];

  for (const dep of dependencies) {
    const name = dep.name.trim();
    const version = dep.version.trim();
    if (!name.toLowerCase().startsWith(MCP_PACKAGE_PREFIX)) continue;

    const major = parseMcpMajorVersion(version);
    if (major === null) continue;

    const dedupeKey = `${name.toLowerCase()}::${version}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    mcpPackages.push({ name, version, major });
  }

  const distinctMajors = new Set(mcpPackages.map((p) => p.major));
  if (mcpPackages.length < 2 || distinctMajors.size < 2) {
    return null;
  }

  mcpPackages.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));

  const normalizedPath = manifestPath.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
  const lastSlash = normalizedPath.lastIndexOf('/');
  const directory = lastSlash === -1 ? '' : normalizedPath.slice(0, lastSlash);

  return {
    manifestPath: normalizedPath,
    directory,
    packages: mcpPackages,
    note: `VERSION SKEW: ${formatSkewPackageList(mcpPackages)} declare different major versions in this manifest.`,
  };
}

