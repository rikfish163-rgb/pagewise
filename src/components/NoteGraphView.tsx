'use client';

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
  type CSSProperties,
} from 'react';
import { AnimatePresence, m, useIsPresent, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  ExternalLink,
  Focus,
  GitBranch,
  HelpCircle,
  Layers,
  Link2,
  List,
  Minus,
  Network,
  Plus,
  Search,
  SlidersHorizontal,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { useLocale } from './LocaleProvider';
import type { NoteGraphV4Props } from '../lib/v4-memory-contract';
import {
  buildNoteGraph,
  indexClusterPracticeKeys,
  computeGraphClusters,
  extractFocusSubgraph,
  layoutNoteGraph,
  NOTE_CLUSTER_DIMENSIONS,
  NOTE_CLUSTER_DIMENSION_LABELS,
  NOTE_EDGE_RELATIONS,
  NOTE_GRAPH_RELATION_LABELS,
  NOTE_KNOWLEDGE_KINDS,
  NOTE_KNOWLEDGE_KIND_LABELS,
  NOTE_MASTERY_LABELS,
  NOTE_MASTERY_STATES,
  NOTE_REVIEW_STATUS_LABELS,
  NOTE_REVIEW_STATUSES,
  nodeClusterKey,
  type NoteClusterDimension,
  type NoteGraph,
  type NoteGraphEdge,
  type NoteGraphEvidence,
  type MemoryTopicEdge,
  type NoteGraphNode,
  type NoteKnowledgeKind,
  type NoteMasteryState,
  type NoteReviewStatus,
  type PersistedEdgeRelation,
  type PersistedNoteEdge,
  type ScopedTopicCard,
} from '../lib/note-graph';
import { parseWorkspaceRoute, workspaceRouteUrl } from '../lib/workspace-route';
import { noteNumber, type StudyNote } from '../lib/notebook-model';
import MarkdownAnswer from './MarkdownAnswer';
import { EASE_GALLERY, SPRING_DRAWER, resolveMotionTransition } from '../lib/motion-tokens';
import './note-graph.css';
import './note-graph-clusters.css';

const HOVER_CARD_TRANSITION = {
  duration: 0.15,
  ease: EASE_GALLERY,
} as const;
const HOVER_CLOSE_GRACE_MS = 140;

function LegendPanel({
  panelRef,
  label,
  reducedMotion,
  children,
}: {
  panelRef: RefObject<HTMLDivElement | null>;
  label: string;
  reducedMotion: boolean;
  children: ReactNode;
}) {
  const isPresent = useIsPresent();
  useEffect(() => {
    const node = panelRef.current;
    if (node) node.inert = !isPresent;
  }, [isPresent, panelRef]);

  return (
    <m.div
      ref={panelRef}
      className={`ng-legend-popover${isPresent ? '' : ' is-exiting'}`}
      role={isPresent ? 'region' : undefined}
      aria-label={isPresent ? label : undefined}
      aria-hidden={isPresent ? undefined : true}
      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reducedMotion
        ? { opacity: 0, transition: { duration: 0 } }
        : { opacity: 0, y: 6, transition: { duration: 0.12, ease: [0.4, 0, 1, 1] } }}
      transition={resolveMotionTransition(SPRING_DRAWER, reducedMotion)}
    >
      {children}
    </m.div>
  );
}

export type EdgeFilterGroup = 'all' | 'explicit_manual' | 'source' | 'topic' | 'semantic';

export type NoteGraphViewProps = NoteGraphV4Props & {
  notes: StudyNote[];
  persistedEdges: PersistedNoteEdge[];
  memoryTopicEdges?: MemoryTopicEdge[];
  topicCards?: ScopedTopicCard[];
  docCourseById?: ReadonlyMap<string, string> | Record<string, string>;
  projects: string[];
  initialProject?: string;
  selectedNoteId?: string;
  compactPreview?: boolean;
  enriching?: boolean;
  enrichError?: string;
  canDiscoverLinks?: boolean;
  creatingNote?: boolean;
  onCreateNote?: () => void;
  onOpenSample?: () => void;
  onSelectNote: (noteId: string) => void;
  onOpenNote?: (noteId: string) => void;
  onCreateEdge?: (input: {
    sourceNoteId: string;
    targetNoteId: string;
    relation: PersistedEdgeRelation;
    label?: string;
    rationale?: string;
  }) => Promise<void>;
  onDeleteEdge?: (edgeId: string) => Promise<void>;
  onDiscoverLinks?: (project: string) => Promise<void>;
  onDismissError?: () => void;
};

function ReviewStatusIcon({ status, size = 12 }: { status: NoteReviewStatus; size?: number }) {
  if (status === 'weak') return <AlertTriangle size={size} aria-hidden="true" />;
  if (status === 'unverified') return <HelpCircle size={size} aria-hidden="true" />;
  if (status === 'due') return <Clock size={size} aria-hidden="true" />;
  return <CheckCircle2 size={size} aria-hidden="true" />;
}

const NODE_W = 208;
const NODE_H = 72;

function splitNodeTitleLines(title: string, maxUnits = 24): [string, string] {
  const clean = title.trim();
  const unitOf = (ch: string) => (/[\x00-\x7F]/.test(ch) ? 1 : 2);
  let total = 0;
  for (const ch of clean) total += unitOf(ch);
  if (total <= maxUnits) return [clean, ''];

  // Walk character by character up to maxUnits without splitting inside ASCII word runs
  let units = 0;
  let splitIdx = 0;
  for (let i = 0; i < clean.length; i += 1) {
    const w = unitOf(clean[i]);
    if (units + w > maxUnits) {
      splitIdx = i;
      break;
    }
    units += w;
    splitIdx = i + 1;
  }
  if (splitIdx > 0 && splitIdx < clean.length && /[A-Za-z0-9]/.test(clean[splitIdx - 1]) && /[A-Za-z0-9]/.test(clean[splitIdx])) {
    let back = splitIdx - 1;
    while (back > 0 && /[A-Za-z0-9]/.test(clean[back - 1])) back -= 1;
    if (back >= 4) splitIdx = back;
  }
  const line1 = clean.slice(0, splitIdx).trim();
  const rest = clean.slice(splitIdx).trim();
  let restUnits = 0;
  let cutIdx = rest.length;
  for (let i = 0; i < rest.length; i += 1) {
    const w = unitOf(rest[i]);
    if (restUnits + w > maxUnits - 2) {
      cutIdx = i;
      break;
    }
    restUnits += w;
  }
  const line2 = cutIdx < rest.length ? `${rest.slice(0, cutIdx).trimEnd()}…` : rest;
  return [line1, line2];
}

function matchesEdgeFilter(edge: NoteGraphEdge, group: EdgeFilterGroup): boolean {
  if (group === 'all') return true;
  if (group === 'explicit_manual') return edge.relation === 'explicit_link' || edge.origin === 'manual';
  if (group === 'source') return edge.relation === 'shared_source';
  if (group === 'topic') return edge.id.startsWith('auto:memory:') || edge.relation === 'shared_topic' || edge.relation === 'resolves_weakness';
  return edge.relation === 'concept_similarity' || edge.origin === 'ai';
}

function edgeStyleClass(edge: NoteGraphEdge): string {
  if (edge.relation === 'resolves_weakness') return 'is-weakness';
  if (edge.id.startsWith('auto:memory:') || edge.relation === 'shared_topic') return 'is-topic';
  if (edge.origin === 'manual') return 'is-manual';
  if (edge.relation === 'explicit_link') return 'is-explicit';
  if (edge.origin === 'ai') return 'is-ai';
  if (edge.relation === 'concept_similarity') return 'is-concept';
  return 'is-source';
}

function edgePathGeometry(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  edgeIndex = 0,
  isWeaknessOrAi = false,
): { d: string; mx: number; my: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  // Smooth curved cubic-Bezier arc fanning bundles gracefully instead of rigid straight sticks
  const sign = edgeIndex % 2 === 0 ? 1 : -1;
  const factor = isWeaknessOrAi ? 0.19 : 0.12;
  const bend = Math.max(16, Math.min(46, len * factor)) * sign;
  const nx = -dy / len;
  const ny = dx / len;
  const c1x = x1 + dx * 0.34 + nx * bend;
  const c1y = y1 + dy * 0.34 + ny * bend;
  const c2x = x1 + dx * 0.66 + nx * bend;
  const c2y = y1 + dy * 0.66 + ny * bend;
  // Cubic Bezier midpoint at t = 0.5
  return {
    d: `M ${x1} ${y1} C ${c1x} ${c1y} ${c2x} ${c2y} ${x2} ${y2}`,
    mx: 0.125 * x1 + 0.375 * c1x + 0.375 * c2x + 0.125 * x2,
    my: 0.125 * y1 + 0.375 * c1y + 0.375 * c2y + 0.125 * y2,
  };
}

