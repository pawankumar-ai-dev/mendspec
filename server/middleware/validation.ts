import type { NextFunction, Request, Response } from 'express';
import { isTargetApi, type TargetApi } from '../../engine/types.ts';

export interface ParsedGitHubRepo {
  owner: string;
  repo: string;
  fullName: string;
  canonicalUrl: string;
}

export interface ValidatedScanRequest {
  repoUrl: string;
  parsedRepo: ParsedGitHubRepo | null;
  targetApi: TargetApi;
  customChangelogText: string;
  sampleMode: boolean;
}

const GITHUB_OWNER_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/;
const GITHUB_REPO_RE = /^[a-zA-Z0-9._-]{1,100}$/;
const RESERVED_SLUGS = new Set(['settings', 'explore', 'marketplace', 'topics', 'trending', 'sponsors', 'pricing', 'features', 'about', 'login', 'join', 'new', 'orgs', 'notifications']);
const MAX_CHANGELOG_LENGTH = 16_000;

/**
 * Strictly validates a public GitHub repository URL and rejects non-GitHub
 * hosts, IP addresses, credentials, ports, query strings, or malformed slugs.
 */
export function parseGitHubRepoUrl(rawInput: string): ParsedGitHubRepo {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Please enter a public GitHub repository URL (for example, https://github.com/owner/repository).');
  }
  if (trimmed.length > 300) {
    throw new Error('Repository URL is too long.');
  }

  let candidate = trimmed;
  if (/^github\.com\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Invalid URL format. Use https://github.com/owner/repository.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTPS GitHub repository URLs are supported.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Repository URL must not include embedded credentials.');
  }

  if (parsed.port) {
    throw new Error('Custom ports are not allowed in GitHub repository URLs.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname !== 'github.com' && hostname !== 'www.github.com') {
    throw new Error('Only public repositories hosted on github.com are supported.');
  }

  const pathParts = parsed.pathname
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
    .split('/')
    .filter(Boolean);

  if (pathParts.length < 2) {
    throw new Error('GitHub URL must include both owner and repository name (https://github.com/owner/repository).');
  }

  const [owner, repo] = pathParts;
  if (RESERVED_SLUGS.has(owner.toLowerCase())) {
    throw new Error('That URL points to a GitHub page, not a repository.');
  }
  if (!GITHUB_OWNER_RE.test(owner)) {
    throw new Error('Invalid GitHub owner name.');
  }
  if (!GITHUB_REPO_RE.test(repo) || repo === '.' || repo === '..' || repo.includes('..')) {
    throw new Error('Invalid GitHub repository name.');
  }

  return {
    owner,
    repo,
    fullName: `${owner}/${repo}`,
    canonicalUrl: `https://github.com/${owner}/${repo}`,
  };
}

export function validateScanBody(req: Request, res: Response, next: NextFunction): void {
  const body = req.body as Record<string, unknown> | undefined;
  if (!body || typeof body !== 'object') {
    res.status(400).json({ error: 'Request body must be a JSON object.' });
    return;
  }

  const targetApiRaw = body.targetApi;
  if (!isTargetApi(targetApiRaw)) {
    res.status(400).json({
      error: 'Invalid targetApi. Choose one of: OpenAI, Stripe, Twilio, Custom Changelog Text, or MCP / Agent Tools.',
    });
    return;
  }

  const sampleMode = body.sampleMode === true;
  const repoUrl = typeof body.repoUrl === 'string' ? body.repoUrl.trim() : '';
  const customChangelogText =
    typeof body.customChangelogText === 'string' ? body.customChangelogText.trim() : '';

  if (customChangelogText.length > MAX_CHANGELOG_LENGTH) {
    res.status(400).json({
      error: `Custom changelog text exceeds the ${MAX_CHANGELOG_LENGTH.toLocaleString()} character limit.`,
    });
    return;
  }

  if (targetApiRaw === 'Custom Changelog Text' && customChangelogText.length < 10) {
    res.status(400).json({
      error: 'Paste at least 10 characters of API release notes, deprecations, or migration documentation.',
    });
    return;
  }

  let parsedRepo: ParsedGitHubRepo | null = null;
  if (!sampleMode) {
    try {
      parsedRepo = parseGitHubRepoUrl(repoUrl);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid GitHub repository URL.',
      });
      return;
    }
  }

  const validated: ValidatedScanRequest = {
    repoUrl,
    parsedRepo,
    targetApi: targetApiRaw,
    customChangelogText,
    sampleMode,
  };

  res.locals.scanRequest = validated;
  next();
}
