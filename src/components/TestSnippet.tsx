import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { copyToClipboard } from '../services/api.ts';

interface TestSnippetProps {
  snippet: string;
}

export function TestSnippet({ snippet }: TestSnippetProps) {
  const [copied, setCopied] = useState(false);

  if (!snippet.trim()) {
    return null;
  }

  async function handleCopy() {
    const ok = await copyToClipboard(snippet);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-[#52525B]">Suggested unit test</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex min-h-[32px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-[2px] border border-[#E4E4E7] bg-white px-2.5 py-1 text-xs font-medium text-black transition-colors hover:border-black focus-visible:outline-2 focus-visible:outline-black"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copy test
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-[2px] border border-[#E4E4E7] bg-[#FAFAFA] p-3.5 font-mono text-xs leading-[1.6] text-black">
        <code>{snippet}</code>
      </pre>
    </div>
  );
}
