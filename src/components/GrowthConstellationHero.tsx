'use client';

import { useMemo, useState } from 'react';
import { useLocale } from './LocaleProvider';
import type { StudyDigestItem } from '../lib/daily-digest';

export type GrowthConstellationHeroProps = {
  focusByCourse: ReadonlyArray<{ course: string; activeSeconds: number }>;
  pagesReadCount: number;
  validFocusMinutes: number;
  conqueredWeakSpots: readonly StudyDigestItem[];
  newTraceableNotes: readonly StudyDigestItem[];
  weakSpots: readonly StudyDigestItem[];
  onSelectItem?: (item: StudyDigestItem) => void;
};

type StarKind = 'course' | 'conquered' | 'weak' | 'note';

type ConstellationStar = {
  id: string;
  kind: StarKind;
  x: number;
  y: number;
  r: number;
  label: string;
  sublabel: string;
  courseIndex?: number;
  item?: StudyDigestItem;
};

type ConstellationEdge = {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  length: number;
  kind: 'primary' | 'conquered' | 'weak' | 'note';
};

const WIDTH = 560;
const HEIGHT = 204;

// Deterministic static stardust backdrop (zero infinite animations, 100% SSR-deterministic).
const STARDUST: ReadonlyArray<{ x: number; y: number; r: number; o: number }> = [
  { x: 34, y: 28, r: 0.9, o: 0.36 },
  { x: 78, y: 54, r: 0.7, o: 0.25 },
  { x: 112, y: 22, r: 1.1, o: 0.42 },
  { x: 158, y: 40, r: 0.8, o: 0.28 },
  { x: 204, y: 24, r: 0.9, o: 0.34 },
  { x: 256, y: 18, r: 1.2, o: 0.45 },
  { x: 318, y: 26, r: 0.8, o: 0.3 },
  { x: 374, y: 19, r: 1.0, o: 0.38 },
  { x: 432, y: 34, r: 0.75, o: 0.26 },
  { x: 486, y: 24, r: 1.1, o: 0.44 },
  { x: 528, y: 48, r: 0.85, o: 0.32 },
  { x: 46, y: 152, r: 0.8, o: 0.28 },
  { x: 96, y: 174, r: 1.0, o: 0.35 },
  { x: 168, y: 168, r: 0.7, o: 0.24 },
  { x: 242, y: 182, r: 0.95, o: 0.32 },
  { x: 336, y: 176, r: 0.8, o: 0.28 },
  { x: 418, y: 164, r: 1.05, o: 0.36 },
  { x: 492, y: 172, r: 0.85, o: 0.3 },
  { x: 534, y: 138, r: 0.75, o: 0.24 },
  { x: 22, y: 94, r: 0.85, o: 0.28 },
];

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export default function GrowthConstellationHero({
  focusByCourse,
  pagesReadCount,
  validFocusMinutes,
  conqueredWeakSpots,
  newTraceableNotes,
  weakSpots,
  onSelectItem,
}: GrowthConstellationHeroProps) {
  const { t, locale } = useLocale();
  const [activeId, setActiveId] = useState<string | null>(null);

  const { stars, edges, courseCount } = useMemo(() => {
    const courseSeconds = new Map<string, number>();
    for (const entry of focusByCourse) {
      const key = entry.course.trim() || '__free__';
      courseSeconds.set(key, (courseSeconds.get(key) ?? 0) + entry.activeSeconds);
    }
    for (const item of [...conqueredWeakSpots, ...weakSpots, ...newTraceableNotes]) {
      const key = item.course.trim() || '__free__';
      if (!courseSeconds.has(key)) courseSeconds.set(key, 0);
    }

    const courseList = [...courseSeconds.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 5);

    const maxSec = Math.max(60, ...courseList.map(([, sec]) => sec));
    const builtStars: ConstellationStar[] = [];
    const builtEdges: ConstellationEdge[] = [];
    const coursePos = new Map<string, { x: number; y: number }>();

    // Place course primary stars along a gentle celestial arc.
    const count = courseList.length;
    courseList.forEach(([courseKey, sec], idx) => {
      const ratio = count === 1 ? 0.5 : (idx + 0.5) / count;
      const x = clamp(74 + ratio * (WIDTH - 148), 64, WIDTH - 64);
      const arcOffset = Math.sin(ratio * Math.PI) * -22;
      const jitter = ((hashString(courseKey) % 17) - 8) * 1.4;
      const y = clamp(HEIGHT * 0.54 + arcOffset + jitter, 50, HEIGHT - 54);
      const radius = clamp(5.5 + (sec / maxSec) * 6.2, 5.5, 11.7);
      const displayCourse = courseKey === '__free__' ? t('自由学习') : courseKey;
      const mins = Math.max(0, Math.round(sec / 60));
      coursePos.set(courseKey, { x, y });
      builtStars.push({
        id: `course:${courseKey}`,
        kind: 'course',
        x,
        y,
        r: radius,
        label: displayCourse,
        sublabel: mins > 0 ? t('有效专注 {n} 分钟', { n: mins }) : t('今日涉猎'),
        courseIndex: idx,
      });
    });

    // Connect primary course stars sequentially to form the day's constellation spine.
    for (let i = 0; i < courseList.length - 1; i += 1) {
      const a = coursePos.get(courseList[i][0]);
      const b = coursePos.get(courseList[i + 1][0]);
      if (a && b) {
        builtEdges.push({
          id: `spine:${i}`,
          x1: a.x,
          y1: a.y,
          x2: b.x,
          y2: b.y,
          length: Math.hypot(b.x - a.x, b.y - a.y),
          kind: 'primary',
        });
      }
    }

    const fallbackAnchor = coursePos.values().next().value ?? { x: WIDTH / 2, y: HEIGHT / 2 };

    const addSatellites = (
      items: readonly StudyDigestItem[],
      kind: 'conquered' | 'weak' | 'note',
      maxItems: number,
      baseAngle: number,
      orbitRadius: number,
      starRadius: number,
    ) => {
      const placedCoords: Array<{ x: number; y: number }> = builtStars.map(s => ({ x: s.x, y: s.y }));
      items.slice(0, maxItems).forEach((item, idx) => {
        const courseKey = item.course.trim() || '__free__';
        const anchor = coursePos.get(courseKey) ?? fallbackAnchor;
        const arcAngles = [-2.55, -1.9, -1.2, -0.5, 0.15, -2.95, 0.55];
        const baseA = baseAngle + arcAngles[idx % arcAngles.length] * 0.45 + ((hashString(item.id) % 7) - 3) * 0.04;
        let x = anchor.x;
        let y = anchor.y;
        const minDist = 44;
        for (let attempt = 0; attempt < 18; attempt += 1) {
          const ring = Math.floor(attempt / 6);
          const a = baseA + (attempt % 6) * 0.55 * (attempt % 2 === 0 ? 1 : -1);
          const dist = orbitRadius + ring * 20 + (idx % 2) * 14;
          const cx = clamp(anchor.x + Math.cos(a) * dist, 28, WIDTH - 28);
          const cy = clamp(anchor.y + Math.sin(a) * dist * 0.82, 24, HEIGHT - 28);
          const hitsCourseLabel = cy > anchor.y + 4 && cy < anchor.y + 42 && Math.abs(cx - anchor.x) < 52;
          const hitsOther = placedCoords.some(p => Math.hypot(cx - p.x, cy - p.y) < minDist);
          x = cx;
          y = cy;
          if (!hitsCourseLabel && !hitsOther) break;
        }
        placedCoords.push({ x, y });
        builtStars.push({
          id: `${kind}:${item.id}`,
          kind,
          x,
          y,
          r: starRadius,
          label: item.title,
          sublabel: `${item.course || t('自由学习')} · ${t('第 {page} 页', { page: item.page })}`,
          item,
        });
        builtEdges.push({
          id: `edge:${kind}:${item.id}`,
          x1: anchor.x,
          y1: anchor.y,
          x2: x,
          y2: y,
          length: Math.hypot(x - anchor.x, y - anchor.y),
          kind,
        });
      });
    };

    // Conquered weak spots: glowing emerald aurora stars in upper zenith arc.
    addSatellites(conqueredWeakSpots, 'conquered', 6, -Math.PI * 0.72, 62, 5.4);
    // Remaining weak spots: warm amber stars in outer arc.
    addSatellites(weakSpots, 'weak', 4, -Math.PI * 0.15, 62, 3.8);
    // New traceable notes: cool sapphire stars spaced cleanly around upper/side arc.
    addSatellites(newTraceableNotes, 'note', 5, -Math.PI * 0.45, 58, 3.4);

    return { stars: builtStars, edges: builtEdges, courseCount: courseList.length };
  }, [focusByCourse, conqueredWeakSpots, weakSpots, newTraceableNotes, t]);

  const activeStar = useMemo(
    () => stars.find((s) => s.id === activeId) ?? null,
    [stars, activeId],
  );

  const hasStars = stars.length > 0;
  const hasActivity = hasStars || pagesReadCount > 0 || validFocusMinutes > 0;

  return (
    <section className="digest-constellation" aria-label={t('今日成长星图')}>
      <div className="digest-constellation-stage">
        <svg
          className="digest-constellation-svg"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="img"
          aria-label={t('今日成长星图：阅读 {pages} 页，专注 {mins} 分钟，攻克 {conquered} 个难点', {
            pages: pagesReadCount,
            mins: validFocusMinutes,
            conquered: conqueredWeakSpots.length,
          })}
        >
          {/* Architectural astrolabe coordinate backdrop (theme-native, zero infinite animations) */}
          <g className="digest-sky-dust" aria-hidden="true">
            {STARDUST.map((dot, idx) => (
              <circle
                key={idx}
                cx={dot.x}
                cy={dot.y}
                r={dot.r}
                opacity={dot.o}
                className="digest-dust-dot"
              />
            ))}
          </g>

          {/* Dual concentric astrolabe orbits, axes & cardinal drafting ticks */}
          <g className="digest-sky-guides" aria-hidden="true">
            <ellipse
              className="digest-sky-orbit digest-sky-orbit--outer"
              cx={WIDTH / 2}
              cy={HEIGHT * 0.54}
              rx={WIDTH * 0.43}
              ry={HEIGHT * 0.38}
            />
            <ellipse
              className="digest-sky-orbit digest-sky-orbit--inner"
              cx={WIDTH / 2}
              cy={HEIGHT * 0.54}
              rx={WIDTH * 0.26}
              ry={HEIGHT * 0.22}
            />
            <line
              className="digest-sky-axis"
              x1={28}
              y1={HEIGHT * 0.54}
              x2={WIDTH - 28}
              y2={HEIGHT * 0.54}
            />
            <line
              className="digest-sky-meridian"
              x1={WIDTH / 2}
              y1={18}
              x2={WIDTH / 2}
              y2={HEIGHT - 18}
            />
            <line
              className="digest-sky-tick"
              x1={WIDTH / 2 - 4}
              y1={HEIGHT * 0.54 - HEIGHT * 0.38}
              x2={WIDTH / 2 + 4}
              y2={HEIGHT * 0.54 - HEIGHT * 0.38}
            />
            <line
              className="digest-sky-tick"
              x1={WIDTH / 2 - 4}
              y1={HEIGHT * 0.54 + HEIGHT * 0.38}
              x2={WIDTH / 2 + 4}
              y2={HEIGHT * 0.54 + HEIGHT * 0.38}
            />
            <line
              className="digest-sky-tick"
              x1={WIDTH / 2 - WIDTH * 0.43}
              y1={HEIGHT * 0.54 - 4}
              x2={WIDTH / 2 - WIDTH * 0.43}
              y2={HEIGHT * 0.54 + 4}
            />
            <line
              className="digest-sky-tick"
              x1={WIDTH / 2 + WIDTH * 0.43}
              y1={HEIGHT * 0.54 - 4}
              x2={WIDTH / 2 + WIDTH * 0.43}
              y2={HEIGHT * 0.54 + 4}
            />
          </g>

          {hasStars ? (
            <>
              {/* One-shot 520ms filament draw-in */}
              <g className="digest-constellation-edges">
                {edges.map((edge) => (
                  <line
                    key={edge.id}
                    className={`digest-edge digest-edge--${edge.kind}`}
                    x1={edge.x1}
                    y1={edge.y1}
                    x2={edge.x2}
                    y2={edge.y2}
                    strokeDasharray={edge.length.toFixed(1)}
                    style={{ '--edge-len': edge.length.toFixed(1) } as React.CSSProperties}
                  />
                ))}
              </g>

              {/* Stars */}
              <g className="digest-constellation-stars">
                {stars.map((star) => {
                  const interactive = Boolean(star.item && onSelectItem);
                  const isSelected = activeId === star.id;
                  return (
                    <g
                      key={star.id}
                      className={`digest-star digest-star--${star.kind}${isSelected ? ' is-active' : ''}${interactive ? ' is-clickable' : ''}`}
                      transform={`translate(${star.x.toFixed(1)} ${star.y.toFixed(1)})`}
                      tabIndex={0}
                      role={interactive ? 'button' : 'img'}
                      aria-label={`${star.label} · ${star.sublabel}`}
                      onMouseEnter={() => setActiveId(star.id)}
                      onMouseLeave={() => setActiveId((prev) => (prev === star.id ? null : prev))}
                      onFocus={() => setActiveId(star.id)}
                      onBlur={() => setActiveId((prev) => (prev === star.id ? null : prev))}
                      onClick={() => {
                        if (star.item && onSelectItem) onSelectItem(star.item);
                      }}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.key === ' ') && star.item && onSelectItem) {
                          e.preventDefault();
                          onSelectItem(star.item);
                        }
                      }}
                    >
                      <circle className="digest-star-halo" r={star.kind === 'conquered' ? star.r * 2.1 : star.r * 1.75} />
                      <circle className="digest-star-hover-ring" r={star.r + 4.5} />
                      <circle className="digest-star-hit" r={Math.max(18, star.r + 10)} />
                      <circle className="digest-star-core" r={star.r} />
                      {star.kind === 'conquered' && (
                        <path
                          className="digest-star-spark"
                          d="M0 -8.5 L1.5 -1.5 L8.5 0 L1.5 1.5 L0 8.5 L-1.5 1.5 L-8.5 0 L-1.5 -1.5 Z"
                          aria-hidden="true"
                        />
                      )}
                      {star.kind === 'course' && (
                        <text
                          className="digest-star-label"
                          y={(star.courseIndex ?? 0) % 2 === 1 && courseCount >= 4 ? -(star.r + 9) : star.r + 16}
                          textAnchor="middle"
                        >
                          {(() => {
                            const maxChars = courseCount >= 4 ? 6 : 10;
                            return star.label.length > maxChars ? `${star.label.slice(0, maxChars)}…` : star.label;
                          })()}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            </>
          ) : (
            /* Guiding Morning Star when today's sky is just opening (never a blank white box) */
            <g className="digest-guiding-star" transform={`translate(${WIDTH / 2} ${HEIGHT * 0.44})`}>
              <circle className="digest-guiding-halo" r={28} />
              <circle className="digest-guiding-ring" r={16} />
              <path
                className="digest-guiding-flare"
                d="M0 -13 L2.6 -2.6 L13 0 L2.6 2.6 L0 13 L-2.6 2.6 L-13 0 L-2.6 -2.6 Z"
              />
              <circle className="digest-guiding-core" r={4.2} />
              <text
                className="digest-guiding-label"
                y={36}
                textAnchor="middle"
                data-legacy-label={!hasActivity ? t('今日启明星') : undefined}
              >
                {hasActivity ? t('今日启明星已点亮') : t('今日启明星')}
              </text>
            </g>
          )}
        </svg>

        {!hasStars && (
          <p className="digest-astrolabe-hint">
            {hasActivity
              ? t('已记录今日学习起步，继续深入提问或攻克薄弱点，星盘连线会自动展开。')
              : (locale === 'en'
                ? 'Open a lecture or complete one review to start your record.'
                : '今天还没有学习记录，打开讲义或完成一次复习即可点亮记录')}
          </p>
        )}
      </div>

      <div className="digest-constellation-footer">
        {hasStars && (
          <div className="digest-star-slot" role="status" aria-live="polite">
            {activeStar ? (
              <div className="digest-star-tag">
                <span className={`digest-legend-dot digest-legend-dot--${activeStar.kind}`} aria-hidden="true" />
                <strong>{activeStar.label}</strong>
                <span className="digest-star-tag-meta">{activeStar.sublabel}</span>
              </div>
            ) : (
              <span className="digest-star-slot-hint">
                {locale === 'en' ? 'Hover or focus a star to inspect its source' : '悬停或聚焦星点可查看来源'}
              </span>
            )}
          </div>
        )}
        <div className="digest-constellation-legend" aria-label={t('星图图例')}>
          <span className="digest-legend-item">
            <i className="digest-legend-dot digest-legend-dot--course" aria-hidden="true" />
            {t('课程星')}
          </span>
          <span className="digest-legend-item">
            <i className="digest-legend-dot digest-legend-dot--conquered" aria-hidden="true" />
            {t('已攻克')}
          </span>
          <span className="digest-legend-item">
            <i className="digest-legend-dot digest-legend-dot--weak" aria-hidden="true" />
            {t('待补点')}
          </span>
          <span className="digest-legend-item">
            <i className="digest-legend-dot digest-legend-dot--note" aria-hidden="true" />
            {t('新笔记')}
          </span>
        </div>
      </div>
    </section>
  );
}
