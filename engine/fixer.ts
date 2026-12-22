import type { DiffLine, ExtractedSnippet, Finding, RulePack } from './types.ts';

/**
 * Generates a structured JSON schema for Gemini structured output matching
 * the strict Mendspec findings contract.
 */
export const FINDINGS_JSON_SCHEMA = {
  type: 'object',
  properties: {
    summary: {
      type: 'string',
      description: 'Concise 1-2 sentence summary of detected API drift grounded strictly in the provided snippets.',
    },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          filePath: { type: 'string', description: 'Exact filePath from the provided snippets.' },
          lineHint: { type: 'integer', description: 'Approximate 1-indexed line number where the outdated code starts.' },
          severity: {
            type: 'string',
            enum: ['critical', 'high', 'medium', 'low'],
          },
          ruleChanged: {
            type: 'string',
            description: 'Concise description of the verified API change or deprecation rule.',
          },
          oldCode: {
            type: 'string',
            description: 'Verbatim outdated code copied from the retrieved snippet.',
          },
          newCode: {
            type: 'string',
            description: 'Suggested replacement code aligned with the migration rule.',
          },
          reason: {
            type: 'string',
            description: 'Plain-English explanation of why this breaks or should be updated. If confidence is insufficient, explicitly note that manual verification is needed.',
          },
          testSnippet: {
            type: 'string',
            description: 'Focused unit test snippet verifying the updated integration.',
          },
        },
        required: [
          'filePath',
          'lineHint',
          'severity',
          'ruleChanged',
          'oldCode',
          'newCode',
          'reason',
          'testSnippet',
        ],
      },
    },
  },
  required: ['summary', 'findings'],
} as const;

export function buildFixSystemInstruction(): string {
  return [
    'You are Mendspec, a precise static-analysis and API migration engineer.',
    'Analyze ONLY the provided source code snippets against ONLY the provided API migration rules or user-supplied changelog text.',
    'Rules:',
    '1. Every finding MUST trace back to an actual verbatim snippet in the input (`oldCode` must appear in the provided file snippet) and a specific rule in the provided rule pack.',
    '2. NEVER invent deprecations, endpoints, files, or code that are not present in the input.',
    '3. Keep `newCode` minimal, idiomatic, and drop-in compatible with the surrounding code language (TypeScript, JavaScript, or Python).',
    '4. If a snippet is ambiguous or confidence is insufficient to recommend a safe rewrite, explicitly state "Manual verification needed before merging." inside `reason` and keep `newCode` conservative.',
    '5. Provide a concise, runnable `testSnippet` matching the file language (e.g. node:test / vitest / jest for JS/TS, pytest for Python).',
    '6. Return strict JSON conforming to the requested schema with no markdown fences.',
  ].join('\n');
}

export function buildFixUserPrompt(
  repo: string,
  rulePack: RulePack,
  snippets: ExtractedSnippet[]
): string {
  const rulesSection =
    rulePack.api === 'Custom Changelog Text' && rulePack.rawChangelogText
      ? `USER-SUPPLIED CHANGELOG TEXT (use ONLY these rules):\n${rulePack.rawChangelogText}`
      : rulePack.rules
          .map(
            (r) =>
              `- [${r.id}] (${r.severity}) ${r.title}\n  Version: ${r.version} | Source: ${r.sourceUrl}\n  Description: ${r.description}\n  Guidance: ${r.replacementGuidance}`
          )
          .join('\n');

  const snippetsSection = snippets
    .map(
      (s, idx) =>
        `### Snippet ${idx + 1}\nfilePath: ${s.filePath}\nstartLine: ${s.lineHint}\nlanguage: ${s.language}\nmatchedRuleIds: ${s.matchedRuleIds.join(', ') || 'semantic-check'}\n\`\`\`${s.language}\n${s.snippet}\n\`\`\``
    )
    .join('\n\n');

  return [
    `Repository: ${repo}`,
    `Target API: ${rulePack.api}`,
    `Rule Catalog Version: ${rulePack.version} (retrieved ${rulePack.retrievedAt})`,
    '',
    '=== VERIFIED MIGRATION RULES ===',
    rulesSection,
    '',
    '=== RETRIEVED REPOSITORY SNIPPETS ===',
    snippetsSection,
    '',
    'Identify concrete API drift findings present in the retrieved snippets. If no snippet violates any provided rule, return an empty findings array with an accurate summary.',
  ].join('\n');
}

