import type { ScanResponse, TargetApi } from '../../engine/types.ts';

export interface ScanRequestPayload {
  repoUrl?: string;
  targetApi: TargetApi;
  customChangelogText?: string;
  sampleMode?: boolean;
}

export async function runRepositoryScan(payload: ScanRequestPayload): Promise<ScanResponse> {
  const response = await fetch('/api/scan', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => null)) as
    | (ScanResponse & { error?: string })
    | { error?: string }
    | null;

  if (!response.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `Scan request failed with status ${response.status}.`;
    throw new Error(message);
  }

  if (!data || !('findings' in data) || !Array.isArray(data.findings)) {
    throw new Error('Server returned an unexpected scan response format.');
  }

  return data as ScanResponse;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
