import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildUnifiedDiff,
  countSeverities,
  verifyFindingsAgainstSnippets,
} from '../engine/fixer.ts';
import type { ExtractedSnippet, Finding } from '../engine/types.ts';

describe('engine/fixer', () => {
  it('computes accurate LCS line-level unified diffs', () => {
    const oldCode = `const model = 'text-davinci-003';\nconst maxTokens = 100;`;
    const newCode = `const model = 'gpt-4o-mini';\nconst maxTokens = 100;`;

    const diff = buildUnifiedDiff(oldCode, newCode);
    assert.ok(diff.some((d) => d.type === 'removed' && d.content.includes('text-davinci-003')));
    assert.ok(diff.some((d) => d.type === 'added' && d.content.includes('gpt-4o-mini')));
    assert.ok(diff.some((d) => d.type === 'context' && d.content.includes('maxTokens = 100')));
  });

  it('verifies findings against retrieved snippets and flags ungrounded items', () => {
    const snippets: ExtractedSnippet[] = [
      {
        filePath: 'src/ai.ts',
        lineHint: 10,
        endLineHint: 15,
        matchedRuleIds: ['openai-deprecated-completion-models'],
        snippet: `const res = await openai.createCompletion({\n  model: 'text-davinci-003',\n});`,
        language: 'typescript',
      },
    ];

    const findings: Finding[] = [
      {
        filePath: 'src/ai.ts',
        lineHint: 1,
        severity: 'critical',
        ruleChanged: 'Deprecated text-davinci-003 model',
        oldCode: `model: 'text-davinci-003',`,
        newCode: `model: 'gpt-4o-mini',`,
        reason: 'Retired model ID returns 404.',
        testSnippet: 'assert.equal(payload.model, "gpt-4o-mini");',
      },
      {
        filePath: 'src/ai.ts',
        lineHint: 4,
        severity: 'low',
        ruleChanged: 'Unconfirmed pattern',
        oldCode: 'completelyNonExistentSymbol()',
        newCode: 'replacement()',
        reason: 'Check manually.',
        testSnippet: '',
      },
      {
        filePath: 'src/hallucinated.ts',
        lineHint: 1,
        severity: 'high',
        ruleChanged: 'Should be dropped',
        oldCode: 'foo()',
        newCode: 'bar()',
        reason: 'Not in retrieved snippets.',
        testSnippet: '',
      },
    ];

    const verified = verifyFindingsAgainstSnippets(findings, snippets);
    assert.equal(verified.length, 2);
    assert.equal(verified[0].lineHint, 11);
    assert.match(verified[1].reason, /Verification needed/i);
  });

  it('counts finding severities accurately', () => {
    const counts = countSeverities([
      {
        filePath: 'a.ts',
        lineHint: 1,
        severity: 'critical',
        ruleChanged: 'r1',
        oldCode: 'a',
        newCode: 'b',
        reason: 'x',
        testSnippet: '',
      },
      {
        filePath: 'b.ts',
        lineHint: 2,
        severity: 'high',
        ruleChanged: 'r2',
        oldCode: 'c',
        newCode: 'd',
        reason: 'y',
        testSnippet: '',
      },
      {
        filePath: 'c.ts',
        lineHint: 3,
        severity: 'high',
        ruleChanged: 'r3',
        oldCode: 'e',
        newCode: 'f',
        reason: 'z',
        testSnippet: '',
      },
    ]);

    assert.deepEqual(counts, { critical: 1, high: 2, medium: 0, low: 0 });
  });
});
