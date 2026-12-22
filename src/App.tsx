import { useState, type FormEvent } from 'react';
import {
  getRulePackForApi,
  getSampleOutdatedRepo,
  SAMPLE_CUSTOM_CHANGELOG,
} from '../engine/scanner.ts';
import type { ScanResponse, TargetApi } from '../engine/types.ts';
import { FeatureStrip } from './components/FeatureStrip.tsx';
import { Footer } from './components/Footer.tsx';
import { GitHubActionModal } from './components/GitHubActionModal.tsx';
import { Header } from './components/Header.tsx';
import { Hero } from './components/Hero.tsx';
import type { PipelineMetrics } from './components/PipelineDiagram.tsx';
import { ScanResults } from './components/ScanResults.tsx';
import { runRepositoryScan } from './services/api.ts';

const WORKFLOW_STEPS = [
  {
    index: '01',
    title: 'Fetch public source tree',
    description:
      'Validates the GitHub URL, inspects dependency manifests, and resolves up to 60 ranked source files from the default branch while skipping build artifacts and lockfiles.',
  },
  {
    index: '02',
    title: 'Match verified API rules',
    description:
      'Extracts targeted code snippets against versioned OpenAI, Stripe, Twilio, and MCP / Agent Tools rules—or strictly your own pasted changelog text.',
  },
  {
    index: '03',
    title: 'Generate grounded diffs',
    description:
      'Runs structured server-side Gemini analysis to propose minimal drop-in replacements, plain-English explanations, and focused unit tests.',
  },
  {
    index: '04',
    title: 'Automate Pull Requests',
    description:
      'Drop the generated mendspec.yml workflow into GitHub Actions to run checks on Pull Requests and schedules and open review-ready PRs automatically.',
  },
];

