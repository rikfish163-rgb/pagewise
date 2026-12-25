import { useCallback, useRef } from 'react';

export async function studyRequest<T>(path: string, body?: unknown) {
  const res = await fetch(
    '/api/study/' + path,
    body ? { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {},
  );
  const data = await res.json<T & { error?: string }>();
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data;
}

// A lost response can change the next balance quote. Replay the original ID and
// quote together because the server includes both in its billing contract.
export function useToolRequest() {
  const pending = useRef<{ input: string; id: string; quote?: number } | null>(null);
  return useCallback(async <T extends object>(path: string, body: T & { maxCredits?: number }) => {
    const { maxCredits, ...args } = body;
    const input = JSON.stringify([path, args]);
    if (pending.current?.input !== input) {
      pending.current = { input, id: crypto.randomUUID(), quote: maxCredits };
    }
    const operation = pending.current;
    const res = await fetch('/api/study/tools/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...args, maxCredits: operation.quote, requestId: operation.id }),
    });
    const payload = await res.json<{ code?: string }>();
    if (pending.current === operation && (res.ok || payload?.code === 'quote_changed')) pending.current = null;
    return { res, payload };
  }, []);
}
