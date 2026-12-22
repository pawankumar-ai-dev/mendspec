Mendspec

Catch API and MCP version drift before it breaks production, with test-gated PR workflows (MIT).
Mendspec is an open-source developer platform and standalone TypeScript detection engine that checks third-party API and MCP changes (OpenAI, Stripe, Twilio, MCP / Agent Tools, or custom changelog text), scans public GitHub repositories via snapshot tarball retrieval with REST fallback, and uses Gemini strictly on the server to propose grounded code replacements, unit tests, and No PASS, No PR GitHub Actions workflows.

Key Capabilities

• Single-request snapshot scanning with allowlisted GitHub archive retrieval (api.github.com -> codeload.github.com) and per-file REST fallback.
• Same-manifest MCP version skew detection flagging @modelcontextprotocol/* packages with mismatched major versions inside the same package.json.
• Honest partial-scan reporting so incomplete coverage is never presented as a clean repository scan.
• Test-gated PR workflows (No PASS, No PR) so automated fixes are only proposed as Pull Requests when checks pass.

Architecture

• src/ — Minimal monochrome React + Vite frontend (Header, Hero, RepositoryInput, ApiSelector, ScanResults, FindingCard, CodeDiff, TestSnippet, GitHubActionModal, Footer).
• server/ — Express API server (/api/scan, /api/health) with allowlisted GitHub snapshot/REST client, changelog adapter, rate limiting, URL validation, and server-side Gemini integration.
• engine/ — Standalone, zero-UI detection engine (scanner.ts, fixer.ts, types.ts, cli.ts, and rules for openai, stripe, twilio, mcp, and custom).
• tests/ — Unit tests using the Node.js built-in test runner (npm test).

Quick Start

bash
npm install --legacy-peer-deps
cp .env.example .env
# Set GEMINI_API_KEY in .env (and optional GITHUB_TOKEN for higher REST fallback limits)
npm run dev
Open http://localhost:3000.

Standalone CLI (for GitHub Actions)

bash
GEMINI_API_KEY=... npx tsx engine/cli.ts --api "OpenAI" --dir .

Scripts

• npm run dev — Start Express + Vite dev server on port 3000
• npm run build — Build frontend and bundle server into dist/server.js
• npm start — Run production server bundle
• npm run lint — Run strict TypeScript type checking (tsc --noEmit)
• npm test — Execute unit tests under tests/

License

MIT
