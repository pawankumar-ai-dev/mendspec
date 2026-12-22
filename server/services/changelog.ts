import { getRulePackForApi } from '../../engine/scanner.ts';
import type { RulePack, TargetApi } from '../../engine/types.ts';

interface OfficialSdkReleaseSource {
  owner: string;
  repo: string;
  docsUrl: string;
}

const RELEASE_SOURCES: Partial<Record<TargetApi, OfficialSdkReleaseSource>> = {
  OpenAI: {
    owner: 'openai',
    repo: 'openai-node',
    docsUrl: 'https://platform.openai.com/docs/deprecations',
  },
  Stripe: {
    owner: 'stripe',
    repo: 'stripe-node',
    docsUrl: 'https://docs.stripe.com/upgrades',
  },
  Twilio: {
    owner: 'twilio',
    repo: 'twilio-node',
    docsUrl: 'https://www.twilio.com/en-us/changelog',
  },
};

interface GitHubLatestRelease {
  tag_name?: string;
  published_at?: string;
  html_url?: string;
}

interface CacheEntry {
  fetchedAt: number;
  tagName: string;
  publishedAt: string;
  htmlUrl: string;
}

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const releaseCache = new Map<TargetApi, CacheEntry>();

async function fetchLatestOfficialRelease(api: TargetApi): Promise<CacheEntry | null> {
  const source = RELEASE_SOURCES[api];
  if (!source) return null;

  const cached = releaseCache.get(api);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);

  try {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Mendspec-Changelog/1.0',
    };
    const token = process.env.GITHUB_TOKEN?.trim();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const url = `https://api.github.com/repos/${source.owner}/${source.repo}/releases/latest`;
    const response = await fetch(url, { headers, signal: controller.signal });
    if (!response.ok) return null;

    const data = (await response.json()) as GitHubLatestRelease;
    if (!data.tag_name) return null;

    const entry: CacheEntry = {
      fetchedAt: Date.now(),
      tagName: data.tag_name,
      publishedAt: data.published_at?.slice(0, 10) || new Date().toISOString().slice(0, 10),
      htmlUrl: data.html_url || source.docsUrl,
    };
    releaseCache.set(api, entry);
    return entry;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function loadRulePackWithIntelligence(
  targetApi: TargetApi,
  customChangelogText?: string
): Promise<{ rulePack: RulePack; liveChangelogUsed: boolean }> {
  const basePack = getRulePackForApi(targetApi, customChangelogText);

  if (targetApi === 'Custom Changelog Text' || targetApi === 'MCP / Agent Tools') {
    return { rulePack: basePack, liveChangelogUsed: false };
  }

  const liveRelease = await fetchLatestOfficialRelease(targetApi);
  if (!liveRelease) {
    return {
      rulePack: {
        ...basePack,
        sourceMode: 'versioned-catalog',
        notice: `Using cached ${targetApi} migration rules (${basePack.version}). Live release metadata was unavailable during this scan.`,
      },
      liveChangelogUsed: false,
    };
  }

  return {
    rulePack: {
      ...basePack,
      version: `${basePack.version} (latest SDK ${liveRelease.tagName})`,
      retrievedAt: liveRelease.publishedAt,
      sourceMode: 'live-changelog',
      sourceUrl: liveRelease.htmlUrl,
      notice: `Checked live ${targetApi} SDK release ${liveRelease.tagName} (${liveRelease.publishedAt}) paired with Mendspec verified migration rules.`,
    },
    liveChangelogUsed: true,
  };
}
