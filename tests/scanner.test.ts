import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { extractCustomTokens } from '../engine/rules/custom.ts';
import {
  collectJsTsCommentRanges,
  extractSnippets,
  getRulePackForApi,
  getSampleOutdatedRepo,
  isSupportedSourceFile,
  selectRelevantPaths,
  shouldIgnorePath,
} from '../engine/scanner.ts';
import { TARGET_APIS } from '../engine/types.ts';
import {
  extractApiRankingKeywords,
  prioritizeCandidatePaths,
} from '../server/services/github.ts';

describe('engine/scanner', () => {
  it('ignores build artifacts, vendor directories, lockfiles, and minified assets', () => {
    assert.equal(shouldIgnorePath('node_modules/openai/index.js'), true);
    assert.equal(shouldIgnorePath('dist/server.js'), true);
    assert.equal(shouldIgnorePath('packages/web/build/app.js'), true);
    assert.equal(shouldIgnorePath('vendor/lib.py'), true);
    assert.equal(shouldIgnorePath('public/app.min.js'), true);
    assert.equal(shouldIgnorePath('package-lock.json'), true);
    assert.equal(shouldIgnorePath('src/services/openai.ts'), false);
    assert.equal(isSupportedSourceFile('src/services/stripe.py'), true);
    assert.equal(isSupportedSourceFile('README.md'), false);
  });

  it('selects up to 8 relevant source files prioritized by target API keywords', () => {
    const paths = [
      'src/utils/format.ts',
      'src/components/Button.tsx',
      'src/services/openaiClient.ts',
      'src/ai/completions.ts',
      'server/billing.ts',
      'tests/openai.test.ts',
      'node_modules/openai/index.ts',
      'src/a.js',
      'src/b.js',
      'src/c.js',
      'src/d.js',
      'src/e.js',
      'src/f.js',
    ];

    const selected = selectRelevantPaths(paths, 'OpenAI', 8);
    assert.equal(selected.length, 8);
    assert.equal(selected.includes('node_modules/openai/index.ts'), false);
    assert.equal(selected[0], 'src/services/openaiClient.ts');
    assert.equal(selected.includes('src/ai/completions.ts'), true);
  });

  it('prioritizes root entry and API integration paths over localization, types, constants, mocks, and data files', () => {
    const candidates = [
      'src/i18n/translations.ts',
      'src/localization/messages.ts',
      'src/locales/en.js',
      'src/types.ts',
      'src/constants/config.ts',
      'src/mocks/stripe.ts',
      'src/fixtures/billing.ts',
      'src/data.ts',
      'server.ts',
      'main.py',
      'api/routes.ts',
      'routes/checkout.js',
      'clients/http.ts',
      'lib/sdk.ts',
      'services/worker.ts',
      'server/index.ts',
    ];

    const selected = prioritizeCandidatePaths(candidates, 'Stripe', 8);
    assert.equal(selected.length, 8);

    // API keyword + high-priority directory ranks first, followed by root entry files
    assert.equal(selected[0], 'routes/checkout.js');
    assert.equal(selected[1], 'main.py');
    assert.equal(selected[2], 'server.ts');

    // High-priority integration directories fill remaining slots
    for (const high of [
      'lib/sdk.ts',
      'api/routes.ts',
      'clients/http.ts',
      'server/index.ts',
      'services/worker.ts',
      'routes/checkout.js',
    ]) {
      assert.ok(selected.includes(high), `Expected high-priority file ${high} in top 8`);
    }

    // None of the low-priority files should displace real integration code
    for (const low of [
      'src/i18n/translations.ts',
      'src/localization/messages.ts',
      'src/locales/en.js',
      'src/types.ts',
      'src/constants/config.ts',
      'src/mocks/stripe.ts',
      'src/fixtures/billing.ts',
      'src/data.ts',
    ]) {
      assert.equal(selected.includes(low), false, `Expected low-priority file ${low} excluded`);
    }
  });

  it('breaks score ties deterministically by path length then alphabetical order', () => {
    const tied = [
      'lib/zebra.ts',
      'lib/alpha.ts',
      'lib/b.ts',
      'lib/a.ts',
    ];
    const ordered = prioritizeCandidatePaths(tied, 'Twilio', 4);
    assert.deepEqual(ordered, ['lib/a.ts', 'lib/b.ts', 'lib/alpha.ts', 'lib/zebra.ts']);
  });

  it('extracts matching OpenAI, Stripe, and Twilio drift snippets with accurate line hints', () => {
    for (const api of ['OpenAI', 'Stripe', 'Twilio'] as const) {
      const sample = getSampleOutdatedRepo(api);
      const pack = getRulePackForApi(api);
      const snippets = extractSnippets(sample.files, pack);
      assert.ok(snippets.length > 0, `Expected snippets for ${api}`);
      assert.ok(snippets[0].matchedRuleIds.length > 0, `Expected rule match for ${api}`);
      assert.ok(snippets[0].lineHint >= 1);
      assert.equal(snippets[0].filePath, sample.files[0].path);
    }
  });

  it('extracts tokens strictly from user-supplied custom changelog text', () => {
    const text =
      'Breaking: removed `acme.orders.listLegacy()` and renamed `include_archived` to `status`.';
    const tokens = extractCustomTokens(text);
    assert.ok(tokens.includes('acme.orders.listLegacy'));
    assert.ok(tokens.includes('include_archived'));
    assert.equal(tokens.includes('openai'), false);
  });

  it('dynamically ranks OpenAI, Stripe, and Twilio files and isolates custom changelog keywords (Scenarios G–J)', () => {
    // Scenario G + I: unusual non-src repository layout
    const nonSrcRepo = [
      'backend/workers/twilio_notifier.py',
      'backend/workers/stripe_billing.py',
      'backend/workers/openai_summarizer.py',
      'pkg/clients/payment_intents.ts',
      'pkg/clients/chat_completions.ts',
      'pkg/clients/twiml_builder.ts',
      'myserver/unrelated_notes.ts',
      'docs_helper/formatter.js',
    ];

    const openAiTop = prioritizeCandidatePaths(nonSrcRepo, 'OpenAI', 2);
    assert.ok(openAiTop.includes('backend/workers/openai_summarizer.py'));
    assert.ok(openAiTop.includes('pkg/clients/chat_completions.ts'));

    const stripeTop = prioritizeCandidatePaths(nonSrcRepo, 'Stripe', 2);
    assert.ok(stripeTop.includes('backend/workers/stripe_billing.py'));
    assert.ok(stripeTop.includes('pkg/clients/payment_intents.ts'));

    const twilioTop = prioritizeCandidatePaths(nonSrcRepo, 'Twilio', 2);
    assert.ok(twilioTop.includes('backend/workers/twilio_notifier.py'));
    assert.ok(twilioTop.includes('pkg/clients/twiml_builder.ts'));

    // Scenario H: distinct custom changelog texts dynamically shift rankings with zero state leakage
    const customCandidates = [
      'integrations/ledger/journal_sync.ts',
      'integrations/shipping/freight_quote.ts',
      'integrations/common/utils.ts',
      'integrations/common/utils.ts', // duplicate should be deduplicated
    ];
    const ledgerRanked = prioritizeCandidatePaths(
      customCandidates,
      'Custom Changelog Text',
      8,
      'Removed `journal_sync.submitBatch()` in ledger SDK v2.'
    );
    assert.equal(ledgerRanked.length, 3); // deduplicated
    assert.equal(ledgerRanked[0], 'integrations/ledger/journal_sync.ts');

    const freightRanked = prioritizeCandidatePaths(
      customCandidates,
      'Custom Changelog Text',
      8,
      'Deprecated `freight_quote.estimateRate()` in shipping client.'
    );
    assert.equal(freightRanked[0], 'integrations/shipping/freight_quote.ts');
    assert.equal(
      extractApiRankingKeywords('Custom Changelog Text', '').length,
      0
    );

    // Scenario J: low-priority files are penalized, NOT categorically excluded
    const sparseRepo = [
      'i18n/messages.ts',
      'localization/strings.js',
      'locales/fr.ts',
      'mocks/stripeMock.ts',
      'fixtures/invoiceFixture.ts',
      'types.ts',
      'data.ts',
      'billing/handler.ts',
    ];
    const sparseResult = prioritizeCandidatePaths(sparseRepo, 'Stripe', 8);
    assert.equal(sparseResult.length, 8);
    assert.equal(sparseResult[0], 'billing/handler.ts');
    assert.ok(sparseResult.includes('i18n/messages.ts'));
    assert.ok(sparseResult.includes('types.ts'));
    assert.ok(sparseResult.includes('data.ts'));
  });

  it('registers MCP / Agent Tools preset with honest heuristic provenance', () => {
    assert.deepEqual([...TARGET_APIS], [
      'OpenAI',
      'Stripe',
      'Twilio',
      'Custom Changelog Text',
      'MCP / Agent Tools',
    ]);

    const pack = getRulePackForApi('MCP / Agent Tools');
    assert.equal(pack.api, 'MCP / Agent Tools');
    assert.equal(pack.version, 'compatibility-heuristics');
    assert.equal(pack.sourceUrl, '');
    assert.ok(pack.rules.length >= 3);
    assert.match(pack.notice, /heuristic/i);
    assert.match(pack.notice, /not confirmed/i);

    for (const rule of pack.rules) {
      assert.equal(rule.publishedAt, '');
      assert.equal(rule.sourceUrl, '');
      assert.match(rule.description, /heuristic/i);
    }

    const sample = getSampleOutdatedRepo('MCP / Agent Tools');
    const snippets = extractSnippets(sample.files, pack);
    assert.ok(snippets.length > 0);
    assert.ok(snippets[0].matchedRuleIds.length > 0);
  });

  it('ignores comment-only matches in TS/JS while preserving real code, line numbers, Python, and unparseable fallbacks', () => {
    const openAiPack = getRulePackForApi('OpenAI');

    // 1. Single-line comment only -> ignored
    const singleLine = extractSnippets(
      [
        {
          path: 'src/commentOnly.ts',
          size: 80,
          content: '// openai.createCompletion({ model: "text-davinci-003" });\nconst ok = true;\n',
        },
      ],
      openAiPack
    );
    assert.equal(singleLine.length, 0);

    // 2. Block comment only -> ignored
    const blockComment = extractSnippets(
      [
        {
          path: 'src/blockComment.js',
          size: 100,
          content: '/*\nopenai.createCompletion({ model: "text-davinci-003" });\n*/\nexport const v = 1;\n',
        },
      ],
      openAiPack
    );
    assert.equal(blockComment.length, 0);

    // 3. Inline comment ignored while real code on same line is preserved with accurate line number
    const mixedCode = [
      'const a = 1;',
      'const b = 2;',
      'const c = 3; // openai.createCompletion({ model: "text-davinci-003" });',
      'const d = 4;',
      'const e = 5;',
      'const f = 6;',
      'const g = 7;',
      'const h = 8;',
      'const i = 9;',
      'const res = openai.createCompletion({ model: "text-davinci-003" }); // migration note',
    ].join('\n');

    const mixedSnippets = extractSnippets(
      [{ path: 'src/mixed.ts', size: mixedCode.length, content: mixedCode }],
      openAiPack
    );
    assert.equal(mixedSnippets.length, 1);
    assert.match(mixedSnippets[0].snippet, /const res = openai\.createCompletion/);
    // Line 10 match with 4-line lead window -> lineHint === 6
    assert.equal(mixedSnippets[0].lineHint, 6);

    // 4. Imports and regex/string literals with // do not suppress or confuse comment detection
    const regexAndImport = [
      "import { OpenAIApi } from 'openai';",
      'const url = "https://api.example.com/v1";',
      'const pattern = /https:\\/\\/example.com\\/foo/;',
      'export const api = new OpenAIApi({} as never);',
    ].join('\n');
    const comments = collectJsTsCommentRanges(regexAndImport, 'src/client.ts');
    assert.deepEqual(comments, []);
    const importSnippets = extractSnippets(
      [{ path: 'src/client.ts', size: regexAndImport.length, content: regexAndImport }],
      openAiPack
    );
    assert.ok(importSnippets.length > 0);
    assert.ok(importSnippets[0].matchedRuleIds.includes('openai-node-v3-client'));

    // 5. Python files bypass TS scanner and retain line-scanning behavior
    const pyCode = '# openai.Completion.create(model="text-davinci-003")\n';
    assert.equal(collectJsTsCommentRanges(pyCode, 'app.py'), null);
    const pySnippets = extractSnippets(
      [{ path: 'app.py', size: pyCode.length, content: pyCode }],
      openAiPack
    );
    assert.ok(pySnippets.length > 0);

    // 6. Unparseable JS/TS snippet does not crash
    const broken = 'const x = {{{ openai.createCompletion({';
    assert.doesNotThrow(() =>
      extractSnippets([{ path: 'src/broken.ts', size: broken.length, content: broken }], openAiPack)
    );
  });

  it('generates a strict No PASS, No PR GitHub Actions workflow gate', () => {
    const modalSource = fs.readFileSync('src/components/GitHubActionModal.tsx', 'utf8');
    assert.ok(modalSource.includes('contents: write'));
    assert.ok(modalSource.includes('pull-requests: write'));
    assert.ok(modalSource.includes('secrets.GEMINI_API_KEY'));
    assert.ok(modalSource.includes('id: drift_check'));
    assert.ok(modalSource.includes('id: verify_tests'));
    assert.ok(modalSource.includes('npx tsx engine/cli.ts'));
    assert.ok(modalSource.includes('npm test --if-present'));
    assert.equal(modalSource.includes('continue-on-error: true'), false);
    assert.ok(
      modalSource.includes(
        "if: steps.verify_tests.outcome == 'success' && steps.drift_check.outputs.has_fixes == 'true'"
      )
    );
  });
});
