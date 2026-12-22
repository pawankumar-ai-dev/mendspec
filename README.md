# Mendspec


### API & MCP Version Drift Detection with Test-Gated PRs




Production integrations should not break silently when third-party APIs change.
Mendspec is an open-source developer platform and standalone TypeScript detection engine that monitors third-party API and MCP changes (OpenAI, Stripe, Twilio, MCP / Agent Tools, or custom changelog text), scans public GitHub repositories via single-request tarball retrieval with REST fallback, and uses Gemini strictly on the server to propose grounded code replacements, unit tests, and No PASS, No PR GitHub Actions workflows.

## Core Capabilities

• Single-Request Snapshot Scanning: Allowlisted GitHub archive retrieval (api.github.com to codeload.github.com) with per-file REST fallback when archive download is unavailable.
• Same-Manifest MCP Version Skew Detection: Flags @modelcontextprotocol/* packages declaring different major versions inside the same package.json.
• Honest Partial-Scan Reporting: Surfaces incomplete coverage explicitly instead of reporting a partial check as a clean repository scan.
• Test-Gated PR Workflows (No PASS, No PR): Proposes automated Pull Requests only when verification checks pass.

## Quick Start — Standalone CLI & Local Dev

Run the local web server and scanner API, or invoke the standalone CLI directly against a repository directory.
bash
npm install --legacy-peer-deps
cp .env.example .env
# Set GEMINI_API_KEY in .env (and optional GITHUB_TOKEN for higher REST fallback limits)
npm run dev

# Run standalone CLI scan
GEMINI_API_KEY=... npx tsx engine/cli.ts --api "OpenAI" --dir .
Verification note: Automated Pull Request creation is gated on passing checks (npm run lint, npm test, and npm run build). Actual scan coverage depends on repository size and GitHub access limits.

## Repository Structure
mendspec/
• src/ — Minimal monochrome React + Vite frontend
• server/ — Express API (/api/scan, /api/health) and GitHub snapshot client
• engine/ — Standalone CLI and rules (openai, stripe, twilio, mcp, custom)
• tests/ — Unit tests via Node.js built-in test runner
• .github/workflows/ — Continuous verification (ci.yml) 

## Development Direction

Mendspec is being developed around four core engineering priorities:
1. Snapshot-first scanning — read repository manifests and ranked source files from a single commit-pinned archive with safe REST fallback.
2. Factual drift detection — separate confirmed breaking API rules from factual manifest notes such as MCP major-version skew.
3. Transparent coverage reporting — distinguish complete scans from partial scans across every repository run.
4. Test-gated automation — require passing verification checks before opening automated Pull Requests.
· GitHub Repository
