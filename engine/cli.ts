import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import {
  buildFixSystemInstruction,
  buildFixUserPrompt,
  FINDINGS_JSON_SCHEMA,
  verifyFindingsAgainstSnippets,
} from './fixer.ts';
import { extractSnippets, getRulePackForApi, selectRelevantPaths } from './scanner.ts';
import { isTargetApi, validateFinding, type Finding, type SourceFile, type TargetApi } from './types.ts';

function collectLocalFiles(rootDir: string, currentDir: string, out: string[]): void {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const absPath = path.join(currentDir, entry.name);
    const relPath = path.relative(rootDir, absPath).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      if (['node_modules', 'dist', 'build', '.git', 'vendor', 'coverage'].includes(entry.name)) {
        continue;
      }
      collectLocalFiles(rootDir, absPath, out);
    } else if (entry.isFile()) {
      out.push(relPath);
    }
  }
}

function parseArg(name: string, fallback?: string): string | undefined {
  const prefix = `--${name}=`;
  const eq = process.argv.find((a) => a.startsWith(prefix));
  if (eq) return eq.slice(prefix.length);
  const idx = process.argv.indexOf(`--${name}`);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

async function runCli(): Promise<void> {
  const apiArg = parseArg('api', 'OpenAI') ?? 'OpenAI';
  const dirArg = path.resolve(parseArg('dir', '.') ?? '.');
  const failOnDrift = process.argv.includes('--fail-on-drift');
  const customFile = parseArg('changelog-file');

  if (!isTargetApi(apiArg)) {
    console.error(`Unsupported API target "${apiArg}". Use OpenAI, Stripe, Twilio, or Custom Changelog Text.`);
    process.exit(2);
  }
  const targetApi: TargetApi = apiArg;
  const customText = customFile ? fs.readFileSync(path.resolve(customFile), 'utf8') : undefined;

  const allPaths: string[] = [];
  collectLocalFiles(dirArg, dirArg, allPaths);
  const selected = selectRelevantPaths(allPaths, targetApi, 8, customText);

  const files: SourceFile[] = selected.map((relPath) => {
    const absPath = path.resolve(dirArg, relPath);
    if (!absPath.startsWith(dirArg + path.sep)) {
      throw new Error(`Unsafe path detected: ${relPath}`);
    }
    const content = fs.readFileSync(absPath, 'utf8');
    return { path: relPath, content, size: Buffer.byteLength(content, 'utf8') };
  });

  const rulePack = getRulePackForApi(targetApi, customText);
  const snippets = extractSnippets(files, rulePack);

  let findings: Finding[] = [];
  let summary = '';

  if (snippets.length === 0) {
    summary = `No matching ${targetApi} drift patterns found across ${files.length} scanned source file(s).`;
  } else if (!process.env.GEMINI_API_KEY) {
    console.error(
      'Gemini API key is not configured. Add GEMINI_API_KEY to your server environment and restart the application.'
    );
    process.exit(1);
  } else {
    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: buildFixSystemInstruction(),
      input: buildFixUserPrompt(path.basename(dirArg), rulePack, snippets),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: FINDINGS_JSON_SCHEMA as unknown as Record<string, unknown>,
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{"summary":"","findings":[]}') as {
      summary?: string;
      findings?: unknown[];
    };
    const valid = (parsed.findings ?? [])
      .map((item) => validateFinding(item))
      .filter((item): item is Finding => item !== null);
    findings = verifyFindingsAgainstSnippets(valid, snippets);
    summary = parsed.summary || `Detected ${findings.length} potential API drift finding(s).`;
  }

  console.log(
    JSON.stringify(
      {
        repo: path.basename(dirArg),
        targetApi,
        summary,
        findings,
      },
      null,
      2
    )
  );

  if (failOnDrift && findings.some((f) => f.severity === 'critical' || f.severity === 'high')) {
    process.exit(1);
  }
}

runCli().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : 'Mendspec CLI failed.');
  process.exit(1);
});
