import { posix as pathPosix } from 'node:path';
import { createGunzip } from 'node:zlib';
import { extractCustomTokens } from '../../engine/rules/custom.ts';
import {
  getRulePackForApi,
  isSupportedSourceFile,
  MAX_FILE_BYTES,
  MAX_SELECTED_FILES,
  shouldIgnorePath,
} from '../../engine/scanner.ts';
import type {
  ManifestDependencyMatch,
  RulePack,
  ScanCoverage,
  SourceFile,
  TargetApi,
} from '../../engine/types.ts';
import type { ParsedGitHubRepo } from '../middleware/validation.ts';
import {
  checkManifestMcpVersionSkew,
  evaluateManifestDependencies,
  isManifestFile,
  parseManifestFile,
} from './manifests.ts';

const APPROVED_GITHUB_API_HOST = 'api.github.com';
const APPROVED_TARBALL_REDIRECT_HOST = 'codeload.github.com';
const REQUEST_TIMEOUT_MS = 10_000;
const TARBALL_TIMEOUT_MS = 15_000;
const MAX_TARBALL_REDIRECTS = 3;
export const MAX_TARBALL_BYTES = 25 * 1024 * 1024;
export const MAX_TARBALL_UNCOMPRESSED_BYTES = 80 * 1024 * 1024;
const MAX_SNAPSHOT_TEXT_BYTES = 40 * 1024 * 1024;
const FETCH_CONCURRENCY = 6;
const MAX_MANIFEST_FILES = 25;
const MAX_SUBTREE_FETCHES = 40;

export class GitHubScanError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode: number = 502) {
    super(message);
    this.name = 'GitHubScanError';
    this.statusCode = statusCode;
  }
}

interface GitHubRepoMetadata {
  full_name?: string;
  private?: boolean;
  default_branch?: string;
  size?: number;
  visibility?: string;
}

interface GitHubCommitResponse {
  sha?: string;
  commit?: {
    tree?: {
      sha?: string;
    };
  };
}

interface GitHubTreeEntry {
  path?: string;
  type?: string;
  sha?: string;
  size?: number;
}

interface GitHubTreeResponse {
  sha?: string;
  truncated?: boolean;
  tree?: GitHubTreeEntry[];
}

interface GitHubContentResponse {
  type?: string;
  encoding?: string;
  content?: string;
  size?: number;
}

interface GitHubCodeSearchResponse {
  items?: Array<{
    path?: string;
  }>;
}

export interface RepositoryScanBundle {
  fullName: string;
  defaultBranch: string;
  defaultBranchSha: string;
  files: SourceFile[];
  totalTreeFiles: number;
  truncatedTree: boolean;
  coverage: ScanCoverage;
  notices: string[];
  manifestMatches: ManifestDependencyMatch[];
}

function assertApprovedGitHubUrl(urlString: string): URL {
  const url = new URL(urlString);
  if (
    url.protocol !== 'https:' ||
    url.hostname !== APPROVED_GITHUB_API_HOST ||
    url.username !== '' ||
    url.password !== '' ||
    (url.port !== '' && url.port !== '443')
  ) {
    throw new GitHubScanError('Blocked outbound request to an unapproved hostname.', 400);
  }
  return url;
}

/**
 * Validates archive redirect targets, permitting only HTTPS requests to
 * codeload.github.com on the default port with no embedded credentials.
 */
export function validateTarballRedirectUrl(locationHeader: string, baseUrl: string): URL {
  const target = new URL(locationHeader, baseUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname !== APPROVED_TARBALL_REDIRECT_HOST ||
    target.username !== '' ||
    target.password !== '' ||
    (target.port !== '' && target.port !== '443')
  ) {
    throw new GitHubScanError(
      'Blocked tarball redirect to an unapproved destination host or protocol.',
      400
    );
  }
  return target;
}

/**
 * Rejects tar entry paths containing null bytes, backslashes, drive letters,
 * absolute prefixes, parent directory traversal segments, or unsafe normalized paths.
 */
export function isSafeTarEntryPath(rawPath: string): boolean {
  if (!rawPath || rawPath.includes('\0') || rawPath.includes('\\')) {
    return false;
  }
  if (rawPath.startsWith('/') || /^[A-Za-z]:/.test(rawPath)) {
    return false;
  }
  const segments = rawPath.split('/');
  if (segments.some((seg) => seg === '..')) {
    return false;
  }
  const normalized = pathPosix.normalize(rawPath);
  if (
    !normalized ||
    normalized === '.' ||
    normalized === '..' ||
    normalized.startsWith('/') ||
    normalized.startsWith('../') ||
    normalized.includes('/../')
  ) {
    return false;
  }
  return true;
}

function parseTarOctalOrBase256(field: Buffer): number {
  if (field.length === 0) return -1;
  // GNU base-256 positive integer encoding
  if ((field[0] & 0x80) !== 0) {
    if ((field[0] & 0x40) !== 0) return -1; // reject negative sizes
    let value = 0;
    for (let i = 0; i < field.length; i++) {
      const byte = i === 0 ? field[i] & 0x7f : field[i];
      value = value * 256 + byte;
      if (!Number.isSafeInteger(value)) return -1;
    }
    return value;
  }

  const text = field.toString('ascii').replace(/\0.*$/, '').trim();
  if (!text) return 0;
  if (!/^[0-7]+$/.test(text)) return -1;
  const parsed = Number.parseInt(text, 8);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : -1;
}

function verifyTarHeaderChecksum(header: Buffer): boolean {
  const storedRaw = header.subarray(148, 156).toString('ascii').replace(/\0.*$/, '').trim();
  if (!/^[0-7]+$/.test(storedRaw)) return false;
  const stored = Number.parseInt(storedRaw, 8);

  let unsignedSum = 0;
  let signedSum = 0;
  for (let i = 0; i < 512; i++) {
    const byte = i >= 148 && i < 156 ? 0x20 : header[i];
    unsignedSum += byte;
    signedSum += byte > 127 ? byte - 256 : byte;
  }
  return stored === unsignedSum || stored === signedSum;
}

function readNullTerminatedUtf8(buf: Buffer): string {
  const nulIdx = buf.indexOf(0);
  return buf.subarray(0, nulIdx === -1 ? buf.length : nulIdx).toString('utf8');
}

