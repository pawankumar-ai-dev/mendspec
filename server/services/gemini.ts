import { GoogleGenAI } from '@google/genai';
import {
  buildFixSystemInstruction,
  buildFixUserPrompt,
  FINDINGS_JSON_SCHEMA,
  verifyFindingsAgainstSnippets,
} from '../../engine/fixer.ts';
import { validateFinding, type ExtractedSnippet, type Finding, type RulePack } from '../../engine/types.ts';

export const MISSING_GEMINI_KEY_ERROR =
  'Gemini API key is not configured. Add GEMINI_API_KEY to your server environment and restart the application.';

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
export const GEMINI_REQUEST_TIMEOUT_MS = 45_000;
export const MAX_PROMPT_SNIPPETS = 12;
export const MAX_SINGLE_SNIPPET_CHARS = 3_500;
export const MAX_TOTAL_SNIPPET_CHARS = 16_000;
export const ZERO_FINDINGS_SUMMARY =
  'No outdated patterns matching the selected migration rules were found in the scanned files.';

/**
 * Generates the final scan summary strictly from the validated findings array.
 */
export function buildDeterministicSummary(findings: Finding[]): string {
  if (findings.length === 0) {
    return ZERO_FINDINGS_SUMMARY;
  }
  const affectedFileCount = new Set(findings.map((f) => f.filePath)).size;
  return `Found ${findings.length} potential API drift issue(s) across ${affectedFileCount} file(s).`;
}

/**
 * Normalizes only safe equivalent repo-relative path forms (backslashes to `/`,
 * stripping leading `./` and redundant `./` segments). Rejects absolute paths,
 * Windows drive prefixes, null bytes, and any `..` traversal segment.
 */
export function normalizeSafeRepoPath(filePath: string): string | null {
  if (typeof filePath !== 'string' || filePath.includes('\0')) {
    return null;
  }
  const trimmed = filePath.trim();
  if (!trimmed) {
    return null;
  }
  // Reject absolute Unix paths, UNC/leading backslash paths, and Windows drive letters
  if (trimmed.startsWith('/') || trimmed.startsWith('\\') || /^[a-zA-Z]:/.test(trimmed)) {
    return null;
  }

  const slashNormalized = trimmed.replace(/\\/g, '/');
  const rawSegments = slashNormalized.split('/');
  const safeSegments: string[] = [];

  for (const segment of rawSegments) {
    if (!segment || segment === '.') {
      continue;
    }
    if (segment === '..') {
      return null;
    }
    safeSegments.push(segment);
  }

  if (safeSegments.length === 0) {
    return null;
  }

  return safeSegments.join('/');
}

/**
 * Strictly validates model findings against the authoritative fetched-file set
 * and rejects malformed entries, unsafe/unfetched paths, empty code blocks, or
 * no-op replacements where oldCode equals newCode after trimming.
 */
export function filterValidFindings(
  rawFindings: unknown[],
  snippets: ExtractedSnippet[]
): Finding[] {
  const fetchedPathMap = new Map<string, string>();
  for (const snippet of snippets) {
    const safePath = normalizeSafeRepoPath(snippet.filePath);
    if (safePath && !fetchedPathMap.has(safePath)) {
      fetchedPathMap.set(safePath, snippet.filePath);
    }
  }

  const valid: Finding[] = [];
  for (const item of rawFindings) {
    const finding = validateFinding(item);
    if (!finding) {
      continue;
    }
    const oldTrimmed = finding.oldCode.trim();
    const newTrimmed = finding.newCode.trim();
    if (!oldTrimmed || !newTrimmed || oldTrimmed === newTrimmed) {
      continue;
    }

    const safePath = normalizeSafeRepoPath(finding.filePath);
    if (!safePath) {
      continue;
    }
    const authoritativePath = fetchedPathMap.get(safePath);
    if (!authoritativePath) {
      continue;
    }

    valid.push({
      ...finding,
      filePath: authoritativePath,
    });
  }

  return valid;
}

export class GeminiServiceError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode: number = 502) {
    super(message);
    this.name = 'GeminiServiceError';
    this.statusCode = statusCode;
  }
}

export interface GeminiAnalysisResult {
  summary: string;
  findings: Finding[];
}

export function resolveGeminiModel(): string {
  const configured = process.env.GEMINI_MODEL?.trim();
  return configured || DEFAULT_GEMINI_MODEL;
}

