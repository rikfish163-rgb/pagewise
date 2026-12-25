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
const HEIGHT = 188;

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
  const { t } = useLocale();
  const [activeId, setActiveId] = useState<string | null>(null);

  const { stars, edges } = useMemo(() => {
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
      const y = clamp(HEIGHT * 0.54 + arcOffset + jitter, 46, HEIGHT - 50);
      const radius = clamp(5.5 + (sec / maxSec) * 6.5, 5.5, 12);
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
      items.slice(0, maxItems).forEach((item, idx) => {
        const courseKey = item.course.trim() || '__free__';
        const anchor = coursePos.get(courseKey) ?? fallbackAnchor;
        const angle = baseAngle + idx * 0.72 + ((hashString(item.id) % 11) - 5) * 0.06;
        const dist = orbitRadius + (idx % 2) * 12;
        const x = clamp(anchor.x + Math.cos(angle) * dist, 28, WIDTH - 28);
        const y = clamp(anchor.y + Math.sin(angle) * dist * 0.72, 24, HEIGHT - 28);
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

    // Conquered weak spots: ONLY glowing aurora stars, positioned in the upper zenith arc.
    addSatellites(conqueredWeakSpots, 'conquered', 6, -Math.PI * 0.72, 46, 5.2);
    // Remaining weak spots: small quiet warm-ink stars in lower orbit.
    addSatellites(weakSpots, 'weak', 4, Math.PI * 0.22, 42, 3.6);
    // New traceable notes: subtle cool-ink stars tucked nearby.
    addSatellites(newTraceableNotes, 'note', 5, -Math.PI * 0.18, 38, 3.2);

    return { stars: builtStars, edges: builtEdges };
  }, [focusByCourse, conqueredWeakSpots, weakSpots, newTraceableNotes, t]);

  const activeStar = useMemo(
    () => stars.find((s) => s.id === activeId) ?? null,
    [stars, activeId],
  );

  const hasActivity = stars.length > 0 || pagesReadCount > 0 || validFocusMinutes > 0;

  return (
    <section className="digest-constellation" aria-label={t('今日成长星图')}>
      <div className="digest-constellation-stage">
        {hasActivity ? (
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
            {/* Subtle meridian guide arcs */}
            <ellipse
              className="digest-sky-orbit"
              cx={WIDTH / 2}
              cy={HEIGHT * 0.56}
              rx={WIDTH * 0.42}
              ry={HEIGHT * 0.34}
            />
            <line
              className="digest-sky-axis"
              x1={32}
              y1={HEIGHT * 0.56}
              x2={WIDTH - 32}
              y2={HEIGHT * 0.56}
            />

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
                    {/* ONLY conquered weak spots carry the soft aurora bloom */}
                    {star.kind === 'conquered' && (
                      <circle className="digest-star-halo" r={star.r * 2.5} />
                    )}
                    <circle className="digest-star-hit" r={Math.max(12, star.r + 7)} />
                    <circle className="digest-star-core" r={star.r} />
                    {star.kind === 'course' && (
                      <text className="digest-star-label" y={star.r + 14} textAnchor="middle">
                        {star.label.length > 10 ? `${star.label.slice(0, 10)}…` : star.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          </svg>
        ) : (
          <div className="digest-constellation-empty">
            <span className="digest-empty-dot" aria-hidden="true" />
            <p>{t('今晚的星图正等待第一颗锚点星，翻开讲义或完成一轮专注即可点亮。')}</p>
          </div>
        )}
      </div>

      <div className="digest-constellation-footer">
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
        {activeStar && (
          <div className="digest-constellation-caption" role="status">
            <strong>{activeStar.label}</strong>
            <span>{activeStar.sublabel}</span>
          </div>
        )}
      </div>
    </section>
  );
}