function parsePaxExtendedHeader(data: Buffer): { path?: string; size?: number } {
  const result: { path?: string; size?: number } = {};
  const text = data.toString('utf8');
  let pos = 0;
  while (pos < text.length) {
    const spaceIdx = text.indexOf(' ', pos);
    if (spaceIdx === -1) break;
    const lenStr = text.slice(pos, spaceIdx);
    if (!/^\d+$/.test(lenStr)) break;
    const recordLen = Number.parseInt(lenStr, 10);
    if (recordLen <= spaceIdx - pos + 1 || pos + recordLen > text.length) break;
    const record = text.slice(spaceIdx + 1, pos + recordLen).replace(/\n$/, '');
    const eqIdx = record.indexOf('=');
    if (eqIdx !== -1) {
      const key = record.slice(0, eqIdx);
      const val = record.slice(eqIdx + 1);
      if (key === 'path') {
        result.path = val;
      } else if (key === 'size' && /^\d+$/.test(val)) {
        const parsedSize = Number.parseInt(val, 10);
        if (Number.isSafeInteger(parsedSize) && parsedSize >= 0) {
          result.size = parsedSize;
        }
      }
    }
    pos += recordLen;
  }
  return result;
}

export interface RepoTarballSnapshot {
  blobSizes: Map<string, number>;
  textFiles: Map<string, string>;
}

/**
 * Parses an uncompressed POSIX USTAR/PAX tar buffer strictly in memory.
 * Rejects path traversal, invalid checksums, truncated entries, and SHA mismatches.
 */
export function parseTarArchiveSnapshot(
  tarBuffer: Buffer,
  expectedCommitSha?: string
): RepoTarballSnapshot {
  const blobSizes = new Map<string, number>();
  const textFiles = new Map<string, string>();
  let totalTextBytes = 0;
  let offset = 0;
  let paxPath: string | undefined;
  let paxSize: number | undefined;
  let gnuLongName: string | undefined;
  let expectedRootDir: string | undefined;

  while (offset + 512 <= tarBuffer.length) {
    const header = tarBuffer.subarray(offset, offset + 512);
    offset += 512;

    // Two all-zero blocks mark end of archive
    let allZero = true;
    for (let i = 0; i < 512; i++) {
      if (header[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    if (!verifyTarHeaderChecksum(header)) {
      throw new Error('Invalid tar header checksum.');
    }

    const headerSize = parseTarOctalOrBase256(header.subarray(124, 136));
    if (headerSize < 0) {
      throw new Error('Invalid tar entry size.');
    }
    const size = paxSize !== undefined ? paxSize : headerSize;
    if (offset + size > tarBuffer.length) {
      throw new Error('Truncated tar entry payload.');
    }

    const typeflag = String.fromCharCode(header[156]);
    const data = tarBuffer.subarray(offset, offset + size);
    const paddedSize = Math.ceil(size / 512) * 512;
    offset += paddedSize;

    // Handle PAX extended header for the next entry
    if (typeflag === 'x') {
      const pax = parsePaxExtendedHeader(data);
      paxPath = pax.path;
      paxSize = pax.size;
      continue;
    }

    // Handle GNU long filename entry for the next entry
    if (typeflag === 'L') {
      gnuLongName = readNullTerminatedUtf8(data);
      continue;
    }

    // Skip global PAX headers and non-regular entries (dirs, symlinks, hardlinks, devices)
    if (typeflag === 'g' || (typeflag !== '0' && typeflag !== '\0')) {
      paxPath = undefined;
      paxSize = undefined;
      gnuLongName = undefined;
      continue;
    }

    const nameField = readNullTerminatedUtf8(header.subarray(0, 100));
    const prefixField = readNullTerminatedUtf8(header.subarray(345, 500));
    const rawCombined =
      paxPath ?? gnuLongName ?? (prefixField ? `${prefixField}/${nameField}` : nameField);

    paxPath = undefined;
    paxSize = undefined;
    gnuLongName = undefined;

    if (!isSafeTarEntryPath(rawCombined)) {
      throw new Error(`Unsafe tar entry path rejected: ${rawCombined}`);
    }

    const cleanedRaw = rawCombined.replace(/^(\.\/)+/, '');
    const slashIdx = cleanedRaw.indexOf('/');
    if (slashIdx <= 0 || slashIdx === cleanedRaw.length - 1) {
      throw new Error(`Tar entry missing expected top-level repository directory: ${rawCombined}`);
    }

    const rootDir = cleanedRaw.slice(0, slashIdx);
    const relPath = cleanedRaw.slice(slashIdx + 1);

    if (expectedRootDir === undefined) {
      if (expectedCommitSha) {
        const lastHyphen = rootDir.lastIndexOf('-');
        const maybeSha = lastHyphen !== -1 ? rootDir.slice(lastHyphen + 1) : '';
        if (/^[0-9a-f]{7,40}$/i.test(maybeSha)) {
          if (!expectedCommitSha.toLowerCase().startsWith(maybeSha.toLowerCase())) {
            throw new Error('Tarball top-level commit prefix does not match resolved commit SHA.');
          }
        }
      }
      expectedRootDir = rootDir;
    } else if (rootDir !== expectedRootDir) {
      throw new Error('Tarball contains entries under multiple top-level directories.');
    }

    if (!isSafeTarEntryPath(relPath)) {
      throw new Error(`Unsafe normalized repository path rejected: ${relPath}`);
    }

    const normalizedPath = pathPosix.normalize(relPath);
    if (!blobSizes.has(normalizedPath)) {
      blobSizes.set(normalizedPath, size);
    }

    if (
      !shouldIgnorePath(normalizedPath) &&
      size <= MAX_FILE_BYTES &&
      (isManifestFile(normalizedPath) || isSupportedSourceFile(normalizedPath))
    ) {
      if (totalTextBytes + size > MAX_SNAPSHOT_TEXT_BYTES) {
        throw new Error('Extracted snapshot text exceeds safe in-memory size limit.');
      }
      if (!textFiles.has(normalizedPath)) {
        const decoded = data.toString('utf8');
        textFiles.set(normalizedPath, decoded);
        totalTextBytes += size;
      }
    }
  }

  return { blobSizes, textFiles };
}

function gunzipWithLimit(compressed: Buffer, maxUncompressedBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const gunzip = createGunzip();
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      gunzip.destroy();
      reject(err);
    };

    gunzip.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > maxUncompressedBytes) {
        fail(new Error('Decompressed repository tarball exceeds safe size limit.'));
        return;
      }
      chunks.push(chunk);
    });

    gunzip.on('error', (err) => fail(err));
    gunzip.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, totalBytes));
    });

    gunzip.end(compressed);
  });
}

