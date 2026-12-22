/**
 * Editorial three-column feature strip showcasing illustrative product previews.
 * All previews are static illustrations, not live repository scan results.
 */
export function FeatureStrip() {
  return (
    <section
      id="features"
      aria-label="Core capabilities"
      className="max-w-[1440px] w-full mx-auto px-5 sm:px-8 lg:px-10 scroll-mt-20 pb-16 pt-8 md:pb-24 md:pt-12"
    >
      <div className="mb-10 max-w-2xl md:mb-12">
        <h2 className="text-2xl font-normal leading-[1.2] tracking-[-0.025em] sm:text-3xl lg:text-[34px]">
          <span className="block font-normal text-[#52525B]">What you get</span>
          <span className="block font-normal text-[#000000]">
            Specs, file ranking and ready PR patches
          </span>
        </h2>
      </div>

      <div className="grid grid-cols-1 gap-y-12 md:grid-cols-3 md:gap-x-10 lg:gap-x-12">
        {/* Feature 01 — Spec change tracking */}
        <article className="flex flex-col">
          <div className="relative h-px w-full bg-[#E4E4E7]">
            <span aria-hidden="true" className="absolute left-0 top-0 h-px w-10 bg-[#000000]" />
          </div>
          <div className="mt-3 mb-5 font-mono text-[11px] tabular-nums text-[#52525B]">01</div>

          <div
            aria-hidden="true"
            className="mb-6 flex h-44 flex-col justify-between border border-[#E4E4E7] bg-[#FAFAFA] font-mono text-xs text-[#000000]"
          >
            <div className="flex items-center justify-between border-b border-[#E4E4E7] px-4 py-2 text-[11px] font-medium tracking-wider text-[#52525B]">
              <span>API SPEC</span>
              <span>DIFF</span>
            </div>
            <div className="space-y-0">
              <div className="diff-line-removed flex items-center gap-2 border-l-2 border-[#E4E4E7] px-4 py-2">
                <span className="select-none font-medium">-</span>
                <span className="truncate">v1 /responses</span>
              </div>
              <div className="diff-line-added flex items-center gap-2 border-l-2 border-[#000000] px-4 py-2">
                <span className="select-none font-medium">+</span>
                <span className="truncate">v2 /responses</span>
              </div>
            </div>
            <div className="border-t border-[#E4E4E7] px-4 py-2.5 text-[11px] font-medium tracking-wider text-[#52525B]">
              PARAMETER CHANGE
            </div>
          </div>

          <h3 className="text-base font-semibold tracking-tight text-[#000000]">
            Spec change tracking
          </h3>
          <p className="mt-2 text-sm leading-relaxed text-[#52525B]">
            Track API changes and identify deprecated endpoints, changed parameters, and migration
            requirements.
          </p>
        </article>

        {/* Feature 02 — Targeted file ranking */}
        <article className="flex flex-col">
          <div className="relative h-px w-full bg-[#E4E4E7]">
            <span aria-hidden="true" className="absolute left-0 top-0 h-px w-10 bg-[#000000]" />
          </div>
          <div className="mt-3 mb-5 font-mono text-[11px] tabular-nums text-[#52525B]">02</div>

          <div
            aria-hidden="true"
            className="mb-6 flex h-44 flex-col justify-center border border-[#E4E4E7] bg-[#FAFAFA] font-mono text-xs"
          >
            <div className="flex items-center gap-3 border-b border-[#E4E4E7] px-4 py-2.5 text-[#000000]">
              <span className="tabular-nums text-[#52525B]">01</span>
              <span className="truncate font-medium">src/services/api.ts</span>
            </div>
            <div className="flex items-center gap-3 border-b border-[#E4E4E7] px-4 py-2.5 text-[#000000]">
              <span className="tabular-nums text-[#52525B]">02</span>
              <span className="truncate font-medium">src/client.ts</span>
            </div>
            <div className="flex items-center gap-3 border-b border-[#E4E4E7] px-4 py-2.5 text-[#52525B]">
              <span className="tabular-nums text-[#52525B]">03</span>
              <span className="truncate">src/locales/en.json</span>
            </div>
            <div className="flex items-center gap-3 px-4 py-2.5 text-[#52525B]">
              <span className="tabular-nums text-[#52525B]">04</span>
              <span className="truncate">src/data/config.json</span>
            </div>
          </div>

          <h3 className="text-base font-semibold tracking-tight text-[#000000]">
            Targeted file ranking
          </h3>
          <p className="mt-2 text-sm leading-relaxed text-[#52525B]">
            Prioritize relevant integration files and focus analysis on code most likely to be
            affected by API changes.
          </p>
        </article>

        {/* Feature 03 — Verified PR patches */}
        <article className="flex flex-col">
          <div className="relative h-px w-full bg-[#E4E4E7]">
            <span aria-hidden="true" className="absolute left-0 top-0 h-px w-10 bg-[#000000]" />
          </div>
          <div className="mt-3 mb-5 font-mono text-[11px] tabular-nums text-[#52525B]">03</div>

          <div
            aria-hidden="true"
            className="mb-6 flex h-44 flex-col justify-between border border-[#E4E4E7] bg-[#FAFAFA] font-mono text-xs"
          >
            <div className="flex-1 space-y-0 pt-3">
              <div className="diff-line-removed flex items-center gap-2 border-l-2 border-[#E4E4E7] px-4 py-2">
                <span className="select-none font-medium">-</span>
                <span className="truncate">oldApi.method()</span>
              </div>
              <div className="diff-line-added flex items-center gap-2 border-l-2 border-[#000000] px-4 py-2">
                <span className="select-none font-medium">+</span>
                <span className="truncate">updatedApi.method()</span>
              </div>
            </div>
            <div className="border-t border-[#E4E4E7] px-4 py-3">
              <div className="text-[11px] font-medium tracking-wider text-[#52525B]">TEST</div>
              <div className="mt-0.5 text-xs text-[#000000]">Validation ready</div>
            </div>
          </div>

          <h3 className="text-base font-semibold tracking-tight text-[#000000]">
            Verified PR patches
          </h3>
          <p className="mt-2 text-sm leading-relaxed text-[#52525B]">
            Generate reviewable code replacements and corresponding test snippets before proposing
            Pull Requests.
          </p>
        </article>
      </div>
    </section>
  );
}
