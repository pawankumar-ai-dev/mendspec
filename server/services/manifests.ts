import {
  detectMcpVersionSkewInManifest,
  type McpVersionSkewResult,
} from '../../engine/rules/mcp.ts';
import type { ManifestDependencyMatch, RulePack, TargetApi } from '../../engine/types.ts';

export interface ManifestDefinition {
  filename: string;
  ecosystem: string;
}

export const SUPPORTED_MANIFESTS: readonly ManifestDefinition[] = [
  { filename: 'package.json', ecosystem: 'Node.js' },
  { filename: 'requirements.txt', ecosystem: 'Python' },
  { filename: 'pyproject.toml', ecosystem: 'Python' },
  { filename: 'Pipfile', ecosystem: 'Python' },
  { filename: 'go.mod', ecosystem: 'Go' },
  { filename: 'Cargo.toml', ecosystem: 'Rust' },
  { filename: 'pom.xml', ecosystem: 'Java' },
  { filename: 'build.gradle', ecosystem: 'Java / Gradle' },
  { filename: 'composer.json', ecosystem: 'PHP' },
] as const;

const MANIFEST_BY_NAME = new Map<string, string>(
  SUPPORTED_MANIFESTS.map((m) => [m.filename, m.ecosystem])
);

export interface ParsedDependency {
  name: string;
  version: string;
  section: string;
}

export interface ParsedManifest {
  path: string;
  ecosystem: string;
  dependencies: ParsedDependency[];
}

export function getManifestEcosystem(filePath: string): string | null {
  const normalized = filePath.replace(/\\/g, '/');
  const basename = normalized.split('/').pop() ?? '';
  return MANIFEST_BY_NAME.get(basename) ?? null;
}

export function isManifestFile(filePath: string): boolean {
  return getManifestEcosystem(filePath) !== null;
}

function parsePackageJson(content: string): ParsedDependency[] {
  const parsed = JSON.parse(content) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('package.json root must be a JSON object.');
  }
  const deps: ParsedDependency[] = [];
  for (const section of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    const record = parsed[section];
    if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
    for (const [name, ver] of Object.entries(record as Record<string, unknown>)) {
      if (typeof ver === 'string' && name.trim()) {
        deps.push({ name: name.trim(), version: ver.trim(), section });
      }
    }
  }
  return deps;
}

function parseRequirementsTxt(content: string): ParsedDependency[] {
  const deps: ParsedDependency[] = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line || line.startsWith('-') || line.startsWith('--')) continue;
    // Strip environment markers (; python_version < "3.11")
    const reqPart = line.split(';')[0].trim();
    if (!reqPart || /^https?:\/\//i.test(reqPart) || /^git\+/i.test(reqPart)) continue;
    const match = reqPart.match(/^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]*\])?\s*(.*)$/);
    if (match) {
      deps.push({
        name: match[1],
        version: match[2].trim() || '*',
        section: 'requirements',
      });
    }
  }
  return deps;
}

