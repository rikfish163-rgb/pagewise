import type { DevClockState } from './v3-contract.ts';

let clientOffsetMs = 0;
const listeners = new Set<() => void>();

export function isDevClockClientEnabled(): boolean {
  return process.env.NODE_ENV !== 'production';
}

export function getClientLogicalNow(): number {
  return Date.now() + (isDevClockClientEnabled() ? clientOffsetMs : 0);
}

export function getClientClockOffsetMs(): number {
  return isDevClockClientEnabled() ? clientOffsetMs : 0;
}

export function setClientClockOffsetMs(offsetMs: number): void {
  if (!isDevClockClientEnabled()) return;
  const next = Number.isFinite(offsetMs) ? Math.trunc(offsetMs) : 0;
  if (next === clientOffsetMs) return;
  clientOffsetMs = next;
  for (const listener of listeners) listener();
}

export function subscribeClientClock(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function buildClockState(offsetMs: number, realNow = Date.now(), enabled = true): DevClockState {
  const effectiveOffset = enabled && Number.isFinite(offsetMs) ? Math.trunc(offsetMs) : 0;
  const logicalNow = realNow + effectiveOffset;
  return {
    enabled,
    realNow,
    offsetMs: effectiveOffset,
    logicalNow,
    logicalIso: new Date(logicalNow).toISOString(),
  };
}