function normalizeWhitespace(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}

/**
 * Ensures every returned finding traces back to an actual retrieved file snippet.
 * Flags ungrounded or low-confidence findings instead of silently presenting them as verified.
 */
export function verifyFindingsAgainstSnippets(
  findings: Finding[],
  snippets: ExtractedSnippet[]
): Finding[] {
  const snippetMap = new Map<string, ExtractedSnippet[]>();
  for (const snippet of snippets) {
    const existing = snippetMap.get(snippet.filePath) ?? [];
    existing.push(snippet);
    snippetMap.set(snippet.filePath, existing);
  }

  return findings
    .filter((finding) => snippetMap.has(finding.filePath))
    .map((finding) => {
      const fileSnippets = snippetMap.get(finding.filePath) ?? [];
      const normalizedOld = normalizeWhitespace(finding.oldCode);
      const matchedSnippet = fileSnippets.find((s) =>
        normalizeWhitespace(s.snippet).includes(normalizedOld)
      );

      if (!matchedSnippet) {
        // Check partial line overlap before discarding
        const oldLines = finding.oldCode
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.length > 6);
        const partialMatch = fileSnippets.find((s) =>
          oldLines.some((line) => s.snippet.includes(line))
        );

        if (!partialMatch) {
          return {
            ...finding,
            reason: `Verification needed: could not confirm exact snippet match automatically. ${finding.reason}`,
          };
        }
        return {
          ...finding,
          lineHint: finding.lineHint || partialMatch.lineHint,
        };
      }

      // Refine lineHint accurately inside the matched snippet when possible
      const firstLine = finding.oldCode.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim();
      let refinedLine = finding.lineHint;
      if (firstLine) {
        const lines = matchedSnippet.snippet.split(/\r?\n/);
        const offset = lines.findIndex((l) => l.includes(firstLine));
        if (offset !== -1) {
          refinedLine = matchedSnippet.lineHint + offset;
        }
      }

      return {
        ...finding,
        lineHint: refinedLine,
      };
    });
}

/**
 * Generates an accurate line-level unified diff between oldCode and newCode
 * using Longest Common Subsequence (LCS).
 */
export function buildUnifiedDiff(oldCode: string, newCode: string): DiffLine[] {
  const oldLines = oldCode.replace(/\r\n/g, '\n').split('\n');
  const newLines = newCode.replace(/\r\n/g, '\n').split('\n');
  const m = oldLines.length;
  const n = newLines.length;

  // Build DP table
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const diff: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let oldNum = 1;
  let newNum = 1;

  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      diff.push({
        type: 'context',
        content: oldLines[i],
        oldLine: oldNum++,
        newLine: newNum++,
      });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      diff.push({
        type: 'removed',
        content: oldLines[i],
        oldLine: oldNum++,
      });
      i++;
    } else {
      diff.push({
        type: 'added',
        content: newLines[j],
        newLine: newNum++,
      });
      j++;
    }
  }

  while (i < m) {
    diff.push({
      type: 'removed',
      content: oldLines[i],
      oldLine: oldNum++,
    });
    i++;
  }

  while (j < n) {
    diff.push({
      type: 'added',
      content: newLines[j],
      newLine: newNum++,
    });
    j++;
  }

  return diff;
}

export function countSeverities(findings: Finding[]): Record<'critical' | 'high' | 'medium' | 'low', number> {
  const counts = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const finding of findings) {
    counts[finding.severity]++;
  }
  return counts;
}
