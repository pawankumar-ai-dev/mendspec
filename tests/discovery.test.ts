import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import {
  detectMcpVersionSkewInManifest,
  parseMcpMajorVersion,
} from '../engine/rules/mcp.ts';
import {
  getRulePackForApi,
  isExcludedPresentationalFile,
  isSupportedSourceFile,
  MAX_SELECTED_FILES,
} from '../engine/scanner.ts';
import {
  fetchPublicRepositoryFiles,
  isSafeTarEntryPath,
  parseTarArchiveSnapshot,
  prioritizeCandidatePaths,
  validateTarballRedirectUrl,
} from '../server/services/github.ts';
import {
  checkManifestMcpVersionSkew,
  evaluateManifestDependencies,
  isManifestFile,
  parseManifestFile,
  SUPPORTED_MANIFESTS,
} from '../server/services/manifests.ts';

function jsonResponse(body: unknown, status: number = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function b64(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64');
}

describe('full-repository discovery, exclusions, and manifest parsing', () => {
  it('supports all 13 language extensions and excludes assets and presentational component filenames only', () => {
    for (const file of [
      'a.ts',
      'a.tsx',
      'a.js',
      'a.jsx',
      'a.mjs',
      'a.cjs',
      'a.py',
      'a.go',
      'a.rs',
      'a.java',
      'a.kt',
      'a.php',
      'a.rb',
      // Directory containing excluded word MUST NOT be dropped
      'src/hero-service/openai.ts',
      'src/icons/registry.ts',
      'src/modal-api/handler.go',
    ]) {
      assert.equal(isSupportedSourceFile(file), true, `Expected eligible source: ${file}`);
    }

    for (const excluded of [
      'src/components/Logo.tsx',
      'src/components/user-icon.ts',
      'src/ui/AvatarBadge.jsx',
      'src/ui/EmptyIllustration.tsx',
      'src/sections/Hero.tsx',
      'src/components/ConfirmModal.ts',
      'node_modules/openai/index.js',
      'dist/app.js',
      'build/out.js',
      '.next/server.js',
      'vendor/stripe/init.php',
      '__pycache__/app.py',
      '.venv/lib/site.py',
      'public/banner.png',
      'public/font.woff2',
      'Cargo.lock',
      'composer.lock',
      'go.sum',
    ]) {
      assert.equal(isSupportedSourceFile(excluded), false, `Expected excluded: ${excluded}`);
    }

    assert.equal(isExcludedPresentationalFile('src/components/Logo.tsx'), true);
    assert.equal(isExcludedPresentationalFile('src/logo-service/client.ts'), false);
  });

  it('parses all 9 supported manifest formats and evaluates dependencies honestly', () => {
    assert.equal(SUPPORTED_MANIFESTS.length, 9);

    const pkg = parseManifestFile(
      'apps/web/package.json',
      JSON.stringify({
        dependencies: { openai: '^3.3.0', stripe: '^16.0.0' },
        devDependencies: { '@modelcontextprotocol/sdk': '^1.0.0' },
      })
    );
    assert.equal(pkg.ecosystem, 'Node.js');
    assert.equal(pkg.dependencies.length, 3);

    const req = parseManifestFile(
      'services/py/requirements.txt',
      '# comment\nopenai==0.28.1\ntwilio>=8.0.0\n-r base.txt\n'
    );
    assert.equal(req.ecosystem, 'Python');
    assert.equal(req.dependencies.length, 2);

    const pyproject = parseManifestFile(
      'pyproject.toml',
      `[project]\ndependencies = [\n  "openai>=1.0.0",\n  "httpx==0.27.0",\n]\n`
    );
    assert.equal(pyproject.dependencies.length, 2);

    const pipfile = parseManifestFile(
      'Pipfile',
      `[packages]\ntwilio = "==5.7.0"\n[dev-packages]\npytest = "*"\n`
    );
    assert.equal(pipfile.dependencies.length, 2);

    const goMod = parseManifestFile(
      'go.mod',
      `module example.com/app\n\nrequire (\n\tgithub.com/stripe/stripe-go/v76 v76.0.0\n)\n`
    );
    assert.equal(goMod.dependencies.length, 1);

    const cargo = parseManifestFile(
      'Cargo.toml',
      `[dependencies]\nserde = "1.0"\ntokio = { version = "1.38", features = ["full"] }\n`
    );
    assert.equal(cargo.dependencies.length, 2);

    const pom = parseManifestFile(
      'pom.xml',
      `<project><dependencies><dependency><groupId>com.stripe</groupId><artifactId>stripe-java</artifactId><version>24.0.0</version></dependency></dependencies></project>`
    );
    assert.equal(pom.dependencies[0].name, 'com.stripe:stripe-java');

    const gradle = parseManifestFile(
      'build.gradle',
      `dependencies {\n  implementation 'com.twilio.sdk:twilio:9.0.0'\n}`
    );
    assert.equal(gradle.dependencies[0].name, 'com.twilio.sdk:twilio');

    const composer = parseManifestFile(
      'composer.json',
      JSON.stringify({ require: { 'stripe/stripe-php': '^13.0' } })
    );
    assert.equal(composer.dependencies.length, 1);
    assert.equal(isManifestFile('nested/app/composer.json'), true);

    // OpenAI v3 in package.json -> concrete rule-backed potential-issue
    const openAiPack = getRulePackForApi('OpenAI');
    const pkgMatches = evaluateManifestDependencies(pkg, 'OpenAI', openAiPack);
    assert.equal(pkgMatches.length, 1);
    assert.equal(pkgMatches[0].status, 'potential-issue');
    assert.equal(pkgMatches[0].manifestPath, 'apps/web/package.json');

    // Stripe context match without confirmed version mismatch -> matched-context only
    const stripePack = getRulePackForApi('Stripe');
    const stripeMatches = evaluateManifestDependencies(pkg, 'Stripe', stripePack);
    assert.equal(stripeMatches.length, 1);
    assert.equal(stripeMatches[0].status, 'matched-context');

    // MCP SDK context match -> matched-context (not fabricated deprecation)
    const mcpPack = getRulePackForApi('MCP / Agent Tools');
    const mcpMatches = evaluateManifestDependencies(pkg, 'MCP / Agent Tools', mcpPack);
    assert.equal(mcpMatches.length, 1);
    assert.equal(mcpMatches[0].status, 'matched-context');
  });

  it('ranks Tier 1 integration paths and scales beyond 8 files up to the 60-file cap', () => {
    assert.equal(MAX_SELECTED_FILES, 60);
    const paths = Array.from({ length: 75 }, (_, i) => `misc/module_${i}.go`);
    paths.push(
      'mcp/server.ts',
      'agents/planner.py',
      'sdk/client.rs',
      'packages/core/src/stripe.ts',
      'tools/runner.ts',
      'scripts/sync.rb',
      'app.php'
    );

    const selected = prioritizeCandidatePaths(paths, 'MCP / Agent Tools', MAX_SELECTED_FILES);
    assert.equal(selected.length, 60);
    assert.equal(selected[0], 'mcp/server.ts');
    assert.ok(selected.includes('agents/planner.py'));
    assert.ok(selected.includes('tools/runner.ts'));
    assert.ok(selected.includes('packages/core/src/stripe.ts'));
  });

  it('resolves non-main default branch SHA, scans manifests first, handles truncation, and reports honest coverage', async () => {
    const originalFetch = globalThis.fetch;
    const requestedUrls: string[] = [];
    const fetchOrder: string[] = [];

    // 65 eligible source files so the 60-file cap triggers transparently
    const sourceEntries = Array.from({ length: 65 }, (_, i) => ({
      path: `services/mod_${String(i).padStart(2, '0')}.ts`,
      type: 'blob',
      size: 100,
    }));

    globalThis.fetch = (async (input: URL | RequestInfo) => {
      const url = String(input);
      requestedUrls.push(url);

      if (url.endsWith('/repos/acme/demo')) {
        return jsonResponse({
          full_name: 'acme/demo',
          private: false,
          default_branch: 'release-branch',
        });
      }
      if (url.includes('/commits/release-branch')) {
        return jsonResponse({
          sha: 'abc123def456',
          commit: { tree: { sha: 'root-tree-sha' } },
        });
      }
      if (url.includes('/git/trees/abc123def456?recursive=1')) {
        return jsonResponse({
          truncated: true,
          tree: [
            { path: 'package.json', type: 'blob', size: 120 },
            { path: 'nested/subpkg', type: 'tree', sha: 'sub-tree-sha' },
            { path: 'src/components/Logo.tsx', type: 'blob', size: 50 },
            { path: 'assets/hero.png', type: 'blob', size: 50 },
            ...sourceEntries,
          ],
        });
      }
      if (url.includes('/git/trees/sub-tree-sha')) {
        return jsonResponse({
          truncated: false,
          tree: [{ path: 'requirements.txt', type: 'blob', size: 40 }],
        });
      }
      if (url.includes('/contents/package.json?ref=abc123def456')) {
        fetchOrder.push('manifest:package.json');
        return jsonResponse({
          type: 'file',
          encoding: 'base64',
          size: 80,
          content: b64(JSON.stringify({ dependencies: { openai: '^3.2.0' } })),
        });
      }
      if (url.includes('/contents/nested/subpkg/requirements.txt?ref=abc123def456')) {
        fetchOrder.push('manifest:requirements.txt');
        return jsonResponse({
          type: 'file',
          encoding: 'base64',
          size: 30,
          content: b64('openai==0.27.0\n'),
        });
      }
      if (url.includes('/contents/services/mod_')) {
        fetchOrder.push('source');
        return jsonResponse({
          type: 'file',
          encoding: 'base64',
          size: 30,
          content: b64('export const ok = true;\n'),
        });
      }
      return jsonResponse({ message: 'Not found' }, 404);
    }) as typeof fetch;

    try {
      const bundle = await fetchPublicRepositoryFiles(
        {
          owner: 'acme',
          repo: 'demo',
          fullName: 'acme/demo',
          canonicalUrl: 'https://github.com/acme/demo',
        },
        'OpenAI'
      );

      // Uses actual default branch and commit SHA (never hardcoded main)
      assert.equal(bundle.defaultBranch, 'release-branch');
      assert.equal(bundle.defaultBranchSha, 'abc123def456');
      assert.ok(requestedUrls.some((u) => u.includes('/git/trees/abc123def456?recursive=1')));

      // Manifests fetched BEFORE source files
      const firstSourceIdx = fetchOrder.indexOf('source');
      const lastManifestIdx = Math.max(
        fetchOrder.indexOf('manifest:package.json'),
        fetchOrder.indexOf('manifest:requirements.txt')
      );
      assert.ok(lastManifestIdx !== -1 && lastManifestIdx < firstSourceIdx);

      // Coverage stats & truncation notice are factual
      assert.equal(bundle.truncatedTree, true);
      assert.equal(bundle.coverage.manifestsDiscovered, 2);
      assert.equal(bundle.coverage.manifestsChecked, 2);
      assert.equal(bundle.coverage.manifestsFailed, 0);
      assert.equal(bundle.coverage.eligibleSourceCandidates, 65);
      assert.equal(bundle.coverage.selectedCandidates, 60);
      assert.equal(bundle.coverage.filesScanned, 60);
      assert.equal(bundle.coverage.unscannedDueToLimit, 5);
      assert.equal(bundle.coverage.skippedIrrelevantFiles, 2); // Logo.tsx + hero.png
      assert.equal(bundle.manifestMatches.length, 2);
      assert.ok(bundle.notices.some((n) => /truncated/i.test(n)));
      assert.ok(bundle.notices.some((n) => /60-file scan limit/i.test(n)));
      // Code Search fallback notice when unauthenticated
      assert.equal(bundle.coverage.codeSearchFallback, true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('reports rate limits honestly without counting failed fetches as scanned files', async () => {
    const originalFetch = globalThis.fetch;
    let sourceCalls = 0;

    globalThis.fetch = (async (input: URL | RequestInfo) => {
      const url = String(input);
      if (url.endsWith('/repos/acme/ratelimited')) {
        return jsonResponse({ full_name: 'acme/ratelimited', private: false, default_branch: 'main' });
      }
      if (url.includes('/commits/main')) {
        return jsonResponse({ sha: 'sha999', commit: { tree: { sha: 'tree999' } } });
      }
      if (url.includes('/git/trees/sha999?recursive=1')) {
        return jsonResponse({
          truncated: false,
          tree: [
            { path: 'server.ts', type: 'blob', size: 20 },
            { path: 'services/a.ts', type: 'blob', size: 20 },
          ],
        });
      }
      if (url.includes('/tarball/')) {
        return jsonResponse({ message: 'Not found' }, 404);
      }
      sourceCalls++;
      if (sourceCalls === 1) {
        return jsonResponse({ type: 'file', encoding: 'base64', size: 20, content: b64('export const a = 1;') });
      }
      return jsonResponse({ message: 'rate limit' }, 429, { 'x-ratelimit-remaining': '0' });
    }) as typeof fetch;

    try {
      const bundle = await fetchPublicRepositoryFiles(
        {
          owner: 'acme',
          repo: 'ratelimited',
          fullName: 'acme/ratelimited',
          canonicalUrl: 'https://github.com/acme/ratelimited',
        },
        'OpenAI'
      );
      assert.equal(bundle.coverage.filesScanned, 1);
      assert.equal(bundle.coverage.failedFetches, 1);
      assert.ok(bundle.notices.some((n) => /rate limit/i.test(n)));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('custom changelog manifest dependency classification', () => {
  it('classifies deprecated source packages as potential-issue and replacement targets as target-package-installed', () => {
    const manifest = parseManifestFile(
      'package.json',
      JSON.stringify({
        dependencies: {
          '@google/generative-ai': '^0.21.0',
          '@google/genai': '^1.0.0',
        },
      })
    );
    const changelog = '@google/generative-ai is deprecated in favor of @google/genai.';
    const rulePack = getRulePackForApi('Custom Changelog Text', changelog);
    const matches = evaluateManifestDependencies(manifest, 'Custom Changelog Text', rulePack, changelog);

    const byName = new Map(matches.map((m) => [m.name, m]));
    assert.equal(byName.get('@google/generative-ai')?.status, 'potential-issue');
    assert.equal(byName.get('@google/genai')?.status, 'target-package-installed');
    assert.deepEqual(byName.get('@google/genai')?.matchedRuleIds, []);
  });

  it('handles replaced by, migrate from, migrate to, and upgrade to phrases accurately', () => {
    const manifest = parseManifestFile(
      'package.json',
      JSON.stringify({
        dependencies: {
          'old-sdk': '^1.0.0',
          'new-sdk': '^2.0.0',
          'legacy-pkg': '^1.2.0',
          'modern-pkg': '^3.0.0',
          'target-only': '^4.0.0',
          'migrated-to': '^2.1.0',
        },
      })
    );
    const changelog = [
      '`old-sdk` has been replaced by `new-sdk`.',
      'Please migrate from legacy-pkg to modern-pkg.',
      'Migrate to migrated-to.',
      'Upgrade to target-only for v4 support.',
    ].join('\n');
    const rulePack = getRulePackForApi('Custom Changelog Text', changelog);
    const matches = evaluateManifestDependencies(manifest, 'Custom Changelog Text', rulePack, changelog);
    const byName = new Map(matches.map((m) => [m.name, m.status]));

    assert.equal(byName.get('old-sdk'), 'potential-issue');
    assert.equal(byName.get('new-sdk'), 'target-package-installed');
    assert.equal(byName.get('legacy-pkg'), 'potential-issue');
    assert.equal(byName.get('modern-pkg'), 'target-package-installed');
    assert.equal(byName.get('migrated-to'), 'target-package-installed');
    assert.equal(byName.get('target-only'), 'target-package-installed');
  });

  it('respects package-name boundaries, inverted clauses, and nested manifests', () => {
    const manifest = parseManifestFile(
      'apps/web/package.json',
      JSON.stringify({
        dependencies: {
          gen: '^1.0.0',
          'old-sdk-utils': '^1.0.0',
          openai: '^4.0.0',
          'preferred-pkg': '^2.0.0',
          'retired-pkg': '^1.0.0',
        },
      })
    );
    const changelog = [
      'The @google/genai SDK replaces old-sdk.',
      'In favor of preferred-pkg, retired-pkg is deprecated.',
      'See docs for preferred-pkg configuration.',
      'openai-legacy is deprecated.',
    ].join('\n');
    const rulePack = getRulePackForApi('Custom Changelog Text', changelog);
    const matches = evaluateManifestDependencies(manifest, 'Custom Changelog Text', rulePack, changelog);
    const byName = new Map(matches.map((m) => [m.name, m.status]));

    assert.equal(byName.has('gen'), false);
    assert.equal(byName.has('old-sdk-utils'), false);
    assert.equal(byName.has('openai'), false);
    assert.equal(byName.get('preferred-pkg'), 'target-package-installed');
    assert.equal(byName.get('retired-pkg'), 'potential-issue');
  });

  it('lets deprecated-source take precedence over replacement-target across sentences and preserves standalone citations', () => {
    const manifest = parseManifestFile(
      'package.json',
      JSON.stringify({
        dependencies: {
          'pkg-a': '^1.0.0',
          'pkg-b': '^2.0.0',
          'pkg-c': '^3.0.0',
          'acme-sdk': '^2.5.0',
        },
      })
    );
    const changelog = [
      'pkg-a is deprecated in favor of pkg-b. pkg-b is replaced by pkg-c.',
      'Breaking change in acme-sdk v3.0: removed acme.orders.listLegacy().',
    ].join('\n');
    const rulePack = getRulePackForApi('Custom Changelog Text', changelog);
    const matches = evaluateManifestDependencies(manifest, 'Custom Changelog Text', rulePack, changelog);
    const byName = new Map(matches.map((m) => [m.name, m.status]));

    assert.equal(byName.get('pkg-a'), 'potential-issue');
    assert.equal(byName.get('pkg-b'), 'potential-issue');
    assert.equal(byName.get('pkg-c'), 'target-package-installed');
    assert.equal(byName.get('acme-sdk'), 'potential-issue');
  });

  it('does not classify target package as potential-issue when only replacement target is installed', () => {
    const manifest = parseManifestFile(
      'requirements.txt',
      'google-genai==1.0.0\n'
    );
    const changelog = 'google-generativeai is deprecated; migrate to google-genai.';
    const rulePack = getRulePackForApi('Custom Changelog Text', changelog);
    const matches = evaluateManifestDependencies(manifest, 'Custom Changelog Text', rulePack, changelog);

    assert.equal(matches.length, 1);
    assert.equal(matches[0].name, 'google-genai');
    assert.equal(matches[0].status, 'target-package-installed');
  });

  it('is case-insensitive and handles leading package qualifiers after phrases', () => {
    const manifest = parseManifestFile(
      'package.json',
      JSON.stringify({
        dependencies: {
          '@Google/Generative-AI': '^0.21.0',
          '@google/genai': '^1.0.0',
        },
      })
    );
    const changelog = '@google/generative-ai is deprecated in favor of the new @google/genai SDK.';
    const rulePack = getRulePackForApi('Custom Changelog Text', changelog);
    const matches = evaluateManifestDependencies(manifest, 'Custom Changelog Text', rulePack, changelog);
    const byName = new Map(matches.map((m) => [m.name, m.status]));

    assert.equal(byName.get('@Google/Generative-AI'), 'potential-issue');
    assert.equal(byName.get('@google/genai'), 'target-package-installed');
  });
});

function createTarBuffer(entries: Array<{ name: string; content: string; typeflag?: string }>): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const contentBuf = Buffer.from(entry.content, 'utf8');
    const header = Buffer.alloc(512, 0);
    header.write(entry.name.slice(0, 100), 0, 'utf8');
    header.write('0000644\0', 100, 'ascii');
    header.write('0000000\0', 108, 'ascii');
    header.write('0000000\0', 116, 'ascii');
    header.write(`${contentBuf.length.toString(8).padStart(11, '0')}\0`, 124, 'ascii');
    header.write('00000000000\0', 136, 'ascii');
    header.fill(0x20, 148, 156);
    header.write(entry.typeflag ?? '0', 156, 'ascii');
    header.write('ustar\0', 257, 'ascii');
    header.write('00', 263, 'ascii');

    let checksum = 0;
    for (let i = 0; i < 512; i++) {
      checksum += header[i];
    }
    header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
    blocks.push(header);

    if (contentBuf.length > 0) {
      blocks.push(contentBuf);
      const remainder = contentBuf.length % 512;
      if (remainder !== 0) {
        blocks.push(Buffer.alloc(512 - remainder, 0));
      }
    }
  }
  blocks.push(Buffer.alloc(1024, 0));
  return Buffer.concat(blocks);
}

describe('secure tarball snapshot download and extraction', () => {
  it('allows only HTTPS codeload.github.com redirects and rejects unsafe destinations', () => {
    const base = 'https://api.github.com/repos/acme/demo/tarball/abc1234';
    const valid = validateTarballRedirectUrl(
      'https://codeload.github.com/acme/demo/legacy.tar.gz/abc1234',
      base
    );
    assert.equal(valid.hostname, 'codeload.github.com');

    for (const bad of [
      'http://codeload.github.com/acme/demo/legacy.tar.gz/abc1234',
      'https://codeload.github.com.evil.com/acme/demo.tar.gz',
      'https://api.github.com/repos/acme/demo/tarball/abc1234',
      'https://127.0.0.1/archive.tar.gz',
      'https://169.254.169.254/latest/meta-data',
      'https://user:pass@codeload.github.com/acme/demo/legacy.tar.gz/abc1234',
      'https://codeload.github.com:8443/acme/demo/legacy.tar.gz/abc1234',
      'file:///etc/passwd',
    ]) {
      assert.throws(() => validateTarballRedirectUrl(bad, base), `Should reject redirect: ${bad}`);
    }
  });

  it('rejects traversal, absolute paths, backslashes, drive letters, and null bytes in tar entries', () => {
    assert.equal(isSafeTarEntryPath('acme-demo-abc1234/src/index.ts'), true);
    for (const unsafe of [
      '../etc/passwd',
      'acme-demo-abc1234/../../etc/passwd',
      '/etc/passwd',
      'acme-demo-abc1234\\src\\index.ts',
      'C:/Windows/system32',
      'acme-demo-abc1234/src/foo\0.ts',
      '..',
      '.',
    ]) {
      assert.equal(isSafeTarEntryPath(unsafe), false, `Should reject path: ${unsafe}`);
    }

    const maliciousTar = createTarBuffer([
      { name: 'acme-demo-abc1234/../../evil.ts', content: 'export const x = 1;' },
    ]);
    assert.throws(() => parseTarArchiveSnapshot(maliciousTar, 'abc1234deadbeef'));
  });

  it('rejects commit SHA prefix mismatch in tarball root directory', () => {
    const tar = createTarBuffer([
      { name: 'acme-demo-deadbeef/src/index.ts', content: 'export const ok = true;' },
    ]);
    assert.throws(() => parseTarArchiveSnapshot(tar, 'abc1234567890'));
  });

  it('scans manifests and up to 60 source files directly from a redirected codeload tarball without calling /contents/', async () => {
    const originalFetch = globalThis.fetch;
    const requestedUrls: string[] = [];
    let codeloadHadAuth = false;

    const entries = [
      {
        name: 'acme-tar-abc1234/package.json',
        content: JSON.stringify({
          dependencies: {
            '@modelcontextprotocol/sdk': '1.x',
            '@modelcontextprotocol/server': '2.x',
          },
        }),
      },
      { name: 'acme-tar-abc1234/README.md', content: '# Demo\n' },
      ...Array.from({ length: 65 }, (_, i) => ({
        name: `acme-tar-abc1234/services/svc_${String(i).padStart(2, '0')}.ts`,
        content: `export const id = ${i};\n`,
      })),
    ];
    const tarGz = gzipSync(createTarBuffer(entries));

    globalThis.fetch = (async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.endsWith('/repos/acme/tar')) {
        return jsonResponse({ full_name: 'acme/tar', private: false, default_branch: 'main' });
      }
      if (url.includes('/commits/main')) {
        return jsonResponse({ sha: 'abc1234abcdef', commit: { tree: { sha: 'tree-1' } } });
      }
      if (url.includes('/tarball/abc1234abcdef')) {
        return new Response(null, {
          status: 302,
          headers: {
            location: 'https://codeload.github.com/acme/tar/legacy.tar.gz/abc1234abcdef',
          },
        });
      }
      if (url.startsWith('https://codeload.github.com/')) {
        const headers = init?.headers as Record<string, string> | undefined;
        codeloadHadAuth = Boolean(headers && ('Authorization' in headers || 'authorization' in headers));
        return new Response(tarGz, {
          status: 200,
          headers: { 'content-type': 'application/x-gzip' },
        });
      }
      return jsonResponse({ message: 'unexpected call' }, 500);
    }) as typeof fetch;

    const prevToken = process.env.GITHUB_TOKEN;
    process.env.GITHUB_TOKEN = 'test-token-not-real';
    try {
      const bundle = await fetchPublicRepositoryFiles(
        {
          owner: 'acme',
          repo: 'tar',
          fullName: 'acme/tar',
          canonicalUrl: 'https://github.com/acme/tar',
        },
        'MCP / Agent Tools'
      );

      assert.equal(codeloadHadAuth, false);
      assert.equal(requestedUrls.some((u) => u.includes('/contents/')), false);
      assert.equal(requestedUrls.some((u) => u.includes('/git/trees/')), false);
      assert.equal(bundle.coverage.manifestsChecked, 1);
      assert.equal(bundle.coverage.filesScanned, 60);
      assert.equal(bundle.coverage.unscannedDueToLimit, 5);
      assert.equal(bundle.coverage.truncatedTree, false);
      assert.ok(
        bundle.notices.includes(
          'VERSION SKEW: @modelcontextprotocol/sdk (1.x) and @modelcontextprotocol/server (2.x) declare different major versions in this manifest.'
        )
      );
      // Version skew must stay a factual note, NOT automatically promoted to potential-issue
      assert.equal(
        bundle.manifestMatches.some((m) => m.status === 'potential-issue'),
        false
      );
    } finally {
      globalThis.fetch = originalFetch;
      if (prevToken === undefined) {
        delete process.env.GITHUB_TOKEN;
      } else {
        process.env.GITHUB_TOKEN = prevToken;
      }
    }
  });

  it('falls back cleanly to REST fetcher when tarball redirects to an unapproved host', async () => {
    const originalFetch = globalThis.fetch;
    const requestedUrls: string[] = [];

    globalThis.fetch = (async (input: URL | RequestInfo) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.endsWith('/repos/acme/fallback')) {
        return jsonResponse({ full_name: 'acme/fallback', private: false, default_branch: 'main' });
      }
      if (url.includes('/commits/main')) {
        return jsonResponse({ sha: 'deadbeef1234', commit: { tree: { sha: 'tree-f' } } });
      }
      if (url.includes('/tarball/deadbeef1234')) {
        return new Response(null, {
          status: 302,
          headers: { location: 'https://evil.example/archive.tar.gz' },
        });
      }
      if (url.includes('/git/trees/deadbeef1234?recursive=1')) {
        return jsonResponse({
          truncated: false,
          tree: [{ path: 'src/index.ts', type: 'blob', size: 25 }],
        });
      }
      if (url.includes('/contents/src/index.ts?ref=deadbeef1234')) {
        return jsonResponse({
          type: 'file',
          encoding: 'base64',
          size: 25,
          content: b64('export const hello = 42;\n'),
        });
      }
      return jsonResponse({ message: 'Not found' }, 404);
    }) as typeof fetch;

    try {
      const bundle = await fetchPublicRepositoryFiles(
        {
          owner: 'acme',
          repo: 'fallback',
          fullName: 'acme/fallback',
          canonicalUrl: 'https://github.com/acme/fallback',
        },
        'OpenAI'
      );
      assert.equal(requestedUrls.some((u) => u.includes('evil.example')), false);
      assert.equal(requestedUrls.some((u) => u.includes('/git/trees/deadbeef1234')), true);
      assert.equal(bundle.files.length, 1);
      assert.equal(bundle.files[0].content, 'export const hello = 42;\n');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('same-manifest MCP major version skew check', () => {
  it('parses only reliable major versions and ignores ambiguous specs', () => {
    assert.equal(parseMcpMajorVersion('1.x'), 1);
    assert.equal(parseMcpMajorVersion('2.x'), 2);
    assert.equal(parseMcpMajorVersion('^1.4.0'), 1);
    assert.equal(parseMcpMajorVersion('~2.0.1'), 2);
    assert.equal(parseMcpMajorVersion('0.9.3'), 0);
    assert.equal(parseMcpMajorVersion('*'), null);
    assert.equal(parseMcpMajorVersion('latest'), null);
    assert.equal(parseMcpMajorVersion('workspace:*'), null);
    assert.equal(parseMcpMajorVersion('>=1.0.0'), null);
    assert.equal(parseMcpMajorVersion('^1.0.0 || ^2.0.0'), null);
  });

  it('produces exact VERSION SKEW note for same-manifest skew and ignores matching majors or separate manifests', () => {
    const skewed = parseManifestFile(
      'packages/mcp-server/package.json',
      JSON.stringify({
        dependencies: {
          '@modelcontextprotocol/sdk': '1.x',
          '@modelcontextprotocol/server': '2.x',
        },
      })
    );
    const result = checkManifestMcpVersionSkew(skewed);
    assert.ok(result);
    assert.equal(result.directory, 'packages/mcp-server');
    assert.equal(
      result.note,
      'VERSION SKEW: @modelcontextprotocol/sdk (1.x) and @modelcontextprotocol/server (2.x) declare different major versions in this manifest.'
    );

    const aligned = parseManifestFile(
      'packages/aligned/package.json',
      JSON.stringify({
        dependencies: {
          '@modelcontextprotocol/sdk': '^1.1.0',
          '@modelcontextprotocol/server': '~1.9.0',
        },
      })
    );
    assert.equal(checkManifestMcpVersionSkew(aligned), null);

    // Separate manifests must never be compared against each other
    const manifestA = parseManifestFile(
      'apps/a/package.json',
      JSON.stringify({ dependencies: { '@modelcontextprotocol/sdk': '1.x' } })
    );
    const manifestB = parseManifestFile(
      'apps/b/package.json',
      JSON.stringify({ dependencies: { '@modelcontextprotocol/server': '2.x' } })
    );
    assert.equal(detectMcpVersionSkewInManifest(manifestA.path, manifestA.dependencies), null);
    assert.equal(detectMcpVersionSkewInManifest(manifestB.path, manifestB.dependencies), null);
  });

  it('boosts ranking only for source files inside the skewed manifest directory', () => {
    const rankedWithoutBoost = prioritizeCandidatePaths(
      [
        'packages/alpha/src/index.ts',
        'packages/zeta-extra/src/index.ts',
        'packages/zeta/src/index.ts',
      ],
      'MCP / Agent Tools',
      10
    );
    assert.equal(rankedWithoutBoost[0], 'packages/zeta/src/index.ts');

    const rankedWithBoost = prioritizeCandidatePaths(
      [
        'packages/alpha/src/handler.ts',
        'packages/beta/src/handler.ts',
        'packages/beta-utils/src/handler.ts',
      ],
      'MCP / Agent Tools',
      10,
      undefined,
      ['packages/beta']
    );
    assert.equal(rankedWithBoost[0], 'packages/beta/src/handler.ts');
    assert.equal(rankedWithBoost[1], 'packages/alpha/src/handler.ts');
    assert.equal(rankedWithBoost[2], 'packages/beta-utils/src/handler.ts');
  });
});


