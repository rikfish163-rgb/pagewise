import { useCallback, useRef } from 'react';

// Keep the ID across a lost response. A completed request or changed input starts a new operation.
export function useToolRequest() {
  const pending = useRef<{ input: string; id: string } | null>(null);
  return useCallback(async (path: string, body: object) => {
    const input = JSON.stringify(body);
    if (pending.current?.input !== input) pending.current = { input, id: crypto.randomUUID() };
    const operation = pending.current;
    const res = await fetch('/api/study/tools/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, requestId: operation.id }),
    });
    const payload = await res.json();
    if (res.ok && pending.current === operation) pending.current = null;
    return { res, payload };
  }, []);
}
