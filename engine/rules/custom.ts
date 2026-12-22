import type { DriftRule, RulePack } from '../types.ts';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'has', 'are', 'was',
  'will', 'been', 'into', 'your', 'about', 'after', 'before', 'when', 'where',
  'should', 'must', 'please', 'note', 'update', 'change', 'changed', 'changes',
  'breaking', 'deprecated', 'removed', 'legacy', 'replaced', 'replace', 'instead',
  'api', 'sdk', 'version', 'release', 'notes', 'migration', 'guide', 'endpoint',
  'method', 'parameter', 'param', 'response', 'request', 'client', 'error', 'new',
  'old', 'use', 'using', 'all', 'not', 'now', 'our', 'more', 'see', 'docs', 'http',
  'https', 'com', 'org', 'json', 'true', 'false', 'null', 'none', 'void', 'string',
  'number', 'boolean', 'object', 'array',
]);

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function extractCustomTokens(changelogText: string): string[] {
  const tokens = new Set<string>();

  // 1. Backtick-quoted identifiers and paths
  const backtickMatches = changelogText.matchAll(/`([^`\n]{2,80})`/g);
  for (const match of backtickMatches) {
    const raw = match[1].trim();
    const cleaned = raw.replace(/\(\)$/, '').trim();
    if (cleaned.length >= 2 && !/\s{2,}/.test(cleaned)) {
      tokens.add(cleaned);
    }
  }

  // 2. Dotted method/property chains (e.g. client.orders.create, v1.users.list)
  const dottedMatches = changelogText.matchAll(/\b([a-zA-Z_][a-zA-Z0-9_]*\.[a-zA-Z0-9_.]{2,60})\b/g);
  for (const match of dottedMatches) {
    const candidate = match[1].replace(/\.$/, '');
    if (!candidate.match(/\.(com|org|io|net|dev|md|txt|json|yaml|yml)$/i)) {
      tokens.add(candidate);
    }
  }

  // 3. REST endpoint paths (e.g. /v1/invoices/upcoming)
  const pathMatches = changelogText.matchAll(/(\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_.:-]+)+)/g);
  for (const match of pathMatches) {
    if (!match[1].startsWith('//')) {
      tokens.add(match[1]);
    }
  }

  // 4. camelCase / snake_case identifiers (e.g. maxTokens, function_call, createPreview)
  const identMatches = changelogText.matchAll(/\b([a-z][a-zA-Z0-9]*_[a-zA-Z0-9_]+|[a-z]+[A-Z][a-zA-Z0-9]*)\b/g);
  for (const match of identMatches) {
    const id = match[1];
    if (id.length >= 4 && !STOP_WORDS.has(id.toLowerCase())) {
      tokens.add(id);
    }
  }

  // 5. Fallback: significant quoted strings
  const quotedMatches = changelogText.matchAll(/["']([a-zA-Z0-9_./:-]{3,60})["']/g);
  for (const match of quotedMatches) {
    const id = match[1].trim();
    if (!STOP_WORDS.has(id.toLowerCase())) {
      tokens.add(id);
    }
  }

  return Array.from(tokens).slice(0, 24);
}

export function buildCustomRulePack(rawChangelogText: string): RulePack {
  const trimmed = rawChangelogText.trim();
  const tokens = extractCustomTokens(trimmed);
  const rules: DriftRule[] = [];

  if (tokens.length > 0) {
    rules.push({
      id: 'custom-changelog-rule',
      api: 'Custom Changelog Text',
      title: 'User-supplied changelog rule match',
      description:
        'Matched code referencing identifiers, endpoints, or methods cited in the provided custom changelog text.',
      severity: 'high',
      sourceUrl: '',
      version: 'user-supplied',
      publishedAt: new Date().toISOString().slice(0, 10),
      patterns: tokens.map((token) => ({
        source: escapeRegex(token),
        flags: token.includes('/') ? 'i' : '',
      })),
      replacementGuidance:
        'Follow strictly the migration guidance described in the user-supplied changelog text. Do not invent deprecations not present in the provided text.',
    });
  }

  return {
    api: 'Custom Changelog Text',
    version: 'user-supplied',
    retrievedAt: new Date().toISOString().slice(0, 10),
    sourceUrl: '',
    sourceMode: 'user-provided',
    notice: 'Analyzing strictly against your supplied changelog text.',
    rules,
    rawChangelogText: trimmed,
  };
}
