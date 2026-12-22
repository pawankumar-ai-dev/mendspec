import { Router } from 'express';
import { extractSnippets, getSampleOutdatedRepo } from '../../engine/scanner.ts';
import type { ScanResponse } from '../../engine/types.ts';
import { scanRateLimiter } from '../middleware/rateLimit.ts';
import { validateScanBody, type ValidatedScanRequest } from '../middleware/validation.ts';
import { loadRulePackWithIntelligence } from '../services/changelog.ts';
import { analyzeSnippetsWithGemini, GeminiServiceError } from '../services/gemini.ts';
import { fetchPublicRepositoryFiles, GitHubScanError } from '../services/github.ts';

const router = Router();

router.post('/', scanRateLimiter, validateScanBody, async (_req, res) => {
  const request = res.locals.scanRequest as ValidatedScanRequest;

  try {
    // Load versioned migration rules (and check live SDK release metadata when available)
    const { rulePack, liveChangelogUsed } = await loadRulePackWithIntelligence(
      request.targetApi,
      request.customChangelogText
    );

    // Sample Mode uses predefined local snippets; never claims to scan a real GitHub repo.
    if (request.sampleMode) {
      const sample = getSampleOutdatedRepo(request.targetApi);
      const snippets = extractSnippets(sample.files, rulePack);
      const analysis = await analyzeSnippetsWithGemini(sample.repo, rulePack, snippets);

      const payload: ScanResponse = {
        repo: sample.repo,
        targetApi: request.targetApi,
        summary: analysis.summary,
        findings: analysis.findings,
        meta: {
          isSample: true,
          sourceMode: rulePack.sourceMode,
          sourceNotice: rulePack.notice,
          sourceUrl: rulePack.sourceUrl || undefined,
          ruleVersion: rulePack.version,
          retrievedAt: rulePack.retrievedAt,
          filesScanned: sample.files.length,
          filesAnalyzed: sample.files.length,
          scannedPaths: sample.files.map((f) => f.path),
          liveChangelogUsed,
        },
      };

      res.json(payload);
      return;
    }

    // Real public GitHub repository scan
    const parsedRepo = request.parsedRepo;
    if (!parsedRepo) {
      res.status(400).json({ error: 'A valid public GitHub repository URL is required.' });
      return;
    }

    const bundle = await fetchPublicRepositoryFiles(
      parsedRepo,
      request.targetApi,
      request.customChangelogText,
      rulePack
    );

    const snippets = extractSnippets(bundle.files, rulePack);
    if (snippets.length === 0) {
      const cleanPayload: ScanResponse = {
        repo: bundle.fullName,
        targetApi: request.targetApi,
        summary: 'No outdated patterns matching the selected migration rules were found in the scanned files.',
        findings: [],
        meta: {
          isSample: false,
          sourceMode: rulePack.sourceMode,
          sourceNotice: rulePack.notice,
          sourceUrl: rulePack.sourceUrl || undefined,
          ruleVersion: rulePack.version,
          retrievedAt: rulePack.retrievedAt,
          filesScanned: bundle.files.length,
          filesAnalyzed: 0,
          scannedPaths: bundle.files.map((f) => f.path),
          defaultBranch: bundle.defaultBranch,
          liveChangelogUsed,
          coverage: bundle.coverage,
          notices: bundle.notices.length > 0 ? bundle.notices : undefined,
          manifestMatches: bundle.manifestMatches.length > 0 ? bundle.manifestMatches : undefined,
        },
      };
      res.json(cleanPayload);
      return;
    }

    const analysis = await analyzeSnippetsWithGemini(bundle.fullName, rulePack, snippets);

    const payload: ScanResponse = {
      repo: bundle.fullName,
      targetApi: request.targetApi,
      summary: analysis.summary,
      findings: analysis.findings,
      meta: {
        isSample: false,
        sourceMode: rulePack.sourceMode,
        sourceNotice: rulePack.notice,
        sourceUrl: rulePack.sourceUrl || undefined,
        ruleVersion: rulePack.version,
        retrievedAt: rulePack.retrievedAt,
        filesScanned: bundle.files.length,
        filesAnalyzed: new Set(snippets.map((s) => s.filePath)).size,
        scannedPaths: bundle.files.map((f) => f.path),
        defaultBranch: bundle.defaultBranch,
        liveChangelogUsed,
        coverage: bundle.coverage,
        notices: bundle.notices.length > 0 ? bundle.notices : undefined,
        manifestMatches: bundle.manifestMatches.length > 0 ? bundle.manifestMatches : undefined,
      },
    };

    res.json(payload);
  } catch (err: unknown) {
    if (err instanceof GitHubScanError || err instanceof GeminiServiceError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(500).json({
      error: 'An unexpected error occurred while scanning the repository. Please try again.',
    });
  }
});

export default router;
