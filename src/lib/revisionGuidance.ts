import { hashPriorityItems, PriorityItem, summarizeForLLM } from './revisionPriority';

const DEFAULT_BASE_URL = 'http://127.0.0.1:5000';

function resolveBaseUrl() {
  const env =
    typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_VISAR_API_URL?.trim();
  return env ? env.replace(/\/+$/, '') : DEFAULT_BASE_URL;
}

const cache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 30;

function cachePut(key: string, value: string) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = cache.keys().next().value;
    if (firstKey !== undefined) cache.delete(firstKey);
  }
  cache.set(key, value);
}

function buildLocalFallback(items: PriorityItem[]): string {
  if (items.length === 0) {
    return 'Your draft looks solid — no major revision issues were detected.';
  }
  const top = items[0];
  const restCount = Math.min(items.length - 1, 2);
  const tail = restCount > 0
    ? ` Then move on to ${restCount} more issue${restCount > 1 ? 's' : ''} of decreasing urgency.`
    : '';
  return `Start with the most urgent issue: ${top.title.toLowerCase()} — ${top.action.toLowerCase()}${tail}`;
}

export interface GuidanceResult {
  strategy: string;
  fromCache: boolean;
  fallback: boolean;
}

export async function generateGuidance(
  items: PriorityItem[],
  options?: { signal?: AbortSignal; limit?: number }
): Promise<GuidanceResult> {
  const limit = options?.limit ?? 8;
  const key = hashPriorityItems(items, limit);

  const cached = cache.get(key);
  if (cached) return { strategy: cached, fromCache: true, fallback: false };

  if (items.length === 0) {
    const fallback = buildLocalFallback(items);
    cachePut(key, fallback);
    return { strategy: fallback, fromCache: false, fallback: true };
  }

  const summary = summarizeForLLM(items, limit);

  try {
    const response = await fetch(`${resolveBaseUrl()}/revisionGuidance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ issues: summary, count: items.length }),
      signal: options?.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = (await response.json()) as { strategy?: string };
    const strategy = (data?.strategy ?? '').trim();
    if (!strategy) throw new Error('Empty strategy returned');
    cachePut(key, strategy);
    return { strategy, fromCache: false, fallback: false };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    const fallback = buildLocalFallback(items);
    return { strategy: fallback, fromCache: false, fallback: true };
  }
}

export function clearGuidanceCacheFor(items: PriorityItem[], limit = 8): void {
  cache.delete(hashPriorityItems(items, limit));
}