async function readResponseBytesWithLimit(response: Response, maxBytes: number): Promise<Buffer> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new Error('Repository tarball exceeds maximum allowed download size.');
    }
  }

  if (!response.body) {
    const arr = await response.arrayBuffer();
    if (arr.byteLength > maxBytes) {
      throw new Error('Repository tarball exceeds maximum allowed download size.');
    }
    return Buffer.from(arr);
  }

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new Error('Repository tarball exceeded maximum allowed download size during stream.');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes);
}

/**
 * Downloads a commit-pinned repository tarball via a single api.github.com request,
 * validating redirect destinations strictly against codeload.github.com and
 * extracting safely in memory. Throws on any error or security violation so callers
 * can fall back cleanly to REST fetching.
 */
export async function downloadAndExtractRepoTarball(
  ownerEnc: string,
  repoEnc: string,
  commitSha: string
): Promise<RepoTarballSnapshot> {
  const initialUrl = assertApprovedGitHubUrl(
    `https://${APPROVED_GITHUB_API_HOST}/repos/${ownerEnc}/${repoEnc}/tarball/${encodeURIComponent(commitSha)}`
  );

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TARBALL_TIMEOUT_MS);

  try {
    let currentUrl = initialUrl;
    let isRedirected = false;
    let response: Response | null = null;

    for (let hop = 0; hop <= MAX_TARBALL_REDIRECTS; hop++) {
      const headers = isRedirected
        ? {
            Accept: 'application/gzip, application/octet-stream, */*',
            'User-Agent': 'Mendspec-Scanner/1.0',
          }
        : buildHeaders();

      response = await fetch(currentUrl.toString(), {
        method: 'GET',
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (
        response.status === 301 ||
        response.status === 302 ||
        response.status === 303 ||
        response.status === 307 ||
        response.status === 308
      ) {
        if (hop === MAX_TARBALL_REDIRECTS) {
          throw new Error('Too many redirects while downloading repository tarball.');
        }
        const location = response.headers.get('location');
        if (!location) {
          throw new Error('Tarball redirect response missing Location header.');
        }
        currentUrl = validateTarballRedirectUrl(location, currentUrl.toString());
        isRedirected = true;
        continue;
      }

      break;
    }

    if (!response || !response.ok) {
      throw new Error(`Tarball download failed with status ${response?.status ?? 'unknown'}.`);
    }

    const compressed = await readResponseBytesWithLimit(response, MAX_TARBALL_BYTES);
    const tarBuffer = await gunzipWithLimit(compressed, MAX_TARBALL_UNCOMPRESSED_BYTES);
    return parseTarArchiveSnapshot(tarBuffer, commitSha);
  } finally {
    clearTimeout(timer);
  }
}

function buildHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Mendspec-Scanner/1.0',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const token = process.env.GITHUB_TOKEN?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function githubFetchJson<T>(urlString: string): Promise<T> {
  const url = assertApprovedGitHubUrl(urlString);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(url.toString(), {
      method: 'GET',
      headers: buildHeaders(),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new GitHubScanError(
        'GitHub took too long to respond. Please try again in a moment.',
        504
      );
    }
    throw new GitHubScanError(
      'Unable to reach GitHub right now. Check network connectivity and try again.',
      502
    );
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 404) {
    throw new GitHubScanError(
      'Repository not found or is private. Mendspec only scans accessible public GitHub repositories.',
      404
    );
  }

  if (response.status === 403 || response.status === 429) {
    const remaining = response.headers.get('x-ratelimit-remaining');
    if (remaining === '0' || response.status === 429) {
      throw new GitHubScanError(
        'GitHub API rate limit reached for unauthenticated requests. Wait a bit or configure GITHUB_TOKEN on the server.',
        429
      );
    }
    throw new GitHubScanError(
      'Access to this repository was denied by GitHub. Ensure the repository is public.',
      403
    );
  }

  if (response.status === 409) {
    throw new GitHubScanError(
      'This repository is empty and has no commits or source files to scan.',
      422
    );
  }

  if (!response.ok) {
    throw new GitHubScanError(
      `GitHub returned an unexpected status (${response.status}). Please verify the repository URL and try again.`,
      502
    );
  }

  return (await response.json()) as T;
}