export function sanitizeErrorDetail(raw: unknown, apiKey?: string): string {
  let message = raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : 'Unknown error';
  if (apiKey && apiKey.length >= 4) {
    message = message.split(apiKey).join('[REDACTED]');
  }
  // Redact any accidental key/token-like substrings
  message = message
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED]')
    .replace(/sk-[0-9A-Za-z_-]{10,}/g, '[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/key=[0-9A-Za-z_-]{10,}/gi, 'key=[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim();

  if (!message) {
    return 'No error details provided by upstream service.';
  }
  return message.length > 240 ? `${message.slice(0, 237)}...` : message;
}

function extractStatusCode(err: unknown): number | undefined {
  if (err && typeof err === 'object') {
    const record = err as Record<string, unknown>;
    if (typeof record.status === 'number' && Number.isFinite(record.status)) {
      return record.status;
    }
    if (typeof record.statusCode === 'number' && Number.isFinite(record.statusCode)) {
      return record.statusCode;
    }
  }
  const text = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const match = text.match(/\b(400|401|403|404|408|429|500|502|503|504)\b/);
  return match ? Number(match[1]) : undefined;
}

function logSanitizedGeminiError(details: {
  model: string;
  status?: number | string;
  category: string;
  reason: string;
}): void {
  console.error('[Mendspec][Gemini]', {
    model: details.model,
    status: details.status ?? 'unknown',
    category: details.category,
    reason: details.reason,
  });
}

/**
 * Caps prompt snippet count, per-snippet length, and aggregate character budget
 * so large repositories remain responsive inside the 45s request timeout.
 */
export function capSnippetsForPrompt(snippets: ExtractedSnippet[]): ExtractedSnippet[] {
  const capped: ExtractedSnippet[] = [];
  let totalChars = 0;

  for (const snippet of snippets) {
    if (capped.length >= MAX_PROMPT_SNIPPETS) {
      break;
    }
    const remaining = MAX_TOTAL_SNIPPET_CHARS - totalChars;
    if (remaining <= 120) {
      break;
    }
    const allowed = Math.min(MAX_SINGLE_SNIPPET_CHARS, remaining);
    const trimmedContent =
      snippet.snippet.length > allowed
        ? `${snippet.snippet.slice(0, Math.max(0, allowed - 32))}\n// ... snippet truncated`
        : snippet.snippet;

    capped.push({
      ...snippet,
      snippet: trimmedContent,
    });
    totalChars += trimmedContent.length;
  }

  return capped;
}

/**
 * Safely parses raw or markdown-fenced JSON returned by Gemini and handles
 * zero-finding responses (`findings: []`) without throwing validation errors.
 */
export function parseStructuredGeminiOutput(rawText: string): {
  summary?: string;
  findings: unknown[];
} {
  let cleaned = rawText.trim();

  // Strip surrounding ```json ... ``` or ``` ... ``` fences anywhere at boundaries
  const fencedMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fencedMatch && fencedMatch[1]) {
    cleaned = fencedMatch[1].trim();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    // Attempt extracting the outermost JSON object if extra prose surrounded it
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace === -1 || lastBrace <= firstBrace) {
      throw new Error('Response did not contain a valid JSON object.');
    }
    parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Parsed JSON root must be an object with summary and findings fields.');
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.findings !== undefined && !Array.isArray(obj.findings)) {
    throw new Error('Schema mismatch: expected "findings" to be an array.');
  }

  return {
    summary: typeof obj.summary === 'string' ? obj.summary.trim() : undefined,
    findings: Array.isArray(obj.findings) ? obj.findings : [],
  };
}

