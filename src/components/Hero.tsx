import { Loader2, FileCode2, Play } from 'lucide-react';
import type { FormEvent } from 'react';
import { buildUnifiedDiff } from '../../engine/fixer.ts';
import type { ScanResponse, TargetApi } from '../../engine/types.ts';
import { ApiSelector } from './ApiSelector.tsx';
import { PipelineDiagram, type PipelineMetrics } from './PipelineDiagram.tsx';
import { RepositoryInput } from './RepositoryInput.tsx';

interface HeroProps {
  repoUrl: string;
  onRepoUrlChange: (value: string) => void;
  targetApi: TargetApi;
  onTargetApiChange: (api: TargetApi) => void;
  customChangelogText: string;
  onCustomChangelogChange: (value: string) => void;
  sampleMode: boolean;
  isScanning: boolean;
  error: string | null;
  onSubmitScan: (e: FormEvent) => void;
  onLoadSample: () => void;
  onClearSample: () => void;
  pipelineMetrics?: PipelineMetrics | null;
  scanResult?: ScanResponse | null;
}

interface PreviewExample {
  filePath: string;
  line: number;
  removed: string;
  added: string;
  action: string;
}

const SAMPLE_PREVIEW_EXAMPLES: Record<TargetApi, PreviewExample> = {
  OpenAI: {
    filePath: 'src/ai/summarize.ts',
    line: 10,
    removed: "openai.createCompletion({ model: 'text-davinci-003' })",
    added: "openai.chat.completions.create({ model: 'gpt-4o-mini' })",
    action: 'Replace removed v3 completion call with chat completions.',
  },
  Stripe: {
    filePath: 'src/billing/charge.ts',
    line: 12,
    removed: 'stripe.charges.create({ amount, currency })',
    added: 'stripe.paymentIntents.create({ amount, currency })',
    action: 'Migrate legacy Charges API call to Payment Intents.',
  },
  Twilio: {
    filePath: 'src/messaging/alerts.ts',
    line: 9,
    removed: 'client.sms.messages.create({ to, from, body })',
    added: 'client.messages.create({ to, from, body })',
    action: 'Replace deprecated sms.messages helper with client.messages.',
  },
  'MCP / Agent Tools': {
    filePath: 'src/mcp/tools.ts',
    line: 2,
    removed: "required: ['city']",
    added: "required: ['city', 'units']",
    action: 'Review tool schema required-parameter compatibility.',
  },
  'Custom Changelog Text': {
    filePath: 'src/clients/acme.ts',
    line: 6,
    removed: 'acme.orders.listLegacy({ accountId })',
    added: 'acme.orders.list({ accountId })',
    action: 'Matches pasted changelog rule for deprecated listLegacy().',
  },
};

function getCompactDiffLines(oldCode: string, newCode: string): {
  removed: string;
  added: string;
} {
  const lines = buildUnifiedDiff(oldCode, newCode);
  const removed =
    lines.find((l) => l.type === 'removed' && l.content.trim())?.content.trim() ??
    oldCode.split(/\r?\n/).find((l) => l.trim())?.trim() ??
    '';
  const added =
    lines.find((l) => l.type === 'added' && l.content.trim())?.content.trim() ??
    newCode.split(/\r?\n/).find((l) => l.trim())?.trim() ??
    '';
  return { removed, added };
}

