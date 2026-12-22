import type { DriftRule, RulePack } from '../types.ts';

export const STRIPE_SOURCE_URL = 'https://docs.stripe.com/upgrades';
export const STRIPE_RULES_VERSION = '2025.03-basil-catalog';

export const STRIPE_RULES: DriftRule[] = [
  {
    id: 'stripe-legacy-charges-api',
    api: 'Stripe',
    title: 'Legacy Charges API (charges.create) instead of PaymentIntents',
    description:
      'Direct charges.create integrations do not support Strong Customer Authentication (SCA / 3DS2) or modern payment methods; Stripe recommends PaymentIntents.',
    severity: 'high',
    sourceUrl: 'https://docs.stripe.com/payments/payment-intents/migration/charges',
    version: 'PaymentIntents API',
    publishedAt: '2024-01-01',
    patterns: [
      { source: '\\bstripe\\.charges\\.create\\s*\\(' },
      { source: '\\bCharge\\.create\\s*\\(' },
      { source: '\\bcharges\\.create\\s*\\(' },
    ],
    replacementGuidance:
      'Migrate to `stripe.paymentIntents.create({ amount, currency, payment_method_types: ... })` or `automatic_payment_methods: { enabled: true }` and handle client confirmation.',
    testHint: 'Verify payment flow calls stripe.paymentIntents.create with amount, currency, and automatic_payment_methods.',
  },
  {
    id: 'stripe-legacy-sources-api',
    api: 'Stripe',
    title: 'Deprecated Sources API (sources.create / createSource)',
    description:
      'Stripe deprecated the Sources API in favor of PaymentMethods and SetupIntents for reusable payment details.',
    severity: 'high',
    sourceUrl: 'https://docs.stripe.com/payments/payment-methods/transition',
    version: 'PaymentMethods API',
    publishedAt: '2024-03-01',
    patterns: [
      { source: '\\bstripe\\.sources\\.create\\s*\\(' },
      { source: '\\bcustomers\\.createSource\\s*\\(' },
      { source: '\\bSource\\.create\\s*\\(' },
    ],
    replacementGuidance:
      'Replace `sources.create` and `customers.createSource` with `stripe.paymentMethods.create` / `attach` or a `SetupIntent`.',
    testHint: 'Assert PaymentMethods attach or SetupIntent creation is invoked instead of createSource.',
  },
  {
    id: 'stripe-invoices-retrieve-upcoming',
    api: 'Stripe',
    title: 'Removed invoices.retrieveUpcoming in API 2025-03-31.basil',
    description:
      'Starting with API version 2025-03-31.basil, GET /v1/invoices/upcoming (`invoices.retrieveUpcoming`) is replaced by `invoices.createPreview`.',
    severity: 'critical',
    sourceUrl: 'https://docs.stripe.com/changelog/basil',
    version: '2025-03-31.basil',
    publishedAt: '2025-03-31',
    patterns: [
      { source: '\\binvoices\\.retrieveUpcoming\\s*\\(' },
      { source: '\\bInvoice\\.upcoming\\s*\\(' },
      { source: '/v1/invoices/upcoming\\b' },
    ],
    replacementGuidance:
      'Replace `stripe.invoices.retrieveUpcoming(...)` with `stripe.invoices.createPreview({ customer, subscription, ... })`.',
    testHint: 'Mock stripe.invoices.createPreview and verify preview invoice parameters are passed accurately.',
  },
  {
    id: 'stripe-outdated-api-version',
    api: 'Stripe',
    title: 'Outdated pinned Stripe apiVersion header',
    description:
      'Pinning an older Stripe API version (2019–2023) keeps integrations on deprecated schemas and delays breaking-change adoption.',
    severity: 'medium',
    sourceUrl: 'https://docs.stripe.com/upgrades',
    version: 'API Version Upgrades',
    publishedAt: '2025-03-31',
    patterns: [
      { source: 'apiVersion[\'"]?\\s*[:=]\\s*[\'"](201[89]|202[0-3])-\\d{2}-\\d{2}' },
      { source: 'api_version\\s*=\\s*[\'"](201[89]|202[0-3])-\\d{2}-\\d{2}' },
    ],
    replacementGuidance:
      'Review breaking changes between the pinned version and the latest supported Stripe API version, then update `apiVersion` after verifying webhooks and object shapes.',
    testHint: 'Verify Stripe client initializes with a current apiVersion matching test fixtures.',
  },
  {
    id: 'stripe-deprecated-plans-api',
    api: 'Stripe',
    title: 'Legacy Plans API (plans.create) instead of Prices API',
    description:
      'The Prices API supersedes the legacy Plans API for subscription billing, tiered pricing, and multi-currency catalogs.',
    severity: 'medium',
    sourceUrl: 'https://docs.stripe.com/billing/prices-guide',
    version: 'Prices API',
    publishedAt: '2023-06-01',
    patterns: [
      { source: '\\bstripe\\.plans\\.create\\s*\\(' },
      { source: '\\bPlan\\.create\\s*\\(' },
    ],
    replacementGuidance:
      'Use `stripe.prices.create({ unit_amount, currency, recurring: { interval }, product })` instead of `stripe.plans.create`.',
    testHint: 'Assert billing setup creates a Price object with recurring interval and unit_amount.',
  },
  {
    id: 'stripe-checkout-legacy-line-items',
    api: 'Stripe',
    title: 'Removed Checkout Session line_items amount/currency fields',
    description:
      'Legacy inline line item fields (`name`, `amount`, `currency`) were removed from Checkout Sessions in favor of `price` or `price_data`.',
    severity: 'high',
    sourceUrl: 'https://docs.stripe.com/api/checkout/sessions/create',
    version: 'Checkout Sessions v2',
    publishedAt: '2022-08-01',
    patterns: [
      { source: 'checkout\\.sessions\\.create\\s*\\([\\s\\S]{0,240}\\bamount\\s*:' },
    ],
    replacementGuidance:
      'Replace inline `name`, `amount`, and `currency` inside `line_items` with `price_data: { currency, unit_amount, product_data: { name } }` or a pre-created `price` ID.',
    testHint: 'Validate every Checkout line_item includes `price` or `price_data.unit_amount`.',
  },
  {
    id: 'stripe-raw-card-tokenization',
    api: 'Stripe',
    title: 'Server-side raw card tokenization via tokens.create',
    description:
      'Handling raw card numbers server-side via `tokens.create({ card: ... })` expands PCI scope and is discouraged in favor of Stripe Elements or Checkout.',
    severity: 'critical',
    sourceUrl: 'https://docs.stripe.com/security/guide',
    version: 'PCI / Security Guide',
    publishedAt: '2024-01-01',
    patterns: [
      { source: '\\btokens\\.create\\s*\\(\\s*\\{[\\s\\S]{0,120}\\bcard\\s*:' },
      { source: '\\bToken\\.create\\s*\\(\\s*card\\s*=' },
    ],
    replacementGuidance:
      'Tokenize cards client-side with Stripe Elements (`stripe.createPaymentMethod`) or redirect to Stripe Checkout so raw PAN data never reaches your server.',
    testHint: 'Confirm server endpoint accepts a paymentMethodId token instead of raw card fields.',
  },
  {
    id: 'stripe-default-source-subscription',
    api: 'Stripe',
    title: 'Legacy default_source usage on subscriptions',
    description:
      'Modern PaymentMethods-based subscriptions should use `default_payment_method` rather than legacy `default_source`.',
    severity: 'medium',
    sourceUrl: 'https://docs.stripe.com/billing/subscriptions/migration',
    version: 'Subscriptions Billing',
    publishedAt: '2023-01-01',
    patterns: [
      { source: '\\bdefault_source\\b' },
    ],
    replacementGuidance:
      'Replace `default_source` references with `default_payment_method` when creating or updating subscriptions.',
    testHint: 'Verify subscription payload passes `default_payment_method`.',
  },
];

export function getStripeRulePack(): RulePack {
  return {
    api: 'Stripe',
    version: STRIPE_RULES_VERSION,
    retrievedAt: new Date().toISOString().slice(0, 10),
    sourceUrl: STRIPE_SOURCE_URL,
    sourceMode: 'versioned-catalog',
    notice:
      'Using Mendspec versioned Stripe migration rules (sourced from official Stripe upgrade guides and API changelogs).',
    rules: STRIPE_RULES,
  };
}
