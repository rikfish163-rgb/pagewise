export type DustParticle = {
  restX: number;
  restY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  phase: number;
};

export type DustConfig = {
  count: number;
  maxDpr: number;
  maxBackingArea: number;
  influenceRadius: number;
  maxImpulse: number;
  stiffness: number;
  damping: number;
  settlePosPx: number;
  settleVelPxPerSec: number;
  maxDtSec: number;
};

export type CanvasBacking = {
  dpr: number;
  backingWidth: number;
  backingHeight: number;
};

export type PointerPoint = {
  x: number;
  y: number;
};

export type DustStepResult = {
  settled: boolean;
  maxDisplacement: number;
  maxSpeed: number;
};

export const DEFAULT_DUST_CONFIG: DustConfig = {
  count: 44,
  maxDpr: 2,
  maxBackingArea: 2_500_000,
  influenceRadius: 120,
  maxImpulse: 180,
  stiffness: 42,
  damping: 11,
  settlePosPx: 0.15,
  settleVelPxPerSec: 1.2,
  maxDtSec: 0.032,
};

function mulberry32(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function computeCanvasBacking(
  cssWidth: number,
  cssHeight: number,
  devicePixelRatio: number,
  maxDpr = DEFAULT_DUST_CONFIG.maxDpr,
  maxArea = DEFAULT_DUST_CONFIG.maxBackingArea,
): CanvasBacking {
  const safeW = Number.isFinite(cssWidth) && cssWidth > 0 ? cssWidth : 1;
  const safeH = Number.isFinite(cssHeight) && cssHeight > 0 ? cssHeight : 1;
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const safeMaxDpr = Number.isFinite(maxDpr) && maxDpr > 0 ? maxDpr : DEFAULT_DUST_CONFIG.maxDpr;
  const safeMaxArea =
    Number.isFinite(maxArea) && maxArea > 0 ? maxArea : DEFAULT_DUST_CONFIG.maxBackingArea;

  let dpr = Math.min(safeDpr, safeMaxDpr);
  const cssArea = safeW * safeH;
  if (cssArea * dpr * dpr > safeMaxArea) {
    dpr = Math.sqrt(safeMaxArea / cssArea);
  }

  const backingWidth = Math.max(1, Math.floor(safeW * dpr));
  const backingHeight = Math.max(1, Math.floor(safeH * dpr));

  return { dpr, backingWidth, backingHeight };
}

export function createDustField(
  width: number,
  height: number,
  count: number,
  seed: number,
): DustParticle[] {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(count) ||
    width <= 0 ||
    height <= 0 ||
    count <= 0
  ) {
    return [];
  }

  const total = Math.floor(count);
  const rng = mulberry32(seed);
  const aspect = width / height;
  const cols = Math.max(1, Math.round(Math.sqrt(total * aspect)));
  const rows = Math.max(1, Math.ceil(total / cols));
  const cellW = width / cols;
  const cellH = height / rows;
  const cellCount = cols * rows;

  const cellIndices = Array.from({ length: cellCount }, (_, i) => i);
  for (let i = cellCount - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = cellIndices[i];
    cellIndices[i] = cellIndices[j];
    cellIndices[j] = tmp;
  }

  const padX = Math.min(4, width * 0.1);
  const padY = Math.min(4, height * 0.1);
  const particles: DustParticle[] = [];

  for (let i = 0; i < total; i++) {
    const cell = cellIndices[i];
    const col = cell % cols;
    const row = Math.floor(cell / cols);
    const rawX = (col + 0.15 + 0.7 * rng()) * cellW;
    const rawY = (row + 0.15 + 0.7 * rng()) * cellH;
    const restX = Math.min(width - padX, Math.max(padX, rawX));
    const restY = Math.min(height - padY, Math.max(padY, rawY));

    particles.push({
      restX,
      restY,
      x: restX,
      y: restY,
      vx: 0,
      vy: 0,
      radius: 1.0 + rng() * 1.0,
      alpha: 0.14 + rng() * 0.18,
      phase: rng() * Math.PI * 2,
    });
  }

  return particles;
}

