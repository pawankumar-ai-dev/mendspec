export interface PipelineMetrics {
  activeRulesCount: number;
  scannedFiles: number;
  matchedFiles: number;
  findingsCount: number;
  workflowReady: boolean;
}

interface PipelineDiagramProps {
  metrics?: PipelineMetrics | null;
}

/**
 * Static inline SVG architectural strip of the Mendspec pipeline.
 * Displays SPEC DIFF -> REPO SCAN -> GEMINI FIX -> READY PR in compact monochrome.
 * Shows real values beneath each step only after a scan completes.
 */
export function PipelineDiagram({ metrics }: PipelineDiagramProps) {
  const hasMetrics = Boolean(metrics);
  const rulesLabel = metrics
    ? `${metrics.activeRulesCount} ${metrics.activeRulesCount === 1 ? 'rule' : 'rules'}`
    : '';
  const filesLabel = metrics
    ? `${metrics.scannedFiles} / ${metrics.matchedFiles} files`
    : '';
  const findingsLabel = metrics
    ? `${metrics.findingsCount} ${metrics.findingsCount === 1 ? 'finding' : 'findings'}`
    : '';
  const prLabel = metrics ? (metrics.workflowReady ? 'Workflow ready' : 'Not created') : '';

  return (
    <div
      aria-label="Mendspec architecture pipeline: Spec Diff, Repo Scan, Gemini Fix, Ready PR"
      className="mx-auto my-6 w-full max-w-[540px]"
    >
      {/* Desktop / Tablet compact horizontal SVG */}
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={hasMetrics ? '0 0 540 52' : '0 0 540 36'}
        role="img"
        aria-hidden="true"
        className="hidden h-auto w-full sm:block"
      >
        {/* Thin hairline arrows (#E4E4E7) */}
        <g
          stroke="#E4E4E7"
          strokeWidth="1"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <line x1="121" y1="18" x2="147" y2="18" />
          <polyline points="143,15 147,18 143,21" />

          <line x1="259" y1="18" x2="285" y2="18" />
          <polyline points="281,15 285,18 281,21" />

          <line x1="403" y1="18" x2="429" y2="18" />
          <polyline points="425,15 429,18 425,21" />
        </g>

        {/* Stage 1: SPEC DIFF */}
        <g>
          <rect x="16" y="6" width="98" height="24" rx="2" fill="#FFFFFF" stroke="#E4E4E7" strokeWidth="1" />
          <text
            x="65"
            y="21.5"
            textAnchor="middle"
            fill="#000000"
            fontFamily="JetBrains Mono, ui-monospace, monospace"
            fontSize="10.5"
            fontWeight="500"
            letterSpacing="0.06em"
          >
            SPEC DIFF
          </text>
          {metrics && (
            <text
              x="65"
              y="44"
              textAnchor="middle"
              fill="#52525B"
              fontFamily="JetBrains Mono, ui-monospace, monospace"
              fontSize="9"
              fontWeight="400"
            >
              {rulesLabel}
            </text>
          )}
        </g>

        {/* Stage 2: REPO SCAN */}
        <g>
          <rect x="154" y="6" width="98" height="24" rx="2" fill="#FFFFFF" stroke="#E4E4E7" strokeWidth="1" />
          <text
            x="203"
            y="21.5"
            textAnchor="middle"
            fill="#000000"
            fontFamily="JetBrains Mono, ui-monospace, monospace"
            fontSize="10.5"
            fontWeight="500"
            letterSpacing="0.06em"
          >
            REPO SCAN
          </text>
          {metrics && (
            <text
              x="203"
              y="44"
              textAnchor="middle"
              fill="#52525B"
              fontFamily="JetBrains Mono, ui-monospace, monospace"
              fontSize="9"
              fontWeight="400"
            >
              {filesLabel}
            </text>
          )}
        </g>

        {/* Stage 3: GEMINI FIX */}
        <g>
          <rect x="292" y="6" width="104" height="24" rx="2" fill="#FFFFFF" stroke="#E4E4E7" strokeWidth="1" />
          <text
            x="344"
            y="21.5"
            textAnchor="middle"
            fill="#000000"
            fontFamily="JetBrains Mono, ui-monospace, monospace"
            fontSize="10.5"
            fontWeight="500"
            letterSpacing="0.06em"
          >
            GEMINI FIX
          </text>
          {metrics && (
            <text
              x="344"
              y="44"
              textAnchor="middle"
              fill="#52525B"
              fontFamily="JetBrains Mono, ui-monospace, monospace"
              fontSize="9"
              fontWeight="400"
            >
              {findingsLabel}
            </text>
          )}
        </g>

        {/* Stage 4: READY PR */}
        <g>
          <rect x="436" y="6" width="88" height="24" rx="2" fill="#FFFFFF" stroke="#000000" strokeWidth="1" />
          <text
            x="480"
            y="21.5"
            textAnchor="middle"
            fill="#000000"
            fontFamily="JetBrains Mono, ui-monospace, monospace"
            fontSize="10.5"
            fontWeight="500"
            letterSpacing="0.06em"
          >
            READY PR
          </text>
          {metrics && (
            <text
              x="480"
              y="44"
              textAnchor="middle"
              fill="#52525B"
              fontFamily="JetBrains Mono, ui-monospace, monospace"
              fontSize="9"
              fontWeight="400"
            >
              {prLabel}
            </text>
          )}
        </g>
      </svg>

      {/* Compact mobile SVG preserving readable labels with zero overflow */}
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={hasMetrics ? '0 0 280 100' : '0 0 280 76'}
        role="img"
        aria-hidden="true"
        className="block h-auto w-full sm:hidden"
      >
        <g
          stroke="#E4E4E7"
          strokeWidth="1"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {/* Row 1 connector: SPEC DIFF -> REPO SCAN */}
          <line x1="126" y1="18" x2="154" y2="18" />
          <polyline points="150,15 154,18 150,21" />

          {/* Turn connector: REPO SCAN -> GEMINI FIX */}
          <polyline
            points={hasMetrics ? '213,44 213,50 67,50 67,57' : '213,30 213,38 67,38 67,45'}
          />
          <polyline
            points={hasMetrics ? '64,54 67,57 70,54' : '64,42 67,45 70,42'}
          />

          {/* Row 2 connector: GEMINI FIX -> READY PR */}
          <line
            x1="126"
            y1={hasMetrics ? '70' : '58'}
            x2="154"
            y2={hasMetrics ? '70' : '58'}
          />
          <polyline
            points={hasMetrics ? '150,67 154,70 150,73' : '150,55 154,58 150,61'}
          />
        </g>

        {/* Stage 1 */}
        <rect x="16" y="6" width="102" height="24" rx="2" fill="#FFFFFF" stroke="#E4E4E7" strokeWidth="1" />
        <text
          x="67"
          y="21.5"
          textAnchor="middle"
          fill="#000000"
          fontFamily="JetBrains Mono, ui-monospace, monospace"
          fontSize="10"
          fontWeight="500"
          letterSpacing="0.05em"
        >
          SPEC DIFF
        </text>
        {metrics && (
          <text
            x="67"
            y="41"
            textAnchor="middle"
            fill="#52525B"
            fontFamily="JetBrains Mono, ui-monospace, monospace"
            fontSize="8.5"
            fontWeight="400"
          >
            {rulesLabel}
          </text>
        )}

        {/* Stage 2 */}
        <rect x="162" y="6" width="102" height="24" rx="2" fill="#FFFFFF" stroke="#E4E4E7" strokeWidth="1" />
        <text
          x="213"
          y="21.5"
          textAnchor="middle"
          fill="#000000"
          fontFamily="JetBrains Mono, ui-monospace, monospace"
          fontSize="10"
          fontWeight="500"
          letterSpacing="0.05em"
        >
          REPO SCAN
        </text>
        {metrics && (
          <text
            x="213"
            y="41"
            textAnchor="middle"
            fill="#52525B"
            fontFamily="JetBrains Mono, ui-monospace, monospace"
            fontSize="8.5"
            fontWeight="400"
          >
            {filesLabel}
          </text>
        )}

        {/* Stage 3 */}
        <rect
          x="16"
          y={hasMetrics ? '58' : '46'}
          width="102"
          height="24"
          rx="2"
          fill="#FFFFFF"
          stroke="#E4E4E7"
          strokeWidth="1"
        />
        <text
          x="67"
          y={hasMetrics ? '73.5' : '61.5'}
          textAnchor="middle"
          fill="#000000"
          fontFamily="JetBrains Mono, ui-monospace, monospace"
          fontSize="10"
          fontWeight="500"
          letterSpacing="0.05em"
        >
          GEMINI FIX
        </text>
        {metrics && (
          <text
            x="67"
            y="93"
            textAnchor="middle"
            fill="#52525B"
            fontFamily="JetBrains Mono, ui-monospace, monospace"
            fontSize="8.5"
            fontWeight="400"
          >
            {findingsLabel}
          </text>
        )}

        {/* Stage 4 */}
        <rect
          x="162"
          y={hasMetrics ? '58' : '46'}
          width="102"
          height="24"
          rx="2"
          fill="#FFFFFF"
          stroke="#000000"
          strokeWidth="1"
        />
        <text
          x="213"
          y={hasMetrics ? '73.5' : '61.5'}
          textAnchor="middle"
          fill="#000000"
          fontFamily="JetBrains Mono, ui-monospace, monospace"
          fontSize="10"
          fontWeight="500"
          letterSpacing="0.05em"
        >
          READY PR
        </text>
        {metrics && (
          <text
            x="213"
            y="93"
            textAnchor="middle"
            fill="#52525B"
            fontFamily="JetBrains Mono, ui-monospace, monospace"
            fontSize="8.5"
            fontWeight="400"
          >
            {prLabel}
          </text>
        )}
      </svg>

      {metrics && (
        <span className="sr-only">
          Spec Diff: {rulesLabel}. Repo Scan: {filesLabel}. Gemini Fix: {findingsLabel}. Ready PR:{' '}
          {prLabel}.
        </span>
      )}
    </div>
  );
}
