# Mendspec

**Catch breaking API drift and open clean Pull Requests automatically.**

Mendspec is an open-source developer platform and standalone TypeScript detection engine that monitors third-party API changes (`OpenAI`, `Stripe`, `Twilio`, or custom release notes), scans public GitHub repositories for outdated integrations, and uses Gemini strictly on the server to propose grounded code replacements, unit tests, and automated GitHub Actions Pull Request workflows.

## Architecture

- `src/` — Minimal monochrome React + Vite frontend (`Header`, `Hero`, `RepositoryInput`, `ApiSelector`, `ScanResults`, `FindingCard`, `CodeDiff`, `TestSnippet`, `GitHubActionModal`, `Footer`).
- `server/` — Express API server (`/api/scan`, `/api/health`) with SSRF-protected GitHub REST API client, changelog intelligence adapter, rate limiting, URL validation, and server-side Gemini integration.
- `engine/` — Standalone, zero-UI detection engine (`scanner.ts`, `fixer.ts`, `types.ts`, `cli.ts`, and versioned rules for `openai`, `stripe`, `twilio`, and `custom`). Directly executable inside GitHub Actions.
- `tests/` — Unit tests using Node.js built-in test runner (`npm test`).

## Quick Start

```bash
npm install
cp .env.example .env
# Set GEMINI_API_KEY in .env
npm run dev
```

Open `http://localhost:3000`.

## Standalone CLI (for GitHub Actions)

```bash
GEMINI_API_KEY=... npx tsx engine/cli.ts --api OpenAI --dir .
```

## Scripts

- `npm run dev` — Start Express + Vite dev server on port 3000
- `npm run build` — Build frontend and bundle server into `dist/server.js`
- `npm start` — Run production server bundle
- `npm run lint` — Run strict TypeScript type checking (`tsc --noEmit`)
- `npm test` — Execute unit tests under `tests/`

## License

MIT