function encodeGitPath(filePath: string): string {
  return filePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function normalizeCandidatePath(filePath: string): string {
  return filePath
    .replace(/\\/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/^\/+/, '');
}

const ROOT_ENTRY_FILES = new Set([
  'server.ts',
  'server.js',
  'index.ts',
  'index.js',
  'app.ts',
  'main.py',
  'app.py',
]);

// Tier 1 high-priority integration directories & path patterns (language-agnostic)
const TIER_1_DIR_SEGMENTS = new Set([
  'server',
  'api',
  'routes',
  'services',
  'clients',
  'lib',
  'sdk',
  'agents',
  'mcp',
  'tools',
  'scripts',
]);

const TIER_1_TOP_LEVEL_BASENAME_RE = /^(server|app)\.[a-z0-9]+$/i;
const TIER_1_PATTERN_RE = /(^|\/)(packages\/[^/]+\/src|src\/engine)\//i;
const SECONDARY_DIR_SEGMENTS = new Set(['src', 'integrations', 'app']);

const TEST_DIR_SEGMENTS = new Set([
  'test',
  'tests',
  '__tests__',
  'spec',
  'example',
  'examples',
  'fixture',
  'fixtures',
  'mock',
  'mocks',
  'stories',
]);

const LOW_PRIORITY_SUBSTRINGS = [
  'translation',
  'localization',
  'locale',
  'i18n',
  'mock',
  'fixture',
  'constants',
];

const LOW_PRIORITY_FILENAMES = new Set(['types.ts', 'data.ts']);

// Stop words and generic structural/SDK terms filtered out so they do not overpower API-specific matches
const GENERIC_RANKING_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'has', 'are', 'was',
  'will', 'been', 'into', 'your', 'about', 'after', 'before', 'when', 'where', 'what',
  'which', 'while', 'should', 'must', 'could', 'would', 'please', 'note', 'notes',
  'update', 'updated', 'change', 'changed', 'changes', 'breaking', 'deprecated',
  'deprecation', 'deprecations', 'removed', 'remove', 'legacy', 'replaced', 'replace',
  'instead', 'favor', 'modern', 'support', 'supports', 'supported', 'outdated',
  'retired', 'shut', 'down', 'end', 'life', 'eol', 'api', 'sdk', 'version', 'versions',
  'release', 'migration', 'guide', 'guides', 'endpoint', 'endpoints', 'method',
  'methods', 'parameter', 'parameters', 'param', 'params', 'response', 'responses',
  'request', 'requests', 'client', 'clients', 'error', 'errors', 'new', 'old', 'use',
  'using', 'used', 'all', 'not', 'now', 'our', 'more', 'see', 'docs', 'doc', 'http',
  'https', 'com', 'org', 'json', 'xml', 'true', 'false', 'null', 'none', 'void',
  'string', 'number', 'boolean', 'object', 'array', 'call', 'calls', 'calling',
  'create', 'created', 'creating', 'read', 'write', 'send', 'list', 'fetch', 'get',
  'post', 'put', 'delete', 'patch', 'default', 'value', 'values', 'field', 'fields',
  'header', 'headers', 'inline', 'direct', 'directly', 'constructor', 'class',
  'classes', 'module', 'level', 'instance', 'factory', 'pattern', 'patterns',
  'usage', 'reference', 'references', 'server', 'side', 'services', 'service',
  'routes', 'route', 'lib', 'src', 'app', 'index', 'main', 'node', 'python',
  'typescript', 'javascript', 'rest', 'text', 'type', 'types', 'data', 'config',
  'util', 'utils', 'helper', 'helpers', 'file', 'files', 'code', 'import', 'export',
  'exports', 'single', 'pinned', 'older', 'newer', 'current', 'latest', 'beta',
  'check', 'checks', 'handler', 'plain', 'keep', 'keeps', 'switch', 'wrap',
  'raw', 'name', 'names', 'namespaced', 'namespace', 'nested', 'unified', 'resource',
  'model', 'models', 'id', 'ids', 'key', 'keys', 'url', 'urls', 'pass', 'passed',
  'handle', 'enable', 'enabled', 'enablement', 'verification', 'format',
  'style', 'common', 'base', 'core', 'shared', 'custom', 'changelog', 'heuristic',
  'compatibility', 'risk', 'manual', 'review', 'confirmed', 'potential',
]);

interface WeightedKeyword {
  term: string;
  weight: number;
}

function splitIdentifierParts(raw: string): string[] {
  const expanded = raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[./\\:_-]+/g, ' ')
    .toLowerCase();
  return expanded
    .split(/[^a-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);
}

function addWeightedKeyword(
  map: Map<string, number>,
  rawTerm: string,
  weight: number,
  allowShort: boolean = false
): void {
  const term = rawTerm.toLowerCase().trim();
  if (!term) return;
  if (!allowShort && term.length < 3) return;
  if (/^\d+$/.test(term)) return;
  if (GENERIC_RANKING_STOP_WORDS.has(term)) return;
  if (/^v\d+$/.test(term)) return;

  const prev = map.get(term) ?? 0;
  if (weight > prev) {
    map.set(term, weight);
  }
}

export function extractApiRankingKeywords(
  targetApi: TargetApi,
  customChangelogText?: string
): WeightedKeyword[] {
  const weights = new Map<string, number>();

  if (targetApi === 'Custom Changelog Text') {
    const trimmed = (customChangelogText ?? '').trim();
    if (!trimmed) {
      return [];
    }

    const technicalTokens = extractCustomTokens(trimmed);
    for (const token of technicalTokens) {
      const normalizedFull = token.toLowerCase().replace(/^\//, '').trim();
      if (normalizedFull.length >= 3 && !GENERIC_RANKING_STOP_WORDS.has(normalizedFull)) {
        for (const part of splitIdentifierParts(normalizedFull)) {
          addWeightedKeyword(weights, part, 22);
        }
        if (/^[a-z0-9_-]{4,40}$/.test(normalizedFull)) {
          addWeightedKeyword(weights, normalizedFull, 26);
        }
      }
    }

    const fallbackWords = trimmed
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4);
    for (const word of fallbackWords) {
      addWeightedKeyword(weights, word, 14);
    }

    return Array.from(weights.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 24)
      .map(([term, weight]) => ({ term, weight }));
  }

  const apiToken = targetApi.toLowerCase().replace(/[^a-z0-9]/g, '');
  addWeightedKeyword(weights, apiToken, 26);

  const rulePack = getRulePackForApi(targetApi);
  for (const rule of rulePack.rules) {
    for (const part of splitIdentifierParts(rule.id)) {
      addWeightedKeyword(weights, part, 18);
    }
    for (const part of splitIdentifierParts(rule.title)) {
      addWeightedKeyword(weights, part, 16);
    }
    const descCodeTokens = extractCustomTokens(rule.description);
    for (const token of descCodeTokens) {
      for (const part of splitIdentifierParts(token)) {
        addWeightedKeyword(weights, part, 14);
      }
    }
  }

  if (weights.has('messages')) addWeightedKeyword(weights, 'messaging', 16);
  if (weights.has('charges') || weights.has('payments') || weights.has('invoices')) {
    addWeightedKeyword(weights, 'billing', 16);
  }
  if (weights.has('completion') || weights.has('completions')) {
    addWeightedKeyword(weights, 'llm', 14);
    addWeightedKeyword(weights, 'prompt', 14);
    addWeightedKeyword(weights, 'ai', 12, true);
  }
  if (weights.has('sms') || weights.has('twiml')) {
    addWeightedKeyword(weights, 'sms', 18, true);
    addWeightedKeyword(weights, 'voice', 16);
  }
  if (targetApi === 'MCP / Agent Tools') {
    addWeightedKeyword(weights, 'mcp', 26);
    addWeightedKeyword(weights, 'tool', 18);
    addWeightedKeyword(weights, 'tools', 18);
    addWeightedKeyword(weights, 'agent', 16);
    addWeightedKeyword(weights, 'agents', 16);
  }

  return Array.from(weights.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 32)
    .map(([term, weight]) => ({ term, weight }));
}

