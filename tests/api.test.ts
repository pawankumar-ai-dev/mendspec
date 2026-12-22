import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateScanResponse, type ExtractedSnippet } from '../engine/types.ts';
import { parseGitHubRepoUrl } from '../server/middleware/validation.ts';
import {
  buildDeterministicSummary,
  capSnippetsForPrompt,
  filterValidFindings,
  MAX_PROMPT_SNIPPETS,
  MAX_SINGLE_SNIPPET_CHARS,
  MAX_TOTAL_SNIPPET_CHARS,
  normalizeSafeRepoPath,
  parseStructuredGeminiOutput,
  sanitizeErrorDetail,
  ZERO_FINDINGS_SUMMARY,
} from '../server/services/gemini.ts';

describe('server/validation & response contract', () => {
  it('accepts valid public GitHub repository URLs and normalizes canonical format', () => {
    const parsed = parseGitHubRepoUrl('https://github.com/vercel/next.js.git');
    assert.equal(parsed.owner, 'vercel');
    assert.equal(parsed.repo, 'next.js');
    assert.equal(parsed.fullName, 'vercel/next.js');
    assert.equal(parsed.canonicalUrl, 'https://github.com/vercel/next.js');
  });

  it('rejects non-GitHub hosts, loopback addresses, ports, credentials, and malformed URLs', () => {
    const invalidUrls = [
      '',
      'http://127.0.0.1:8080/owner/repo',
      'http://localhost/owner/repo',
      'https://169.254.169.254/latest/meta-data',
      'https://gitlab.com/owner/repo',
      'https://user:pass@github.com/owner/repo',
      'https://github.com:8443/owner/repo',
      'https://github.com/settings/tokens',
      'https://github.com/only-owner',
      'ftp://github.com/owner/repo',
    ];

    for (const url of invalidUrls) {
      assert.throws(() => parseGitHubRepoUrl(url), `Expected rejection for: ${url}`);
    }
  });

  it('validates strict API scan response contract', () => {
    const valid = validateScanResponse({
      repo: 'owner/repository',
      targetApi: 'OpenAI',
      summary: 'Detected potentially outdated API integrations.',
      findings: [
        {
          filePath: 'src/example.ts',
          lineHint: 24,
          severity: 'high',
          ruleChanged: 'Description of the verified API change',
          oldCode: 'openai.createCompletion(...)',
          newCode: 'openai.chat.completions.create(...)',
          reason: 'Plain-English explanation',
          testSnippet: 'assert.ok(result);',
        },
      ],
    });
    assert.ok(valid);
    assert.equal(valid.findings.length, 1);

    const invalid = validateScanResponse({
      repo: 'owner/repository',
      targetApi: 'UnknownAPI',
      summary: 'bad',
      findings: [],
    });
    assert.equal(invalid, null);
  });
});