export function Hero({
  repoUrl,
  onRepoUrlChange,
  targetApi,
  onTargetApiChange,
  customChangelogText,
  onCustomChangelogChange,
  sampleMode,
  isScanning,
  error,
  onSubmitScan,
  onLoadSample,
  onClearSample,
  pipelineMetrics,
  scanResult,
}: HeroProps) {
  const example = SAMPLE_PREVIEW_EXAMPLES[targetApi];
  const hasRealScan = !isScanning && Boolean(scanResult);
  const firstFinding = hasRealScan && scanResult && scanResult.findings.length > 0
    ? scanResult.findings[0]
    : null;
  const coverage = scanResult?.meta?.coverage;
  const scannedFiles = coverage?.filesScanned ?? scanResult?.meta?.filesScanned ?? 0;
  const matchedCandidates =
    coverage?.eligibleSourceCandidates ?? coverage?.selectedCandidates ?? scannedFiles;
  const isPartialZero =
    Boolean(scanResult) &&
    scanResult!.findings.length === 0 &&
    ((coverage?.failedFetches ?? 0) > 0 ||
      (coverage?.unscannedDueToLimit ?? 0) > 0 ||
      Boolean(coverage?.truncatedTree));

  const previewBadge = isScanning
    ? 'SCANNING'
    : hasRealScan && scanResult
      ? scanResult.meta?.isSample
        ? 'SAMPLE MODE'
        : isPartialZero
          ? 'PARTIAL SCAN'
          : 'SCAN RESULT'
      : 'SAMPLE PREVIEW';

  const previewRepoLabel = isScanning
    ? repoUrl.trim() || targetApi
    : hasRealScan && scanResult
      ? scanResult.repo
      : 'example/api-service';

  const previewApiLabel = hasRealScan && scanResult ? scanResult.targetApi : targetApi;

  const liveDiff = firstFinding
    ? getCompactDiffLines(firstFinding.oldCode, firstFinding.newCode)
    : null;

  return (
    <section
      id="top"
      className="max-w-[1440px] w-full mx-auto px-5 sm:px-8 lg:px-10 scroll-mt-24 pb-12 pt-14 md:pb-14 md:pt-20 lg:pt-24"
    >
      <div className="w-full text-center">
        <h1 className="font-normal tracking-[-0.03em] text-[#000000] text-[clamp(1.75rem,3.3vw,3.1rem)] leading-[1.12] lg:whitespace-nowrap text-center">
          Catch API drift before it breaks production.
        </h1>
        <p className="text-[15px] sm:text-[17px] font-normal text-[#52525B] max-w-3xl mx-auto mt-3.5">
          Scan your repository for outdated API integrations, discover breaking changes, and
          generate clean, review-ready Pull Requests automatically.
        </p>
      </div>

      <div className="mt-10 grid grid-cols-1 gap-6 md:mt-12 lg:grid-cols-12 lg:items-stretch">
        <form
          onSubmit={onSubmitScan}
          noValidate
          className="w-full rounded-[2px] border border-[#E4E4E7] bg-[#FFFFFF] p-4 sm:p-6 md:p-8 lg:col-span-7"
        >
          <div className="space-y-6">
            <RepositoryInput
              value={repoUrl}
              onChange={onRepoUrlChange}
              sampleMode={sampleMode}
              disabled={isScanning}
            />

            <ApiSelector
              selectedApi={targetApi}
              onSelect={onTargetApiChange}
              disabled={isScanning}
            />

            {targetApi === 'Custom Changelog Text' && (
              <div className="space-y-2">
                <label
                  htmlFor="custom-changelog-input"
                  className="block text-xs font-medium text-[#52525B]"
                >
                  Custom changelog or migration documentation
                </label>
                <textarea
                  id="custom-changelog-input"
                  rows={5}
                  disabled={isScanning}
                  value={customChangelogText}
                  onChange={(e) => onCustomChangelogChange(e.target.value)}
                  placeholder="Paste API release notes, breaking changes, deprecation notices, or custom migration documentation..."
                  className="w-full rounded-[2px] border border-[#E4E4E7] bg-[#FAFAFA] px-3.5 py-3 font-mono text-xs leading-relaxed text-black placeholder:text-[#52525B] transition-colors focus:border-black focus:bg-white focus:outline-none focus-visible:ring-1 focus-visible:ring-black disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
            )}

            {sampleMode && (
              <div className="flex flex-wrap items-center justify-between gap-3 border border-[#E4E4E7] bg-[#FAFAFA] px-4 py-3 text-xs text-[#52525B]">
                <p>
                  <span className="font-mono font-semibold text-black">SAMPLE MODE</span>
                  <span aria-hidden="true"> · </span>
                  Scanning a predefined local {targetApi} snippet. No GitHub repository is queried or modified.
                </p>
                <button
                  type="button"
                  onClick={onClearSample}
                  disabled={isScanning}
                  className="whitespace-nowrap shrink-0 font-medium text-black underline underline-offset-4 hover:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                >
                  Switch to live URL
                </button>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="border border-black bg-[#FAFAFA] px-4 py-3 text-sm text-black"
              >
                {error}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#E4E4E7] pt-5">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={isScanning}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-[2px] bg-black px-5 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isScanning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Scanning...
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      {sampleMode ? 'Scan Sample Snippet' : 'Scan Repository'}
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isScanning}
                  onClick={onLoadSample}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[2px] border border-[#E4E4E7] bg-white px-3.5 py-2.5 text-left text-[13px] font-medium text-black transition-colors hover:border-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black disabled:cursor-not-allowed disabled:opacity-50 sm:shrink-0 sm:whitespace-nowrap sm:px-4 sm:text-sm"
                >
                  <FileCode2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Load sample outdated repo snippet
                </button>
              </div>
            </div>
          </div>
        </form>

        {/* Single compact monochrome scanner interface preview */}
        <aside
          aria-label={hasRealScan ? 'Latest scan summary preview' : 'Sample scanner interface preview'}
          className="flex min-w-0 flex-col rounded-[2px] border border-[#E4E4E7] bg-[#FFFFFF] lg:col-span-5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#E4E4E7] bg-[#FAFAFA] px-4 py-2.5">
            <span className="min-w-0 truncate font-mono text-xs text-[#000000]">
              {previewRepoLabel}
            </span>
            <span className="shrink-0 whitespace-nowrap rounded-none border border-[#000000] bg-[#FFFFFF] px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.06em] text-[#000000]">
              {previewBadge}
            </span>
          </div>

          <div className="grid grid-cols-3 divide-x divide-[#E4E4E7] border-b border-[#E4E4E7]">
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#52525B]">Files scanned</div>
              <div className="mt-0.5 font-mono text-sm font-medium tabular-nums text-[#000000]">
                {isScanning ? '—' : hasRealScan ? scannedFiles : '1'}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#52525B]">Findings</div>
              <div className="mt-0.5 font-mono text-sm font-medium tabular-nums text-[#000000]">
                {isScanning ? '—' : hasRealScan && scanResult ? scanResult.findings.length : '1'}
              </div>
            </div>
            <div className="min-w-0 px-3.5 py-2.5">
              <div className="text-[11px] text-[#52525B]">Target API</div>
              <div className="mt-0.5 truncate font-mono text-xs font-medium text-[#000000]">
                {previewApiLabel}
              </div>
            </div>
          </div>

          <div className="flex flex-1 flex-col justify-between gap-4 p-4">
            {isScanning ? (
              <div className="space-y-3">
                <p className="font-mono text-xs text-[#52525B]">
                  Analyzing ranked source files against active {targetApi} rules...
                </p>
                <div className="h-7 w-full animate-pulse bg-[#F4F4F5]" />
                <div className="h-7 w-full animate-pulse bg-[#F4F4F5]" />
              </div>
            ) : hasRealScan && scanResult && !firstFinding ? (
              <div className="flex flex-1 flex-col justify-center space-y-1.5 border border-[#E4E4E7] bg-[#FAFAFA] p-4">
                <p className="text-xs font-medium text-[#000000]">
                  No outdated API patterns matched the active rules in checked files.
                </p>
                {isPartialZero && (
                  <p className="font-mono text-[11px] text-[#52525B] tabular-nums">
                    {scannedFiles} / {matchedCandidates} files checked.
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[#52525B]">
                  <span className="truncate">
                    {firstFinding ? firstFinding.filePath : example.filePath}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    L{firstFinding ? Math.max(1, firstFinding.lineHint) : example.line}
                  </span>
                </div>

                <div className="overflow-hidden border border-[#E4E4E7] font-mono text-[11px] leading-relaxed">
                  <div className="diff-line-removed flex items-start gap-2 border-b border-[#E4E4E7] border-l-2 border-l-[#E4E4E7] px-3 py-2">
                    <span className="select-none font-medium">-</span>
                    <span className="min-w-0 overflow-x-auto whitespace-nowrap">
                      {liveDiff ? liveDiff.removed : example.removed}
                    </span>
                  </div>
                  <div className="diff-line-added flex items-start gap-2 border-l-2 border-l-[#000000] px-3 py-2">
                    <span className="select-none font-medium">+</span>
                    <span className="min-w-0 overflow-x-auto whitespace-nowrap">
                      {liveDiff ? liveDiff.added : example.added}
                    </span>
                  </div>
                </div>

                <div className="space-y-0.5">
                  <div className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#52525B]">
                    {firstFinding ? 'Suggested fix' : 'Example fix note'}
                  </div>
                  <p className="text-xs leading-relaxed text-[#000000]">
                    {firstFinding ? firstFinding.ruleChanged : example.action}
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-[#E4E4E7] bg-[#FAFAFA] px-4 py-2.5 font-mono text-[11px] text-[#52525B]">
            <span className="truncate">
              {isScanning
                ? 'Read-only check in progress'
                : hasRealScan && scanResult
                  ? scanResult.findings.length > 0
                    ? `${scanResult.findings.length} ${scanResult.findings.length === 1 ? 'finding' : 'findings'} · Review below`
                    : '0 patches suggested · Read-only scan'
                  : 'Illustrative preview · No scan run yet'}
            </span>
          </div>
        </aside>
      </div>

      <PipelineDiagram metrics={pipelineMetrics} />
    </section>
  );
}