export function applyPointerImpulse(
  particles: DustParticle[],
  prevPointer: PointerPoint | null,
  nextPointer: PointerPoint | null,
  radius: number,
  maxImpulse: number,
): boolean {
  if (!prevPointer || !nextPointer || radius <= 0 || maxImpulse <= 0) {
    return false;
  }

  const moveX = nextPointer.x - prevPointer.x;
  const moveY = nextPointer.y - prevPointer.y;
  const moveDist = Math.hypot(moveX, moveY);
  if (!Number.isFinite(moveDist) || moveDist === 0) {
    return false;
  }

  const dirX = moveX / moveDist;
  const dirY = moveY / moveDist;
  const baseImpulse = Math.min(maxImpulse, moveDist * 4.5);
  let perturbed = false;

  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    const dx = p.x - nextPointer.x;
    const dy = p.y - nextPointer.y;
    const dist = Math.hypot(dx, dy);
    if (dist >= radius) continue;

    const falloff = 1 - dist / radius;
    const impulse = baseImpulse * falloff * falloff;
    const invDist = dist > 0.001 ? 1 / dist : 0;
    const radialX = dx * invDist;
    const radialY = dy * invDist;

    p.vx += (dirX * 0.72 + radialX * 0.28) * impulse;
    p.vy += (dirY * 0.72 + radialY * 0.28) * impulse;

    const speed = Math.hypot(p.vx, p.vy);
    if (speed > maxImpulse) {
      const scale = maxImpulse / speed;
      p.vx *= scale;
      p.vy *= scale;
    }

    perturbed = true;
  }

  return perturbed;
}

function harmonicStepMatrix(
  dt: number,
  stiffness: number,
  damping: number,
): [number, number, number, number] {
  const alpha = damping / 2;
  const disc = stiffness - alpha * alpha;

  if (disc > 1e-9) {
    const omega = Math.sqrt(disc);
    const decay = Math.exp(-alpha * dt);
    const cos = Math.cos(omega * dt);
    const sin = Math.sin(omega * dt);
    const sinOverOmega = sin / omega;
    return [
      decay * (cos + alpha * sinOverOmega),
      decay * sinOverOmega,
      decay * (-stiffness * sinOverOmega),
      decay * (cos - alpha * sinOverOmega),
    ];
  }

  if (disc < -1e-9) {
    const gamma = Math.sqrt(-disc);
    const r1 = -alpha + gamma;
    const r2 = -alpha - gamma;
    const e1 = Math.exp(r1 * dt);
    const e2 = Math.exp(r2 * dt);
    const inv2Gamma = 1 / (2 * gamma);
    const a11 = ((alpha + gamma) * e1 - (alpha - gamma) * e2) * inv2Gamma;
    const a12 = (e1 - e2) * inv2Gamma;
    const a21 = (r1 * (alpha + gamma) * e1 - r2 * (alpha - gamma) * e2) * inv2Gamma;
    const a22 = (r1 * e1 - r2 * e2) * inv2Gamma;
    return [a11, a12, a21, a22];
  }

  const decay = Math.exp(-alpha * dt);
  return [
    decay * (1 + alpha * dt),
    decay * dt,
    decay * (-stiffness * dt),
    decay * (1 - alpha * dt),
  ];
}

export function stepDustField(
  particles: DustParticle[],
  dtSec: number,
  config: DustConfig = DEFAULT_DUST_CONFIG,
): DustStepResult {
  const dt = Math.min(config.maxDtSec, Math.max(0, Number.isFinite(dtSec) ? dtSec : 0));

  let maxDisplacement = 0;
  let maxSpeed = 0;

  if (dt === 0) {
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const disp = Math.hypot(p.x - p.restX, p.y - p.restY);
      const speed = Math.hypot(p.vx, p.vy);
      if (disp <= config.settlePosPx && speed <= config.settleVelPxPerSec) {
        p.x = p.restX;
        p.y = p.restY;
        p.vx = 0;
        p.vy = 0;
      } else {
        if (disp > maxDisplacement) maxDisplacement = disp;
        if (speed > maxSpeed) maxSpeed = speed;
      }
    }
    return {
      settled: maxDisplacement === 0 && maxSpeed === 0,
      maxDisplacement,
      maxSpeed,
    };
  }

  const [a11, a12, a21, a22] = harmonicStepMatrix(dt, config.stiffness, config.damping);

  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    const ux = p.x - p.restX;
    const uy = p.y - p.restY;
    if (ux === 0 && uy === 0 && p.vx === 0 && p.vy === 0) {
      continue;
    }

    const nextUx = a11 * ux + a12 * p.vx;
    const nextVx = a21 * ux + a22 * p.vx;
    const nextUy = a11 * uy + a12 * p.vy;
    const nextVy = a21 * uy + a22 * p.vy;

    const disp = Math.hypot(nextUx, nextUy);
    const speed = Math.hypot(nextVx, nextVy);

    if (disp <= config.settlePosPx && speed <= config.settleVelPxPerSec) {
      p.x = p.restX;
      p.y = p.restY;
      p.vx = 0;
      p.vy = 0;
    } else {
      p.x = p.restX + nextUx;
      p.y = p.restY + nextUy;
      p.vx = nextVx;
      p.vy = nextVy;
      if (disp > maxDisplacement) maxDisplacement = disp;
      if (speed > maxSpeed) maxSpeed = speed;
    }
  }

  return {
    settled: maxDisplacement === 0 && maxSpeed === 0,
    maxDisplacement,
    maxSpeed,
  };
}
