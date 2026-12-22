import { createScanner, LanguageVariant, SyntaxKind } from 'typescript/ast';
import { buildCustomRulePack } from './rules/custom.ts';
import { getMcpRulePack } from './rules/mcp.ts';
import { getOpenAIRulePack } from './rules/openai.ts';
import { getStripeRulePack } from './rules/stripe.ts';
import { getTwilioRulePack } from './rules/twilio.ts';
import type { ExtractedSnippet, RulePack, SourceFile, SourceLanguage, TargetApi } from './types.ts';

const IGNORED_PATH_SEGMENTS = [
  'node_modules/',
  'dist/',
  'build/',
  'out/',
  'vendor/',
  '.git/',
  '.next/',
  'coverage/',
  '__pycache__/',
  '.venv/',
  'venv/',
  'target/',
  'generated/',
  '__generated__/',
];

const IGNORED_FILE_PATTERNS = [
  /\.min\.(js|css)$/i,
  /\.bundle\.js$/i,
  /\.d\.ts$/i,
  /\.map$/i,
  /package-lock\.json$/i,
  /yarn\.lock$/i,
  /pnpm-lock\.yaml$/i,
  /bun\.lockb?$/i,
  /poetry\.lock$/i,
  /Pipfile\.lock$/i,
  /Cargo\.lock$/i,
  /composer\.lock$/i,
  /go\.sum$/i,
  /\.pb\.(js|ts|py)$/i,
  /\.(png|jpe?g|gif|svg|ico|webp|avif|bmp|tiff?)$/i,
  /\.(woff2?|ttf|otf|eot)$/i,
  /\.(pdf|zip|tar|gz|7z|rar|mp4|mov|webm|mp3|wav|wasm|pyc|class|jar|war|so|dylib|dll|exe|bin)$/i,
];

// Exclude pure presentational component filenames case-insensitively (basename only, never whole directories)
const PRESENTATIONAL_COMPONENT_RE = /(logo|icon|avatar|illustration|hero|modal)/i;

const SUPPORTED_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.php',
  '.rb',
];

export const MAX_SELECTED_FILES = 60;
export const MAX_FILE_BYTES = 120_000;
export const MAX_SNIPPET_TOTAL_CHARS = 48_000;

export function getRulePackForApi(api: TargetApi, customChangelogText?: string): RulePack {
  switch (api) {
    case 'OpenAI':
      return getOpenAIRulePack();
    case 'Stripe':
      return getStripeRulePack();
    case 'Twilio':
      return getTwilioRulePack();
    case 'Custom Changelog Text':
      return buildCustomRulePack(customChangelogText ?? '');
    case 'MCP / Agent Tools':
      return getMcpRulePack();
  }
}

export function shouldIgnorePath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const lower = normalized.toLowerCase();

  for (const segment of IGNORED_PATH_SEGMENTS) {
    if (lower.startsWith(segment) || lower.includes(`/${segment}`)) {
      return true;
    }
  }

  for (const pattern of IGNORED_FILE_PATTERNS) {
    if (pattern.test(normalized)) {
      return true;
    }
  }

  return false;
}

export function isExcludedPresentationalFile(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  const basename = normalized.split('/').pop() ?? '';
  const stem = basename.replace(/\.[^.]+$/, '');
  return PRESENTATIONAL_COMPONENT_RE.test(stem);
}

export function isSupportedSourceFile(filePath: string): boolean {
  if (shouldIgnorePath(filePath)) {
    return false;
  }
  const lower = filePath.toLowerCase();
  if (!SUPPORTED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    return false;
  }
  if (isExcludedPresentationalFile(filePath)) {
    return false;
  }
  return true;
}

export function detectLanguage(filePath: string): SourceLanguage {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.go')) return 'go';
  if (lower.endsWith('.rs')) return 'rust';
  if (lower.endsWith('.java')) return 'java';
  if (lower.endsWith('.kt')) return 'kotlin';
  if (lower.endsWith('.php')) return 'php';
  if (lower.endsWith('.rb')) return 'ruby';
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  return 'javascript';
}