function tokenizePathSegments(filePath: string): string[] {
  const tokens = new Set<string>();
  for (const segment of filePath.split('/')) {
    const withoutExt = segment.replace(/\.[^.]+$/, '');
    if (withoutExt) {
      tokens.add(withoutExt.toLowerCase());
    }
    for (const part of splitIdentifierParts(withoutExt)) {
      tokens.add(part);
    }
  }
  return Array.from(tokens);
}

function isLowPriorityPath(lowerPath: string): boolean {
  const segments = lowerPath.split('/');
  const filename = segments[segments.length - 1] ?? '';

  if (LOW_PRIORITY_FILENAMES.has(filename)) {
    return true;
  }
  if (filename.endsWith('.types.ts') || filename.endsWith('.data.ts')) {
    return true;
  }
  return LOW_PRIORITY_SUBSTRINGS.some((term) => lowerPath.includes(term));
}

function scorePathWithKeywords(
  normalizedPath: string,
  keywords: WeightedKeyword[],
  boostedDirs?: string[]
): number {
  const lower = normalizedPath.toLowerCase();
  const segments = lower.split('/');
  const dirSegments = segments.slice(0, -1);
  const filename = segments[segments.length - 1] ?? '';
  const pathTokens = tokenizePathSegments(normalizedPath);
  const pathTokenSet = new Set(pathTokens);
  let score = 0;

  // Prefer core source extensions slightly while supporting all eligible languages
  if (
    lower.endsWith('.ts') ||
    lower.endsWith('.js') ||
    lower.endsWith('.py') ||
    lower.endsWith('.go') ||
    lower.endsWith('.rs') ||
    lower.endsWith('.java') ||
    lower.endsWith('.kt') ||
    lower.endsWith('.php') ||
    lower.endsWith('.rb')
  ) {
    score += 5;
  }

  // Strongly boost root entry files regardless of repository layout
  if (ROOT_ENTRY_FILES.has(lower)) {
    score += 25;
  } else if (segments.length === 1 && TIER_1_TOP_LEVEL_BASENAME_RE.test(filename)) {
    score += 22;
  }

  // Tier 1 high-priority integration directories and patterns
  if (
    dirSegments.some((seg) => TIER_1_DIR_SEGMENTS.has(seg)) ||
    TIER_1_PATTERN_RE.test(lower)
  ) {
    score += 15;
  } else if (dirSegments.some((seg) => SECONDARY_DIR_SEGMENTS.has(seg))) {
    score += 6;
  }

  // Tier 2 dynamic API / rule / changelog keyword relevance (case-insensitive)
  let keywordScore = 0;
  for (const { term, weight } of keywords) {
    if (term.length <= 2) {
      if (pathTokenSet.has(term)) {
        keywordScore += weight;
      }
    } else if (pathTokenSet.has(term)) {
      keywordScore += weight;
    } else if (
      term.length >= 4 &&
      pathTokens.some((tok) => tok.includes(term) && tok !== `${term}s` && tok !== `${term}es`)
    ) {
      keywordScore += Math.round(weight * 0.75);
    }
  }
  score += Math.min(keywordScore, 60);

  // Penalize low-priority boilerplate / localization / mock / fixture / type / data files (NOT excluded)
  if (isLowPriorityPath(lower)) {
    score -= 45;
  }

  // Mildly deprioritize tests, examples, and config files
  if (dirSegments.some((seg) => TEST_DIR_SEGMENTS.has(seg))) {
    score -= 8;
  }
  if (/\.(test|spec|config)\./.test(lower)) {
    score -= 6;
  }

  // Boost files located in directories of manifests with detected MCP major version skew
  if (boostedDirs && boostedDirs.length > 0) {
    const inBoostedDir = boostedDirs.some((dir) => {
      const cleanDir = normalizeCandidatePath(dir).replace(/\/+$/, '').toLowerCase();
      if (!cleanDir) return !lower.includes('/');
      return lower.startsWith(`${cleanDir}/`);
    });
    if (inBoostedDir) {
      score += 30;
    }
  }

  const depth = segments.length;
  score -= Math.max(0, depth - 4);

  return score;
}

