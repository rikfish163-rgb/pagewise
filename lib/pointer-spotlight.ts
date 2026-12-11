export type SpotlightRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type SpotlightPercent = {
  x: number;
  y: number;
};

export type SpotlightEligibility = {
  pointerType: string;
  reducedMotion: boolean;
  background?: string | null;
  motion?: string | null;
  reading: boolean;
};

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.min(100, Math.max(0, value));
}

export function computeSpotlightPercent(
  clientX: number,
  clientY: number,
  rect: SpotlightRect,
): SpotlightPercent {
  if (
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    rect.width <= 0 ||
    rect.height <= 0
  ) {
    return { x: 50, y: 50 };
  }

  const x = clampPercent(((clientX - rect.left) / rect.width) * 100);
  const y = clampPercent(((clientY - rect.top) / rect.height) * 100);
  return { x, y };
}

export function isSpotlightAllowed({
  pointerType,
  reducedMotion,
  background,
  motion,
  reading,
}: SpotlightEligibility): boolean {
  if (pointerType === 'touch') return false;
  if (reducedMotion) return false;
  if ((background ?? 'paper') !== 'paper') return false;
  if (motion === 'off') return false;
  if (reading) return false;
  return true;
}
