export type TargetApi =
  | 'OpenAI'
  | 'Stripe'
  | 'Twilio'
  | 'Custom Changelog Text'
  | 'MCP / Agent Tools';

export const TARGET_APIS: readonly TargetApi[] = [
  'OpenAI',
  'Stripe',
  'Twilio',
  'Custom Changelog Text',
  'MCP / Agent Tools',
] as const;

export type Severity = 'critical' | 'high' | 'medium' | 'low';

export const SEVERITIES: readonly Severity[] = [
  'critical',
  'high',
  'medium',
  'low',
] as const;

export type SourceMode = 'versioned-catalog' | 'live-changelog' | 'user-provided';

export interface DriftRulePattern {
  source: string;
  flags?: string;
}

export interface DriftRule {
  id: string;
  api: TargetApi;
  title: string;
  description: string;
  severity: Severity;
  sourceUrl: string;
  version: string;
  publishedAt: string;
  patterns: DriftRulePattern[];
  replacementGuidance: string;
  exampleOld?: string;
  exampleNew?: string;
  testHint?: string;
}

export interface RulePack {
  api: TargetApi;
  version: string;
  retrievedAt: string;
  sourceUrl: string;
  sourceMode: SourceMode;
  notice: string;
  rules: DriftRule[];
  rawChangelogText?: string;
}

export interface SourceFile {
  path: string;
  content: string;
  size: number;
}

export type SourceLanguage =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'go'
  | 'rust'
  | 'java'
  | 'kotlin'
  | 'php'
  | 'ruby';

export interface ExtractedSnippet {
  filePath: string;
  lineHint: number;
  endLineHint: number;
  matchedRuleIds: string[];
  snippet: string;
  language: SourceLanguage;
}

export interface Finding {
  filePath: string;
  lineHint: number;
  severity: Severity;
  ruleChanged: string;
  oldCode: string;
  newCode: string;
  reason: string;
  testSnippet: string;
}

export interface ManifestDependencyMatch {
  manifestPath: string;
  ecosystem: string;
  name: string;
  version: string;
  matchedRuleIds: string[];
  status: 'matched-context' | 'potential-issue' | 'target-package-installed';
  evidence: string;
}

export interface ScanCoverage {
  totalRepoFiles: number;
  eligibleSourceCandidates: number;
  selectedCandidates: number;
  filesScanned: number;
  skippedIrrelevantFiles: number;
  failedFetches: number;
  unscannedDueToLimit: number;
  manifestsDiscovered: number;
  manifestsChecked: number;
  manifestsFailed: number;
  truncatedTree: boolean;
  codeSearchUsed: boolean;
  codeSearchFallback: boolean;
  omittedDueToLimits: number;
  defaultBranchSha?: string;
  maxSourceFiles: number;
}

export interface ScanResponseMeta {
  isSample?: boolean;
  sourceMode: SourceMode;
  sourceNotice: string;
  sourceUrl?: string;
  ruleVersion?: string;
  retrievedAt?: string;
  filesScanned: number;
  filesAnalyzed: number;
  scannedPaths: string[];
  defaultBranch?: string;
  liveChangelogUsed?: boolean;
  coverage?: ScanCoverage;
  notices?: string[];
  manifestMatches?: ManifestDependencyMatch[];
}

export interface ScanResponse {
  repo: string;
  targetApi: TargetApi;
  summary: string;
  findings: Finding[];
  meta?: ScanResponseMeta;
}

export interface DiffLine {
  type: 'context' | 'removed' | 'added';
  content: string;
  oldLine?: number;
  newLine?: number;
}

export function isTargetApi(value: unknown): value is TargetApi {
  return typeof value === 'string' && (TARGET_APIS as readonly string[]).includes(value);
}

export function isSeverity(value: unknown): value is Severity {
  return typeof value === 'string' && (SEVERITIES as readonly string[]).includes(value);
}

export function validateFinding(value: unknown): Finding | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const obj = value as Record<string, unknown>;
  const filePath = typeof obj.filePath === 'string' ? obj.filePath.trim() : '';
  const lineHintRaw = Number(obj.lineHint);
  const lineHint = Number.isFinite(lineHintRaw) && lineHintRaw >= 1 ? Math.floor(lineHintRaw) : 1;
  const severity = isSeverity(obj.severity) ? obj.severity : null;
  const ruleChanged = typeof obj.ruleChanged === 'string' ? obj.ruleChanged.trim() : '';
  const oldCode = typeof obj.oldCode === 'string' ? obj.oldCode : '';
  const newCode = typeof obj.newCode === 'string' ? obj.newCode : '';
  const reason = typeof obj.reason === 'string' ? obj.reason.trim() : '';
  const testSnippet = typeof obj.testSnippet === 'string' ? obj.testSnippet : '';

  if (!filePath || !severity || !ruleChanged || !oldCode.trim() || !newCode.trim() || !reason) {
    return null;
  }

  return {
    filePath,
    lineHint,
    severity,
    ruleChanged,
    oldCode,
    newCode,
    reason,
    testSnippet,
  };
}

export function validateScanResponse(value: unknown): ScanResponse | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const obj = value as Record<string, unknown>;
  const repo = typeof obj.repo === 'string' ? obj.repo.trim() : '';
  const targetApi = isTargetApi(obj.targetApi) ? obj.targetApi : null;
  const summary = typeof obj.summary === 'string' ? obj.summary.trim() : '';
  if (!repo || !targetApi || !summary || !Array.isArray(obj.findings)) {
    return null;
  }

  const findings: Finding[] = [];
  for (const rawFinding of obj.findings) {
    const validated = validateFinding(rawFinding);
    if (validated) {
      findings.push(validated);
    }
  }

  return {
    repo,
    targetApi,
    summary,
    findings,
  };
}