export default function App() {
  const [repoUrl, setRepoUrl] = useState('');
  const [targetApi, setTargetApi] = useState<TargetApi>('OpenAI');
  const [customChangelogText, setCustomChangelogText] = useState('');
  const [sampleMode, setSampleMode] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ScanResponse | null>(null);
  const [lastScanRulesCount, setLastScanRulesCount] = useState<number | null>(null);
  const [workflowReadyApi, setWorkflowReadyApi] = useState<TargetApi | null>(null);
  const [isActionModalOpen, setIsActionModalOpen] = useState(false);

  function handleRepoUrlChange(value: string) {
    setRepoUrl(value);
    if (sampleMode) {
      setSampleMode(false);
    }
    if (error) setError(null);
  }

  function handleTargetApiChange(api: TargetApi) {
    setTargetApi(api);
    if (error) setError(null);
    if (sampleMode) {
      const sample = getSampleOutdatedRepo(api);
      setRepoUrl(`https://github.com/${sample.repo}`);
      if (api === 'Custom Changelog Text' && !customChangelogText.trim()) {
        setCustomChangelogText(SAMPLE_CUSTOM_CHANGELOG);
      }
    }
  }

  function handleLoadSample() {
    const sample = getSampleOutdatedRepo(targetApi);
    setSampleMode(true);
    setRepoUrl(`https://github.com/${sample.repo}`);
    if (targetApi === 'Custom Changelog Text' && !customChangelogText.trim()) {
      setCustomChangelogText(SAMPLE_CUSTOM_CHANGELOG);
    }
    setError(null);
  }

  function handleClearSample() {
    setSampleMode(false);
    setRepoUrl('');
    setError(null);
  }

  async function handleSubmitScan(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!sampleMode && !repoUrl.trim()) {
      setError('Enter a public GitHub repository URL or click "Load sample outdated repo snippet".');
      return;
    }

    if (targetApi === 'Custom Changelog Text' && customChangelogText.trim().length < 10) {
      setError('Paste at least 10 characters of release notes or deprecation documentation.');
      return;
    }

    setIsScanning(true);
    try {
      const response = await runRepositoryScan({
        repoUrl: sampleMode ? undefined : repoUrl.trim(),
        targetApi,
        customChangelogText:
          targetApi === 'Custom Changelog Text' ? customChangelogText.trim() : undefined,
        sampleMode,
      });
      const activeRulesCount = getRulePackForApi(
        targetApi,
        targetApi === 'Custom Changelog Text' ? customChangelogText.trim() : undefined
      ).rules.length;
      setLastScanRulesCount(activeRulesCount);
      setScanResult(response);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to complete the scan. Please try again.'
      );
    } finally {
      setIsScanning(false);
    }
  }

  const pipelineMetrics: PipelineMetrics | null =
    !isScanning && scanResult && lastScanRulesCount !== null
      ? {
          activeRulesCount: lastScanRulesCount,
          scannedFiles:
            scanResult.meta?.coverage?.filesScanned ?? scanResult.meta?.filesScanned ?? 0,
          matchedFiles:
            scanResult.meta?.coverage?.selectedCandidates ?? scanResult.meta?.filesScanned ?? 0,
          findingsCount: scanResult.findings.length,
          workflowReady: workflowReadyApi === scanResult.targetApi,
        }
      : null;

  return (
    <div className="flex min-h-screen flex-col bg-white text-black">
      <Header onOpenActionModal={() => setIsActionModalOpen(true)} />

      <main className="flex-1">
        <Hero
          repoUrl={repoUrl}
          onRepoUrlChange={handleRepoUrlChange}
          targetApi={targetApi}
          onTargetApiChange={handleTargetApiChange}
          customChangelogText={customChangelogText}
          onCustomChangelogChange={(val) => {
            setCustomChangelogText(val);
            if (error) setError(null);
          }}
          sampleMode={sampleMode}
          isScanning={isScanning}
          error={error}
          onSubmitScan={handleSubmitScan}
          onLoadSample={handleLoadSample}
          onClearSample={handleClearSample}
          pipelineMetrics={pipelineMetrics}
          scanResult={scanResult}
        />

        {isScanning && (
          <section
            aria-live="polite"
            className="max-w-[1440px] w-full mx-auto px-5 sm:px-8 lg:px-10 border-t border-[#E4E4E7] py-12"
          >
            <div className="space-y-4">
              <p className="text-sm font-medium text-black">
                {sampleMode
                  ? `Analyzing sample ${targetApi} snippet...`
                  : `Resolving default branch, checking manifests, and scanning up to 60 ranked ${targetApi} source files...`}
              </p>
              <div className="space-y-3">
                <div className="h-16 w-full animate-pulse border border-[#E4E4E7] bg-[#FAFAFA]" />
                <div className="h-40 w-full animate-pulse border border-[#E4E4E7] bg-[#FAFAFA]" />
              </div>
            </div>
          </section>
        )}

        {!isScanning && scanResult && (
          <ScanResults
            result={scanResult}
            onOpenActionModal={() => setIsActionModalOpen(true)}
          />
        )}

        <FeatureStrip />

        <section
          id="how-it-works"
          className="max-w-[1440px] w-full mx-auto px-5 sm:px-8 lg:px-10 border-t border-[#E4E4E7] py-16 md:py-20"
        >
          <div className="max-w-2xl space-y-2">
            <h2 className="text-2xl font-bold tracking-tight text-black">How Mendspec works</h2>
            <p className="text-sm leading-relaxed text-[#52525B]">
              A transparent, standalone detection engine built to keep frontend, backend, and CI
              workflows cleanly separated.
            </p>
          </div>

          {/* Compact monochrome scan-to-fix workflow preview */}
          <div
            aria-label="Scan-to-fix workflow overview"
            className="mt-8 grid grid-cols-1 border border-[#E4E4E7] bg-[#FAFAFA] sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#E4E4E7] px-4 py-3 font-mono text-[11px] sm:border-r lg:border-b-0">
              <span className="text-[#52525B]">01</span>
              <span className="flex-1 font-medium text-[#000000]">SCAN TREE</span>
              <span aria-hidden="true" className="hidden text-[#52525B] lg:inline">
                →
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 border-b border-[#E4E4E7] px-4 py-3 font-mono text-[11px] lg:border-b-0 lg:border-r">
              <span className="text-[#52525B]">02</span>
              <span className="flex-1 font-medium text-[#000000]">MATCH RULES</span>
              <span aria-hidden="true" className="hidden text-[#52525B] lg:inline">
                →
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 border-b border-[#E4E4E7] px-4 py-3 font-mono text-[11px] sm:border-b-0 sm:border-r">
              <span className="text-[#52525B]">03</span>
              <span className="flex-1 font-medium text-[#000000]">DIFF &amp; TEST</span>
              <span aria-hidden="true" className="hidden text-[#52525B] lg:inline">
                →
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 bg-[#FFFFFF] px-4 py-3 font-mono text-[11px]">
              <span className="text-[#52525B]">04</span>
              <span className="flex-1 font-medium text-[#000000]">CI / PR GATE</span>
            </div>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-x-10 gap-y-8 border-t border-[#E4E4E7] pt-8 md:grid-cols-2 lg:grid-cols-4">
            {WORKFLOW_STEPS.map((step) => (
              <div key={step.index} className="space-y-2">
                <div className="font-mono text-xs text-[#52525B] tabular-nums">{step.index}.</div>
                <h3 className="text-sm font-semibold text-black">{step.title}</h3>
                <p className="text-sm leading-relaxed text-[#52525B]">{step.description}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <Footer onOpenActionModal={() => setIsActionModalOpen(true)} />

      <GitHubActionModal
        open={isActionModalOpen}
        onClose={() => setIsActionModalOpen(false)}
        targetApi={targetApi}
        onWorkflowCopied={(api) => setWorkflowReadyApi(api)}
      />
    </div>
  );
}