describe('server/services/gemini helpers', () => {
  it('sanitizes secrets and bearer tokens from error messages', () => {
    const fakeKey = 'super-secret-key-123456';
    const sanitized = sanitizeErrorDetail(
      `Upstream failed for ${fakeKey} with AIzaSyFakeGoogleApiKeyValue999 and Bearer abc.def.ghi`,
      fakeKey
    );
    assert.equal(sanitized.includes(fakeKey), false);
    assert.equal(sanitized.includes('AIzaSyFakeGoogleApiKeyValue999'), false);
    assert.equal(sanitized.includes('abc.def.ghi'), false);
    assert.match(sanitized, /\[REDACTED\]/);
  });

  it('caps snippet count, single snippet size, and total prompt payload size', () => {
    const hugeSnippets: ExtractedSnippet[] = Array.from({ length: 20 }, (_, i) => ({
      filePath: `src/file${i}.ts`,
      lineHint: 1,
      endLineHint: 200,
      matchedRuleIds: ['rule-1'],
      snippet: 'x'.repeat(MAX_SINGLE_SNIPPET_CHARS + 1000),
      language: 'typescript',
    }));

    const capped = capSnippetsForPrompt(hugeSnippets);
    assert.ok(capped.length <= MAX_PROMPT_SNIPPETS);
    const total = capped.reduce((sum, s) => sum + s.snippet.length, 0);
    assert.ok(total <= MAX_TOTAL_SNIPPET_CHARS);
    assert.ok(capped.every((s) => s.snippet.length <= MAX_SINGLE_SNIPPET_CHARS));
  });

  it('parses fenced JSON, prose-wrapped JSON, and zero-finding responses cleanly', () => {
    const fenced = parseStructuredGeminiOutput(
      '```json\n{"summary":"All clear.","findings":[]}\n```'
    );
    assert.equal(fenced.summary, 'All clear.');
    assert.deepEqual(fenced.findings, []);

    const proseWrapped = parseStructuredGeminiOutput(
      'Here is the analysis:\n{"summary":"No drift found."}\nDone.'
    );
    assert.equal(proseWrapped.summary, 'No drift found.');
    assert.deepEqual(proseWrapped.findings, []);

    assert.throws(
      () => parseStructuredGeminiOutput('{"summary":"bad","findings":"not-an-array"}'),
      /array/i
    );
  });

  it('produces deterministic summaries for zero, single-file, and multi-file findings (Scenarios A–D)', () => {
    // Scenario A & B: zero findings always return the exact zero-findings sentence
    assert.equal(
      ZERO_FINDINGS_SUMMARY,
      'No outdated patterns matching the selected migration rules were found in the scanned files.'
    );
    assert.equal(buildDeterministicSummary([]), ZERO_FINDINGS_SUMMARY);

    // Simulated contradictory Gemini output with no valid findings
    const parsedContradictory = parseStructuredGeminiOutput(
      JSON.stringify({
        summary: 'Found 5 critical breaking changes in production!',
        findings: [],
      })
    );
    const filteredContradictory = filterValidFindings(parsedContradictory.findings, []);
    assert.equal(buildDeterministicSummary(filteredContradictory), ZERO_FINDINGS_SUMMARY);

    // Scenario C: multiple findings in 1 file
    const singleFileFindings = [
      {
        filePath: 'services/billing.ts',
        lineHint: 10,
        severity: 'high' as const,
        ruleChanged: 'Rule 1',
        oldCode: 'oldA()',
        newCode: 'newA()',
        reason: 'Deprecated',
        testSnippet: '',
      },
      {
        filePath: 'services/billing.ts',
        lineHint: 25,
        severity: 'medium' as const,
        ruleChanged: 'Rule 2',
        oldCode: 'oldB()',
        newCode: 'newB()',
        reason: 'Deprecated',
        testSnippet: '',
      },
    ];
    assert.equal(
      buildDeterministicSummary(singleFileFindings),
      'Found 2 potential API drift issue(s) across 1 file(s).'
    );

    // Scenario D: findings across multiple unique files
    const multiFileFindings = [
      ...singleFileFindings,
      {
        filePath: 'routes/checkout.ts',
        lineHint: 4,
        severity: 'critical' as const,
        ruleChanged: 'Rule 3',
        oldCode: 'oldC()',
        newCode: 'newC()',
        reason: 'Removed',
        testSnippet: '',
      },
    ];
    assert.equal(
      buildDeterministicSummary(multiFileFindings),
      'Found 3 potential API drift issue(s) across 2 file(s).'
    );
  });

  it('strictly filters unfetched, unsafe, empty, and no-op findings (Scenarios E–F)', () => {
    const fetchedSnippets: ExtractedSnippet[] = [
      {
        filePath: 'services/openai.ts',
        lineHint: 1,
        endLineHint: 30,
        matchedRuleIds: ['openai-node-v3-methods'],
        snippet: 'openai.createCompletion({ model: "text-davinci-003" });',
        language: 'typescript',
      },
    ];

    assert.equal(normalizeSafeRepoPath('./services/openai.ts'), 'services/openai.ts');
    assert.equal(normalizeSafeRepoPath('services\\openai.ts'), 'services/openai.ts');
    assert.equal(normalizeSafeRepoPath('/etc/passwd'), null);
    assert.equal(normalizeSafeRepoPath('../services/openai.ts'), null);
    assert.equal(normalizeSafeRepoPath('services/../openai.ts'), null);
    assert.equal(normalizeSafeRepoPath('C:\\repo\\services\\openai.ts'), null);

    const baseValid = {
      lineHint: 1,
      severity: 'high',
      ruleChanged: 'Removed createCompletion',
      oldCode: 'openai.createCompletion({})',
      newCode: 'openai.chat.completions.create({})',
      reason: 'Deprecated in v4',
      testSnippet: 'assert.ok(true);',
    };

    const filtered = filterValidFindings(
      [
        // Valid with safe equivalent ./ prefix
        { ...baseValid, filePath: './services/openai.ts' },
        // Valid with safe equivalent backslash separator
        { ...baseValid, filePath: 'services\\openai.ts' },
        // Scenario E: unfetched / unsafe paths must be discarded
        { ...baseValid, filePath: 'services/other.ts' },
        { ...baseValid, filePath: '/services/openai.ts' },
        { ...baseValid, filePath: '../services/openai.ts' },
        { ...baseValid, filePath: 'services/../services/openai.ts' },
        { ...baseValid, filePath: 'C:\\services\\openai.ts' },
        // Scenario F: empty or identical old/new code must be discarded
        { ...baseValid, filePath: 'services/openai.ts', oldCode: '   ' },
        { ...baseValid, filePath: 'services/openai.ts', newCode: '' },
        {
          ...baseValid,
          filePath: 'services/openai.ts',
          oldCode: '  sameCall()  ',
          newCode: '\nsameCall()\n',
        },
        // Malformed entry
        null,
        { filePath: 'services/openai.ts' },
      ],
      fetchedSnippets
    );

    assert.equal(filtered.length, 2);
    assert.equal(filtered[0].filePath, 'services/openai.ts');
    assert.equal(filtered[1].filePath, 'services/openai.ts');
    assert.equal(
      buildDeterministicSummary(filtered),
      'Found 2 potential API drift issue(s) across 1 file(s).'
    );
  });
});
