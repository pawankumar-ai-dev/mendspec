import { useMemo, useState } from 'react';
import { countSeverities } from '../../engine/fixer.ts';
import type { ScanResponse, Severity } from '../../engine/types.ts';
import { FindingCard } from './FindingCard.tsx';

interface ScanResultsProps {
  result: ScanResponse;
  onOpenActionModal: () => void;
}

type SeverityFilter = 'all' | Severity;

export function ScanResults({ result, onOpenActionModal }: ScanResultsProps) {
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');

  const counts = useMemo(() => countSeverities(result.findings), [result.findings]);
  const affectedFiles = useMemo(
    () => Array.from(new Set(result.findings.map((f) => f.filePath))),
    [result.findings]
  );

  const filteredFindings = useMemo(() => {
    if (severityFilter === 'all') return result.findings;
    return result.findings.filter((f) => f.severity === severityFilter);
  }, [result.findings, severityFilter]);

  const isSample = Boolean(result.meta?.isSample);
  const coverage = result.meta?.coverage;
  const failedFetches = coverage?.failedFetches ?? 0;
  const unscannedByLimit = coverage?.unscannedDueToLimit ?? 0;
  const truncated = Boolean(coverage?.truncatedTree);
  const scannedFiles = coverage?.filesScanned ?? result.meta?.filesScanned ?? 0;
  const matchedCandidates =
    coverage?.eligibleSourceCandidates ?? coverage?.selectedCandidates ?? scannedFiles;
  const isPartialZeroFindings =
    result.findings.length === 0 && (failedFetches > 0 || unscannedByLimit > 0 || truncated);
  const displaySummary =
    result.findings.length === 0
      ? 'No outdated patterns matching the selected migration rules were found in the scanned files.'
      : `Found ${result.findings.length} potential API drift issue(s) across ${affectedFiles.length} file(s).`;

  return (
    <section
      aria-label="Scan results"
      className="max-w-[1440px] w-full mx-auto px-5 sm:px-8 lg:px-10 border-t border-[#E4E4E7] py-12"
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#52525B]">
              {isSample && (
                <span className="border border-black px-1.5 py-0.5 font-mono text-[11px] font-medium text-black">
                  SAMPLE MODE
                </span>
              )}
              {isPartialZeroFindings && (
                <span className="border border-black bg-white px-1.5 py-0.5 font-mono text-[11px] font-medium text-black">
                  Partial Scan ({scannedFiles} / {matchedCandidates} files checked)
                </span>
              )}
              <span className="font-mono font-medium text-black">{result.repo}</span>
              <span aria-hidden="true">·</span>
              <span>{result.targetApi}</span>
              {result.meta?.defaultBranch && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{result.meta.defaultBranch}</span>
                </>
              )}
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-black">
              {isPartialZeroFindings
                ? 'Partial scan completed — no drift found in checked files'
                : result.findings.length === 0
                  ? 'No breaking API drift detected'
                  : `${result.findings.length} ${result.findings.length === 1 ? 'finding' : 'findings'} detected`}
            </h2>
            <p className="max-w-3xl text-sm leading-relaxed text-[#52525B]">{displaySummary}</p>
          </div>

          <button
            type="button"
            onClick={onOpenActionModal}
            className="inline-flex min-h-[40px] items-center whitespace-nowrap shrink-0 rounded-[2px] bg-black px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
          >
            Copy GitHub Action YAML
          </button>
        </div>

        {/* Clean monochrome metric strip with hairline borders */}
        <div className="grid grid-cols-2 divide-y divide-[#E4E4E7] border border-[#E4E4E7] sm:grid-cols-5 sm:divide-x sm:divide-y-0">
          <div className="px-4 py-3.5">
            <div className="text-xs text-[#52525B]">Total findings</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-black">
              {result.findings.length}
            </div>
          </div>
          <div className="px-4 py-3.5">
            <div className="text-xs text-[#52525B]">Critical</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-black">
              {counts.critical}
            </div>
          </div>
          <div className="px-4 py-3.5">
            <div className="text-xs text-[#52525B]">High</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-black">
              {counts.high}
            </div>
          </div>
          <div className="px-4 py-3.5">
            <div className="text-xs text-[#52525B]">Medium / Low</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-black">
              {counts.medium + counts.low}
            </div>
          </div>
          <div className="col-span-2 px-4 py-3.5 sm:col-span-1">
            <div className="text-xs text-[#52525B]">Affected files</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-black">
              {affectedFiles.length}
            </div>
          </div>
        </div>

        {result.meta && (
          <div className="flex flex-col gap-2.5 border-b border-[#E4E4E7] pb-5 text-xs text-[#52525B]">
            <p>
              {result.meta.sourceNotice}
              {result.meta.sourceUrl && (
                <>
                  {' '}
                  <a
                    href={result.meta.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-black underline underline-offset-4 hover:opacity-70"
                  >
                    Source reference
                  </a>
                </>
              )}
            </p>
            {result.meta.coverage ? (
              <div className="space-y-1.5">
                <p className="font-mono tabular-nums text-black">
                  {result.meta.coverage.filesScanned} / {result.meta.coverage.selectedCandidates} /{' '}
                  {result.meta.coverage.totalRepoFiles}{' '}
                  <span className="font-sans text-[#52525B]">
                    (scanned / matched / total repo files)
                  </span>
                </p>
                <p className="tabular-nums">
                  Manifests: {result.meta.coverage.manifestsDiscovered} discovered,{' '}
                  {result.meta.coverage.manifestsChecked} checked,{' '}
                  {result.meta.coverage.manifestsFailed} failed
                  <span aria-hidden="true"> · </span>
                  Eligible sources: {result.meta.coverage.eligibleSourceCandidates}
                  <span aria-hidden="true"> · </span>
                  Skipped irrelevant/non-code: {result.meta.coverage.skippedIrrelevantFiles}
                  <span aria-hidden="true"> · </span>
                  Failed fetches: {result.meta.coverage.failedFetches}
                  {result.meta.coverage.unscannedDueToLimit > 0 && (
                    <>
                      <span aria-hidden="true"> · </span>
                      Unscanned ({result.meta.coverage.maxSourceFiles}-file limit):{' '}
                      {result.meta.coverage.unscannedDueToLimit}
                    </>
                  )}
                  {result.meta.coverage.omittedDueToLimits > 0 && (
                    <>
                      <span aria-hidden="true"> · </span>
                      Omitted by limits/truncation: {result.meta.coverage.omittedDueToLimits}
                    </>
                  )}
                  . No files were modified in the repository.
                </p>
                {result.meta.coverage.defaultBranchSha && (
                  <p className="font-mono text-[11px] text-[#52525B]">
                    Snapshot: {result.meta.defaultBranch}@{result.meta.coverage.defaultBranchSha.slice(0, 7)}
                  </p>
                )}
              </div>
            ) : (
              <p className="tabular-nums">
                Scanned {result.meta.filesScanned} source{' '}
                {result.meta.filesScanned === 1 ? 'file' : 'files'}
                {result.meta.scannedPaths.length > 0 && (
                  <span>
                    {' '}
                    ({result.meta.scannedPaths.slice(0, 4).join(', ')}
                    {result.meta.scannedPaths.length > 4
                      ? `, +${result.meta.scannedPaths.length - 4} more`
                      : ''}
                    )
                  </span>
                )}
                . No files were modified in the repository.
              </p>
            )}

            {result.meta.notices && result.meta.notices.length > 0 && (
              <ul className="space-y-1 border border-[#E4E4E7] bg-[#FAFAFA] px-3.5 py-2.5 text-xs text-[#52525B]">
                {result.meta.notices.map((notice) => (
                  <li key={notice}>{notice}</li>
                ))}
              </ul>
            )}

            {result.meta.manifestMatches && result.meta.manifestMatches.length > 0 && (
              <div className="border border-[#E4E4E7] bg-[#FAFAFA] px-3.5 py-3">
                <div className="mb-2 font-mono text-[11px] font-medium uppercase tracking-wider text-black">
                  Manifest dependency inspection ({result.meta.manifestMatches.length})
                </div>
                <ul className="space-y-1.5 text-xs">
                  {result.meta.manifestMatches.map((dep) => (
                    <li
                      key={`${dep.manifestPath}-${dep.name}-${dep.version}`}
                      className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-2"
                    >
                      <span className="font-mono font-medium text-black">
                        {dep.manifestPath}: {dep.name} ({dep.version})
                      </span>
                      <span className="text-[11px] uppercase tracking-wide text-[#52525B]">
                        {dep.status === 'target-package-installed'
                          ? 'TARGET PACKAGE INSTALLED'
                          : dep.status === 'potential-issue'
                            ? 'potential issue'
                            : 'matched context'}
                      </span>
                      <span className="text-[#52525B]">— {dep.evidence}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {affectedFiles.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#52525B]">
              <span className="font-medium text-black">Affected:</span>
              {affectedFiles.map((path, idx) => (
                <span key={path} className="font-mono">
                  {path}
                  {idx < affectedFiles.length - 1 ? ',' : ''}
                </span>
              ))}
            </div>

            <div
              role="group"
              aria-label="Filter findings by severity"
              className="flex flex-wrap gap-1"
            >
              {(['all', 'critical', 'high', 'medium', 'low'] as const).map((level) => {
                const count = level === 'all' ? result.findings.length : counts[level];
                const isActive = severityFilter === level;
                return (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setSeverityFilter(level)}
                    className={`whitespace-nowrap rounded-[2px] border px-2.5 py-1 text-xs font-medium capitalize tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-black ${
                      isActive
                        ? 'border-black bg-black text-white'
                        : 'border-[#E4E4E7] bg-white text-[#52525B] hover:border-black hover:text-black'
                    }`}
                  >
                    {level} ({count})
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {filteredFindings.length > 0 ? (
          <div className="space-y-4">
            {filteredFindings.map((finding, idx) => (
              <FindingCard
                key={`${finding.filePath}-${finding.lineHint}-${idx}`}
                finding={finding}
                index={idx}
              />
            ))}
          </div>
        ) : (
          <div className="border border-[#E4E4E7] bg-[#FAFAFA] px-6 py-10 text-center">
            <p className="text-sm font-medium text-black">
              {result.findings.length === 0
                ? 'No outdated API patterns matched the active migration rules.'
                : `No ${severityFilter} severity findings in this scan.`}
            </p>
            <p className="mt-1 text-xs text-[#52525B]">
              {result.findings.length === 0
                ? 'Try pasting specific release notes under Custom Changelog Text, or schedule automated checks with GitHub Actions.'
                : 'Select another severity filter to review all detected issues.'}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
