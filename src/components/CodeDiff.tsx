import { useMemo, useState } from 'react';
import { buildUnifiedDiff } from '../../engine/fixer.ts';

interface CodeDiffProps {
  oldCode: string;
  newCode: string;
  filePath: string;
  lineHint: number;
}

export function CodeDiff({ oldCode, newCode, filePath, lineHint }: CodeDiffProps) {
  const [viewMode, setViewMode] = useState<'unified' | 'split'>('unified');
  const diffLines = useMemo(() => buildUnifiedDiff(oldCode, newCode), [oldCode, newCode]);

  const baseLine = Math.max(1, lineHint);
  const removedLines = diffLines.filter((l) => l.type !== 'added');
  const addedLines = diffLines.filter((l) => l.type !== 'removed');

  return (
    <div className="overflow-hidden rounded-[2px] border border-[#E4E4E7] bg-[#FAFAFA]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4E7] bg-white px-3.5 py-2">
        <span className="truncate font-mono text-xs text-[#52525B]">
          {filePath} <span className="tabular-nums">· L{baseLine}</span>
        </span>
        <div
          role="group"
          aria-label="Diff layout"
          className="inline-flex shrink-0 border border-[#E4E4E7]"
        >
          <button
            type="button"
            onClick={() => setViewMode('unified')}
            aria-pressed={viewMode === 'unified'}
            className={`whitespace-nowrap px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-black ${
              viewMode === 'unified'
                ? 'bg-black text-white'
                : 'bg-white text-[#52525B] hover:text-black'
            }`}
          >
            Unified
          </button>
          <button
            type="button"
            onClick={() => setViewMode('split')}
            aria-pressed={viewMode === 'split'}
            className={`whitespace-nowrap border-l border-[#E4E4E7] px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-black ${
              viewMode === 'split'
                ? 'bg-black text-white'
                : 'bg-white text-[#52525B] hover:text-black'
            }`}
          >
            Side-by-side
          </button>
        </div>
      </div>

      {viewMode === 'unified' ? (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse font-mono text-xs leading-[1.6]">
            <tbody>
              {diffLines.map((line, index) => {
                const isRemoved = line.type === 'removed';
                const isAdded = line.type === 'added';
                const rowClass = isRemoved
                  ? 'diff-line-removed'
                  : isAdded
                    ? 'diff-line-added'
                    : 'bg-[#FAFAFA] text-black';
                const gutterClass = isRemoved
                  ? 'diff-line-removed-gutter'
                  : isAdded
                    ? 'diff-line-added-gutter'
                    : 'bg-[#FAFAFA] text-[#52525B]';
                const symbol = isRemoved ? '-' : isAdded ? '+' : ' ';
                const displayOld = line.oldLine !== undefined ? baseLine + line.oldLine - 1 : '';
                const displayNew = line.newLine !== undefined ? baseLine + line.newLine - 1 : '';

                return (
                  <tr key={index} className={rowClass}>
                    <td
                      className={`w-10 select-none border-r border-[#E4E4E7] px-2 py-0.5 text-right tabular-nums ${gutterClass}`}
                    >
                      {displayOld}
                    </td>
                    <td
                      className={`w-10 select-none border-r border-[#E4E4E7] px-2 py-0.5 text-right tabular-nums ${gutterClass}`}
                    >
                      {displayNew}
                    </td>
                    <td className="w-6 select-none px-2 py-0.5 text-center font-medium">
                      {symbol}
                    </td>
                    <td className="whitespace-pre pr-4 py-0.5">{line.content || ' '}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 divide-y divide-[#E4E4E7] overflow-x-auto lg:grid-cols-2 lg:divide-x lg:divide-y-0">
          <div className="overflow-x-auto">
            <div className="border-b border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-[11px] font-medium text-[#52525B]">
              Before (retrieved)
            </div>
            <table className="w-full border-collapse font-mono text-xs leading-[1.6]">
              <tbody>
                {removedLines.map((line, index) => {
                  const isRemoved = line.type === 'removed';
                  return (
                    <tr
                      key={index}
                      className={isRemoved ? 'diff-line-removed' : 'bg-[#FAFAFA] text-black'}
                    >
                      <td
                        className={`w-10 select-none border-r border-[#E4E4E7] px-2 py-0.5 text-right tabular-nums ${
                          isRemoved ? 'diff-line-removed-gutter' : 'text-[#52525B]'
                        }`}
                      >
                        {line.oldLine !== undefined ? baseLine + line.oldLine - 1 : ''}
                      </td>
                      <td className="whitespace-pre px-3 py-0.5">{line.content || ' '}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="overflow-x-auto">
            <div className="border-b border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-[11px] font-medium text-[#52525B]">
              After (suggested)
            </div>
            <table className="w-full border-collapse font-mono text-xs leading-[1.6]">
              <tbody>
                {addedLines.map((line, index) => {
                  const isAdded = line.type === 'added';
                  return (
                    <tr
                      key={index}
                      className={isAdded ? 'diff-line-added' : 'bg-[#FAFAFA] text-black'}
                    >
                      <td
                        className={`w-10 select-none border-r border-[#E4E4E7] px-2 py-0.5 text-right tabular-nums ${
                          isAdded ? 'diff-line-added-gutter' : 'text-[#52525B]'
                        }`}
                      >
                        {line.newLine !== undefined ? baseLine + line.newLine - 1 : ''}
                      </td>
                      <td className="whitespace-pre px-3 py-0.5">{line.content || ' '}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