function getApiPathKeywords(api: TargetApi, customChangelogText?: string): string[] {
  switch (api) {
    case 'OpenAI':
      return ['openai', 'llm', 'gpt', 'completion', 'chat', 'assistant', 'prompt', 'embed', 'ai'];
    case 'Stripe':
      return ['stripe', 'billing', 'payment', 'checkout', 'invoice', 'subscription', 'charge', 'webhook'];
    case 'Twilio':
      return ['twilio', 'sms', 'voice', 'verify', 'messaging', 'notification', 'webhook', 'twiml'];
    case 'Custom Changelog Text': {
      const words = (customChangelogText ?? '')
        .toLowerCase()
        .split(/[^a-z0-9_]+/)
        .filter((w) => w.length >= 4);
      return Array.from(new Set(words)).slice(0, 12);
    }
    case 'MCP / Agent Tools':
      return ['mcp', 'tool', 'tools', 'agent', 'schema', 'handler', 'resource', 'client'];
  }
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

const HIGH_PRIORITY_PATH_RE = /(^|\/)(server|api|services|routes|clients|lib)\//;

const LOW_PRIORITY_TERMS = [
  'translation',
  'localization',
  'locale',
  'i18n',
  'types.ts',
  'constants',
  'mock',
  'fixture',
  'data.ts',
];

export function scoreCandidatePath(
  filePath: string,
  api: TargetApi,
  customChangelogText?: string
): number {
  const keywords = getApiPathKeywords(api, customChangelogText);
  const normalized = filePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const lower = normalized.toLowerCase();
  let score = 0;

  // Prefer core .ts, .js, .py extensions
  if (lower.endsWith('.ts') || lower.endsWith('.js') || lower.endsWith('.py')) {
    score += 5;
  }

  // Strongly boost root entry files
  if (ROOT_ENTRY_FILES.has(lower)) {
    score += 25;
  }

  // Boost high-priority API integration directories
  if (HIGH_PRIORITY_PATH_RE.test(lower)) {
    score += 15;
  } else if (/(^|\/)(src|integrations|app)\//.test(lower)) {
    score += 6;
  }

  // Strongly boost paths matching API keywords
  for (const kw of keywords) {
    if (lower.includes(kw)) {
      score += 20;
    }
  }

  // Strongly deprioritize non-integration / boilerplate / data / localization files
  if (LOW_PRIORITY_TERMS.some((term) => lower.includes(term))) {
    score -= 30;
  }

  // Mildly deprioritize tests, stories, examples, config files
  if (/(^|\/)(tests?|__tests__|spec|examples?|fixtures?|mocks?|stories)\//.test(lower)) {
    score -= 8;
  }
  if (/\.(test|spec|config)\./.test(lower)) {
    score -= 6;
  }

  // Prefer shallow well-organized files over deeply nested ones
  const depth = normalized.split('/').length;
  score -= Math.max(0, depth - 4);

  return score;
}

export function selectRelevantPaths(
  allPaths: string[],
  api: TargetApi,
  maxFiles: number = MAX_SELECTED_FILES,
  customChangelogText?: string
): string[] {
  const scored = allPaths
    .filter((p) => isSupportedSourceFile(p))
    .map((filePath) => ({
      filePath,
      score: scoreCandidatePath(filePath, api, customChangelogText),
    }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.filePath.length - b.filePath.length ||
        a.filePath.localeCompare(b.filePath)
    );

  return scored.slice(0, maxFiles).map((item) => item.filePath);
}

interface LineWindow {
  startLine: number; // 1-indexed
  endLine: number;   // 1-indexed
  ruleIds: Set<string>;
}

function mergeWindows(windows: LineWindow[]): LineWindow[] {
  if (windows.length === 0) return [];
  const sorted = [...windows].sort((a, b) => a.startLine - b.startLine);
  const merged: LineWindow[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = sorted[i];
    if (curr.startLine <= prev.endLine + 2) {
      prev.endLine = Math.max(prev.endLine, curr.endLine);
      for (const id of curr.ruleIds) prev.ruleIds.add(id);
    } else {
      merged.push(curr);
    }
  }
  return merged;
}

interface TextRange {
  start: number;
  end: number;
}

const JS_TS_EXT_RE = /\.(ts|tsx|js|jsx|mjs|cjs)$/i;
const JSX_EXT_RE = /\.(tsx|jsx)$/i;

const REGEX_PRECEDING_KEYWORDS = new Set<SyntaxKind>([
  SyntaxKind.ReturnKeyword,
  SyntaxKind.ThrowKeyword,
  SyntaxKind.CaseKeyword,
  SyntaxKind.DeleteKeyword,
  SyntaxKind.VoidKeyword,
  SyntaxKind.TypeOfKeyword,
  SyntaxKind.YieldKeyword,
  SyntaxKind.AwaitKeyword,
  SyntaxKind.InKeyword,
  SyntaxKind.InstanceOfKeyword,
  SyntaxKind.NewKeyword,
  SyntaxKind.OfKeyword,
  SyntaxKind.ElseKeyword,
  SyntaxKind.DoKeyword,
]);

const REGEX_PRECEDING_PUNCTUATION = new Set<SyntaxKind>([
  SyntaxKind.OpenParenToken,
  SyntaxKind.OpenBracketToken,
  SyntaxKind.OpenBraceToken,
  SyntaxKind.CommaToken,
  SyntaxKind.SemicolonToken,
  SyntaxKind.ColonToken,
  SyntaxKind.QuestionToken,
  SyntaxKind.ExclamationToken,
  SyntaxKind.TildeToken,
  SyntaxKind.AmpersandToken,
  SyntaxKind.AmpersandAmpersandToken,
  SyntaxKind.BarToken,
  SyntaxKind.BarBarToken,
  SyntaxKind.QuestionQuestionToken,
  SyntaxKind.CaretToken,
  SyntaxKind.PlusToken,
  SyntaxKind.MinusToken,
  SyntaxKind.AsteriskToken,
  SyntaxKind.AsteriskAsteriskToken,
  SyntaxKind.PercentToken,
  SyntaxKind.SlashToken,
  SyntaxKind.LessThanToken,
  SyntaxKind.LessThanEqualsToken,
  SyntaxKind.GreaterThanToken,
  SyntaxKind.GreaterThanEqualsToken,
  SyntaxKind.EqualsToken,
  SyntaxKind.EqualsEqualsToken,
  SyntaxKind.EqualsEqualsEqualsToken,
  SyntaxKind.ExclamationEqualsToken,
  SyntaxKind.ExclamationEqualsEqualsToken,
  SyntaxKind.EqualsGreaterThanToken,
  SyntaxKind.PlusEqualsToken,
  SyntaxKind.MinusEqualsToken,
  SyntaxKind.AsteriskEqualsToken,
  SyntaxKind.SlashEqualsToken,
  SyntaxKind.PercentEqualsToken,
  SyntaxKind.AmpersandEqualsToken,
  SyntaxKind.BarEqualsToken,
  SyntaxKind.CaretEqualsToken,
  SyntaxKind.QuestionQuestionEqualsToken,
  SyntaxKind.AmpersandAmpersandEqualsToken,
  SyntaxKind.BarBarEqualsToken,
]);

/**
 * Uses the installed TypeScript lexer/scanner (`typescript/ast`) to locate exact
 * single-line and multi-line comment ranges in JavaScript/TypeScript source text
 * while respecting string literals, template literals, and regex literals.
 * Returns null for Python or if tokenization fails so callers fall back safely.
 */
export function collectJsTsCommentRanges(content: string, filePath: string): TextRange[] | null {
  if (!JS_TS_EXT_RE.test(filePath)) {
    return null;
  }

  try {
    const languageVariant = JSX_EXT_RE.test(filePath)
      ? LanguageVariant.JSX
      : LanguageVariant.Standard;
    const scanner = createScanner(false, languageVariant, content);
    const comments: TextRange[] = [];
    const templateBraceStack: number[] = [];
    let canStartRegex = true;
    let guard = 0;
    const maxTokens = Math.max(10_000, content.length * 2);

    while (guard++ < maxTokens) {
      let token = scanner.scan();
      if (token === SyntaxKind.EndOfFile) {
        break;
      }

      if (
        token === SyntaxKind.SingleLineCommentTrivia ||
        token === SyntaxKind.MultiLineCommentTrivia
      ) {
        comments.push({
          start: scanner.getTokenStart(),
          end: scanner.getTokenEnd(),
        });
        continue;
      }

      if (
        token === SyntaxKind.NewLineTrivia ||
        token === SyntaxKind.WhitespaceTrivia ||
        token === SyntaxKind.ConflictMarkerTrivia
      ) {
        continue;
      }

      if (token === SyntaxKind.SlashToken && canStartRegex) {
        token = scanner.reScanSlashToken();
        canStartRegex = false;
        continue;
      }

      if (token === SyntaxKind.TemplateHead) {
        templateBraceStack.push(0);
        canStartRegex = true;
        continue;
      }

      if (token === SyntaxKind.OpenBraceToken) {
        if (templateBraceStack.length > 0) {
          templateBraceStack[templateBraceStack.length - 1]++;
        }
        canStartRegex = true;
        continue;
      }

      if (token === SyntaxKind.CloseBraceToken) {
        if (templateBraceStack.length > 0) {
          const top = templateBraceStack[templateBraceStack.length - 1];
          if (top === 0) {
            const rescanned = scanner.reScanTemplateToken(false);
            if (rescanned === SyntaxKind.TemplateTail) {
              templateBraceStack.pop();
              canStartRegex = false;
            } else {
              canStartRegex = true;
            }
            continue;
          }
          templateBraceStack[templateBraceStack.length - 1] = top - 1;
        }
        canStartRegex = true;
        continue;
      }

      canStartRegex =
        REGEX_PRECEDING_KEYWORDS.has(token) || REGEX_PRECEDING_PUNCTUATION.has(token);
    }

    return comments;
  } catch {
    return null;
  }
}

function isRangeFullyInsideComments(
  start: number,
  end: number,
  text: string,
  commentRanges: TextRange[]
): boolean {
  if (commentRanges.length === 0) {
    return false;
  }

  // Trim leading/trailing whitespace so leading indentation before a comment matches cleanly
  let s = start;
  let e = end;
  while (s < e && /\s/.test(text[s])) s++;
  while (e > s && /\s/.test(text[e - 1])) e--;
  if (s >= e) {
    return false;
  }

  // Fast binary search for the comment range that could contain `s`
  let lo = 0;
  let hi = commentRanges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const range = commentRanges[mid];
    if (range.end <= s) {
      lo = mid + 1;
    } else if (range.start > s) {
      hi = mid - 1;
    } else {
      return e <= range.end;
    }
  }

  return false;
}

export function extractSnippets(
  files: SourceFile[],
  rulePack: RulePack,
  maxTotalChars: number = MAX_SNIPPET_TOTAL_CHARS
): ExtractedSnippet[] {
  const snippets: ExtractedSnippet[] = [];
  let totalChars = 0;

  // Compile rule regexes safely once
  const compiledRules = rulePack.rules.map((rule) => ({
    rule,
    regexes: rule.patterns
      .map((p) => {
        try {
          return new RegExp(p.source, p.flags ?? '');
        } catch {
          return null;
        }
      })
      .filter((r): r is RegExp => r !== null),
  }));

  for (const file of files) {
    if (totalChars >= maxTotalChars) break;
    const content = file.content.slice(0, MAX_FILE_BYTES);
    const lines = content.split(/\r?\n/);
    const windows: LineWindow[] = [];
    // Collect JS/TS comment ranges; null for Python or scanner fallback
    const commentRanges = collectJsTsCommentRanges(content, file.path);

    // Multi-line check first for rules that span lines (e.g. Stripe checkout line_items)
    for (const { rule, regexes } of compiledRules) {
      for (const regex of regexes) {
        const globalRegex = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`);
        let match: RegExpExecArray | null;
        let safety = 0;
        while ((match = globalRegex.exec(content)) !== null && safety < 25) {
          safety++;
          const matchStart = match.index;
          const matchEnd = matchStart + match[0].length;
          if (
            commentRanges &&
            isRangeFullyInsideComments(matchStart, matchEnd, content, commentRanges)
          ) {
            if (match.index === globalRegex.lastIndex) {
              globalRegex.lastIndex++;
            }
            continue;
          }

          const lineIndex = content.slice(0, matchStart).split(/\r?\n/).length;
          const matchLineCount = match[0].split(/\r?\n/).length;
          const startLine = Math.max(1, lineIndex - 4);
          const endLine = Math.min(lines.length, lineIndex + matchLineCount + 5);
          windows.push({
            startLine,
            endLine,
            ruleIds: new Set([rule.id]),
          });
          if (match.index === globalRegex.lastIndex) {
            globalRegex.lastIndex++;
          }
        }
      }
    }

    const merged = mergeWindows(windows);
    if (merged.length > 0) {
      for (const win of merged) {
        const snippetText = lines.slice(win.startLine - 1, win.endLine).join('\n');
        if (totalChars + snippetText.length > maxTotalChars && snippets.length > 0) {
          break;
        }
        snippets.push({
          filePath: file.path,
          lineHint: win.startLine,
          endLineHint: win.endLine,
          matchedRuleIds: Array.from(win.ruleIds),
          snippet: snippetText,
          language: detectLanguage(file.path),
        });
        totalChars += snippetText.length;
      }
    } else if (rulePack.api === 'Custom Changelog Text' && snippets.length < 4) {
      // For custom changelog text, include bounded head of relevant files so Gemini can evaluate semantic matches
      const preview = lines.slice(0, Math.min(lines.length, 60)).join('\n');
      if (preview.trim().length > 0 && totalChars + preview.length <= maxTotalChars) {
        snippets.push({
          filePath: file.path,
          lineHint: 1,
          endLineHint: Math.min(lines.length, 60),
          matchedRuleIds: [],
          snippet: preview,
          language: detectLanguage(file.path),
        });
        totalChars += preview.length;
      }
    }
  }

  return snippets;
}

export interface SampleRepoData {
  repo: string;
  targetApi: TargetApi;
  files: SourceFile[];
  summary: string;
}

export function getSampleOutdatedRepo(targetApi: TargetApi = 'OpenAI'): SampleRepoData {
  switch (targetApi) {
    case 'Stripe':
      return {
        repo: 'sample/outdated-stripe-billing',
        targetApi: 'Stripe',
        summary: 'Sample snippet containing legacy Stripe Charges, upcoming invoice preview, and pinned API version usage.',
        files: [
          {
            path: 'src/billing/charge.ts',
            size: 640,
            content: `import Stripe from 'stripe';

export const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: '2022-11-15',
});

export async function chargeCustomer(customerId: string, amountCents: number) {
  const charge = await stripe.charges.create({
    amount: amountCents,
    currency: 'usd',
    customer: customerId,
    description: 'Monthly subscription invoice',
  });
  return charge;
}

export async function previewNextInvoice(customerId: string, subscriptionId: string) {
  return stripe.invoices.retrieveUpcoming({
    customer: customerId,
    subscription: subscriptionId,
  });
}`,
          },
        ],
      };

    case 'Twilio':
      return {
        repo: 'sample/outdated-twilio-alerts',
        targetApi: 'Twilio',
        summary: 'Sample snippet containing removed Twilio TwimlResponse, deprecated sms.messages, and plain HTTP callback.',
        files: [
          {
            path: 'src/messaging/alerts.ts',
            size: 590,
            content: `import twilio from 'twilio';

const client = new twilio.RestClient(
  process.env.TWILIO_ACCOUNT_SID,
  process.env.TWILIO_AUTH_TOKEN
);

export async function sendAlert(to: string, body: string) {
  return client.sms.messages.create({
    to,
    from: process.env.TWILIO_PHONE_NUMBER,
    body,
    statusCallback: 'http://alerts.example.com/webhooks/twilio',
  });
}

export function buildReplyXml(text: string): string {
  const twiml = new twilio.TwimlResponse();
  twiml.message(text);
  return twiml.toString();
}`,
          },
        ],
      };

    case 'Custom Changelog Text':
      return {
        repo: 'sample/outdated-payments-sdk',
        targetApi: 'Custom Changelog Text',
        summary: 'Sample snippet demonstrating custom deprecation scanning against user-supplied release notes.',
        files: [
          {
            path: 'src/clients/acme.ts',
            size: 460,
            content: `import { AcmeClient } from 'acme-sdk';

const acme = new AcmeClient({ apiKey: process.env.ACME_API_KEY });

export async function fetchOrders(accountId: string) {
  return acme.orders.listLegacy({
    accountId,
    include_archived: true,
  });
}`,
          },
        ],
      };

    case 'MCP / Agent Tools':
      return {
        repo: 'sample/mcp-tool-server',
        targetApi: 'MCP / Agent Tools',
        summary: 'Sample MCP tool definition and caller snippet illustrating schema, required-parameter, and content-block compatibility risk checks.',
        files: [
          {
            path: 'src/mcp/tools.ts',
            size: 680,
            content: `export const weatherTool = {
  name: 'get_weather',
  inputSchema: {
    type: 'object',
    properties: {
      city: { type: 'string' },
      units: { type: 'string' },
    },
    required: ['city'],
    additionalProperties: false,
  },
};

export async function runWeatherTool(client: { callTool: (args: unknown) => Promise<{ content: Array<{ type: string; text?: string }>; structuredContent?: unknown }> }) {
  const result = await client.callTool({
    name: 'get_weather',
    arguments: { city: 'Seattle', units: 'metric' },
  });
  return {
    text: result.content[0]?.text ?? '',
    structuredContent: result.structuredContent,
  };
}`,
          },
        ],
      };

    case 'OpenAI':
    default:
      return {
        repo: 'sample/outdated-openai-service',
        targetApi: 'OpenAI',
        summary: 'Sample snippet containing removed openai-node v3 classes, retired completion model IDs, and legacy function_call syntax.',
        files: [
          {
            path: 'src/ai/summarize.ts',
            size: 720,
            content: `import { Configuration, OpenAIApi } from 'openai';

const configuration = new Configuration({
  apiKey: process.env.OPENAI_API_KEY,
});

const openai = new OpenAIApi(configuration);

export async function summarizeTicket(ticketText: string): Promise<string> {
  const completion = await openai.createCompletion({
    model: 'text-davinci-003',
    prompt: \`Summarize this support ticket in two sentences:\\n\${ticketText}\`,
    max_tokens: 180,
  });

  return completion.data.choices[0]?.text?.trim() ?? '';
}

export async function classifyPriority(subject: string) {
  const response = await openai.createChatCompletion({
    model: 'gpt-3.5-turbo-0613',
    messages: [{ role: 'user', content: subject }],
    functions: [
      {
        name: 'set_priority',
        parameters: {
          type: 'object',
          properties: { level: { type: 'string', enum: ['low', 'high'] } },
          required: ['level'],
        },
      },
    ],
    function_call: { name: 'set_priority' },
  });

  return response.data.choices[0]?.message?.function_call;
}`,
          },
        ],
      };
  }
}

export const SAMPLE_CUSTOM_CHANGELOG = `Breaking changes in acme-sdk v3.0:
- Removed \`acme.orders.listLegacy()\` — replace with \`acme.orders.list()\`.
- Renamed parameter \`include_archived\` to \`status: "all"\`.`;