function getGeminiClient(): { ai: GoogleGenAI; apiKey: string } {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiServiceError(MISSING_GEMINI_KEY_ERROR, 503);
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: GEMINI_REQUEST_TIMEOUT_MS,
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
  return { ai, apiKey };
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Request timed out after ${timeoutMs}ms.`);
      err.name = 'AbortError';
      reject(err);
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export async function analyzeSnippetsWithGemini(
  repoName: string,
  rulePack: RulePack,
  snippets: ExtractedSnippet[]
): Promise<GeminiAnalysisResult> {
  if (snippets.length === 0) {
    return {
      summary: buildDeterministicSummary([]),
      findings: [],
    };
  }

  const { ai, apiKey } = getGeminiClient();
  const model = resolveGeminiModel();
  const boundedSnippets = capSnippetsForPrompt(snippets);

  let rawText: string | undefined;
  const startedAt = Date.now();
  const maxAttempts = 2;

  try {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const remainingMs = GEMINI_REQUEST_TIMEOUT_MS - (Date.now() - startedAt);
      if (remainingMs <= 1000) {
        const timeoutErr = new Error(`Request timed out after ${GEMINI_REQUEST_TIMEOUT_MS}ms.`);
        timeoutErr.name = 'AbortError';
        throw timeoutErr;
      }

      try {
        const interaction = await withTimeout(
          ai.interactions.create({
            model,
            system_instruction: buildFixSystemInstruction(),
            input: buildFixUserPrompt(repoName, rulePack, boundedSnippets),
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: FINDINGS_JSON_SCHEMA as unknown as Record<string, unknown>,
            },
          }),
          remainingMs
        );
        rawText = interaction.output_text;
        break;
      } catch (attemptErr: unknown) {
        const attemptStatus = extractStatusCode(attemptErr);
        const attemptReason = sanitizeErrorDetail(attemptErr, apiKey);
        const isTransient503 =
          attemptStatus === 503 || /UNAVAILABLE|high demand|overloaded/i.test(attemptReason);
        const canRetry =
          attempt < maxAttempts &&
          isTransient503 &&
          GEMINI_REQUEST_TIMEOUT_MS - (Date.now() - startedAt) > 6000;

        if (!canRetry) {
          throw attemptErr;
        }
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
  } catch (err: unknown) {
    const status = extractStatusCode(err);
    const reason = sanitizeErrorDetail(err, apiKey);
    const isTimeout =
      (err instanceof Error && (err.name === 'AbortError' || /timed out|timeout|deadline/i.test(err.message))) ||
      status === 408 ||
      status === 504;

    if (isTimeout) {
      logSanitizedGeminiError({ model, status: status ?? 504, category: 'timeout', reason });
      throw new GeminiServiceError(
        `Gemini analysis timed out after ${GEMINI_REQUEST_TIMEOUT_MS / 1000}s using model "${model}". Try scanning a smaller repository or fewer rules.`,
        504
      );
    }

    if (status === 401 || status === 403 || /API_KEY_INVALID|invalid api key|PERMISSION_DENIED/i.test(reason)) {
      logSanitizedGeminiError({ model, status: status ?? 403, category: 'auth', reason });
      throw new GeminiServiceError(
        `Gemini rejected the configured API key (model "${model}", status ${status ?? 403}): ${reason}`,
        503
      );
    }

    if (status === 404 || /NOT_FOUND/i.test(reason)) {
      logSanitizedGeminiError({ model, status: status ?? 404, category: 'model_not_found', reason });
      throw new GeminiServiceError(
        `Configured Gemini model "${model}" was not found (status ${status ?? 404}). Set GEMINI_MODEL to a valid model ID (default: ${DEFAULT_GEMINI_MODEL}).`,
        502
      );
    }

    if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(reason)) {
      logSanitizedGeminiError({ model, status: status ?? 429, category: 'rate_limit', reason });
      throw new GeminiServiceError(
        `Gemini API quota or rate limit exceeded for model "${model}" (status ${status ?? 429}): ${reason}`,
        429
      );
    }

    if (status === 503 || /UNAVAILABLE|high demand|overloaded/i.test(reason)) {
      logSanitizedGeminiError({ model, status: status ?? 503, category: 'unavailable', reason });
      throw new GeminiServiceError(
        `Gemini model "${model}" is temporarily unavailable due to high demand (status ${status ?? 503}). Retry shortly or set GEMINI_MODEL.`,
        503
      );
    }

    logSanitizedGeminiError({ model, status, category: 'upstream_error', reason });
    throw new GeminiServiceError(
      `Gemini analysis failed (model "${model}", status ${status ?? 'unknown'}): ${reason}`,
      502
    );
  }

  if (!rawText || !rawText.trim()) {
    logSanitizedGeminiError({
      model,
      status: 'empty_output',
      category: 'empty_response',
      reason: 'Model completed without returning text content.',
    });
    throw new GeminiServiceError(
      `Gemini model "${model}" returned an empty response. Please retry the scan.`,
      502
    );
  }

  let parsed: { summary?: string; findings: unknown[] };
  try {
    parsed = parseStructuredGeminiOutput(rawText);
  } catch (err: unknown) {
    const reason = sanitizeErrorDetail(err, apiKey);
    logSanitizedGeminiError({
      model,
      status: 'schema_mismatch',
      category: 'parse_error',
      reason,
    });
    throw new GeminiServiceError(
      `Gemini model "${model}" returned invalid structured JSON: ${reason}`,
      502
    );
  }

  const validatedFindings = filterValidFindings(parsed.findings, boundedSnippets);

  if (parsed.findings.length > validatedFindings.length) {
    logSanitizedGeminiError({
      model,
      status: 'filtered_findings',
      category: 'finding_validation',
      reason: `Kept ${validatedFindings.length} of ${parsed.findings.length} finding item(s) after strict path and code validation.`,
    });
  }

  const verifiedFindings = verifyFindingsAgainstSnippets(validatedFindings, boundedSnippets);
  const summary = buildDeterministicSummary(verifiedFindings);

  return {
    summary,
    findings: verifiedFindings,
  };
}
