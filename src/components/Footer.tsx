import { useState } from 'react';
import { copyToClipboard } from '../services/api.ts';
import { Logo } from './Logo.tsx';

interface FooterProps {
  onOpenActionModal?: () => void;
}

const FOOTER_STEPS = [
  { num: '01', label: 'Watch API changes.' },
  { num: '02', label: 'Scan repository code.' },
  { num: '03', label: 'Open ready PR.' },
];

const LOCAL_CLI_COMMAND = 'npx tsx engine/cli.ts --api "OpenAI" --dir .';

export function Footer({ onOpenActionModal }: FooterProps) {
  const [copiedCli, setCopiedCli] = useState(false);

  async function handleCopyCli() {
    const ok = await copyToClipboard(LOCAL_CLI_COMMAND);
    if (ok) {
      setCopiedCli(true);
      window.setTimeout(() => setCopiedCli(false), 2000);
    }
  }

  return (
    <footer id="license" className="overflow-hidden border-t border-[#E4E4E7] bg-[#FFFFFF]">
      <div className="max-w-[1440px] w-full mx-auto px-5 sm:px-8 lg:px-10">
        {/* Three-step strip */}
        <div className="grid grid-cols-1 divide-y divide-[#E4E4E7] border-b border-[#E4E4E7] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {FOOTER_STEPS.map((step) => (
            <div
              key={step.num}
              className="flex items-baseline gap-3 py-6 sm:px-6 sm:first:pl-0 sm:last:pr-0"
            >
              <span className="font-mono text-xs tabular-nums text-[#52525B]">{step.num}</span>
              <span className="text-sm font-medium text-[#000000]">{step.label}</span>
            </div>
          ))}
        </div>

        {/* 04 // RUN — Run locally */}
        <div className="border-b border-[#E4E4E7] pt-8">
          <div className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#52525B]">
            04 // RUN
          </div>
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6 py-8">
            <div className="space-y-2">
              <h2 className="text-lg font-normal tracking-[-0.02em] text-[#000000]">
                Run locally
              </h2>
              <p className="text-sm leading-relaxed text-[#52525B]">
                Execute the standalone engine directly against a local repository directory.
              </p>
            </div>
            <div className="flex w-full min-w-0 items-stretch border border-[#E4E4E7] bg-[#FAFAFA] md:w-auto md:min-w-[420px] md:max-w-[600px] lg:min-w-[520px]">
              <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap px-3.5 py-2.5 font-mono text-xs leading-5 text-[#000000]">
                {LOCAL_CLI_COMMAND}
              </code>
              <button
                type="button"
                onClick={handleCopyCli}
                aria-label="Copy local CLI command"
                aria-live="polite"
                className="inline-flex shrink-0 items-center justify-center whitespace-nowrap bg-[#000000] px-4 py-2 font-mono text-[11px] font-medium tracking-[0.06em] text-[#FFFFFF] transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
              >
                {copiedCli ? 'COPIED' : 'COPY'}
              </button>
            </div>
          </div>
        </div>

        {/* Open-logo brand left + three link columns right */}
        <div className="flex flex-col justify-between gap-10 py-12 md:flex-row md:items-start">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5 text-[#000000]">
              <Logo size={26} className="shrink-0" />
              <span className="text-base font-semibold tracking-tight">Mendspec</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-[#52525B]">
              <span className="border border-[#E4E4E7] px-2 py-0.5 font-mono text-[11px] font-medium text-[#000000]">
                MIT Open Source
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">© {new Date().getFullYear()} Mendspec</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 sm:gap-12 lg:gap-16">
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-[#000000]">Product</h3>
              <ul className="space-y-2.5 text-sm text-[#52525B]">
                <li>
                  <a href="#top" className="transition-colors hover:text-[#000000]">
                    Scanner
                  </a>
                </li>
                <li>
                  <a href="#how-it-works" className="transition-colors hover:text-[#000000]">
                    How It Works
                  </a>
                </li>
                <li>
                  {onOpenActionModal ? (
                    <button
                      type="button"
                      onClick={onOpenActionModal}
                      className="text-left transition-colors hover:text-[#000000] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                    >
                      Copy GitHub Action YAML
                    </button>
                  ) : (
                    <a href="#top" className="transition-colors hover:text-[#000000]">
                      Copy GitHub Action YAML
                    </a>
                  )}
                </li>
              </ul>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-[#000000]">Engine</h3>
              <ul className="space-y-2.5 text-sm text-[#52525B]">
                <li>
                  <a href="#features" className="transition-colors hover:text-[#000000]">
                    Spec change tracking
                  </a>
                </li>
                <li>
                  <a href="#features" className="transition-colors hover:text-[#000000]">
                    Targeted file ranking
                  </a>
                </li>
                <li>
                  <a href="#features" className="transition-colors hover:text-[#000000]">
                    Verified PR patches
                  </a>
                </li>
              </ul>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-[#000000]">Resources</h3>
              <ul className="space-y-2.5 text-sm text-[#52525B]">
                <li>
                  <a
                    href="https://github.com/mendspec/mendspec"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="transition-colors hover:text-[#000000]"
                  >
                    GitHub
                  </a>
                </li>
                <li>
                  <a href="#license" className="transition-colors hover:text-[#000000]">
                    MIT Open Source
                  </a>
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* Oversized monochrome footer wordmark */}
        <div aria-hidden="true" className="select-none pb-6 pt-4 md:pb-8 md:pt-6">
          <div className="w-full text-center text-[clamp(3.25rem,16.5vw,13.5rem)] font-bold leading-[0.84] tracking-[-0.045em] text-[#F4F4F5]">
            Mendspec
          </div>
        </div>
      </div>
    </footer>
  );
}
