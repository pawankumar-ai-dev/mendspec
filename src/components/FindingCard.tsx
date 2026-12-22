import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import type { Finding } from '../../engine/types.ts';
import { copyToClipboard } from '../services/api.ts';
import { CodeDiff } from './CodeDiff.tsx';
import { TestSnippet } from './TestSnippet.tsx';

interface FindingCardProps {
  finding: Finding;
  index: number;
}

export function FindingCard({ finding, index }: FindingCardProps) {
  const [copiedCode, setCopiedCode] = useState(false);

  async function handleCopyReplacement() {
    const ok = await copyToClipboard(finding.newCode);
    if (ok) {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    }
  }

  return (
    <article className="space-y-5 border border-[#E4E4E7] bg-white p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#52525B]">
            <span className="font-mono font-medium text-black capitalize">
              {finding.severity} severity
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate font-mono">{finding.filePath}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Line ~{finding.lineHint}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Finding {index + 1}</span>
          </div>
          <h3 className="text-base font-semibold leading-snug text-black">
            {finding.ruleChanged}
          </h3>
        </div>

        <button
          type="button"
          onClick={handleCopyReplacement}
          className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-[2px] border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-black transition-colors hover:border-black focus-visible:outline-2 focus-visible:outline-black"
        >
          {copiedCode ? (
            <>
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Copied replacement
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copy replacement code
            </>
          )}
        </button>
      </div>

      <p className="max-w-3xl text-sm leading-relaxed text-[#52525B]">{finding.reason}</p>

      <CodeDiff
        oldCode={finding.oldCode}
        newCode={finding.newCode}
        filePath={finding.filePath}
        lineHint={finding.lineHint}
      />

      <TestSnippet snippet={finding.testSnippet} />
    </article>
  );
}