function parsePyprojectToml(content: string): ParsedDependency[] {
  const deps: ParsedDependency[] = [];
  const lines = content.split(/\r?\n/);
  let currentSection = '';
  let inProjectDepsArray = false;
  let inOptionalDepsArray = false;

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;

    const sectionMatch = line.match(/^\[([^\]]+)\]$/);
    if (sectionMatch) {
      currentSection = sectionMatch[1].trim();
      inProjectDepsArray = false;
      inOptionalDepsArray = false;
      continue;
    }

    if (currentSection === 'project') {
      if (/^dependencies\s*=\s*\[/.test(line)) {
        inProjectDepsArray = !line.includes(']');
        for (const m of line.matchAll(/["']([^"']+)["']/g)) {
          const parsed = parseRequirementsTxt(m[1]);
          for (const d of parsed) deps.push({ ...d, section: 'project.dependencies' });
        }
        continue;
      }
      if (inProjectDepsArray) {
        if (line.includes(']')) inProjectDepsArray = false;
        for (const m of line.matchAll(/["']([^"']+)["']/g)) {
          const parsed = parseRequirementsTxt(m[1]);
          for (const d of parsed) deps.push({ ...d, section: 'project.dependencies' });
        }
        continue;
      }
    }

    if (currentSection === 'project.optional-dependencies') {
      if (line.includes('[')) {
        inOptionalDepsArray = !line.includes(']');
      }
      if (inOptionalDepsArray && line.includes(']')) {
        inOptionalDepsArray = false;
      }
      for (const m of line.matchAll(/["']([^"']+)["']/g)) {
        const parsed = parseRequirementsTxt(m[1]);
        for (const d of parsed) deps.push({ ...d, section: currentSection });
      }
      continue;
    }

    if (
      currentSection === 'tool.poetry.dependencies' ||
      currentSection === 'tool.poetry.dev-dependencies' ||
      /^tool\.poetry\.group\.[^.]+\.dependencies$/.test(currentSection)
    ) {
      const kv = line.match(/^([A-Za-z0-9._-]+)\s*=\s*(.+)$/);
      if (!kv) continue;
      const name = kv[1];
      if (name.toLowerCase() === 'python') continue;
      const rhs = kv[2].trim();
      const strMatch = rhs.match(/^["']([^"']+)["']/);
      const inlineVer = rhs.match(/version\s*=\s*["']([^"']+)["']/);
      deps.push({
        name,
        version: strMatch?.[1] ?? inlineVer?.[1] ?? '*',
        section: currentSection,
      });
    }
  }
  return deps;
}

function parsePipfile(content: string): ParsedDependency[] {
  const deps: ParsedDependency[] = [];
  let section = '';
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const sectionMatch = line.match(/^\[([^\]]+)\]$/);
    if (sectionMatch) {
      section = sectionMatch[1].trim();
      continue;
    }
    if (section !== 'packages' && section !== 'dev-packages') continue;
    const kv = line.match(/^["']?([A-Za-z0-9._-]+)["']?\s*=\s*(.+)$/);
    if (!kv) continue;
    const rhs = kv[2].trim();
    const strMatch = rhs.match(/^["']([^"']+)["']/);
    const inlineVer = rhs.match(/version\s*=\s*["']([^"']+)["']/);
    deps.push({
      name: kv[1],
      version: strMatch?.[1] ?? inlineVer?.[1] ?? '*',
      section,
    });
  }
  return deps;
}

function parseGoMod(content: string): ParsedDependency[] {
  const deps: ParsedDependency[] = [];
  let inRequireBlock = false;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/\/\/.*$/, '').trim();
    if (!line) continue;
    if (/^require\s*\($/.test(line)) {
      inRequireBlock = true;
      continue;
    }
    if (inRequireBlock && line === ')') {
      inRequireBlock = false;
      continue;
    }
    const candidate = inRequireBlock
      ? line
      : line.startsWith('require ')
        ? line.slice('require '.length).trim()
        : '';
    if (!candidate) continue;
    const match = candidate.match(/^([^\s]+)\s+([^\s]+)$/);
    if (match) {
      deps.push({
        name: match[1],
        version: match[2],
        section: 'require',
      });
    }
  }
  return deps;
}

function parseCargoToml(content: string): ParsedDependency[] {
  const deps: ParsedDependency[] = [];
  let section = '';
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const sectionMatch = line.match(/^\[([^\]]+)\]$/);
    if (sectionMatch) {
      section = sectionMatch[1].trim();
      continue;
    }
    const isDepSection =
      section === 'dependencies' ||
      section === 'dev-dependencies' ||
      section === 'build-dependencies' ||
      /^target\.[^.]+\.(dev-|build-)?dependencies$/.test(section) ||
      section === 'workspace.dependencies';
    if (!isDepSection) continue;

    const kv = line.match(/^([A-Za-z0-9._-]+)\s*=\s*(.+)$/);
    if (!kv) continue;
    const rhs = kv[2].trim();
    const strMatch = rhs.match(/^["']([^"']+)["']/);
    const inlineVer = rhs.match(/version\s*=\s*["']([^"']+)["']/);
    const workspaceRef = /workspace\s*=\s*true/.test(rhs) ? 'workspace' : '';
    deps.push({
      name: kv[1],
      version: strMatch?.[1] ?? inlineVer?.[1] ?? (workspaceRef || '*'),
      section,
    });
  }
  return deps;
}

