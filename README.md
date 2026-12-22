# Mendspec

### API & MCP Version Drift Detection with Test-Gated PR Workflows

![Language](https://img.shields.io/badge/Language-TypeScript-000000?style=flat-square)
![Focus](https://img.shields.io/badge/Focus-API_%26_MCP_Drift-000000?style=flat-square)
![Gate](https://img.shields.io/badge/Gate-No_PASS%2C_No_PR-000000?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-000000?style=flat-square)

**Third-party APIs change silently. Your repository should not break with them.**

Mendspec inspects dependency manifests across ecosystems (`package.json`, `requirements.txt`, `pyproject.toml`, `Pipfile`, `go.mod`, `Cargo.toml`, `pom.xml`, `build.gradle`, `composer.json`), detects same-manifest `@modelcontextprotocol/*` major version skew, and scans `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.py`, `.go`, `.rs`, `.java`, `.kt`, `.php`, and `.rb` files against changing API rules (`OpenAI`, `Stripe`, `Twilio`, `MCP / Agent Tools`, or pasted changelog text).

## Core Capabilities

- **Full-tree discovery & manifest inspection:** Resolves the repository's actual `default_branch` commit SHA, downloads a single snapshot archive (with automatic REST fallback), and inspects root and nested manifests before scanning up to 60 ranked source files per run.
- **AST-aware comment filtering:** Uses the TypeScript compiler API on `.ts` and `.js` files so matches inside single-line or block comments are ignored while real code expressions retain exact line numbers.
- **Same-manifest MCP version skew detection:** Flags manifests where two or more `@modelcontextprotocol/*` packages declare different major versions (for example `1.x` alongside `2.x`) and prioritizes source files inside that manifest's directory.
- **Honest scan reporting:** Separates `SAMPLE MODE` and `Partial Scan` results from complete scans, distinguishes installed replacement packages (`TARGET PACKAGE INSTALLED`) from deprecated source packages, and never claims a Pull Request was created unless a write step succeeded.

## No PASS, No PR

Generated GitHub Actions workflows (`.github/workflows/mendspec.yml`) apply only validated fixes, skip edits when zero verified fixes exist, run your repository test check (`npm test --if-present`), and gate `peter-evans/create-pull-request` strictly on:

```yaml
if: steps.verify_tests.outcome == 'success' && steps.drift_check.outputs.has_fixes == 'true'
```

## Run Locally (BYOK)

Set your own Gemini API key in your shell (and optionally a read-only `GITHUB_TOKEN` for higher GitHub API limits), then run the standalone engine directly:

```bash
export GEMINI_API_KEY="your-gemini-api-key"
npx tsx engine/cli.ts --api "OpenAI" --dir .
```

## Automate with GitHub Actions

1. Add `GEMINI_API_KEY` under **Settings → Secrets and variables → Actions**.
2. Copy the workflow from the **Copy GitHub Action YAML** modal in Mendspec into `.github/workflows/mendspec.yml`.
3. Keep `permissions: contents: write` and `pull-requests: write` enabled so verified fixes open a Pull Request on a separate branch only after tests succeed.

## Repository Structure

```text
mendspec/
├── .github/workflows/   # CI and test-gated PR workflow definitions
├── engine/              # Standalone CLI, AST-aware scanner, rules, and fixer
├── server/              # Express server, GitHub tarball/REST fetcher, Gemini integration
├── src/                 # Monochrome web scanner interface and modals
└── tests/               # Automated verification suite
```

## Self-Hosting & Environment Variables

See `.env.example` for server configuration:

- `PORT` (default `8080`, binds to `0.0.0.0`)
- `GEMINI_API_KEY` (required on the server for analysis; never exposed to the browser)
- `GITHUB_TOKEN` (optional read-only token for higher public GitHub API rate limits)

---

<p align="center">
  <strong>Mendspec</strong> · <a href="https://github.com/pawankumar-ai-dev/mendspec">GitHub Repository</a> · <a href="./LICENSE">MIT License</a>
</p>
<p align="center">
  <em>Catch breaking API drift before production does.</em>
</p>
