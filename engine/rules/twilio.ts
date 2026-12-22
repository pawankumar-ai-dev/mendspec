import type { DriftRule, RulePack } from '../types.ts';

export const TWILIO_SOURCE_URL = 'https://www.twilio.com/en-us/changelog';
export const TWILIO_RULES_VERSION = '2025.05-catalog';

export const TWILIO_RULES: DriftRule[] = [
  {
    id: 'twilio-legacy-twiml-response',
    api: 'Twilio',
    title: 'Removed twilio.TwimlResponse constructor',
    description:
      'twilio-node v3+ removed `new twilio.TwimlResponse()` in favor of typed `VoiceResponse` and `MessagingResponse` classes.',
    severity: 'critical',
    sourceUrl: 'https://www.twilio.com/docs/voice/twiml',
    version: 'twilio-node v3+',
    publishedAt: '2023-01-01',
    patterns: [
      { source: '\\bnew\\s+twilio\\.TwimlResponse\\s*\\(' },
      { source: '\\bTwimlResponse\\s*\\(' },
    ],
    replacementGuidance:
      'Use `new twilio.twiml.VoiceResponse()` for voice webhooks or `new twilio.twiml.MessagingResponse()` for SMS/MMS webhooks.',
    testHint: 'Verify generated TwiML XML begins with <Response> and contains expected <Message> or <Say> nodes.',
  },
  {
    id: 'twilio-legacy-sms-messages',
    api: 'Twilio',
    title: 'Deprecated client.sms.messages namespace',
    description:
      'The nested `sms.messages.create` / `sendMessage` helper was replaced by the unified `client.messages.create(...)` REST resource.',
    severity: 'critical',
    sourceUrl: 'https://www.twilio.com/docs/messaging/api/message-resource',
    version: 'Messaging REST API',
    publishedAt: '2023-01-01',
    patterns: [
      { source: '\\.sms\\.messages\\.(create|post)\\s*\\(' },
      { source: '\\.sendMessage\\s*\\(' },
    ],
    replacementGuidance:
      'Replace `client.sms.messages.create(...)` with `client.messages.create({ to, from, body })`.',
    testHint: 'Mock client.messages.create and verify to, from, and body parameters are passed.',
  },
  {
    id: 'twilio-verify-v1',
    api: 'Twilio',
    title: 'Deprecated Verify v1 endpoint / service client',
    description:
      'Verify integrations should target the v2 namespace (`client.verify.v2.services(...)`) instead of legacy unversioned `client.verify.services(...)`.',
    severity: 'high',
    sourceUrl: 'https://www.twilio.com/docs/verify/api',
    version: 'Verify v2',
    publishedAt: '2023-05-01',
    patterns: [
      { source: '\\.verify\\.services\\s*\\(' },
      { source: '\\.verify\\.services\\.list\\s*\\(' },
    ],
    replacementGuidance:
      'Update calls to `client.verify.v2.services(serviceSid).verifications.create(...)` and `verificationChecks.create(...)`.',
    testHint: 'Assert verification creation routes through verify.v2.services.',
  },
  {
    id: 'twilio-insecure-status-callback',
    api: 'Twilio',
    title: 'Plain HTTP statusCallback webhook URL',
    description:
      'Using http:// for Twilio `statusCallback` or webhook URLs exposes request payloads and signature metadata to interception.',
    severity: 'high',
    sourceUrl: 'https://www.twilio.com/docs/usage/security',
    version: 'Security Best Practices',
    publishedAt: '2024-01-01',
    patterns: [
      { source: 'statusCallback[\'"]?\\s*[:=]\\s*[\'"]http://' },
      { source: 'status_callback\\s*=\\s*[\'"]http://' },
    ],
    replacementGuidance:
      'Use an `https://` endpoint for `statusCallback` and validate the `X-Twilio-Signature` header on incoming webhook requests.',
    testHint: 'Verify statusCallback URL uses https:// protocol.',
  },
  {
    id: 'twilio-legacy-rest-client-ctor',
    api: 'Twilio',
    title: 'Deprecated twilio.RestClient constructor pattern',
    description:
      'Legacy Node code calling `new twilio.RestClient(sid, token)` should import and call the default `twilio(accountSid, authToken)` factory or `Twilio` named export.',
    severity: 'medium',
    sourceUrl: 'https://www.twilio.com/docs/libraries/node',
    version: 'twilio-node v4/v5',
    publishedAt: '2024-02-01',
    patterns: [
      { source: '\\bnew\\s+twilio\\.RestClient\\s*\\(' },
    ],
    replacementGuidance:
      'Replace `new twilio.RestClient(sid, token)` with `twilio(apiKeySid, apiKeySecret, { accountSid })` or `import Twilio from "twilio"; Twilio(sid, token)`.',
    testHint: 'Assert Twilio client factory receives credentials cleanly from environment variables.',
  },
  {
    id: 'twilio-legacy-autopilot',
    api: 'Twilio',
    title: 'End-of-life Twilio Autopilot / Notify references',
    description:
      'Twilio Autopilot and Programmable Notify reached end-of-life and requests fail or no longer receive platform support.',
    severity: 'critical',
    sourceUrl: 'https://www.twilio.com/en-us/changelog',
    version: 'EOL Notice',
    publishedAt: '2023-08-25',
    patterns: [
      { source: '\\.autopilot\\.assistants\\b' },
      { source: '\\.notify\\.services\\b' },
      { source: '\\.notify\\.v1\\.services\\b' },
    ],
    replacementGuidance:
      'Remove references to retired Autopilot/Notify services and migrate messaging broadcasts to the Messaging API or Conversations API.',
    testHint: 'Ensure no outbound calls reference autopilot or notify service resources.',
  },
  {
    id: 'twilio-legacy-python-rest-client',
    api: 'Twilio',
    title: 'Deprecated twilio-python v5 TwilioRestClient import',
    description:
      'twilio-python v6+ replaced `TwilioRestClient` with `from twilio.rest import Client`.',
    severity: 'critical',
    sourceUrl: 'https://www.twilio.com/docs/libraries/python',
    version: 'twilio-python v6+',
    publishedAt: '2023-01-01',
    patterns: [
      { source: '\\bTwilioRestClient\\b' },
    ],
    replacementGuidance:
      'Replace `from twilio.rest import TwilioRestClient` with `from twilio.rest import Client`.',
    testHint: 'Verify client module imports twilio.rest.Client.',
  },
];

export function getTwilioRulePack(): RulePack {
  return {
    api: 'Twilio',
    version: TWILIO_RULES_VERSION,
    retrievedAt: new Date().toISOString().slice(0, 10),
    sourceUrl: TWILIO_SOURCE_URL,
    sourceMode: 'versioned-catalog',
    notice:
      'Using Mendspec versioned Twilio migration rules (sourced from official Twilio changelog and SDK docs).',
    rules: TWILIO_RULES,
  };
}
