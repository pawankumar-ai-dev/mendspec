import { Check, Copy, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { TargetApi } from '../../engine/types.ts';
import { copyToClipboard } from '../services/api.ts';

interface GitHubActionModalProps {
  open: boolean;
  onClose: () => void;
  targetApi: TargetApi;
  onWorkflowCopied?: (targetApi: TargetApi) => void;
}

function buildWorkflowYaml(targetApi: TargetApi): string {
  const apiFlag = targetApi === 'Custom Changelog Text' ? 'OpenAI' : targetApi;
  const branchSlug = apiFlag
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  return `name: Mendspec API Drift Check

on:
  pull_request:
    branches: [main]
  schedule:
    # Weekly scan every Monday at 09:00 UTC
    - cron: '0 9 * * 1'
  workflow_dispatch:

permissions:
  contents: write
  pull-requests: write

jobs:
  drift-scan:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '22'

      - name: Install dependencies
        run: npm ci

      - name: Run Mendspec scan and apply verified fixes
        id: drift_check
        env:
          GEMINI_API_KEY: \${{ secrets.GEMINI_API_KEY }}
        run: |
          npx tsx engine/cli.ts --api "${apiFlag}" --dir . > /tmp/mendspec-report.json
          node --input-type=module <<'EOF'
          import fs from 'node:fs';
          import path from 'node:path';

          const repoRoot = process.cwd();
          const outputFile = process.env.GITHUB_OUTPUT;
          const report = JSON.parse(fs.readFileSync('/tmp/mendspec-report.json', 'utf8'));
          const rawFindings = Array.isArray(report.findings) ? report.findings : [];

          const isSafeRelPath = (p) => {
            if (typeof p !== 'string' || p.includes('\\0')) return false;
            const trimmed = p.trim();
            if (!trimmed || trimmed.startsWith('/') || trimmed.startsWith('\\\\') || /^[a-zA-Z]:/.test(trimmed)) return false;
            const segments = trimmed.replace(/\\\\/g, '/').split('/');
            return segments.length > 0 && !segments.some((s) => s === '..');
          };

          const verified = rawFindings.filter((f) => {
            if (!f || typeof f !== 'object') return false;
            if (!isSafeRelPath(f.filePath)) return false;
            if (typeof f.oldCode !== 'string' || typeof f.newCode !== 'string') return false;
            if (!f.oldCode.trim() || !f.newCode.trim()) return false;
            if (f.oldCode.trim() === f.newCode.trim()) return false;
            if (typeof f.reason === 'string' && f.reason.startsWith('Verification needed:')) return false;
            return true;
          });

          let appliedCount = 0;
          for (const finding of verified) {
            const targetPath = path.resolve(repoRoot, finding.filePath.trim());
            if (!targetPath.startsWith(repoRoot + path.sep) || !fs.existsSync(targetPath)) {
              continue;
            }
            const source = fs.readFileSync(targetPath, 'utf8');
            const firstIdx = source.indexOf(finding.oldCode);
            if (firstIdx === -1) continue;
            // Apply only unique verbatim matches to avoid ambiguous edits
            if (source.indexOf(finding.oldCode, firstIdx + finding.oldCode.length) !== -1) {
              continue;
            }
            const updated =
              source.slice(0, firstIdx) +
              finding.newCode +
              source.slice(firstIdx + finding.oldCode.length);
            if (updated !== source) {
              fs.writeFileSync(targetPath, updated, 'utf8');
              appliedCount++;
            }
          }

          if (outputFile) {
            fs.appendFileSync(outputFile, \`has_fixes=\${appliedCount > 0 ? 'true' : 'false'}\\n\`);
          }
          console.log(\`Verified fixes found: \${verified.length}; patches applied: \${appliedCount}\`);
          EOF

      - name: Verify repository tests
        id: verify_tests
        if: steps.drift_check.outputs.has_fixes == 'true'
        run: npm test --if-present

      - name: Open automated Pull Request
        if: steps.verify_tests.outcome == 'success' && steps.drift_check.outputs.has_fixes == 'true'
        uses: peter-evans/create-pull-request@v7
        with:
          token: \${{ secrets.GITHUB_TOKEN }}
          commit-message: 'chore(api): address ${apiFlag} API drift findings'
          title: 'Mendspec: ${apiFlag} API migration fixes'
          body: |
            Automated API drift scan completed by Mendspec.
            Verified patches were applied and repository tests passed (\`npm test --if-present\`).
            Review the diff before merging.
          branch: mendspec/${branchSlug}-updates
`;
}

export function GitHubActionModal({
  open,
  onClose,
  targetApi,
  onWorkflowCopied,
}: GitHubActionModalProps) {
  const [copied, setCopied] = useState(false);
  const yaml = buildWorkflowYaml(targetApi);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function handleCopy() {
    const ok = await copyToClipboard(yaml);
    if (ok) {
      setCopied(true);
      onWorkflowCopied?.(targetApi);
      setTimeout(() => setCopied(false), 1800);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mendspec-action-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-3xl flex-col rounded-[2px] border border-[#E4E4E7] bg-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E4E4E7] px-6 py-4">
          <div className="space-y-1">
            <h2
              id="mendspec-action-modal-title"
              className="text-lg font-semibold text-black"
            >
              Automate Mendspec with GitHub Actions
            </h2>
            <p className="font-mono text-xs text-[#52525B]">.github/workflows/mendspec.yml</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-[2px] p-1.5 text-[#52525B] transition-colors hover:bg-[#FAFAFA] hover:text-black focus-visible:outline-2 focus-visible:outline-black"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-5 space-y-5">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-[#52525B]">
            <li>
              Add <code className="font-mono text-xs text-black">GEMINI_API_KEY</code> under your
              repository <strong className="font-medium text-black">Settings → Secrets and variables → Actions</strong>.
            </li>
            <li>
              Ensure Pull Request creation is enabled under{' '}
              <strong className="font-medium text-black">Settings → Actions → General → Workflow permissions</strong>.
            </li>
            <li>
              Save the YAML below to{' '}
              <code className="font-mono text-xs text-black">.github/workflows/mendspec.yml</code> on
              your default branch.
            </li>
          </ol>

          <pre className="overflow-x-auto rounded-[2px] border border-[#E4E4E7] bg-[#FAFAFA] p-4 font-mono text-xs leading-[1.6] text-black">
            <code>{yaml}</code>
          </pre>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#E4E4E7] px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-[2px] border border-[#E4E4E7] bg-white px-4 py-2 text-sm font-medium text-black transition-colors hover:border-black focus-visible:outline-2 focus-visible:outline-black"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-[2px] bg-black px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                Copied YAML
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" aria-hidden="true" />
                Copy workflow YAML
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
