import type { DriftRule, RulePack } from '../types.ts';

export const OPENAI_SOURCE_URL = 'https://platform.openai.com/docs/deprecations';
export const OPENAI_RULES_VERSION = '2025.06-catalog';

export const OPENAI_RULES: DriftRule[] = [
  {
    id: 'openai-node-v3-client',
    api: 'OpenAI',
    title: 'Removed OpenAI Node SDK v3 Configuration / OpenAIApi classes',
    description:
      'openai-node v4+ removed Configuration and OpenAIApi exports in favor of a single default OpenAI client instance.',
    severity: 'critical',
    sourceUrl: 'https://github.com/openai/openai-node/discussions/217',
    version: 'openai-node v4+',
    publishedAt: '2023-08-14',
    patterns: [
      { source: '\\bnew\\s+Configuration\\s*\\(' },
      { source: '\\bnew\\s+OpenAIApi\\s*\\(' },
      { source: 'import\\s*\\{[^}]*\\b(Configuration|OpenAIApi)\\b[^}]*\\}\\s*from\\s*[\'"]openai[\'"]' },
    ],
    replacementGuidance:
      'Replace Configuration and OpenAIApi with `import OpenAI from "openai"; const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });`.',
    exampleOld:
      'import { Configuration, OpenAIApi } from "openai";\nconst configuration = new Configuration({ apiKey: process.env.OPENAI_API_KEY });\nconst openai = new OpenAIApi(configuration);',
    exampleNew:
      'import OpenAI from "openai";\nconst openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });',
    testHint: 'Verify OpenAI client initializes with apiKey and exposes chat.completions.create.',
  },
  {
    id: 'openai-node-v3-methods',
    api: 'OpenAI',
    title: 'Removed v3 createChatCompletion / createCompletion methods',
    description:
      'Legacy methods createChatCompletion and createCompletion were replaced by namespaced methods chat.completions.create and completions.create.',
    severity: 'critical',
    sourceUrl: 'https://github.com/openai/openai-node/discussions/217',
    version: 'openai-node v4+',
    publishedAt: '2023-08-14',
    patterns: [
      { source: '\\.createChatCompletion\\s*\\(' },
      { source: '\\.createCompletion\\s*\\(' },
      { source: '\\.createEmbedding\\s*\\(' },
      { source: '\\.createImage\\s*\\(' },
    ],
    replacementGuidance:
      'Switch to `openai.chat.completions.create(...)`, `openai.embeddings.create(...)`, or `openai.images.generate(...)`, and read `response.choices` directly instead of `response.data.choices`.',
    testHint: 'Mock chat.completions.create and assert the response text is read from completion.choices[0].message.content.',
  },
  {
    id: 'openai-python-v0-methods',
    api: 'OpenAI',
    title: 'Removed openai-python v0 module-level create calls',
    description:
      'openai-python v1.0 removed openai.ChatCompletion.create, openai.Completion.create, and openai.Embedding.create module-level helpers.',
    severity: 'critical',
    sourceUrl: 'https://github.com/openai/openai-python/discussions/742',
    version: 'openai-python v1+',
    publishedAt: '2023-11-06',
    patterns: [
      { source: '\\bopenai\\.ChatCompletion\\.create\\s*\\(' },
      { source: '\\bopenai\\.Completion\\.create\\s*\\(' },
      { source: '\\bopenai\\.Embedding\\.create\\s*\\(' },
      { source: '\\bopenai\\.api_key\\s*=' },
    ],
    replacementGuidance:
      'Instantiate `client = OpenAI(api_key=os.environ["OPENAI_API_KEY"])` and call `client.chat.completions.create(...)` or `client.embeddings.create(...)`.',
    testHint: 'Patch OpenAI client instance and verify chat.completions.create is invoked with model and messages.',
  },
  {
    id: 'openai-deprecated-completion-models',
    api: 'OpenAI',
    title: 'Retired legacy Completions and Edit model IDs',
    description:
      'Models including text-davinci-003, text-davinci-002, code-davinci-002, and text-davinci-edit-001 have been shut down and return HTTP 404.',
    severity: 'critical',
    sourceUrl: 'https://platform.openai.com/docs/deprecations',
    version: '2024-01-04 shut down',
    publishedAt: '2024-01-04',
    patterns: [
      { source: '[\'"](text-davinci-00[123]|code-davinci-002|text-davinci-edit-001|curie|babbage|davinci)[\'"]' },
    ],
    replacementGuidance:
      'Migrate to a supported chat or responses model such as `gpt-4o-mini` or `gpt-4.1-mini` using the Chat Completions or Responses API.',
    testHint: 'Assert request payload uses a non-deprecated model ID and messages array.',
  },
  {
    id: 'openai-retired-chat-snapshots',
    api: 'OpenAI',
    title: 'Retired legacy GPT-3.5 / GPT-4 snapshot identifiers',
    description:
      'Dated snapshots gpt-3.5-turbo-0301, gpt-3.5-turbo-0613, gpt-4-0314, gpt-4-0613, and gpt-4-vision-preview are deprecated or shut down.',
    severity: 'high',
    sourceUrl: 'https://platform.openai.com/docs/deprecations',
    version: '2024-09 to 2025-06',
    publishedAt: '2025-01-01',
    patterns: [
      { source: '[\'"](gpt-3\\.5-turbo-(0301|0613|16k-0613)|gpt-4-(0314|0613|vision-preview|32k-0314))[\'"]' },
    ],
    replacementGuidance:
      'Update to a currently supported model family such as `gpt-4o`, `gpt-4o-mini`, or a current pinned snapshot listed on the OpenAI deprecations page.',
    testHint: 'Verify configured model identifier matches an approved current model.',
  },
  {
    id: 'openai-deprecated-functions-param',
    api: 'OpenAI',
    title: 'Deprecated functions / function_call parameters',
    description:
      'The `functions` and `function_call` request parameters are deprecated in favor of `tools` and `tool_choice`, which support parallel tool calls.',
    severity: 'medium',
    sourceUrl: 'https://platform.openai.com/docs/guides/function-calling',
    version: 'Chat Completions API',
    publishedAt: '2023-11-06',
    patterns: [
      { source: '\\bfunction_call\\s*[:=]' },
      { source: '\\bfunctions\\s*:\\s*\\[' },
      { source: '[\'"]functions[\'"]\\s*:' },
    ],
    replacementGuidance:
      'Wrap each function definition inside `tools: [{ type: "function", function: { ... } }]` and replace `function_call` with `tool_choice`.',
    testHint: 'Verify payload defines `tools` entries with `type: "function"` and reads `message.tool_calls`.',
  },
  {
    id: 'openai-assistants-v1-header',
    api: 'OpenAI',
    title: 'Deprecated Assistants API v1 beta header',
    description:
      'OpenAI-Beta: assistants=v1 has been retired in favor of assistants=v2 (and newer migrations should evaluate the Responses API).',
    severity: 'high',
    sourceUrl: 'https://platform.openai.com/docs/assistants/migration',
    version: 'Assistants v2',
    publishedAt: '2024-04-17',
    patterns: [
      { source: 'assistants\\s*=\\s*v1', flags: 'i' },
      { source: 'openai-beta[\'"]?\\s*[:=]\\s*[\'"]assistants=v1[\'"]', flags: 'i' },
    ],
    replacementGuidance:
      'Update the header to `OpenAI-Beta: assistants=v2` and migrate any `file_ids` fields to `tool_resources`, or migrate to the Responses API.',
    testHint: 'Assert HTTP headers no longer send assistants=v1.',
  },
  {
    id: 'openai-legacy-response-data-access',
    api: 'OpenAI',
    title: 'Legacy Axios response.data.choices access pattern',
    description:
      'openai-node v4+ unwraps HTTP responses directly, so accessing completion.data.choices throws TypeError at runtime.',
    severity: 'high',
    sourceUrl: 'https://github.com/openai/openai-node/discussions/217',
    version: 'openai-node v4+',
    publishedAt: '2023-08-14',
    patterns: [
      { source: '\\b(completion|chatCompletion|response|res)\\.data\\.choices\\b' },
      { source: '\\bcreateEdit\\s*\\(' },
    ],
    replacementGuidance:
      'Read `completion.choices[0]?.message?.content` directly without the `.data` wrapper.',
    testHint: 'Assert handler reads from `choices[0].message.content` when given a v4-shaped response object.',
  },
];

export function getOpenAIRulePack(): RulePack {
  return {
    api: 'OpenAI',
    version: OPENAI_RULES_VERSION,
    retrievedAt: new Date().toISOString().slice(0, 10),
    sourceUrl: OPENAI_SOURCE_URL,
    sourceMode: 'versioned-catalog',
    notice:
      'Using Mendspec versioned OpenAI migration rules (sourced from official OpenAI deprecations and SDK migration guides).',
    rules: OPENAI_RULES,
  };
}