function truncateLabel(text: string, max = 11): string {
  const clean = text.trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function formatEdgeLabel(label: string, t: (key: string) => string): string {
  return label.split(' · ').map(part => t(part)).join(' · ');
}

function formatGraphMetadata(
  value: string,
  kind: 'standalone' | undefined,
  locale: 'zh-CN' | 'en',
): string {
  return (kind === 'standalone' || value === '独立笔记') && locale === 'en' ? 'Standalone note' : value;
}

function formatGraphEvidence(item: string, edge: NoteGraphEdge, locale: 'zh-CN' | 'en'): string {
  if (locale !== 'en') return item;
  const code: NoteGraphEvidence | undefined = edge.evidenceCodes?.find(entry => entry.value === item);
  if (!code) return item;
  if (code.kind === 'explicit_url_reference') {
    return `Explicit link reference to ${code.number !== undefined ? noteNumber(code.number) : code.title ?? 'note'}`;
  }
  return `Explicit reference to ${code.number !== undefined ? noteNumber(code.number) : `“${code.title ?? 'note'}”`}`;
}

function formatGraphEvidenceList(edge: NoteGraphEdge, locale: 'zh-CN' | 'en'): string {
  return edge.evidence.map(item => formatGraphEvidence(item, edge, locale)).join(locale === 'en' ? '; ' : '；');
}

function formatLinkCount(count: number, locale: 'zh-CN' | 'en', t: (key: string, values?: Record<string, string | number>) => string): string {
  if (locale === 'en') return `${count} ${count === 1 ? 'link' : 'links'}`;
  return t('{0} 条关联', { 0: count });
}

function formatNeighborSubtitle(edge: NoteGraphEdge, t: (key: string) => string, locale: 'zh-CN' | 'en'): string {
  const label = formatEdgeLabel(edge.label, t);
  const primaryEvidence = (edge.origin === 'manual' && edge.rationale?.trim())
    ? edge.rationale.trim()
    : formatGraphEvidence((edge.evidence[0] ?? edge.rationale ?? '').trim(), edge, locale);
  if (!primaryEvidence) return label;
  // Avoid duplicating redundant relation prefixes like "共同来源 · 共同来源：《X》"
  const cleanEvidence = primaryEvidence.replace(/^共同来源：/, '');
  if (edge.label === '共同来源' && primaryEvidence.startsWith('共同来源：')) {
    return `${label} · ${cleanEvidence}`;
  }
  return `${label} · ${primaryEvidence}`;
}

function cleanPreviewExcerpt(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' [代码] ')
    .replace(/\$\$[\s\S]*?(\$\$|$)/g, ' [公式] ')
    .replace(/\$(?!\s)([^$\n]{1,180}?)(\$|(?=\s|$))/g, (_m, inner: string) => {
      if (/\\(?:sum|frac|dfrac|int|prod|lim|sqrt|infty|delta|omega|alpha|beta|gamma|partial|nabla|left|right|begin|end)\b/.test(inner)) {
        return ' [公式] ';
      }
      return inner
        .replace(/\\(?:ge|geq)\b/g, '≥')
        .replace(/\\(?:le|leq)\b/g, '≤')
        .replace(/\\neq\b/g, '≠')
        .replace(/\\approx\b/g, '≈')
        .replace(/\\times\b/g, '×')
        .replace(/\\cdot\b/g, '·')
        .replace(/\\(max|min|log|ln|exp|sin|cos|tan)\b/g, '$1')
        .replace(/\\[A-Za-z]+/g, ' ')
        .replace(/[{}]/g, '');
    })
    .replace(/\\[A-Za-z]+/g, '')
    .replace(/\[\[#?(\d+)\]\]/g, '#$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/==(?:\[(?:重点|疑问|公式|考点|例题)\]\s*)?([^=\n]+)==/g, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/[$`{}~]+/g, '')
    .replace(/(?:\[公式\]\s*){2,}/g, '[公式] ')
    .replace(/\s+/g, ' ')
    .trim();
}

export default function NoteGraphView({
  notes,
  persistedEdges,
  memoryTopicEdges,
  topicCards,
  insights = null,
  docCourseById,
  projects,
  initialProject = '',
  selectedNoteId = '',
  compactPreview = false,
  enriching = false,
  enrichError = '',
  canDiscoverLinks = true,
  creatingNote = false,
  onCreateNote,
  onOpenSample,
  onPracticeCluster,
  onSelectNote,
  onOpenNote,
  onCreateEdge,
  onDeleteEdge,
  onDiscoverLinks,
  onDismissError,
}: NoteGraphViewProps) {
  const { t, locale } = useLocale();
  const reducedMotion = Boolean(useReducedMotion());
  const stageRef = useRef<HTMLDivElement>(null);
  const hoverCardRef = useRef<HTMLDivElement>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const legendTriggerRef = useRef<HTMLButtonElement>(null);
  const legendPanelRef = useRef<HTMLDivElement>(null);
  const [hoverCardHeight, setHoverCardHeight] = useState(124);
  const [stageSize, setStageSize] = useState({ width: 920, height: 580 });
  const [projectOverride, setProjectOverride] = useState<{ base: string; value: string } | null>(null);
  const projectFilter = projectOverride?.base === initialProject ? projectOverride.value : initialProject;
  const setProjectFilter = (value: string) => setProjectOverride({ base: initialProject, value });
  const [edgeFilter, setEdgeFilter] = useState<EdgeFilterGroup>('all');
  const [showWeakSources, setShowWeakSources] = useState(false);
  const [weaknessOnly, setWeaknessOnly] = useState(false);
  const camera = useRef<HTMLDivElement>(null);
  const [reviewFilter, setReviewFilter] = useState<NoteReviewStatus | 'all'>('all');
  const [kindFilter, setKindFilter] = useState<NoteKnowledgeKind | 'all'>('all');
  const [masteryFilter, setMasteryFilter] = useState<NoteMasteryState | 'all'>('all');
  const [clusterBy, setClusterBy] = useState<NoteClusterDimension>('kind');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [previewTop, setPreviewTop] = useState(84);
  const toolbarFiltersId = useId();
  const activeFilterCount = [
    clusterBy !== 'kind',
    masteryFilter !== 'all',
    reviewFilter !== 'all',
    projectFilter !== '',
    edgeFilter !== 'all',
    showWeakSources,
    weaknessOnly,
    kindFilter !== 'all',
  ].filter(Boolean).length;
  const discoverLabel = enriching ? t('正在发现关联…') : t('AI 发现关联');
  const [activeClusterKey, setActiveClusterKey] = useState<string | null>(null);
  const [focusHops, setFocusHops] = useState<0 | 1 | 2>(0);
  const [legendOpen, setLegendOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchCursor, setSearchCursor] = useState(0);
  const [pendingSearchPan, setPendingSearchPan] = useState<{ nodeId: string } | null>(null);
  const [layoutMode, setLayoutMode] = useState<'cluster' | 'force' | 'radial'>('cluster');
  const [viewOverride, setViewMode] = useState<'canvas' | 'list' | null>(null);
  const [narrowStage, setNarrowStage] = useState(false);
  const viewMode = viewOverride ?? (narrowStage ? 'list' : 'canvas');

  useLayoutEffect(() => {
    if (compactPreview || typeof ResizeObserver === 'undefined') return;
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const update = () => setPreviewTop(Math.ceil(toolbar.getBoundingClientRect().height + 28));
    const observer = new ResizeObserver(update);
    observer.observe(toolbar);
    update();
    return () => observer.disconnect();
  }, [compactPreview]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 480px)');
    const sync = () => setNarrowStage(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);

  const cancelHoverClose = useCallback(() => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }, []);

  const openNodeHover = useCallback((nodeId: string) => {
    cancelHoverClose();
    setHoveredNodeId(nodeId);
  }, [cancelHoverClose]);

  const scheduleNodeHoverClose = useCallback((nodeId: string) => {
    cancelHoverClose();
    hoverCloseTimerRef.current = window.setTimeout(() => {
      hoverCloseTimerRef.current = null;
      setHoveredNodeId(prev => (prev === nodeId ? null : prev));
    }, HOVER_CLOSE_GRACE_MS);
  }, [cancelHoverClose]);

  useEffect(() => () => cancelHoverClose(), [cancelHoverClose]);

  useEffect(() => {
    if (!legendOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (legendTriggerRef.current?.contains(target) || legendPanelRef.current?.contains(target))) {
        return;
      }
      setLegendOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      setLegendOpen(false);
      legendTriggerRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [legendOpen]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [dismissedPreviewForId, setDismissedPreviewForId] = useState<string | null>(null);
  const previewDismissed = dismissedPreviewForId === selectedNoteId;

  // Pan & zoom transform
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [panning, setPanning] = useState(false);
  const panOrigin = useRef<{ x: number; y: number; startX: number; startY: number } | null>(null);

  // Manual dragged node offsets keyed by current layout parameters
  const layoutKey = `${layoutMode}|${clusterBy}|${projectFilter}|${weaknessOnly}|${reviewFilter}|${kindFilter}|${masteryFilter}|${activeClusterKey ?? ''}|${focusHops}|${edgeFilter}|${showWeakSources}`;
  const [draggedState, setDraggedState] = useState<{ key: string; map: Record<string, { x: number; y: number }> }>({ key: '', map: {} });
  const draggedPos = useMemo(
    () => (draggedState.key === layoutKey ? draggedState.map : {}),
    [draggedState, layoutKey],
  );
  const dragState = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  // Manual connect form
  const [connectOpen, setConnectOpen] = useState(false);
  const [connectSource, setConnectSource] = useState('');
  const [connectTarget, setConnectTarget] = useState('');
  const [connectRelation, setConnectRelation] = useState<PersistedEdgeRelation>('manual');
  const [connectRationale, setConnectRationale] = useState('');
  const [connectBusy, setConnectBusy] = useState(false);
  const [connectError, setConnectError] = useState('');

  useEffect(() => {
    const node = stageRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(entries => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 120 && rect.height > 120) {
        setStageSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [viewMode]);

  // Build Layer A + Layer B graph with v4 review insights & strict course isolation
  const rawGraph: NoteGraph = useMemo(() => {
    const built = buildNoteGraph(notes, {
      topics: topicCards,
      persistedEdges,
      memoryTopicEdges,
      project: projectFilter || undefined,
      insights,
      docCourseById,
    });
    const untitledLabel = t('未命名笔记');
    if (untitledLabel === '未命名笔记') return built;
    return {
      ...built,
      nodes: built.nodes.map(n => (
        !n.title || n.title === '未命名笔记' ? { ...n, title: untitledLabel } : n
      )),
    };
  }, [notes, topicCards, persistedEdges, memoryTopicEdges, projectFilter, insights, docCourseById, t]);

  const reviewAttentionCount = useMemo(
    () => rawGraph.nodes.filter(n => n.reviewStatus !== 'stable').length,
    [rawGraph.nodes],
  );

  const filteredGraph: NoteGraph = useMemo(() => {
    const filteredEdges = rawGraph.edges.filter(edge =>
      (showWeakSources || !edge.weakSource) && matchesEdgeFilter(edge, edgeFilter));
    let nodes = rawGraph.nodes;
    if (kindFilter !== 'all') {
      nodes = nodes.filter(n => n.knowledgeKind === kindFilter);
    }
    if (masteryFilter !== 'all') {
      nodes = nodes.filter(n => n.masteryState === masteryFilter);
    }
    if (reviewFilter !== 'all') {
      nodes = nodes.filter(n => n.reviewStatus === reviewFilter || (reviewFilter === 'due' && n.isDueToday));
    }
    if (activeClusterKey) {
      nodes = nodes.filter(n => nodeClusterKey(n, clusterBy) === activeClusterKey);
    }
    let keptIds = new Set(nodes.map(n => n.id));
    if (weaknessOnly) {
      const weakIds = new Set(nodes.filter(n => n.weaknessLevel !== 'none' || n.reviewStatus === 'weak' || n.reviewStatus === 'due').map(n => n.id));
      const expanded = new Set(weakIds);
      for (const edge of filteredEdges) {
        if (!keptIds.has(edge.sourceNoteId) || !keptIds.has(edge.targetNoteId)) continue;
        if (weakIds.has(edge.sourceNoteId) || weakIds.has(edge.targetNoteId)) {
          expanded.add(edge.sourceNoteId);
          expanded.add(edge.targetNoteId);
        }
      }
      keptIds = expanded;
      nodes = rawGraph.nodes.filter(n => keptIds.has(n.id));
    }
    return {
      nodes,
      edges: filteredEdges.filter(e => keptIds.has(e.sourceNoteId) && keptIds.has(e.targetNoteId)),
    };
  }, [rawGraph, edgeFilter, showWeakSources, weaknessOnly, reviewFilter, kindFilter, masteryFilter, activeClusterKey, clusterBy]);

  const graph = useMemo(() => focusHops > 0 && selectedNoteId
    ? extractFocusSubgraph(filteredGraph, selectedNoteId, focusHops)
    : filteredGraph, [filteredGraph, selectedNoteId, focusHops]);
  if (focusHops > 0 && !filteredGraph.nodes.some(node => node.id === selectedNoteId)) {
    setFocusHops(0);
  }

  const basePositions = useMemo(() => {
    const raw = layoutNoteGraph(graph, {
      width: stageSize.width,
      height: stageSize.height,
      mode: layoutMode,
      clusterBy,
      focusNoteId: selectedNoteId || undefined,
    });
    // Gently scale small/medium force & radial graph coordinates so sculpted cards breathe effortlessly
    if (layoutMode === 'cluster' || graph.nodes.length <= 1 || graph.nodes.length > 40) return raw;
    const cx = stageSize.width / 2;
    const cy = stageSize.height / 2;
    const spread = layoutMode === 'radial' ? 1.16 : 1.14;
    const expanded: Record<string, { id: string; x: number; y: number }> = {};
    for (const [id, pt] of Object.entries(raw)) {
      expanded[id] = {
        id,
        x: Math.round((cx + (pt.x - cx) * spread) * 10) / 10,
        y: Math.round((cy + (pt.y - cy) * spread) * 10) / 10,
      };
    }
    return expanded;
  }, [graph, stageSize.width, stageSize.height, layoutMode, clusterBy, selectedNoteId]);

  const positions = useMemo(() => {
    const merged: Record<string, { x: number; y: number }> = {};
    for (const node of graph.nodes) {
      const override = draggedPos[node.id];
      const base = basePositions[node.id] ?? { x: stageSize.width / 2, y: stageSize.height / 2 };
      merged[node.id] = override ?? { x: base.x, y: base.y };
    }
    return merged;
  }, [graph.nodes, draggedPos, basePositions, stageSize.width, stageSize.height]);

  const hasVisibleSideDrawer = !compactPreview
    && viewMode === 'canvas'
    && Boolean(selectedNoteId && graph.nodes.some(node => node.id === selectedNoteId))
    && !previewDismissed
    && stageSize.width > 640;

  const fit = useMemo(() => {
    const drawerReserve = hasVisibleSideDrawer
      ? Math.min(356, Math.max(240, Math.round(stageSize.width * 0.36)))
      : 0;
    const centerX = (stageSize.width - drawerReserve) / 2;
    const center = { x: stageSize.width / 2, y: stageSize.height / 2, centerX };
    if (!graph.nodes.length) return { ...center, scale: 1 };
    const bounds = layoutMode === 'cluster'
      ? computeGraphClusters(graph, basePositions, clusterBy, NODE_W * 0.55 + 8, NODE_H * 0.55 + 8)
          .map(cluster => cluster.bounds)
      : Object.values(basePositions).map(({ x, y }) => ({
          x: x - NODE_W * 0.55, y: y - NODE_H * 0.55, width: NODE_W * 1.1, height: NODE_H * 1.1,
        }));
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const box of bounds) {
      minX = Math.min(minX, box.x);
      maxX = Math.max(maxX, box.x + box.width);
      minY = Math.min(minY, box.y);
      maxY = Math.max(maxY, box.y + box.height);
    }
    if (!Number.isFinite(minX)) return { ...center, scale: 1 };
    const hudVerticalReserve = compactPreview ? 28 : 136;
    const availW = Math.max(200, stageSize.width - 32 - drawerReserve);
    const fitW = availW / Math.max(1, maxX - minX);
    const fitH = Math.max(1, stageSize.height - hudVerticalReserve) / Math.max(1, maxY - minY);
    const rawScale = Math.min(1, fitW, fitH);
    const scale = stageSize.width <= 640 ? Math.max(0.85, rawScale) : rawScale;
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, centerX, scale };
  }, [graph, basePositions, clusterBy, layoutMode, stageSize, compactPreview, hasVisibleSideDrawer]);

  const effectiveZoom = zoom * fit.scale;

  const nodeMap = useMemo(() => new Map(graph.nodes.map(n => [n.id, n])), [graph.nodes]);

  const beaconId = useMemo(() => graph.nodes
    .filter(node => node.reviewStatus === 'weak' || node.reviewStatus === 'due')
    .sort((a, b) => (b.reviewUrgency ?? -1) - (a.reviewUrgency ?? -1)
      || Number(b.reviewStatus === 'weak') - Number(a.reviewStatus === 'weak')
      || a.number - b.number)[0]?.id, [graph.nodes]);

  // Adjacency for 1-hop hover lens and list view
  const adjacency = useMemo(() => {
    const map = new Map<string, Array<{ neighbor: NoteGraphNode; edge: NoteGraphEdge }>>();
    for (const node of graph.nodes) map.set(node.id, []);
    for (const edge of graph.edges) {
      const s = nodeMap.get(edge.sourceNoteId);
      const tgt = nodeMap.get(edge.targetNoteId);
      if (!s || !tgt) continue;
      map.get(s.id)?.push({ neighbor: tgt, edge });
      map.get(tgt.id)?.push({ neighbor: s, edge });
    }
    return map;
  }, [graph.nodes, graph.edges, nodeMap]);

  const clusters = useMemo(
    () => (layoutMode === 'cluster'
      ? computeGraphClusters(graph, positions, clusterBy, Math.ceil((NODE_W * 1.1) / 2) + 8, Math.ceil((NODE_H * 1.1) / 2) + 8)
      : []),
    [layoutMode, graph, positions, clusterBy],
  );

  const searchTerm = query.trim().toLocaleLowerCase(locale);
  const searchIndex = useMemo(() => filteredGraph.nodes.map(node => ({
    node,
    text: `${noteNumber(node.number)} ${node.number} ${node.title} ${formatGraphMetadata(node.project, node.projectLabelKind, locale)} ${formatGraphMetadata(node.sourceDocument, node.sourceDocumentLabelKind, locale)} ${node.summary} ${node.tags.join(' ')} ${t(NOTE_KNOWLEDGE_KIND_LABELS[node.knowledgeKind])} ${t(NOTE_MASTERY_LABELS[node.masteryState])}`
      .toLocaleLowerCase(locale),
  })), [filteredGraph.nodes, locale, t]);
  const matchedSearchList = useMemo(() => searchTerm
    ? searchIndex.filter(entry => entry.text.includes(searchTerm)).map(entry => entry.node)
    : [], [searchIndex, searchTerm]);
  const matchedSearchIds = useMemo(
    () => (searchTerm ? new Set(matchedSearchList.map(node => node.id)) : null),
    [searchTerm, matchedSearchList],
  );

  function centerOnNode(nodeId: string) {
    setPendingSearchPan({ nodeId });
    onSelectNote(nodeId);
  }

  useLayoutEffect(() => {
    if (!pendingSearchPan || pendingSearchPan.nodeId !== selectedNoteId || viewMode !== 'canvas') return;
    const stage = stageRef.current;
    if (stage && typeof ResizeObserver !== 'undefined' && stage.clientWidth > 120 && stage.clientHeight > 120 &&
        (stage.clientWidth !== stageSize.width || stage.clientHeight !== stageSize.height)) return;
    const pos = positions[selectedNoteId];
    const wrapper = camera.current;
    if (!pos || !wrapper) return;
    const nextZoom = Math.max(zoom, Math.min(2.4, 1 / fit.scale));
    const scale = nextZoom / zoom;
    const nextPan = {
      x: (fit.x - pos.x) * fit.scale * nextZoom,
      y: (fit.y - pos.y) * fit.scale * nextZoom,
    };
    const settle = () => {
      setPan(nextPan);
      setZoom(nextZoom);
      setPendingSearchPan(null);
    };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      settle();
      return;
    }
    // Transform a single HTML layer about the fit center. The SVG stays
    // unchanged until the final camera coordinates are committed together.
    const dx = nextPan.x - scale * pan.x;
    const dy = nextPan.y - scale * pan.y;
    const flight = wrapper.animate([
      { transform: 'translate3d(0,0,0) scale(1)' },
      { transform: `translate3d(${dx}px,${dy}px,0) scale(${scale})` },
    ], { duration: 420, easing: 'cubic-bezier(.22,.61,.36,1)', fill: 'forwards' });
    flight.onfinish = settle;
    return () => flight.cancel();
  }, [pendingSearchPan, selectedNoteId, positions, fit, pan, zoom, viewMode, stageSize]);

  function changeSearch(value: string) {
    setQuery(value);
    setSearchCursor(0);
    const term = value.trim().toLocaleLowerCase(locale);
    const match = term && searchIndex.find(entry => entry.text.includes(term));
    if (match) centerOnNode(match.node.id);
    else setPendingSearchPan(null);
  }

  function stepSearchMatch(delta: 1 | -1) {
    if (!matchedSearchList.length) return;
    const index = Math.min(searchCursor, matchedSearchList.length - 1);
    const nextIdx = (index + delta + matchedSearchList.length) % matchedSearchList.length;
    setSearchCursor(nextIdx);
    centerOnNode(matchedSearchList[nextIdx].id);
  }

  function chooseCanvasLayout(layout: typeof layoutMode) {
    setViewMode('canvas');
    setLayoutMode(layout);
    if (selectedNoteId && matchedSearchIds?.has(selectedNoteId)) {
      setPendingSearchPan({ nodeId: selectedNoteId });
    }
  }

  const activeLensId = hoveredNodeId || (selectedNoteId && nodeMap.has(selectedNoteId) ? selectedNoteId : null);
  const lensNeighbors = useMemo(() => {
    if (!activeLensId) return null;
    const set = new Set<string>([activeLensId]);
    for (const item of adjacency.get(activeLensId) ?? []) set.add(item.neighbor.id);
    return set;
  }, [activeLensId, adjacency]);

  const activeEdge = useMemo(() => {
    const id = hoveredEdgeId ?? selectedEdgeId;
    return id ? graph.edges.find(e => e.id === id) ?? null : null;
  }, [graph.edges, hoveredEdgeId, selectedEdgeId]);

  const previewNote=notes.find(note=>note.id===selectedNoteId);
  const source=(projectFilter
    ? previewNote?.sources.find(item=>item.available&&item.docId&&item.page&&item.project===projectFilter)
    : undefined) ?? previewNote?.sources.find(item=>item.available&&item.docId&&item.page);
  const linkedSource=previewNote?.body.match(/\?[^\s)]+#reader/g)?.map(parseWorkspaceRoute)
    .find(route=>route.document===source?.docId&&route.page===source?.page&&route.highlight);
  const selectedNode = selectedNoteId ? nodeMap.get(selectedNoteId) ?? null : null;
  const hoveredNode = hoveredNodeId ? nodeMap.get(hoveredNodeId) ?? null : null;
  const showHoverCard = viewMode === 'canvas'
    && Boolean(hoveredNode)
    && (compactPreview || previewDismissed || hoveredNode?.id !== selectedNode?.id);

  useLayoutEffect(() => {
    if (!showHoverCard) return;
    const h = hoverCardRef.current?.offsetHeight ?? 0;
    if (h > 40 && Math.abs(h - hoverCardHeight) > 2) {
      setHoverCardHeight(h);
    }
  }, [showHoverCard, hoveredNode?.id, hoveredNode?.reviewReason, hoveredNode?.summary, hoverCardHeight]);

  const hoverCardAnchor = useMemo(() => {
    if (!showHoverCard || !hoveredNode) return null;
    const pos = positions[hoveredNode.id];
    if (!pos) return null;
    const deg = adjacency.get(hoveredNode.id)?.length ?? 0;
    const nodeScale = 1 + Math.min(0.1, deg * 0.018);
    const screenCx = pan.x + fit.centerX + (pos.x - fit.x) * effectiveZoom;
    const screenCy = pan.y + stageSize.height / 2 + (pos.y - fit.y) * effectiveZoom;
    const halfW = (NODE_W * nodeScale * effectiveZoom) / 2;
    const halfH = (NODE_H * nodeScale * effectiveZoom) / 2;
    const rect = {
      left: screenCx - halfW,
      right: screenCx + halfW,
      top: screenCy - halfH,
      bottom: screenCy + halfH,
    };

    const padX = 12;
    const minY = compactPreview ? 12 : 82;
    const bottomReserve = compactPreview ? 12 : 68;
    const drawerReserve = hasVisibleSideDrawer ? Math.min(364, Math.round(stageSize.width * 0.36) + 24) : 0;
    const availRight = Math.max(padX + 200, stageSize.width - padX - drawerReserve);
    const availBottom = Math.max(minY + 80, stageSize.height - bottomReserve);
    const cardW = Math.min(296, Math.max(196, availRight - padX));
    const cardH = Math.min(hoverCardHeight, Math.max(80, availBottom - minY));
    const gap = 14;
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    const maxLeft = Math.max(padX, availRight - cardW);
    const maxTop = Math.max(minY, availBottom - cardH);

    const rightSpace = availRight - (rect.right + gap);
    const leftSpace = (rect.left - gap) - padX;
    const belowSpace = availBottom - (rect.bottom + gap);
    const aboveSpace = (rect.top - gap) - minY;

    if (rightSpace >= cardW) {
      return { side: 'right' as const, left: rect.right + gap, top: clamp(rect.top, minY, maxTop), width: cardW, shiftX: -6, shiftY: 0 };
    }
    if (leftSpace >= cardW) {
      return { side: 'left' as const, left: rect.left - gap - cardW, top: clamp(rect.top, minY, maxTop), width: cardW, shiftX: 6, shiftY: 0 };
    }
    if (belowSpace >= cardH) {
      return { side: 'bottom' as const, left: clamp(screenCx - cardW / 2, padX, maxLeft), top: rect.bottom + gap, width: cardW, shiftX: 0, shiftY: -6 };
    }
    if (aboveSpace >= cardH) {
      return { side: 'top' as const, left: clamp(screenCx - cardW / 2, padX, maxLeft), top: rect.top - gap - cardH, width: cardW, shiftX: 0, shiftY: 6 };
    }
    const best = [
      { side: 'right' as const, space: rightSpace },
      { side: 'left' as const, space: leftSpace },
      { side: 'bottom' as const, space: belowSpace },
      { side: 'top' as const, space: aboveSpace },
    ].sort((a, b) => b.space - a.space)[0].side;
    if (best === 'right') {
      return { side: 'right' as const, left: clamp(rect.right + gap, padX, maxLeft), top: clamp(rect.top, minY, maxTop), width: cardW, shiftX: -6, shiftY: 0 };
    }
    if (best === 'left') {
      return { side: 'left' as const, left: clamp(rect.left - gap - cardW, padX, maxLeft), top: clamp(rect.top, minY, maxTop), width: cardW, shiftX: 6, shiftY: 0 };
    }
    if (best === 'bottom') {
      return { side: 'bottom' as const, left: clamp(screenCx - cardW / 2, padX, maxLeft), top: clamp(rect.bottom + gap, minY, maxTop), width: cardW, shiftX: 0, shiftY: -6 };
    }
    return { side: 'top' as const, left: clamp(screenCx - cardW / 2, padX, maxLeft), top: clamp(rect.top - gap - cardH, minY, maxTop), width: cardW, shiftX: 0, shiftY: 6 };
  }, [showHoverCard, hoveredNode, positions, adjacency, pan, fit, effectiveZoom, stageSize, compactPreview, hasVisibleSideDrawer, hoverCardHeight]);
  const selectedSourceHref = source
    ? workspaceRouteUrl({pathname:'/',hash:'#reader'},{
        document:source.docId,page:source.page,discussion:source.threadId,highlight:linkedSource?.highlight,
      })
    : selectedNode?.reviewSourceDeepLink;
  const practiceKeys = useMemo(() => indexClusterPracticeKeys(graph.nodes, clusterBy), [graph.nodes, clusterBy]);
  const selectedKeys = selectedNode ? practiceKeys.get(nodeClusterKey(selectedNode, clusterBy))! : [];
  const discoverDisabled = enriching || !canDiscoverLinks || graph.nodes.length < 2;
  const discoverTooltip = enriching
    ? t('正在分析笔记语义关联…')
    : !canDiscoverLinks
      ? t('请先在「模型来源」配置可用模型后再使用 AI 发现关联')
      : graph.nodes.length < 2
        ? t('至少需要 2 条笔记，才能使用 AI 发现跨笔记关联')
        : t('用 AI 自动发现跨笔记的先修、对比与薄弱点关联');

  const fitView = useCallback(() => {
    setPendingSearchPan(null);
    setPan({ x: 0, y: 0 });
    setZoom(1);
    setDraggedState({ key: '', map: {} });
  }, []);

  const svgRef = useRef<SVGSVGElement>(null);

  const hasGraphNodes = graph.nodes.length > 0;
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || viewMode !== 'canvas' || !hasGraphNodes) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      setPendingSearchPan(null);
      const factor = event.deltaY < 0 ? 1.12 : 0.89;
      setZoom(prev => Math.max(0.42, Math.min(2.4, Math.round(prev * factor * 100) / 100)));
    };
    svg.addEventListener('wheel', handleWheel, { passive: false });
    return () => svg.removeEventListener('wheel', handleWheel);
  }, [viewMode, hasGraphNodes]);

  function onSvgPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if ((event.target as Element).closest('.ng-node, .ng-edge-hit, .ng-cluster-header, .ng-cluster-pill, .ng-legend-wrap')) return;
    cancelHoverClose();
    setHoveredNodeId(null);
    setSelectedEdgeId(null);
    setPanning(true);
    panOrigin.current = { x: pan.x, y: pan.y, startX: event.clientX, startY: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onSvgPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (dragState.current) {
      const ds = dragState.current;
      const dx = (event.clientX - ds.startClientX) / effectiveZoom;
      const dy = (event.clientY - ds.startClientY) / effectiveZoom;
      if (Math.hypot(dx, dy) > 4) ds.moved = true;
      if (ds.moved) {
        setDraggedState(prev => ({
          key: layoutKey,
          map: { ...(prev.key === layoutKey ? prev.map : {}), [ds.id]: { x: ds.origX + dx, y: ds.origY + dy } },
        }));
      }
      return;
    }
    if (panning && panOrigin.current) {
      setPan({
        x: panOrigin.current.x + (event.clientX - panOrigin.current.startX),
        y: panOrigin.current.y + (event.clientY - panOrigin.current.startY),
      });
    }
  }

  function onSvgPointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    if (dragState.current) {
      const ds = dragState.current;
      dragState.current = null;
      if (!ds.moved) {
        onSelectNote(ds.id);
        setSelectedEdgeId(null);
      }
      return;
    }
    if (panning) {
      setPanning(false);
      panOrigin.current = null;
      try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    }
  }

  function onNodePointerDown(event: ReactPointerEvent<SVGGElement>, nodeId: string) {
    event.stopPropagation();
    const pos = positions[nodeId];
    if (!pos) return;
    dragState.current = {
      id: nodeId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      origX: pos.x,
      origY: pos.y,
      moved: false,
    };
  }

  const targetSelect = useRef<HTMLSelectElement>(null);
  useLayoutEffect(() => {
    if (connectOpen) targetSelect.current?.focus();
  }, [connectOpen]);
  function openConnectPanel(defaultSourceId?: string) {
    const src = defaultSourceId || selectedNoteId || graph.nodes[0]?.id || '';
    const tgt = graph.nodes.find(n => n.id !== src)?.id || '';
    setConnectSource(src);
    setConnectTarget(tgt);
    setConnectRelation('manual');
    setConnectRationale('');
    setConnectError('');
    setConnectOpen(true);
  }

  async function submitConnect(event: React.FormEvent) {
    event.preventDefault();
    if (!onCreateEdge || !connectSource || !connectTarget || connectSource === connectTarget || connectBusy) return;
    setConnectBusy(true);
    setConnectError('');
    try {
      await onCreateEdge({
        sourceNoteId: connectSource,
        targetNoteId: connectTarget,
        relation: connectRelation,
        label: NOTE_GRAPH_RELATION_LABELS[connectRelation],
        rationale: connectRationale.trim() || undefined,
      });
      setConnectOpen(false);
      setConnectRationale('');
    } catch (error) {
      setConnectError((error as Error).message || '保存关联失败。');
    } finally {
      setConnectBusy(false);
    }
  }

  const allProjects = useMemo(
    () => [...new Set([...projects, ...notes.flatMap(n => n.sources.map(s => s.project))])].filter(Boolean),
    [projects, notes],
  );

  function resetGraphFilters() {
    setClusterBy('kind');
    setMasteryFilter('all');
    setReviewFilter('all');
    setKindFilter('all');
    setEdgeFilter('all');
    setShowWeakSources(false);
    setWeaknessOnly(false);
    setProjectFilter('');
    setActiveClusterKey(null);
  }

  return (
    <div
      className={`ng-shell ${compactPreview ? 'is-compact' : ''} ${viewMode === 'list' ? 'is-list' : ''}`}
      aria-label={t('笔记知识网络')}
      style={{ '--ng-preview-top': `${previewTop}px` } as CSSProperties}
    >
      {notes.length > 0 && <div className="ng-hud-top">
        <div className="ng-toolbar" ref={toolbarRef}>
          <label className="ng-search">
            <Search size={14} strokeWidth={1.7} aria-hidden="true" />
            <input
              type="search"
              aria-label={t('定位知识网络节点')}
              placeholder={t('定位节点、标签或类型…')}
              value={query}
              onChange={e => changeSearch(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && matchedSearchList.length > 0) {
                  e.preventDefault();
                  const idx = Math.min(searchCursor, matchedSearchList.length - 1);
                  centerOnNode(matchedSearchList[idx].id);
                }
              }}
            />
            {searchTerm && (
              <span className="ng-search-nav">
                <span>{matchedSearchList.length > 0 ? `${Math.min(searchCursor + 1, matchedSearchList.length)}/${matchedSearchList.length}` : '0'}</span>
                <button type="button" aria-label={t('上一个匹配节点')} disabled={!matchedSearchList.length} onClick={() => stepSearchMatch(-1)}>
                  <ChevronUp size={13} aria-hidden="true" />
                </button>
                <button type="button" aria-label={t('下一个匹配节点')} disabled={!matchedSearchList.length} onClick={() => stepSearchMatch(1)}>
                  <ChevronDown size={13} aria-hidden="true" />
                </button>
              </span>
            )}
          </label>

          <span className="ng-review-count" title={t('复习视图')}>
            <Target size={14} aria-hidden="true" />{reviewAttentionCount}
          </span>
          <button
            type="button"
            className="ng-chip-btn ng-filter-toggle"
            aria-controls={toolbarFiltersId}
            aria-expanded={mobileFiltersOpen}
            onClick={() => setMobileFiltersOpen(open => !open)}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            {t('筛选')}
            {activeFilterCount > 0 && <span className="ng-filter-count">{activeFilterCount}</span>}
          </button>

          <div id={toolbarFiltersId} className={`ng-toolbar-filters${mobileFiltersOpen ? ' is-open' : ''}`}>
            <select
              className="ng-select"
              aria-label={t('按复习状态筛选')}
              value={reviewFilter}
              onChange={e => setReviewFilter(e.target.value as NoteReviewStatus | 'all')}
            >
              <option value="all">{t('全部复习状态')}</option>
              {NOTE_REVIEW_STATUSES.map(st => (
                <option key={st} value={st}>{t(NOTE_REVIEW_STATUS_LABELS[st])}</option>
              ))}
            </select>

            <select
              className="ng-select"
              aria-label={t('按聚类维度分组')}
              value={clusterBy}
              onChange={e => {
                setClusterBy(e.target.value as NoteClusterDimension);
                setActiveClusterKey(null);
                if (layoutMode !== 'cluster') setLayoutMode('cluster');
              }}
            >
              {NOTE_CLUSTER_DIMENSIONS.map(dim => (
                <option key={dim} value={dim}>{t('按{0}聚类', { 0: t(NOTE_CLUSTER_DIMENSION_LABELS[dim]) })}</option>
              ))}
            </select>

            <select
              className="ng-select"
              aria-label={t('按掌握状态筛选')}
              value={masteryFilter}
              onChange={e => setMasteryFilter(e.target.value as NoteMasteryState | 'all')}
            >
              <option value="all">{t('全部掌握状态')}</option>
              {NOTE_MASTERY_STATES.map(st => (
                <option key={st} value={st}>{t(NOTE_MASTERY_LABELS[st])}</option>
              ))}
            </select>

            <select
              className="ng-select"
              aria-label={t('按项目筛选知识网络')}
              value={projectFilter}
              onChange={e => { setProjectFilter(e.target.value); setActiveClusterKey(null); }}
            >
              <option value="">{t('全部项目')}</option>
              {allProjects.map(name => <option key={name} value={name}>{name}</option>)}
            </select>

            <select
              className="ng-select"
              aria-label={t('按关联类型筛选')}
              value={edgeFilter}
              onChange={e => setEdgeFilter(e.target.value as EdgeFilterGroup)}
            >
              <option value="all">{t('全部关联')}</option>
              <option value="explicit_manual">{t('显式引用与手动')}</option>
              <option value="source">{t('共同讲义来源')}</option>
              <option value="topic">{t('共同学习主题')}</option>
              <option value="semantic">{t('概念相似与 AI')}</option>
            </select>

            <button
              type="button"
              className="ng-chip-btn"
              aria-pressed={showWeakSources}
              onClick={() => setShowWeakSources(value => !value)}
            >
              {locale === 'en' ? 'Distant same-document links' : '同讲义远页关联'}
            </button>

            <button
              type="button"
              className="ng-chip-btn"
              aria-pressed={weaknessOnly}
              onClick={() => setWeaknessOnly(v => !v)}
            >
              <AlertTriangle size={14} strokeWidth={1.7} aria-hidden="true" />
              {t('薄弱点相关')}
            </button>

            <div className="ng-filter-kinds" role="group" aria-label={t('按知识类型筛选')}>
              <button
                type="button"
                className="ng-kind-chip"
                aria-pressed={kindFilter === 'all'}
                onClick={() => setKindFilter('all')}
              >
                {t('全部类型')}
              </button>
              {NOTE_KNOWLEDGE_KINDS.map(kind => {
                const count = rawGraph.nodes.filter(n => n.knowledgeKind === kind).length;
                return (
                  <button
                    key={kind}
                    type="button"
                    className="ng-kind-chip"
                    aria-pressed={kindFilter === kind}
                    onClick={() => setKindFilter(prev => (prev === kind ? 'all' : kind))}
                  >
                    <span className="ng-kind-dot" data-kind={kind} aria-hidden="true" />
                    <span>{t(NOTE_KNOWLEDGE_KIND_LABELS[kind])}</span>
                    {count > 0 && <small>{count}</small>}
                  </button>
                );
              })}
            </div>
            <div className="ng-filter-actions">
              <button
                type="button"
                className="ng-chip-btn"
                onClick={() => setMobileFiltersOpen(false)}
              >
                {locale === 'en' ? 'Collapse' : '收起'}
              </button>
              <button
                type="button"
                className="ng-chip-btn"
                onClick={resetGraphFilters}
              >
                {locale === 'en' ? 'Reset' : '重置'}
              </button>
            </div>
          </div>

          {selectedNoteId && nodeMap.has(selectedNoteId) && graph.nodes.length >= 2 && (
            <button
              type="button"
              className="ng-focus-pill"
              aria-pressed={focusHops > 0}
              onClick={() => setFocusHops(prev => (prev === 0 ? 1 : prev === 1 ? 2 : 0))}
            >
              <Focus size={13} aria-hidden="true" />
              {focusHops === 0
                ? t('聚焦关联')
                : t('{0} 跳子图', { 0: focusHops })}
            </button>
          )}
          {activeClusterKey && (
            <button
              type="button"
              className="ng-focus-pill"
              aria-pressed="true"
              onClick={() => setActiveClusterKey(null)}
            >
              <span>{t('退出分组隔离')}</span>
              <X size={12} aria-hidden="true" />
            </button>
          )}

          <div className="ng-toolbar-spacer">
            {onCreateEdge && graph.nodes.length >= 2 && (
              <button
                type="button"
                className="ng-chip-btn ng-manual-connect"
                aria-label={t('手动关联')}
                title={t('手动关联')}
                aria-expanded={connectOpen}
                onClick={() => (connectOpen ? setConnectOpen(false) : openConnectPanel())}
              >
                <Link2 size={14} strokeWidth={1.7} aria-hidden="true" />
                <span>{t('手动关联')}</span>
              </button>
            )}
            {onDiscoverLinks && (
              <span className="ng-btn-tip-wrap" title={discoverTooltip}>
                <button
                  type="button"
                  className="ng-chip-btn is-primary"
                  aria-label={discoverDisabled ? `${discoverLabel}（${discoverTooltip}）` : discoverLabel}
                  title={discoverTooltip}
                  disabled={discoverDisabled}
                  onClick={() => { void onDiscoverLinks(projectFilter); }}
                >
                  <Network size={14} strokeWidth={1.7} aria-hidden="true" />
                  <span>{discoverLabel}</span>
                </button>
              </span>
            )}
          </div>
        </div>

        {enrichError && (
          <div className="ng-banner is-error" role="alert">
            <span>{t(enrichError)}</span>
            {onDismissError && <button type="button" onClick={onDismissError}>{t('关闭')}</button>}
          </div>
        )}

        {connectOpen && onCreateEdge && (
          <form className="ng-connect-panel" onSubmit={submitConnect}>
            <label>
              {t('起始笔记')}
              <select value={connectSource} onChange={e => setConnectSource(e.target.value)} required>
                {graph.nodes.map(n => (
                  <option key={n.id} value={n.id}>{`${noteNumber(n.number)} ${n.title}`}</option>
                ))}
              </select>
            </label>
            <label>
              {t('关联关系')}
              <select value={connectRelation} onChange={e => setConnectRelation(e.target.value as PersistedEdgeRelation)}>
                {NOTE_EDGE_RELATIONS.map(rel => (
                  <option key={rel} value={rel}>{t(NOTE_GRAPH_RELATION_LABELS[rel])}</option>
                ))}
              </select>
            </label>
            <label>
              {t('目标笔记')}
              <select ref={targetSelect} value={connectTarget} onChange={e => setConnectTarget(e.target.value)} required>
                {graph.nodes.filter(n => n.id !== connectSource).map(n => (
                  <option key={n.id} value={n.id}>{`${noteNumber(n.number)} ${n.title}`}</option>
                ))}
              </select>
            </label>
            <label>
              {t('关联说明（可选）')}
              <input
                type="text"
                maxLength={200}
                placeholder={t('例如：推导前提 / 易混淆对照')}
                value={connectRationale}
                onChange={e => setConnectRationale(e.target.value)}
              />
            </label>
            <button type="submit" className="ng-chip-btn is-primary" disabled={connectBusy || !connectTarget || connectSource === connectTarget}>
              <Link2 size={14} aria-hidden="true" />
              {connectBusy ? t('保存中…') : t('建立关联')}
            </button>
            <button type="button" className="ng-chip-btn" onClick={() => setConnectOpen(false)}>{t('取消')}</button>
            {connectError && <span className="nsd-refine-error" role="alert">{t(connectError)}</span>}
          </form>
        )}
      </div>}

      {!graph.nodes.length ? (
        <div className="ng-empty">
          <svg
            className="ng-empty-constellation"
            viewBox="0 0 220 96"
            width="220"
            height="96"
            aria-hidden="true"
          >
            <ellipse className="ng-empty-orbit" cx="110" cy="52" rx="88" ry="34" />
            <line className="ng-empty-link" x1="48" y1="62" x2="108" y2="34" />
            <line className="ng-empty-link" x1="108" y1="34" x2="168" y2="54" />
            <line className="ng-empty-link ng-empty-link--accent" x1="108" y1="34" x2="132" y2="74" />
            <circle className="ng-empty-halo" cx="108" cy="34" r="14" />
            <circle className="ng-empty-node ng-empty-node--cool" cx="48" cy="62" r="4.5" />
            <circle className="ng-empty-node ng-empty-node--aurora" cx="108" cy="34" r="6" />
            <circle className="ng-empty-node ng-empty-node--warm" cx="168" cy="54" r="4.5" />
            <circle className="ng-empty-node ng-empty-node--moon" cx="132" cy="74" r="3.5" />
          </svg>
          <h3>
            {notes.length === 0
              ? t('还没有可展示的笔记节点')
              : weaknessOnly
                ? t('当前筛选下没有薄弱点关联笔记')
                : t('当前筛选条件下没有匹配的笔记节点')}
          </h3>
          <p>
            {notes.length === 0
              ? t('至少需要 2 条笔记才能生成关联，保存后知识网络会自动在这里生长。')
              : t('尝试清除部分筛选条件或切换课程项目，查看完整知识脉络。')}
          </p>
          <div className="ng-empty-actions">
            {notes.length === 0 ? (
              <>
                {onCreateNote && (
                  <button
                    type="button"
                    className="ng-empty-cta is-primary"
                    disabled={creatingNote}
                    onClick={onCreateNote}
                  >
                    <Plus size={15} aria-hidden="true" />
                    {creatingNote ? t('创建中…') : t('新建第一条笔记')}
                  </button>
                )}
                <button
                  type="button"
                  className="ng-empty-cta"
                  onClick={() => {
                    if (onOpenSample) onOpenSample();
                    else window.location.assign('/?document=sample&page=1#reader');
                  }}
                >
                  <BookOpen size={15} aria-hidden="true" />
                  {t('打开示例讲义')}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="ng-empty-cta is-primary"
                onClick={() => {
                  resetGraphFilters();
                  setQuery('');
                }}
              >
                {t('重置筛选条件')}
              </button>
            )}
          </div>
        </div>
      ) : viewMode === 'list' ? (
        <div className="ng-list-view" role="region" aria-label={t('笔记关联清单')}>
          {graph.nodes
            .filter(n => !matchedSearchIds || matchedSearchIds.has(n.id))
            .map(node => {
              const links = adjacency.get(node.id) ?? [];
              const clusterKeys = practiceKeys.get(nodeClusterKey(node, clusterBy))!;
              return (
                <section key={node.id} className={`ng-list-card ${node.id === selectedNoteId ? 'is-selected' : ''}`} data-review-status={node.reviewStatus}>
                  <div className="ng-list-card-head">
                    <span className="ng-preview-num">{noteNumber(node.number)}</span>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectNote(node.id);
                        onOpenNote?.(node.id);
                      }}
                    >
                      {node.title}
                    </button>
                      <span className="ng-review-badge" data-review-status={node.reviewStatus}>
                        <ReviewStatusIcon status={node.reviewStatus} size={11} />
                        {t(NOTE_REVIEW_STATUS_LABELS[node.reviewStatus])}
                      </span>
                  </div>
                  <div className="ng-preview-meta">
                    <span>{formatGraphMetadata(node.project, node.projectLabelKind, locale)}</span>
                    <span>· {formatLinkCount(links.length, locale, t)}</span>
                    {node.isDueToday && node.reviewStatus !== 'due' && (
                      <span className="ng-due-pill">
                        <Clock size={11} aria-hidden="true" />
                        {t('今日到期')}
                      </span>
                    )}
                  </div>
                  {node.reviewReason && (
                    <p className="ng-list-reason">{node.reviewReason}</p>
                  )}
                  {onCreateEdge && graph.nodes.length >= 2 && (
                    <button type="button" className="ng-cluster-practice-btn" onClick={() => openConnectPanel(node.id)}>
                      {t('+ 关联到…')}
                    </button>
                  )}
                  {onPracticeCluster && clusterKeys.length > 0 && (
                    <div className="ng-list-cluster-row">
                      <button
                        type="button"
                        className="ng-cluster-practice-btn"
                        onClick={() => onPracticeCluster(clusterKeys)}
                      >
                        <Target size={12} aria-hidden="true" />
                        {t('只练此星团')}
                      </button>
                    </div>
                  )}
                  {links.length > 0 ? (
                    <ul className="ng-list-edges">
                      {links.map(({ neighbor, edge }) => (
                        <li key={`${edge.id}:${neighbor.id}`}>
                          <span className="ng-edge-pill-tag">{formatEdgeLabel(edge.label, t)}</span>
                          <button
                            type="button"
                            className="ng-list-jump"
                            title={formatGraphEvidenceList(edge, locale)}
                            onClick={() => {
                              onSelectNote(neighbor.id);
                              onOpenNote?.(neighbor.id);
                            }}
                          >
                            {`${noteNumber(neighbor.number)} ${neighbor.title}`}
                          </button>
                          {edge.origin !== 'auto' && onDeleteEdge && (
                            <button
                              type="button"
                              aria-label={t('移除此条关联')}
                              className="ng-preview-close"
                              onClick={() => { void onDeleteEdge(edge.id); }}
                            >
                              <Trash2 size={13} aria-hidden="true" />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <small className="ng-stats">{t('暂无关联笔记')}</small>
                  )}
                </section>
              );
            })}
        </div>
      ) : (
        <div className="ng-stage" ref={stageRef}>
          <div className="ng-camera" ref={camera} style={{ transformOrigin: `${fit.centerX}px 50%` }}
            onPointerDownCapture={() => setPendingSearchPan(null)}>
          <svg
            ref={svgRef}
            className={`ng-svg ${panning ? 'is-panning' : ''}`}
            viewBox={`0 0 ${stageSize.width} ${stageSize.height}`}
            role="group"
            aria-label={locale === 'en'
              ? `Knowledge network for notes with ${graph.nodes.length} ${graph.nodes.length === 1 ? 'note' : 'notes'} and ${formatLinkCount(graph.edges.length, locale, t)}`
              : t('笔记知识关联网络，共 {0} 条笔记，{1} 条关联', { 0: graph.nodes.length, 1: graph.edges.length })}
            onPointerDown={onSvgPointerDown}
            onPointerMove={onSvgPointerMove}
            onPointerUp={onSvgPointerUp}
            onPointerCancel={onSvgPointerUp}
          >
            <defs>
              {/* userSpaceOnUse prevents zero-bbox collapse on purely horizontal or vertical curves */}
              <linearGradient id="ng-edge-accent" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={stageSize.width} y2={stageSize.height}>
                <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.48" />
                <stop offset="50%" stopColor="var(--accent)" stopOpacity="0.92" />
                <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.48" />
              </linearGradient>
              <linearGradient id="ng-edge-topic" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={stageSize.width} y2={stageSize.height}>
                <stop offset="0%" stopColor="var(--lumen-cool-ink)" stopOpacity="0.42" />
                <stop offset="50%" stopColor="var(--lumen-cool-ink)" stopOpacity="0.88" />
                <stop offset="100%" stopColor="var(--lumen-cool-ink)" stopOpacity="0.42" />
              </linearGradient>
              <linearGradient id="ng-edge-weak" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={stageSize.width} y2={stageSize.height}>
                <stop offset="0%" stopColor="var(--lumen-warm-ink)" stopOpacity="0.52" />
                <stop offset="50%" stopColor="var(--lumen-warm-ink)" stopOpacity="0.90" />
                <stop offset="100%" stopColor="var(--lumen-warm-ink)" stopOpacity="0.52" />
              </linearGradient>
            </defs>

            <g transform={`translate(${pan.x}, ${pan.y}) translate(${fit.centerX}, ${stageSize.height / 2}) scale(${effectiveZoom}) translate(${-fit.x}, ${-fit.y})`}>
              {/* Semantic Cluster Hulls (rendered in cluster layout mode) */}
              {layoutMode === 'cluster' && clusters.map(cluster => {
                const isIsolated = activeClusterKey === cluster.key;
                const labelText = clusterBy === 'kind' || clusterBy === 'mastery'
                  ? t(cluster.label)
                  : formatGraphMetadata(cluster.label, undefined, locale);
                const topicKeys = practiceKeys.get(cluster.key)!;
                const practice = onPracticeCluster && topicKeys.length > 0;
                const maxWidth = cluster.bounds.width - (practice ? 158 : 28);
                const pillW = Math.max(92, Math.min(maxWidth, 220, labelText.length * 12 + 46));
                return (
                  <g key={cluster.id}>
                    <rect
                      className={`ng-cluster-zone ${isIsolated ? 'is-active' : ''}`}
                      data-tone={cluster.tone}
                      x={cluster.bounds.x}
                      y={cluster.bounds.y}
                      width={cluster.bounds.width}
                      height={cluster.bounds.height}
                      rx={18}
                    />
                    <g
                      className="ng-cluster-header"
                      transform={`translate(${cluster.bounds.x + 14}, ${cluster.bounds.y + 10})`}
                      role="button"
                      tabIndex={0}
                      aria-label={t('聚焦分组：{0}（{1} 条笔记）', { 0: labelText, 1: cluster.nodeIds.length })}
                      onClick={e => {
                        e.stopPropagation();
                        setActiveClusterKey(prev => (prev === cluster.key ? null : cluster.key));
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setActiveClusterKey(prev => (prev === cluster.key ? null : cluster.key));
                        }
                      }}
                    >
                      <rect className="ng-cluster-pill-bg" x={0} y={0} width={pillW} height={24} rx={12} />
                      <text className="ng-cluster-pill-text" x={12} y={16}>
                        {truncateLabel(labelText, Math.floor((pillW - 40) / 12))}
                      </text>
                      <text className="ng-cluster-pill-count" x={pillW - 10} y={16} textAnchor="end">
                        {cluster.nodeIds.length}
                      </text>
                    </g>
                    {practice && <g className="ng-cluster-header ng-cluster-practice" role="button" tabIndex={0}
                      transform={`translate(${cluster.bounds.x + pillW + 20}, ${cluster.bounds.y + 10})`}
                      aria-label={`${t('只练此星团')} · ${labelText}`}
                      onClick={() => onPracticeCluster(topicKeys)}
                      onKeyDown={event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          onPracticeCluster(topicKeys);
                        }
                      }}>
                      <rect className="ng-cluster-pill-bg" width={124} height={24} rx={12}/>
                      <text className="ng-cluster-pill-text" x={62} y={16} textAnchor="middle">{t('只练此星团')}</text>
                    </g>}
                  </g>
                );
              })}

              {/* Smooth Luminous Curved Cubic-Bezier Edges */}
              {graph.edges.map((edge, edgeIdx) => {
                const p1 = positions[edge.sourceNoteId];
                const p2 = positions[edge.targetNoteId];
                if (!p1 || !p2) return null;
                const isWeaknessOrAi = edge.relation === 'resolves_weakness' || edge.origin === 'ai' || edge.relation === 'concept_similarity';
                const { d, mx, my } = edgePathGeometry(p1.x, p1.y, p2.x, p2.y, edgeIdx, isWeaknessOrAi);
                const touchesLens = !activeLensId
                  || edge.sourceNoteId === activeLensId
                  || edge.targetNoteId === activeLensId;
                const matchesSearch = !matchedSearchIds
                  || (matchedSearchIds.has(edge.sourceNoteId) && matchedSearchIds.has(edge.targetNoteId));
                const isHovered = hoveredEdgeId === edge.id || selectedEdgeId === edge.id;
                const dimmed = (!touchesLens && !isHovered) || !matchesSearch;
                const highlighted = isHovered || (!!activeLensId && touchesLens);

                const touchesReviewNode = (
                  nodeMap.get(edge.sourceNoteId)?.reviewStatus === 'weak'
                  || nodeMap.get(edge.targetNoteId)?.reviewStatus === 'weak'
                  || nodeMap.get(edge.sourceNoteId)?.reviewStatus === 'due'
                  || nodeMap.get(edge.targetNoteId)?.reviewStatus === 'due'
                );
                return (
                  <g
                    key={edge.id}
                    className={`ng-edge-group ${dimmed ? 'is-dimmed' : ''} ${highlighted ? 'is-highlighted' : ''} ${touchesReviewNode ? 'is-review-path' : ''}`}
                    onPointerEnter={() => setHoveredEdgeId(edge.id)}
                    onPointerLeave={() => setHoveredEdgeId(prev => (prev === edge.id ? null : prev))}
                    onClick={e => {
                      e.stopPropagation();
                      setSelectedEdgeId(prev => (prev === edge.id ? null : edge.id));
                    }}
                  >
                    <path className="ng-edge-hit" d={d} />
                    <path className={`ng-edge-path ${edgeStyleClass(edge)}`} d={d} />
                    {highlighted && (
                      <circle className="ng-edge-mid-dot" cx={mx} cy={my} r={2.5} />
                    )}
                  </g>
                );
              })}

              {/* Solid paper nodes */}
              {graph.nodes.map(node => {
                const pos = positions[node.id];
                if (!pos) return null;
                const isSelected = node.id === selectedNoteId;
                const inLens = focusHops === 2 || !lensNeighbors || lensNeighbors.has(node.id);
                const inSearch = !matchedSearchIds || matchedSearchIds.has(node.id);
                const dimmed = !inLens || !inSearch;
                const filteredDegree = adjacency.get(node.id)?.length ?? 0;
                const scale = 1 + Math.min(0.1, filteredDegree * 0.018);
                const w = NODE_W * scale;
                const h = NODE_H * scale;

                const statusLabel = t(NOTE_REVIEW_STATUS_LABELS[node.reviewStatus]);
                return (
                  <g
                    key={node.id}
                    className={`ng-node ${isSelected ? 'is-selected' : ''} ${dimmed ? 'is-dimmed' : ''} is-review-${node.reviewStatus}`}
                    data-review-status={node.reviewStatus}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${noteNumber(node.number)} ${node.title} · ${formatGraphMetadata(node.project, node.projectLabelKind, locale)} · ${statusLabel}`}
                    onPointerDown={e => onNodePointerDown(e, node.id)}
                    onPointerEnter={() => openNodeHover(node.id)}
                    onPointerLeave={() => scheduleNodeHoverClose(node.id)}
                    onFocus={() => openNodeHover(node.id)}
                    onBlur={() => scheduleNodeHoverClose(node.id)}
                    onDoubleClick={e => {
                      e.stopPropagation();
                      onSelectNote(node.id);
                      onOpenNote?.(node.id);
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectNote(node.id);
                        if (e.key === 'Enter') onOpenNote?.(node.id);
                      }
                    }}
                  >
                    {(node.reviewStatus === 'weak' || node.reviewStatus === 'due') && (
                      <rect
                        className={`ng-node-halo is-${node.reviewStatus}${node.id === beaconId ? ' ng-beacon' : ''}`}
                        x={-w / 2 - 4} y={-h / 2 - 4} width={w + 8} height={h + 8} rx={16}
                      />
                    )}
                    {/* Main card plate (dashed outline for unverified, solid emphasis for weak) */}
                    <rect
                      className={`ng-node-card is-review-${node.reviewStatus}`}
                      x={-w / 2}
                      y={-h / 2}
                      width={w}
                      height={h}
                      rx={13}
                    />
                    {/* 1px specular top bevel */}
                    <line
                      className="ng-node-specular"
                      x1={-w / 2 + 12}
                      y1={-h / 2 + 1}
                      x2={w / 2 - 12}
                      y2={-h / 2 + 1}
                    />
                    {/* Semantic jewel accent bar colored by knowledge kind */}
                    <rect
                      className="ng-node-jewel"
                      data-kind={node.knowledgeKind}
                      x={-w / 2 + 5}
                      y={-h / 2 + 11}
                      width={3.5}
                      height={h - 22}
                      rx={2}
                    />
                    <title>{`${noteNumber(node.number)} ${node.title} (${statusLabel}${node.isDueToday ? ` · ${t('今日到期')}` : ''} · ${t(NOTE_KNOWLEDGE_KIND_LABELS[node.knowledgeKind])})`}</title>
                    {/* Note number, review status and degree */}
                    <text className="ng-node-num" x={-w / 2 + 16} y={-h / 2 + 20}>
                      {noteNumber(node.number)}
                    </text>
                    <text className="ng-node-meta" x={w / 2 - (node.isDueToday && node.reviewStatus !== 'due' ? 38 : 28)} y={-h / 2 + 20} textAnchor="end">
                      {`${statusLabel} · ${filteredDegree}`}
                    </text>
                    <g className={`ng-review-glyph is-${node.reviewStatus}`} transform={`translate(${w / 2 - 15}, ${-h / 2 + 16})`}>
                      {node.reviewStatus === 'weak' && (
                        <>
                          <polygon points="0,-7.5 7.5,0 0,7.5 -7.5,0" className="ng-glyph-shape" />
                          <text className="ng-glyph-mark" textAnchor="middle" dy="3.2">!</text>
                        </>
                      )}
                      {node.reviewStatus === 'unverified' && (
                        <>
                          <circle r={7} className="ng-glyph-shape" />
                          <text className="ng-glyph-mark" textAnchor="middle" dy="3.2">?</text>
                        </>
                      )}
                      {node.reviewStatus === 'due' && (
                        <>
                          <circle r={7} className="ng-glyph-shape" />
                          <path d="M 0 -3.5 L 0 0 L 2.8 1.8" className="ng-glyph-clock" />
                        </>
                      )}
                      {node.reviewStatus === 'stable' && (
                        <>
                          <circle r={6.5} className="ng-glyph-shape" />
                          <path d="M -2.8 0.3 L -0.7 2.4 L 3.1 -2" className="ng-glyph-check" />
                        </>
                      )}
                      {node.isDueToday && node.reviewStatus !== 'due' && (
                        <g className="ng-glyph-due-pip" transform="translate(-14, 0)">
                          <circle r={5.5} className="ng-glyph-due-bg" />
                          <path d="M 0 -2.6 L 0 0 L 2.1 1.3" className="ng-glyph-clock" />
                        </g>
                      )}
                    </g>
                    {/* Readable 2-line title (up to ~24 width units) */}
                    {(() => {
                      const [line1, line2] = splitNodeTitleLines(node.title);
                      return line2 ? (
                        <>
                          <text className="ng-node-title-line" x={-w / 2 + 16} y={-h / 2 + 41}>{line1}</text>
                          <text className="ng-node-title-line" x={-w / 2 + 16} y={-h / 2 + 57}>{line2}</text>
                        </>
                      ) : (
                        <text className="ng-node-title" x={-w / 2 + 16} y={h / 2 - 17}>{line1}</text>
                      );
                    })()}
                  </g>
                );
              })}

              {/* Edge relation label pills rendered above node cards with pill-to-pill and card collision avoidance */}
              {(() => {
                const placed: Array<{ x: number; y: number; hw: number; hh: number }> = graph.nodes
                  .map(n => positions[n.id])
                  .filter((p): p is { x: number; y: number } => Boolean(p))
                  .map(p => ({ x: p.x, y: p.y, hw: (NODE_W * 1.1) / 2 + 4, hh: (NODE_H * 1.1) / 2 + 4 }));
                const labels: Array<{ id: string; x: number; y: number; pillWidth: number; text: string; dimmed: boolean }> = [];
                for (let edgeIdx = 0; edgeIdx < graph.edges.length; edgeIdx += 1) {
                  const edge = graph.edges[edgeIdx];
                  const p1 = positions[edge.sourceNoteId];
                  const p2 = positions[edge.targetNoteId];
                  if (!p1 || !p2) continue;
                  const touchesLens = !activeLensId
                    || edge.sourceNoteId === activeLensId
                    || edge.targetNoteId === activeLensId;
                  const matchesSearch = !matchedSearchIds
                    || (matchedSearchIds.has(edge.sourceNoteId) && matchedSearchIds.has(edge.targetNoteId));
                  const isHovered = hoveredEdgeId === edge.id || selectedEdgeId === edge.id;
                  const highlighted = isHovered || (!!activeLensId && touchesLens);
                  const showLabel = highlighted && (effectiveZoom >= 0.55 || isHovered);
                  if (!showLabel) continue;
                  const isWeaknessOrAi = edge.relation === 'resolves_weakness' || edge.origin === 'ai' || edge.relation === 'concept_similarity';
                  const { mx, my } = edgePathGeometry(p1.x, p1.y, p2.x, p2.y, edgeIdx, isWeaknessOrAi);
                  const text = truncateLabel(formatEdgeLabel(edge.label, t), 15);
                  const pillWidth = Math.max(70, Math.min(156, text.length * 10 + 20));
                  const hw = pillWidth / 2 + 4;
                  const hh = 12;
                  const anchors: Array<[number, number]> = [
                    [mx, my],
                    [(p1.x + mx) / 2, (p1.y + my) / 2],
                    [(p2.x + mx) / 2, (p2.y + my) / 2],
                  ];
                  const offsets: Array<[number, number]> = [
                    [0, 0], [0, -24], [0, 24], [0, -48], [0, 48],
                    [-52, -24], [52, -24], [-52, 24], [52, 24],
                  ];
                  let lx = mx;
                  let ly = my;
                  let foundClear = false;
                  for (const [ax, ay] of anchors) {
                    for (const [ox, oy] of offsets) {
                      const cx = ax + ox;
                      const cy = ay + oy;
                      const collides = placed.some(b => Math.abs(cx - b.x) < hw + b.hw && Math.abs(cy - b.y) < hh + b.hh);
                      if (!collides) {
                        lx = cx;
                        ly = cy;
                        foundClear = true;
                        break;
                      }
                    }
                    if (foundClear) break;
                  }
                  if (!foundClear && !isHovered) continue;
                  placed.push({ x: lx, y: ly, hw, hh });
                  labels.push({ id: edge.id, x: lx, y: ly, pillWidth, text, dimmed: (!touchesLens && !isHovered) || !matchesSearch });
                }
                if (!labels.length) return null;
                return (
                  <g className="ng-edge-labels-layer" pointerEvents="none">
                    {labels.map(item => (
                      <g key={item.id} className={item.dimmed ? 'is-dimmed' : ''} transform={`translate(${item.x}, ${item.y})`}>
                        <rect className="ng-edge-label-bg" x={-item.pillWidth / 2} y={-10} width={item.pillWidth} height={20} rx={10} />
                        <text className="ng-edge-label" dy="3.5">{item.text}</text>
                      </g>
                    ))}
                  </g>
                );
              })()}
            </g>
          </svg>
          </div>

          {/* Lightweight Node-Anchored Hover Summary Preview Card */}
          <AnimatePresence>
            {showHoverCard && hoveredNode && hoverCardAnchor && (
              <m.div
                ref={hoverCardRef}
                key="ng-hover-card"
                className="ng-hover-card"
                role="status"
                aria-live="polite"
                data-side={hoverCardAnchor.side}
                style={{
                  left: `${hoverCardAnchor.left}px`,
                  top: `${hoverCardAnchor.top}px`,
                  width: `${hoverCardAnchor.width}px`,
                }}
                initial={reducedMotion ? { opacity: 0 } : { opacity: 0, x: hoverCardAnchor.shiftX, y: hoverCardAnchor.shiftY }}
                animate={{ opacity: 1, x: 0, y: 0 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: hoverCardAnchor.shiftX, y: hoverCardAnchor.shiftY }}
                transition={resolveMotionTransition(HOVER_CARD_TRANSITION, reducedMotion)}
              >
                <div className="ng-hover-card-head">
                  <span className="ng-preview-num">{noteNumber(hoveredNode.number)}</span>
                  <strong>{hoveredNode.title}</strong>
                  <span className="ng-review-badge" data-review-status={hoveredNode.reviewStatus}>
                    <ReviewStatusIcon status={hoveredNode.reviewStatus} size={11} />
                    {t(NOTE_REVIEW_STATUS_LABELS[hoveredNode.reviewStatus])}
                  </span>
                </div>
                {hoveredNode.reviewReason && (
                  <p className="ng-hover-card-reason">{hoveredNode.reviewReason}</p>
                )}
                {hoveredNode.summary && (
                  <p className="ng-hover-card-summary">{cleanPreviewExcerpt(hoveredNode.summary)}</p>
                )}
                <div className="ng-hover-card-foot">
                  <span>{formatGraphMetadata(hoveredNode.project, hoveredNode.projectLabelKind, locale)}</span>
                  {hoveredNode.sourceDocument && !hoveredNode.sourceDocumentLabelKind && hoveredNode.sourceDocument !== '独立笔记' && (
                    <span>· {hoveredNode.sourceDocument}</span>
                  )}
                  <span>· {formatLinkCount(adjacency.get(hoveredNode.id)?.length ?? 0, locale, t)}</span>
                </div>
              </m.div>
            )}
          </AnimatePresence>

          {/* Edge Evidence Tooltip Pill */}
          {activeEdge && (
            <div className="ng-edge-pill" role="status">
              <div className="ng-edge-pill-head">
                <span className="ng-edge-pill-tag">{formatEdgeLabel(activeEdge.label, t)}</span>
                <strong>
                  {`${noteNumber(nodeMap.get(activeEdge.sourceNoteId)?.number ?? 0)} ↔ ${noteNumber(nodeMap.get(activeEdge.targetNoteId)?.number ?? 0)}`}
                </strong>
                <span className="ng-stats">
                  {activeEdge.origin === 'manual' ? t('手动') : activeEdge.origin === 'ai' ? t('AI 发现') : t('自动提取')}
                </span>
                <div className="ng-edge-pill-actions">
                  {activeEdge.origin !== 'auto' && onDeleteEdge && (
                    <button
                      type="button"
                      className="ng-edge-pill-del"
                      onClick={() => {
                        void onDeleteEdge(activeEdge.id);
                        setSelectedEdgeId(null);
                      }}
                    >
                      <Trash2 size={12} aria-hidden="true" />
                      {t('移除')}
                    </button>
                  )}
                  {selectedEdgeId === activeEdge.id && (
                    <button type="button" className="ng-preview-close" aria-label={t('关闭')} onClick={() => setSelectedEdgeId(null)}>
                      <X size={13} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
              {activeEdge.evidence.length > 0 && (
                <ul className="ng-edge-pill-evidence">
                  {activeEdge.evidence.slice(0, 3).map(item => (
                    <li key={item}>{formatGraphEvidence(item, activeEdge, locale)}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

        </div>
      )}

      {/* Keynote Floating Slide-Over / Mobile Bottom Preview Sheet (outside .ng-stage overflow clipping) */}
      {!compactPreview && viewMode === 'canvas' && selectedNode && !previewDismissed && (
        <aside className="ng-preview-card" aria-label={t('选中笔记预览')}>
          <div className="ng-preview-head">
            <div>
              <span className="ng-preview-num">{noteNumber(selectedNode.number)}</span>
              <h3>{selectedNode.title}</h3>
            </div>
            <button
              type="button"
              className="ng-preview-close"
              aria-label={t('关闭预览')}
              onClick={() => setDismissedPreviewForId(selectedNode.id)}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
          <div className="ng-preview-body">
          <div className="ng-preview-meta">
            <span>{formatGraphMetadata(selectedNode.project, selectedNode.projectLabelKind, locale)}</span>
            <span className="ng-review-badge" data-review-status={selectedNode.reviewStatus}>
              <ReviewStatusIcon status={selectedNode.reviewStatus} size={11} />
              {t(NOTE_REVIEW_STATUS_LABELS[selectedNode.reviewStatus])}
            </span>
            {selectedNode.isDueToday && selectedNode.reviewStatus !== 'due' && (
              <span className="ng-due-pill">
                <Clock size={11} aria-hidden="true" />
                {t('今日到期')}
              </span>
            )}
            <span className="ng-kind-badge">
              <span className="ng-kind-dot" data-kind={selectedNode.knowledgeKind} aria-hidden="true" />
              {t(NOTE_KNOWLEDGE_KIND_LABELS[selectedNode.knowledgeKind])}
            </span>
            <span>· {formatLinkCount(adjacency.get(selectedNode.id)?.length ?? 0, locale, t)}</span>
          </div>
          {(selectedNode.reviewReason || selectedNode.reviewMasteryPct !== undefined || selectedNode.reviewRetrievabilityPct !== undefined) && (
            <div className="ng-review-insight" data-review-status={selectedNode.reviewStatus}>
              {selectedNode.reviewReason && <p>{selectedNode.reviewReason}</p>}
              {(selectedNode.reviewMasteryPct !== undefined || selectedNode.reviewRetrievabilityPct !== undefined) && (
                <div className="ng-review-metrics">
                  {selectedNode.reviewMasteryPct !== undefined && (
                    <span>{t('理解度 {0}%', { 0: Math.round(selectedNode.reviewMasteryPct) })}</span>
                  )}
                  {selectedNode.reviewRetrievabilityPct !== undefined && (
                    <span>{t('记忆保鲜度 {0}%', { 0: Math.round(selectedNode.reviewRetrievabilityPct) })}</span>
                  )}
                </div>
              )}
            </div>
          )}
          {selectedNode.summary && (
            /(?<!\\)\$|\\\(/.test(selectedNode.summary) ? (
              <div className="ng-preview-summary"><MarkdownAnswer content={selectedNode.summary} /></div>
            ) : (
              <p className="ng-preview-summary">{cleanPreviewExcerpt(selectedNode.summary)}</p>
            )
          )}
          {selectedNode.tags.length > 0 && (
            <div className="ng-preview-tags">
              {selectedNode.tags.slice(0, 6).map(tag => <span key={tag} className="ng-tag">{tag}</span>)}
            </div>
          )}
          {(adjacency.get(selectedNode.id)?.length ?? 0) > 0 && (
            <div className="ng-preview-neighbors">
              <h4>{t('直接关联笔记')}</h4>
              <ul>
                {(adjacency.get(selectedNode.id) ?? []).slice(0, 5).map(({ neighbor, edge }) => (
                  <li key={`${edge.id}:${neighbor.id}`}>
                    <button
                      type="button"
                      className="ng-neighbor-jump"
                      onClick={() => centerOnNode(neighbor.id)}
                    >
                      <strong>{`${noteNumber(neighbor.number)} ${neighbor.title}`}</strong>
                      <small>{formatNeighborSubtitle(edge, t, locale)}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          </div>
          <div className="ng-preview-actions">
            {onPracticeCluster && selectedKeys.length > 0 && (
              <button
                type="button"
                className="is-cluster-practice"
                onClick={() => onPracticeCluster(selectedKeys)}
              >
                <Target size={13} aria-hidden="true" />
                {t('只练此星团')}
              </button>
            )}
            {selectedSourceHref && (
              <a href={selectedSourceHref}>
                <ExternalLink size={14} aria-hidden="true" />
                {t('直达原页')}
              </a>
            )}
            {onOpenNote && (
              <button type="button" className="is-primary" onClick={() => onOpenNote(selectedNode.id)}>
                <ExternalLink size={13} aria-hidden="true" />
                {t('打开笔记')}
              </button>
            )}
            {onCreateEdge && graph.nodes.length >= 2 && (
              <button type="button" onClick={() => openConnectPanel(selectedNode.id)}>
                {t('+ 关联到…')}
              </button>
            )}
          </div>
        </aside>
      )}

      {/* Unified Quiet Bottom HUD */}
      {notes.length > 0 && <div className="ng-bottom-bar">
        <div className="ng-hud-dock">
          <div className="ng-segmented" role="group" aria-label={t('布局模式')}>
            <button
              type="button"
              aria-pressed={layoutMode === 'cluster' && viewMode === 'canvas'}
              onClick={() => chooseCanvasLayout('cluster')}
            >
              <Layers size={13} aria-hidden="true" />
              {t('聚类')}
            </button>
            <button
              type="button"
              aria-pressed={layoutMode === 'force' && viewMode === 'canvas'}
              onClick={() => chooseCanvasLayout('force')}
            >
              <Network size={13} aria-hidden="true" />
              {t('力导向')}
            </button>
            <button
              type="button"
              aria-pressed={layoutMode === 'radial' && viewMode === 'canvas'}
              onClick={() => chooseCanvasLayout('radial')}
            >
              <Compass size={13} aria-hidden="true" />
              {t('径向')}
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              onClick={() => setViewMode('list')}
            >
              <List size={13} aria-hidden="true" />
              {t('清单')}
            </button>
          </div>

          <span className="ng-dock-sep" aria-hidden="true" />

          <div className="ng-legend-wrap">
            <button
              ref={legendTriggerRef}
              type="button"
              className="ng-chip-btn"
              aria-label={t('图例')}
              title={t('图例')}
              aria-expanded={legendOpen}
              onClick={() => setLegendOpen(v => !v)}
            >
              <HelpCircle size={13} aria-hidden="true" />
              <span className="ng-dock-summary">
                {locale === 'en'
                  ? `${graph.nodes.length} ${graph.nodes.length === 1 ? 'note' : 'notes'} · ${formatLinkCount(graph.edges.length, locale, t)}`
                  : t('{0} 笔记 · {1} 关联', { 0: graph.nodes.length, 1: graph.edges.length })}
              </span>
            </button>
            <AnimatePresence>
              {legendOpen && (
                <LegendPanel
                  key="ng-legend-popover"
                  panelRef={legendPanelRef}
                  label={t('知识网络图例')}
                  reducedMotion={reducedMotion}
                >
                  <div className="ng-legend-section">
                    <h4>{t('复习状态（图标与边框）')}</h4>
                    <div className="ng-legend-grid">
                      <span className="ng-legend-item">
                        <span className="ng-legend-review-icon is-weak" aria-hidden="true"><AlertTriangle size={11} /></span>
                        {t('薄弱 · 实心强调')}
                      </span>
                      <span className="ng-legend-item">
                        <span className="ng-legend-review-icon is-unverified" aria-hidden="true"><HelpCircle size={11} /></span>
                        {t('待验 · 虚线轮廓')}
                      </span>
                      <span className="ng-legend-item">
                        <span className="ng-legend-review-icon is-due" aria-hidden="true"><Clock size={11} /></span>
                        {t('到期 · 时钟标记')}
                      </span>
                      <span className="ng-legend-item">
                        <span className="ng-legend-review-icon is-stable" aria-hidden="true"><CheckCircle2 size={11} /></span>
                        {t('稳定 · 常规节点')}
                      </span>
                    </div>
                  </div>
                  <div className="ng-legend-section">
                    <h4>{t('知识类型（左侧色条）')}</h4>
                    <div className="ng-legend-grid">
                      {NOTE_KNOWLEDGE_KINDS.map(kind => (
                        <span key={kind} className="ng-legend-item">
                          <span className="ng-kind-dot" data-kind={kind} aria-hidden="true" />
                          {t(NOTE_KNOWLEDGE_KIND_LABELS[kind])}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="ng-legend-section">
                    <h4>{t('掌握状态（右上圆点）')}</h4>
                    <div className="ng-legend-grid">
                      {NOTE_MASTERY_STATES.map(st => (
                        <span key={st} className="ng-legend-item">
                          <span
                            className="ng-kind-dot"
                            data-tone={st === 'weak' ? 'warning' : st === 'learning' ? 'info' : st === 'mastered' ? 'success' : 'neutral'}
                            aria-hidden="true"
                          />
                          {t(NOTE_MASTERY_LABELS[st])}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="ng-legend-section">
                    <h4>{t('连线含义')}</h4>
                    <div className="ng-legend-grid">
                      <span className="ng-legend-item"><span className="ng-legend-line is-explicit" />{t('正文引用 / 手动')}</span>
                      <span className="ng-legend-item"><span className="ng-legend-line is-source" />{t(NOTE_GRAPH_RELATION_LABELS.shared_source)}</span>
                      <span className="ng-legend-item"><span className="ng-legend-line is-topic" />{t('共同学习主题')}</span>
                      <span className="ng-legend-item"><span className="ng-legend-line is-weak" />{t('攻克薄弱点')}</span>
                      <span className="ng-legend-item"><span className="ng-legend-line is-ai" />{t('AI 语义 / 概念')}</span>
                    </div>
                  </div>
                </LegendPanel>
              )}
            </AnimatePresence>
          </div>

          {viewMode === 'canvas' && (
            <>
              <span className="ng-dock-sep" aria-hidden="true" />
              <div className="ng-zoom-bar" role="group" aria-label={t('画布缩放')}>
                <button
                  type="button"
                  aria-label={t('缩小')}
                  onClick={() => setZoom(z => Math.max(0.42, Math.round((z - 0.15) * 100) / 100))}
                >
                  <Minus size={13} aria-hidden="true" />
                </button>
                <span className="ng-zoom-readout" aria-live="polite">
                  {`${Math.round(zoom * 100)}%`}
                </span>
                <button
                  type="button"
                  aria-label={t('放大')}
                  onClick={() => setZoom(z => Math.min(2.4, Math.round((z + 0.15) * 100) / 100))}
                >
                  <Plus size={13} aria-hidden="true" />
                </button>
                <button type="button" title={t('居中适配')} aria-label={t('居中适配')} onClick={fitView}>
                  <Focus size={13} aria-hidden="true" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>}
    </div>
  );
}

/* Compact 1-Hop Local Backlinks & Mini-Graph Drawer for inside the Note Editor */
export function NoteLocalGraphDrawer({
  noteId,
  graph,
  onSelectNote,
  onOpenNetwork,
  onQuickConnect,
}: {
  noteId: string;
  graph: NoteGraph;
  onSelectNote: (id: string) => void;
  onOpenNetwork?: () => void;
  onQuickConnect?: () => void;
}) {
  const { t, locale } = useLocale();
  const nodeMap = useMemo(() => new Map(graph.nodes.map(n => [n.id, n])), [graph.nodes]);
  const centerNode = nodeMap.get(noteId);
  const neighbors = useMemo(() => {
    const out: Array<{ node: NoteGraphNode; edge: NoteGraphEdge; direction: 'out' | 'in' }> = [];
    for (const edge of graph.edges) {
      if (edge.sourceNoteId === noteId) {
        const node = nodeMap.get(edge.targetNoteId);
        if (node) out.push({ node, edge, direction: 'out' });
      } else if (edge.targetNoteId === noteId) {
        const node = nodeMap.get(edge.sourceNoteId);
        if (node) out.push({ node, edge, direction: 'in' });
      }
    }
    return out;
  }, [graph.edges, noteId, nodeMap]);

  if (!centerNode) return null;

  const miniNeighbors = neighbors.slice(0, 7);
  const cx = 84;
  const cy = 56;
  const directedRelations = new Set(['explicit_link', 'prerequisite', 'extends', 'applies_to', 'resolves_weakness', 'manual']);

  return (
    <details className="ng-local-drawer">
      <summary className="ng-local-summary">
        <GitBranch size={14} strokeWidth={1.7} aria-hidden="true" />
        <strong>{t('本条关联')} · {neighbors.length}</strong>
        {centerNode.weaknessLevel !== 'none' && (
          <span className={`ng-weak-badge ${centerNode.weaknessLevel === 'shaky' ? 'is-shaky' : ''}`}>
            {centerNode.weaknessLevel === 'weak' ? t('薄弱关联') : t('待巩固')}
          </span>
        )}
        <span className="ng-local-summary-actions">
          {onQuickConnect && graph.nodes.length >= 2 && (
            <button
              type="button"
              className="ng-local-link-btn"
              onClick={e => { e.preventDefault(); e.stopPropagation(); onQuickConnect(); }}
            >
              <Link2 size={12} aria-hidden="true" />
              {t('关联')}
            </button>
          )}
          {onOpenNetwork && (
            <button
              type="button"
              className="ng-local-link-btn"
              onClick={e => { e.preventDefault(); e.stopPropagation(); onOpenNetwork(); }}
            >
              <Network size={12} aria-hidden="true" />
              {t('在知识网络中查看')}
            </button>
          )}
        </span>
      </summary>
      <div className="ng-local-body">
        {miniNeighbors.length > 0 ? (
          <>
            <svg className="ng-mini-svg" viewBox="0 0 168 112" role="img" aria-label={t('当前笔记的局部知识关联小图')}>
              <defs>
                <marker id="ng-mini-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                  <path d="M 0 1 L 7 4 L 0 7 z" fill="var(--accent)" opacity="0.78" />
                </marker>
              </defs>
              {miniNeighbors.map(({ node, edge, direction }, idx) => {
                const angle = -Math.PI / 2 + (2 * Math.PI * idx) / miniNeighbors.length;
                const nx = cx + Math.cos(angle) * 56;
                const ny = cy + Math.sin(angle) * 38;
                const dx = nx - cx;
                const dy = ny - cy;
                const dist = Math.hypot(dx, dy) || 1;
                const sx = cx + (dx / dist) * 15;
                const sy = cy + (dy / dist) * 15;
                const ex = nx - (dx / dist) * 12;
                const ey = ny - (dy / dist) * 12;
                const isDirected = directedRelations.has(edge.relation);
                const { d } = edgePathGeometry(
                  direction === 'out' ? sx : ex,
                  direction === 'out' ? sy : ey,
                  direction === 'out' ? ex : sx,
                  direction === 'out' ? ey : sy,
                  idx,
                  false,
                );
                return (
                  <g key={`${edge.id}:${node.id}`}>
                    <path
                      d={d}
                      className={`ng-mini-edge ${edgeStyleClass(edge)}`}
                      markerEnd={isDirected ? 'url(#ng-mini-arrow)' : undefined}
                    />
                    <g
                      className="ng-node"
                      transform={`translate(${nx}, ${ny})`}
                      onClick={() => onSelectNote(node.id)}
                    >
                      <circle r={11.5} className="ng-node-card" />
                      <text className="ng-node-num" textAnchor="middle" dy="3.5">
                        {String(node.number)}
                      </text>
                    </g>
                  </g>
                );
              })}
              <g transform={`translate(${cx}, ${cy})`}>
                <circle r={14.5} fill="var(--accent-soft)" stroke="var(--accent)" strokeWidth={1.8} />
                <text className="ng-node-num" textAnchor="middle" dy="3.5">
                  {String(centerNode.number)}
                </text>
              </g>
            </svg>
            <ul className="ng-local-list">
              {neighbors.map(({ node, edge, direction }) => (
                <li key={`${edge.id}:${node.id}`}>
                  <button
                    type="button"
                    className="ng-local-neighbor"
                    title={formatGraphEvidenceList(edge, locale)}
                    onClick={() => onSelectNote(node.id)}
                  >
                    <span className="ng-preview-num">{noteNumber(node.number)}</span>
                    <span className="ng-local-title">{node.title}</span>
                    <small>{`${directedRelations.has(edge.relation) ? (direction === 'out' ? '→ ' : '← ') : ''}${formatEdgeLabel(edge.label, t)}`}</small>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <small className="ng-stats">
            {t('输入 [[#001]] 即可关联其他笔记。')}
          </small>
        )}
      </div>
    </details>
  );
}