function parsePomXml(content: string): ParsedDependency[] {
  const deps: ParsedDependency[] = [];
  const blockMatches = content.matchAll(/<dependency\b[^>]*>([\s\S]*?)<\/dependency>/gi);
  for (const block of blockMatches) {
    const inner = block[1];
    const groupId = inner.match(/<groupId>\s*([^<\s]+)\s*<\/groupId>/i)?.[1];
    const artifactId = inner.match(/<artifactId>\s*([^<\s]+)\s*<\/artifactId>/i)?.[1];
    const version = inner.match(/<version>\s*([^<\s]+)\s*<\/version>/i)?.[1];
    const scope = inner.match(/<scope>\s*([^<\s]+)\s*<\/scope>/i)?.[1] ?? 'compile';
    if (groupId && artifactId) {
      deps.push({
        name: `${groupId}:${artifactId}`,
        version: version ?? '*',
        section: scope,
      });
    }
  }
  return deps;
}

function parseBuildGradle(content: string): ParsedDependency[] {
  const deps: ParsedDependency[] = [];
  const stripped = content.replace(/\/\*[\s\S]*?\*\//g, '');
  const configRe =
    /\b(implementation|api|compileOnly|runtimeOnly|testImplementation|testRuntimeOnly|compile|kapt)\s*\(?\s*["']([^"':]+:[^"':]+(?::[^"']+)?)["']\s*\)?/g;
  for (const match of stripped.matchAll(configRe)) {
    const coord = match[2];
    const parts = coord.split(':');
    if (parts.length >= 2) {
      deps.push({
        name: `${parts[0]}:${parts[1]}`,
        version: parts[2] ?? '*',
        section: match[1],
      });
    }
  }
  return deps;
}

function parseComposerJson(content: string): ParsedDependency[] {
  const parsed = JSON.parse(content) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('composer.json root must be a JSON object.');
  }
  const deps: ParsedDependency[] = [];
  for (const section of ['require', 'require-dev']) {
    const record = parsed[section];
    if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
    for (const [name, ver] of Object.entries(record as Record<string, unknown>)) {
      if (typeof ver === 'string' && name.trim()) {
        deps.push({ name: name.trim(), version: ver.trim(), section });
      }
    }
  }
  return deps;
}

/**
 * Safely parses supported dependency manifests without executing code or
 * treating arbitrary text as confirmed dependencies.
 */
export function parseManifestFile(filePath: string, content: string): ParsedManifest {
  const ecosystem = getManifestEcosystem(filePath);
  if (!ecosystem) {
    throw new Error(`Unsupported manifest type: ${filePath}`);
  }
  const basename = filePath.replace(/\\/g, '/').split('/').pop() ?? '';

  let dependencies: ParsedDependency[];
  switch (basename) {
    case 'package.json':
      dependencies = parsePackageJson(content);
      break;
    case 'requirements.txt':
      dependencies = parseRequirementsTxt(content);
      break;
    case 'pyproject.toml':
      dependencies = parsePyprojectToml(content);
      break;
    case 'Pipfile':
      dependencies = parsePipfile(content);
      break;
    case 'go.mod':
      dependencies = parseGoMod(content);
      break;
    case 'Cargo.toml':
      dependencies = parseCargoToml(content);
      break;
    case 'pom.xml':
      dependencies = parsePomXml(content);
      break;
    case 'build.gradle':
      dependencies = parseBuildGradle(content);
      break;
    case 'composer.json':
      dependencies = parseComposerJson(content);
      break;
    default:
      throw new Error(`Unsupported manifest filename: ${basename}`);
  }

  return { path: filePath, ecosystem, dependencies };
}

function extractLeadingMajorVersion(spec: string): number | null {
  const cleaned = spec.trim();
  if (!cleaned || cleaned === '*' || cleaned === 'latest' || cleaned === 'workspace') {
    return null;
  }
  // Ignore open-ended lower bounds like ">=4.0.0" when checking upper-bound legacy majors
  if (/^>/.test(cleaned)) {
    return null;
  }
  const match = cleaned.match(/^[~^=v\s]*(\d+)(?:\.\d+)?(?:\.\d+)?/);
  return match ? Number(match[1]) : null;
}

const KNOWN_CONTEXT_PACKAGES_BY_API: Partial<Record<TargetApi, RegExp[]>> = {
  OpenAI: [/^openai$/i, /^@?openai[/-]/i, /^openai-/i, /^@google\/generative-ai$/i],
  Stripe: [/^stripe$/i, /^@?stripe[/-]/i, /^stripe-/i, /^com\.stripe:/i],
  Twilio: [/^twilio$/i, /^@?twilio[/-]/i, /^twilio-/i, /^com\.twilio/i],
  'MCP / Agent Tools': [/^@modelcontextprotocol\//i, /(^|[/_-])mcp([/_-]|$)/i],
};

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

type CustomChangelogPackageRole = 'deprecated-source' | 'replacement-target' | 'cited' | null;

const FILLER_BEFORE_PACKAGE_RE =
  /^\s*(?:(?:the|new|official|recommended|latest|package|library|sdk|client|module|v\d+)\s+)*[`'"([]*$/i;

const SOURCE_BEFORE_PHRASE_RES: readonly RegExp[] = [
  /\b(?:is|are|has\s+been|have\s+been|was|were|will\s+be)\s+deprecated\b/gi,
  /\b(?:is|are|has\s+been|have\s+been|was|were)?\s*replaced\s+by\b/gi,
  /\bin\s+favor\s+of\b/gi,
];

const TARGET_AFTER_PHRASE_RES: readonly RegExp[] = [
  /\bin\s+favor\s+of\b/gi,
  /\breplaced\s+by\b/gi,
  /\bmigrate\s+to\b/gi,
  /\bupgrade\s+to\b/gi,
];

const MIGRATE_FROM_RE = /\bmigrate\s+from\b/gi;
const TO_CONNECTOR_RE = /\bto\b/gi;

function findPhraseSpans(text: string, regexes: readonly RegExp[]): Array<{ start: number; end: number }> {
  const spans: Array<{ start: number; end: number }> = [];
  for (const base of regexes) {
    const re = new RegExp(base.source, base.flags);
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      spans.push({ start: m.index, end: m.index + m[0].length });
      if (m[0].length === 0) re.lastIndex++;
    }
  }
  return spans;
}

function splitChangelogSentences(text: string): string[] {
  return text
    .split(/\r?\n+|;+|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Classifies an installed dependency name within custom changelog text using
 * sentence boundaries, exact package-name boundaries, and migration phrase context.
 * Precedence: deprecated-source > replacement-target > cited (ambiguous mention).
 */
function classifyCustomChangelogPackageRole(
  changelogText: string,
  packageName: string
): CustomChangelogPackageRole {
  const pkg = packageName.trim();
  if (pkg.length < 3) return null;

  const pkgRe = new RegExp(
    `(?<![A-Za-z0-9@/_.:-])${escapeRegex(pkg)}(?![A-Za-z0-9@/_:-]|\\.[A-Za-z0-9_])`,
    'gi'
  );

  let isSource = false;
  let isTarget = false;
  let isCited = false;

  for (const sentence of splitChangelogSentences(changelogText)) {
    const occurrences: Array<{ start: number; end: number }> = [];
    pkgRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pkgRe.exec(sentence)) !== null) {
      occurrences.push({ start: m.index, end: m.index + m[0].length });
      if (m[0].length === 0) pkgRe.lastIndex++;
    }
    if (occurrences.length === 0) continue;

    isCited = true;

    const sourceBeforeSpans = findPhraseSpans(sentence, SOURCE_BEFORE_PHRASE_RES);
    const targetAfterSpans = findPhraseSpans(sentence, TARGET_AFTER_PHRASE_RES);
    const migrateFromSpans = findPhraseSpans(sentence, [MIGRATE_FROM_RE]);
    const toConnectorSpans = findPhraseSpans(sentence, [TO_CONNECTOR_RE]);

    for (const occ of occurrences) {
      const isAfterMigrateFrom = migrateFromSpans.some(
        (span) => span.end <= occ.start && FILLER_BEFORE_PACKAGE_RE.test(sentence.slice(span.end, occ.start))
      );
      if (isAfterMigrateFrom) {
        isSource = true;
        continue;
      }

      const isAfterTargetPhrase = targetAfterSpans.some(
        (span) => span.end <= occ.start && FILLER_BEFORE_PACKAGE_RE.test(sentence.slice(span.end, occ.start))
      );

      // Handles "migrate from <source-pkg> to <target-pkg>" without repeating "migrate to"
      const isMigrateFromTarget =
        !isAfterTargetPhrase &&
        migrateFromSpans.some((fromSpan) =>
          toConnectorSpans.some(
            (toSpan) =>
              toSpan.start > fromSpan.end &&
              toSpan.end <= occ.start &&
              FILLER_BEFORE_PACKAGE_RE.test(sentence.slice(toSpan.end, occ.start)) &&
              !/[,;]/.test(sentence.slice(fromSpan.end, toSpan.start))
          )
        );

      if (isAfterTargetPhrase || isMigrateFromTarget) {
        isTarget = true;
        continue;
      }

      // Source package appears before phrases like "is deprecated", "replaced by", "in favor of"
      const isBeforeSourcePhrase = sourceBeforeSpans.some((span) => span.start >= occ.end);
      if (isBeforeSourcePhrase) {
        isSource = true;
      }
    }

    if (isSource) {
      return 'deprecated-source';
    }
  }

  if (isTarget) return 'replacement-target';
  if (isCited) return 'cited';
  return null;
}

/**
 * Matches parsed dependencies against the active target API, migration rules,
 * or supplied custom changelog. Distinguishes context matches from concrete
 * rule-backed version mismatches—never fabricates deprecations or line numbers.
 */
export function evaluateManifestDependencies(
  manifest: ParsedManifest,
  targetApi: TargetApi,
  rulePack: RulePack,
  customChangelogText?: string
): ManifestDependencyMatch[] {
  const matches: ManifestDependencyMatch[] = [];
  const customText = (customChangelogText ?? '').trim();

  for (const dep of manifest.dependencies) {
    const depLower = dep.name.toLowerCase();

    if (targetApi === 'Custom Changelog Text') {
      if (!customText) continue;
      const role = classifyCustomChangelogPackageRole(customText, dep.name);
      if (role === 'replacement-target') {
        matches.push({
          manifestPath: manifest.path,
          ecosystem: manifest.ecosystem,
          name: dep.name,
          version: dep.version,
          matchedRuleIds: [],
          status: 'target-package-installed',
          evidence: `Matches replacement target package cited in supplied custom changelog text (declared version: ${dep.version}).`,
        });
      } else if (role === 'deprecated-source') {
        matches.push({
          manifestPath: manifest.path,
          ecosystem: manifest.ecosystem,
          name: dep.name,
          version: dep.version,
          matchedRuleIds: rulePack.rules.map((r) => r.id),
          status: 'potential-issue',
          evidence: `Identified as a deprecated or replaced source package in supplied custom changelog text (declared version: ${dep.version}). Review migration notes before upgrading.`,
        });
      } else if (role === 'cited') {
        matches.push({
          manifestPath: manifest.path,
          ecosystem: manifest.ecosystem,
          name: dep.name,
          version: dep.version,
          matchedRuleIds: rulePack.rules.map((r) => r.id),
          status: 'potential-issue',
          evidence: `Referenced directly in supplied custom changelog text (declared version: ${dep.version}). Review migration notes before upgrading.`,
        });
      }
      continue;
    }

    const patterns = KNOWN_CONTEXT_PACKAGES_BY_API[targetApi] ?? [];
    const matchesTargetApi = patterns.some((re) => re.test(depLower));
    if (!matchesTargetApi) continue;

    const major = extractLeadingMajorVersion(dep.version);

    // Only mark 'potential-issue' when backed by concrete rule catalog evidence
    if (
      targetApi === 'OpenAI' &&
      manifest.ecosystem === 'Node.js' &&
      depLower === 'openai' &&
      major !== null &&
      major < 4
    ) {
      matches.push({
        manifestPath: manifest.path,
        ecosystem: manifest.ecosystem,
        name: dep.name,
        version: dep.version,
        matchedRuleIds: ['openai-node-v3-client', 'openai-node-v3-methods'],
        status: 'potential-issue',
        evidence: `Declared ${dep.name} ${dep.version} (< v4). Rule catalog tracks removed v3 Configuration/OpenAIApi and create* methods in openai-node v4+.`,
      });
      continue;
    }

    if (
      targetApi === 'OpenAI' &&
      manifest.ecosystem === 'Python' &&
      depLower === 'openai' &&
      major !== null &&
      major < 1
    ) {
      matches.push({
        manifestPath: manifest.path,
        ecosystem: manifest.ecosystem,
        name: dep.name,
        version: dep.version,
        matchedRuleIds: ['openai-python-v0-methods'],
        status: 'potential-issue',
        evidence: `Declared ${dep.name} ${dep.version} (< v1). Rule catalog tracks removed v0 module-level create calls in openai-python v1+.`,
      });
      continue;
    }

    if (
      targetApi === 'Twilio' &&
      manifest.ecosystem === 'Node.js' &&
      depLower === 'twilio' &&
      major !== null &&
      major < 3
    ) {
      matches.push({
        manifestPath: manifest.path,
        ecosystem: manifest.ecosystem,
        name: dep.name,
        version: dep.version,
        matchedRuleIds: ['twilio-legacy-twiml-response'],
        status: 'potential-issue',
        evidence: `Declared ${dep.name} ${dep.version} (< v3). Rule catalog tracks removed TwimlResponse constructor in twilio-node v3+.`,
      });
      continue;
    }

    if (
      targetApi === 'Twilio' &&
      manifest.ecosystem === 'Python' &&
      depLower === 'twilio' &&
      major !== null &&
      major < 6
    ) {
      matches.push({
        manifestPath: manifest.path,
        ecosystem: manifest.ecosystem,
        name: dep.name,
        version: dep.version,
        matchedRuleIds: ['twilio-legacy-python-rest-client'],
        status: 'potential-issue',
        evidence: `Declared ${dep.name} ${dep.version} (< v6). Rule catalog tracks removed TwilioRestClient import in twilio-python v6+.`,
      });
      continue;
    }

    // Otherwise record as honest context match (NOT a confirmed vulnerability/deprecation)
    matches.push({
      manifestPath: manifest.path,
      ecosystem: manifest.ecosystem,
      name: dep.name,
      version: dep.version,
      matchedRuleIds: [],
      status: 'matched-context',
      evidence: `Package matches ${targetApi} scan context (declared version: ${dep.version}). No confirmed version mismatch established from manifest alone.`,
    });
  }

  return matches;
}

/**
 * Inspects a single parsed manifest for @modelcontextprotocol/* major version skew.
 * Never compares across separate manifests.
 */
export function checkManifestMcpVersionSkew(
  manifest: ParsedManifest
): McpVersionSkewResult | null {
  return detectMcpVersionSkewInManifest(manifest.path, manifest.dependencies);
}