export function prioritizeCandidatePaths(
  candidatePaths: string[],
  targetApi: TargetApi,
  maxFiles: number = MAX_SELECTED_FILES,
  customChangelogText?: string,
  boostedDirs?: string[]
): string[] {
  const uniquePaths = new Set<string>();
  for (const rawPath of candidatePaths) {
    if (typeof rawPath !== 'string') continue;
    const normalized = normalizeCandidatePath(rawPath);
    if (!normalized || !isSupportedSourceFile(normalized)) continue;
    uniquePaths.add(normalized);
  }

  const keywords = extractApiRankingKeywords(targetApi, customChangelogText);

  const scored = Array.from(uniquePaths)
    .map((filePath) => ({
      filePath,
      score: scorePathWithKeywords(filePath, keywords, boostedDirs),
    }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.filePath.length - b.filePath.length ||
        a.filePath.localeCompare(b.filePath)
    );

  return scored.slice(0, maxFiles).map((item) => item.filePath);
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await fn(items[current], current);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

async function recoverTruncatedTreeEntries(
  ownerEnc: string,
  repoEnc: string,
  rootTreeSha: string,
  initialEntries: GitHubTreeEntry[],
  notices: string[]
): Promise<{ entries: GitHubTreeEntry[]; omittedSubtrees: number }> {
  const blobMap = new Map<string, GitHubTreeEntry>();
  const visitedTreeShas = new Set<string>([rootTreeSha]);
  const queue: Array<{ pathPrefix: string; sha: string }> = [];

  for (const entry of initialEntries) {
    if (entry.type === 'blob' && typeof entry.path === 'string' && entry.path.length > 0) {
      const norm = normalizeCandidatePath(entry.path);
      if (norm && !blobMap.has(norm)) {
        blobMap.set(norm, { ...entry, path: norm });
      }
    } else if (entry.type === 'tree' && typeof entry.path === 'string' && entry.sha) {
      const dirPath = `${normalizeCandidatePath(entry.path)}/`;
      if (!shouldIgnorePath(dirPath) && !visitedTreeShas.has(entry.sha)) {
        queue.push({ pathPrefix: normalizeCandidatePath(entry.path), sha: entry.sha });
      }
    }
  }

  let fetchesUsed = 0;
  let omittedSubtrees = 0;

  while (queue.length > 0 && fetchesUsed < MAX_SUBTREE_FETCHES) {
    const batch = queue.splice(0, Math.min(FETCH_CONCURRENCY, MAX_SUBTREE_FETCHES - fetchesUsed));
    fetchesUsed += batch.length;

    const batchResults = await Promise.allSettled(
      batch.map((item) =>
        githubFetchJson<GitHubTreeResponse>(
          `https://${APPROVED_GITHUB_API_HOST}/repos/${ownerEnc}/${repoEnc}/git/trees/${encodeURIComponent(item.sha)}`
        ).then((res) => ({ item, res }))
      )
    );

    let rateLimited = false;
    for (const outcome of batchResults) {
      if (outcome.status !== 'fulfilled') {
        omittedSubtrees++;
        if (outcome.reason instanceof GitHubScanError && outcome.reason.statusCode === 429) {
          rateLimited = true;
        }
        continue;
      }
      const { item, res } = outcome.value;
      visitedTreeShas.add(item.sha);
      for (const child of Array.isArray(res.tree) ? res.tree : []) {
        if (!child.path) continue;
        const fullPath = normalizeCandidatePath(
          item.pathPrefix ? `${item.pathPrefix}/${child.path}` : child.path
        );
        if (!fullPath) continue;
        if (child.type === 'blob' && !blobMap.has(fullPath)) {
          blobMap.set(fullPath, { ...child, path: fullPath });
        } else if (child.type === 'tree' && child.sha && !visitedTreeShas.has(child.sha)) {
          if (!shouldIgnorePath(`${fullPath}/`)) {
            queue.push({ pathPrefix: fullPath, sha: child.sha });
          }
        }
      }
    }

    if (rateLimited) {
      omittedSubtrees += queue.length;
      notices.push(
        `GitHub rate limit interrupted non-recursive subtree recovery (${omittedSubtrees} subtree(s) omitted).`
      );
      break;
    }
  }

  if (queue.length > 0 && omittedSubtrees === 0) {
    omittedSubtrees = queue.length;
  }

  if (omittedSubtrees > 0) {
    notices.push(
      `Repository tree recovery stopped with ${omittedSubtrees} subtree(s) not traversed. Discovery is incomplete.`
    );
  }

  return { entries: Array.from(blobMap.values()), omittedSubtrees };
}

async function discoverCodeSearchCandidates(
  parsed: ParsedGitHubRepo,
  targetApi: TargetApi,
  customChangelogText: string | undefined,
  notices: string[]
): Promise<{ paths: string[]; used: boolean; fallback: boolean }> {
  const keywords = extractApiRankingKeywords(targetApi, customChangelogText)
    .slice(0, 4)
    .map((k) => k.term);
  if (keywords.length === 0) {
    return { paths: [], used: false, fallback: false };
  }

  // GitHub Code Search API requires authentication; fall back gracefully without failing the scan
  if (!process.env.GITHUB_TOKEN?.trim()) {
    notices.push(
      'GitHub Code Search requires GITHUB_TOKEN; fell back to full repository tree discovery and ranking.'
    );
    return { paths: [], used: false, fallback: true };
  }

  const queryTerm = keywords.join(' OR ');
  const q = encodeURIComponent(`repo:${parsed.fullName} (${queryTerm})`);
  try {
    const res = await githubFetchJson<GitHubCodeSearchResponse>(
      `https://${APPROVED_GITHUB_API_HOST}/search/code?q=${q}&per_page=30`
    );
    const paths = (Array.isArray(res.items) ? res.items : [])
      .map((item) => (typeof item.path === 'string' ? normalizeCandidatePath(item.path) : ''))
      .filter((p) => p.length > 0 && isSupportedSourceFile(p));
    return { paths: Array.from(new Set(paths)), used: true, fallback: false };
  } catch (err) {
    const detail =
      err instanceof GitHubScanError && err.statusCode === 429
        ? 'rate-limited'
        : 'unavailable';
    notices.push(
      `GitHub Code Search was ${detail}; fell back to full repository tree discovery and ranking.`
    );
    return { paths: [], used: false, fallback: true };
  }
}

export async function fetchPublicRepositoryFiles(
  parsed: ParsedGitHubRepo,
  targetApi: TargetApi,
  customChangelogText?: string,
  activeRulePack?: RulePack
): Promise<RepositoryScanBundle> {
  const ownerEnc = encodeURIComponent(parsed.owner);
  const repoEnc = encodeURIComponent(parsed.repo);
  const notices: string[] = [];
  const rulePack = activeRulePack ?? getRulePackForApi(targetApi, customChangelogText);

  // 1. Resolve repository metadata and actual default branch (never hardcoded)
  const metadata = await githubFetchJson<GitHubRepoMetadata>(
    `https://${APPROVED_GITHUB_API_HOST}/repos/${ownerEnc}/${repoEnc}`
  );

  if (metadata.private === true || metadata.visibility === 'private') {
    throw new GitHubScanError(
      'Private repositories are not supported. Provide a public GitHub repository URL.',
      403
    );
  }

  const defaultBranch = metadata.default_branch?.trim();
  if (!defaultBranch) {
    throw new GitHubScanError(
      'Could not determine the default branch for this repository. It may be empty.',
      422
    );
  }

  // 2. Resolve actual default-branch commit SHA
  const commitMeta = await githubFetchJson<GitHubCommitResponse>(
    `https://${APPROVED_GITHUB_API_HOST}/repos/${ownerEnc}/${repoEnc}/commits/${encodeURIComponent(defaultBranch)}`
  );
  const defaultBranchSha = commitMeta.sha?.trim();
  if (!defaultBranchSha) {
    throw new GitHubScanError(
      `Could not resolve commit SHA for default branch "${defaultBranch}".`,
      502
    );
  }
  const treeRefSha = commitMeta.commit?.tree?.sha?.trim() || defaultBranchSha;

  // 3. Attempt single-request commit-pinned tarball snapshot download first; fall back to REST tree+files
  let tarballSnapshot: RepoTarballSnapshot | null = null;
  let truncatedTree = false;
  let omittedSubtrees = 0;
  const allBlobMap = new Map<string, GitHubTreeEntry>();

  try {
    tarballSnapshot = await downloadAndExtractRepoTarball(ownerEnc, repoEnc, defaultBranchSha);
    for (const [blobPath, size] of tarballSnapshot.blobSizes.entries()) {
      const normalized = normalizeCandidatePath(blobPath);
      if (normalized && !allBlobMap.has(normalized)) {
        allBlobMap.set(normalized, { path: normalized, type: 'blob', size });
      }
    }
    if (allBlobMap.size === 0) {
      tarballSnapshot = null;
      notices.push('Tarball snapshot contained no readable files; fell back to GitHub REST API fetching.');
    }
  } catch {
    tarballSnapshot = null;
    notices.push(
      'Repository tarball snapshot was unavailable or failed validation; fell back to GitHub REST API fetching.'
    );
  }

  if (!tarballSnapshot) {
    // Fallback: retrieve complete recursive Git tree pinned to resolved default-branch commit SHA
    const treeResponse = await githubFetchJson<GitHubTreeResponse>(
      `https://${APPROVED_GITHUB_API_HOST}/repos/${ownerEnc}/${repoEnc}/git/trees/${encodeURIComponent(defaultBranchSha)}?recursive=1`
    );

    let rawTreeEntries = Array.isArray(treeResponse.tree) ? treeResponse.tree : [];
    if (rawTreeEntries.length === 0) {
      throw new GitHubScanError(
        'This repository appears to be empty and contains no files to inspect.',
        422
      );
    }

    truncatedTree = Boolean(treeResponse.truncated);

    if (truncatedTree) {
      notices.push(
        'GitHub recursive Git Trees response was truncated; attempting bounded non-recursive subtree recovery.'
      );
      const recovered = await recoverTruncatedTreeEntries(
        ownerEnc,
        repoEnc,
        treeRefSha,
        rawTreeEntries,
        notices
      );
      rawTreeEntries = recovered.entries;
      omittedSubtrees = recovered.omittedSubtrees;
    }

    // Deduplicate all blob file entries
    for (const entry of rawTreeEntries) {
      if (entry.type !== 'blob' || typeof entry.path !== 'string' || !entry.path.trim()) {
        continue;
      }
      const normalized = normalizeCandidatePath(entry.path);
      if (normalized && !allBlobMap.has(normalized)) {
        allBlobMap.set(normalized, { ...entry, path: normalized });
      }
    }
  }

  const totalRepoFiles = allBlobMap.size;
  const manifestPaths: string[] = [];
  const eligibleSourcePaths: string[] = [];
  let oversizedSkipped = 0;

  for (const [blobPath, entry] of allBlobMap.entries()) {
    if (shouldIgnorePath(blobPath)) {
      continue;
    }
    if (entry.size !== undefined && entry.size > MAX_FILE_BYTES) {
      oversizedSkipped++;
      continue;
    }
    if (isManifestFile(blobPath)) {
      manifestPaths.push(blobPath);
      continue;
    }
    if (isSupportedSourceFile(blobPath)) {
      eligibleSourcePaths.push(blobPath);
    }
  }

  manifestPaths.sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));

  // 4. Manifest-first discovery, inspection, parsing & rule evaluation (before source scanning)
  const manifestsToFetch = manifestPaths.slice(0, MAX_MANIFEST_FILES);
  const manifestsDiscovered = manifestPaths.length;
  let manifestsChecked = 0;
  let manifestsFailed = 0;
  const manifestMatches: ManifestDependencyMatch[] = [];
  const mcpSkewDirs: string[] = [];
  let rateLimitHit = false;

  if (manifestPaths.length > MAX_MANIFEST_FILES) {
    manifestsFailed += manifestPaths.length - MAX_MANIFEST_FILES;
    notices.push(
      `Discovered ${manifestPaths.length} dependency manifests; inspected the first ${MAX_MANIFEST_FILES} to stay within API limits.`
    );
  }

  const refQuery = encodeURIComponent(defaultBranchSha);
  const manifestResults = tarballSnapshot
    ? manifestsToFetch.map((manifestPath) => {
        const content = tarballSnapshot?.textFiles.get(manifestPath);
        if (content === undefined) {
          return { ok: false as const, reason: 'missing_in_snapshot' as const };
        }
        try {
          const parsedManifest = parseManifestFile(manifestPath, content);
          const matches = evaluateManifestDependencies(
            parsedManifest,
            targetApi,
            rulePack,
            customChangelogText
          );
          const skew = checkManifestMcpVersionSkew(parsedManifest);
          return { ok: true as const, matches, skew };
        } catch {
          return { ok: false as const, reason: 'fetch_or_parse' as const };
        }
      })
    : await mapWithConcurrency(
        manifestsToFetch,
        FETCH_CONCURRENCY,
        async (manifestPath) => {
          if (rateLimitHit) {
            return { ok: false as const, reason: 'rate_limit' as const };
          }
          try {
            const contentRes = await githubFetchJson<GitHubContentResponse>(
              `https://${APPROVED_GITHUB_API_HOST}/repos/${ownerEnc}/${repoEnc}/contents/${encodeGitPath(manifestPath)}?ref=${refQuery}`
            );
            if (
              contentRes.type !== 'file' ||
              contentRes.encoding !== 'base64' ||
              typeof contentRes.content !== 'string'
            ) {
              return { ok: false as const, reason: 'invalid_content' as const };
            }
            const decoded = Buffer.from(contentRes.content.replace(/\s+/g, ''), 'base64').toString('utf8');
            const parsedManifest = parseManifestFile(manifestPath, decoded);
            const matches = evaluateManifestDependencies(
              parsedManifest,
              targetApi,
              rulePack,
              customChangelogText
            );
            const skew = checkManifestMcpVersionSkew(parsedManifest);
            return { ok: true as const, matches, skew };
          } catch (err) {
            if (err instanceof GitHubScanError && err.statusCode === 429) {
              rateLimitHit = true;
              return { ok: false as const, reason: 'rate_limit' as const };
            }
            return { ok: false as const, reason: 'fetch_or_parse' as const };
          }
        }
      );

  for (const res of manifestResults) {
    if (res.ok) {
      manifestsChecked++;
      manifestMatches.push(...res.matches);
      if (res.skew) {
        mcpSkewDirs.push(res.skew.directory);
        const note = res.skew.directory
          ? `${res.skew.note.replace(/\.$/, '')} (${res.skew.manifestPath}).`
          : res.skew.note;
        if (!notices.includes(note)) {
          notices.push(note);
        }
      }
    } else {
      manifestsFailed++;
    }
  }

  if (manifestsFailed > 0) {
    notices.push(
      `${manifestsFailed} of ${manifestsDiscovered} discovered manifest(s) could not be retrieved or parsed.`
    );
  }

  if (rateLimitHit) {
    notices.push(
      'GitHub API rate limit was reached during manifest inspection; some files could not be fetched.'
    );
  }

  // 5. Optional GitHub Code Search enhancement (with graceful fallback to tree ranking)
  const codeSearch = await discoverCodeSearchCandidates(
    parsed,
    targetApi,
    customChangelogText,
    notices
  );

  const combinedCandidates = Array.from(
    new Set([...eligibleSourcePaths, ...codeSearch.paths])
  );
  const eligibleSourceCandidates = combinedCandidates.length;

  // 6. Deterministic Tier 1 + Tier 2 ranking capped at 60 source files
  const selectedPaths = prioritizeCandidatePaths(
    combinedCandidates,
    targetApi,
    MAX_SELECTED_FILES,
    customChangelogText,
    mcpSkewDirs
  );

  const unscannedDueToLimit = Math.max(0, eligibleSourceCandidates - selectedPaths.length);
  if (unscannedDueToLimit > 0) {
    notices.push(
      `Found ${eligibleSourceCandidates} eligible source files; scanned top ${selectedPaths.length} ranked candidates and left ${unscannedDueToLimit} unscanned due to the ${MAX_SELECTED_FILES}-file scan limit.`
    );
  }

  if (selectedPaths.length === 0 && manifestsChecked === 0) {
    throw new GitHubScanError(
      'No supported source files or dependency manifests were found in this repository.',
      422
    );
  }

  // 7. Source-file retrieval from tarball snapshot or batched REST fallback
  const files: SourceFile[] = [];
  let failedFetches = 0;
  let omittedDueToLimits = omittedSubtrees;

  if (tarballSnapshot && selectedPaths.length > 0) {
    for (const filePath of selectedPaths) {
      const content = tarballSnapshot.textFiles.get(filePath);
      if (content === undefined) {
        failedFetches++;
        continue;
      }
      files.push({
        path: filePath,
        content,
        size: Buffer.byteLength(content, 'utf8'),
      });
    }
  } else if (selectedPaths.length > 0 && !rateLimitHit) {
    const fileResults = await mapWithConcurrency(
      selectedPaths,
      FETCH_CONCURRENCY,
      async (filePath): Promise<SourceFile | null> => {
        if (rateLimitHit) {
          omittedDueToLimits++;
          return null;
        }
        try {
          const contentRes = await githubFetchJson<GitHubContentResponse>(
            `https://${APPROVED_GITHUB_API_HOST}/repos/${ownerEnc}/${repoEnc}/contents/${encodeGitPath(filePath)}?ref=${refQuery}`
          );
          if (
            contentRes.type !== 'file' ||
            contentRes.encoding !== 'base64' ||
            typeof contentRes.content !== 'string'
          ) {
            return null;
          }
          if (typeof contentRes.size === 'number' && contentRes.size > MAX_FILE_BYTES) {
            return null;
          }
          const decoded = Buffer.from(contentRes.content.replace(/\s+/g, ''), 'base64').toString('utf8');
          return {
            path: filePath,
            content: decoded,
            size: Buffer.byteLength(decoded, 'utf8'),
          };
        } catch (err) {
          if (err instanceof GitHubScanError && err.statusCode === 429) {
            rateLimitHit = true;
            omittedDueToLimits++;
          }
          return null;
        }
      }
    );

    for (const file of fileResults) {
      if (file) {
        files.push(file);
      } else {
        failedFetches++;
      }
    }
  } else if (selectedPaths.length > 0 && rateLimitHit) {
    failedFetches += selectedPaths.length;
    omittedDueToLimits += selectedPaths.length;
  }

  if (failedFetches > 0) {
    notices.push(
      `${failedFetches} selected source file(s) could not be fetched and were excluded from scanned counts.`
    );
  }

  if (rateLimitHit) {
    notices.push(
      'GitHub API rate limit was reached while fetching source files. Configure GITHUB_TOKEN on the server for higher limits.'
    );
  }

  if (files.length === 0 && manifestsChecked === 0) {
    throw new GitHubScanError(
      'Selected source files could not be retrieved from GitHub (they may be binary, oversized, or rate-limited).',
      502
    );
  }

  const skippedIrrelevantFiles = Math.max(
    0,
    totalRepoFiles - eligibleSourceCandidates - manifestsDiscovered
  );
  if (oversizedSkipped > 0) {
    notices.push(
      `${oversizedSkipped} file(s) exceeded the ${Math.round(MAX_FILE_BYTES / 1000)}KB per-file size limit and were skipped.`
    );
  }

  const coverage: ScanCoverage = {
    totalRepoFiles,
    eligibleSourceCandidates,
    selectedCandidates: selectedPaths.length,
    filesScanned: files.length,
    skippedIrrelevantFiles,
    failedFetches,
    unscannedDueToLimit,
    manifestsDiscovered,
    manifestsChecked,
    manifestsFailed,
    truncatedTree,
    codeSearchUsed: codeSearch.used,
    codeSearchFallback: codeSearch.fallback,
    omittedDueToLimits,
    defaultBranchSha,
    maxSourceFiles: MAX_SELECTED_FILES,
  };

  return {
    fullName: metadata.full_name || parsed.fullName,
    defaultBranch,
    defaultBranchSha,
    files,
    totalTreeFiles: totalRepoFiles,
    truncatedTree,
    coverage,
    notices,
    manifestMatches,
  };
}
