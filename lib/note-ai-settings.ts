import { useSyncExternalStore } from 'react';
import type { NoteSynthesisStyle } from './note-synthesis.ts';
import {
  DEFAULT_REASONING_EFFORT,
  reconcileTutorSettings,
  TUTOR_MODELS,
  type TutorModel,
  type TutorSettings,
} from './tutor-models.ts';

export type NoteAiModelMode = 'auto' | 'manual';

export type NoteAiSettings = {
  enabled: boolean;
  modelMode: NoteAiModelMode;
  model?: string;
};

export type NoteAiModelOption = {
  id: string;
  label: string;
  deprecated?: boolean;
};

export type NoteAiSourceKind = 'site' | 'personal' | 'local';

export type NoteAiRouteInput = {
  style: NoteSynthesisStyle;
  rawLength: number;
  sourceKind: NoteAiSourceKind;
  models: readonly NoteAiModelOption[];
  fallbackModel?: string;
  settings: NoteAiSettings;
};

export type NoteAiRouteResult = {
  model?: string;
  label: string;
  routedBy: 'manual' | 'auto';
  fallbackFromManual: boolean;
  tier: 'fast' | 'deep';
};

export type NoteAiAttempt = {
  requestId: string;
  maxCredits?: number;
};

export type GatewayIdentityLike = {
  base: string;
  model: string;
  models: readonly string[];
  protocol?: string;
  preset?: string;
  authStyle?: string;
};

export const NOTE_AI_SETTINGS_STORAGE_KEY = 'pagewise:note-ai-settings:v1';
export const NOTE_AI_SETTINGS_EVENT = 'pagewise:note-ai-settings';

export const DEFAULT_NOTE_AI_SETTINGS: NoteAiSettings = {
  enabled: true,
  modelMode: 'auto',
};

const SAFE_MODEL_ID = /^[-\w./:@+]{1,180}$/;
const FAST_MODEL_PATTERN = /(?:^|[/\-_.:])(flash|mini|luna|nano|lite|haiku|small)(?:$|[/\-_.:])/i;
const DEEP_MODEL_PATTERN = /(?:^|[/\-_.:])(pro|max|sol|astra|opus|sonnet|vl-plus|r1)(?:$|[/\-_.:])|glm-5\.4|minimax-m4/i;

export function normalizeNoteAiSettings(raw: unknown): NoteAiSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_NOTE_AI_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : DEFAULT_NOTE_AI_SETTINGS.enabled;
  const modelMode: NoteAiModelMode = obj.modelMode === 'manual' ? 'manual' : 'auto';
  const rawModel = typeof obj.model === 'string' ? obj.model.trim() : '';
  const model = rawModel && SAFE_MODEL_ID.test(rawModel) ? rawModel : undefined;
  if (modelMode === 'manual' && !model) {
    return { enabled, modelMode: 'auto' };
  }
  return model ? { enabled, modelMode, model } : { enabled, modelMode };
}

let cachedRawSnapshot: string | null | undefined;
let cachedParsedSnapshot: NoteAiSettings = DEFAULT_NOTE_AI_SETTINGS;

export function readNoteAiSettings(): NoteAiSettings {
  if (typeof window === 'undefined') return DEFAULT_NOTE_AI_SETTINGS;
  try {
    const raw = window.localStorage.getItem(NOTE_AI_SETTINGS_STORAGE_KEY);
    if (raw === cachedRawSnapshot) return cachedParsedSnapshot;
    cachedRawSnapshot = raw;
    cachedParsedSnapshot = raw ? normalizeNoteAiSettings(JSON.parse(raw)) : DEFAULT_NOTE_AI_SETTINGS;
    return cachedParsedSnapshot;
  } catch {
    return DEFAULT_NOTE_AI_SETTINGS;
  }
}

export function writeNoteAiSettings(patch: Partial<NoteAiSettings> | NoteAiSettings): NoteAiSettings {
  const current = readNoteAiSettings();
  const merged = normalizeNoteAiSettings({
    ...current,
    ...patch,
    ...(patch.modelMode === 'auto' && !('model' in patch) ? { model: current.model } : {}),
  });
  const serialized = JSON.stringify(merged);
  cachedRawSnapshot = serialized;
  cachedParsedSnapshot = merged;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(NOTE_AI_SETTINGS_STORAGE_KEY, serialized);
    } catch {
      // Storage may be restricted in private browsing.
    }
    window.dispatchEvent(new Event(NOTE_AI_SETTINGS_EVENT));
  }
  return merged;
}

export function resetNoteAiSettingsCacheForTests() {
  cachedRawSnapshot = undefined;
  cachedParsedSnapshot = DEFAULT_NOTE_AI_SETTINGS;
}

function subscribeNoteAiSettings(onChange: () => void) {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key === NOTE_AI_SETTINGS_STORAGE_KEY) onChange();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(NOTE_AI_SETTINGS_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(NOTE_AI_SETTINGS_EVENT, onChange);
  };
}

export function useNoteAiSettings(): readonly [NoteAiSettings, (patch: Partial<NoteAiSettings>) => NoteAiSettings] {
  const settings = useSyncExternalStore(
    subscribeNoteAiSettings,
    readNoteAiSettings,
    () => DEFAULT_NOTE_AI_SETTINGS,
  );
  return [settings, writeNoteAiSettings] as const;
}

export function buildGatewayModels(gateway: Pick<GatewayIdentityLike, 'model' | 'models'> | null | undefined): NoteAiModelOption[] {
  if (!gateway) return [];
  const seen = new Set<string>();
  const list: NoteAiModelOption[] = [];
  const candidates = [...(gateway.models ?? []), ...(gateway.model ? [gateway.model] : [])];
  for (const rawId of candidates) {
    const id = typeof rawId === 'string' ? rawId.trim() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    list.push({ id, label: id });
  }
  return list;
}

export function buildGatewayFingerprint(gateway: GatewayIdentityLike | null | undefined): string {
  if (!gateway) return '';
  return [
    gateway.base.trim(),
    gateway.protocol ?? 'responses',
    gateway.preset ?? '',
    gateway.authStyle ?? '',
  ].join('|');
}

export function buildNoteAiRouteKey(input: {
  sourceKind: NoteAiSourceKind;
  settings: NoteAiSettings;
  resolvedModel?: string;
  personalRevision?: string | number;
  gatewayFingerprint?: string;
}): string {
  return [
    input.sourceKind,
    input.settings.enabled ? 'on' : 'off',
    input.settings.modelMode,
    input.resolvedModel ?? '',
    input.sourceKind === 'personal' ? String(input.personalRevision ?? '') : '',
    input.sourceKind === 'local' ? (input.gatewayFingerprint ?? '') : '',
  ].join('::');
}

function modelDisplayLabel(id: string | undefined, models: readonly NoteAiModelOption[]): string {
  if (!id) return '';
  const found = models.find(item => item.id === id);
  if (found?.label) return found.label;
  const slash = id.indexOf('/');
  return slash >= 0 ? id.slice(slash + 1) : id;
}

export function resolveNoteAiRoute(input: NoteAiRouteInput): NoteAiRouteResult {
  const { style, rawLength, models, fallbackModel, settings } = input;
  const tier: 'fast' | 'deep' =
    style === 'weakness_review' || style === 'feynman' || rawLength >= 1200 ? 'deep' : 'fast';

  if (settings.modelMode === 'manual' && settings.model) {
    const matched = models.find(item => item.id === settings.model);
    if (matched) {
      return {
        model: matched.id,
        label: matched.label,
        routedBy: 'manual',
        fallbackFromManual: false,
        tier,
      };
    }
  }

  const fallbackFromManual = settings.modelMode === 'manual' && Boolean(settings.model);
  const activeModels = models.filter(item => !item.deprecated);
  const pool = activeModels.length > 0 ? activeModels : models;

  let picked: NoteAiModelOption | undefined;
  if (tier === 'fast') {
    picked = pool.find(item => FAST_MODEL_PATTERN.test(item.id) || FAST_MODEL_PATTERN.test(item.label));
  } else {
    picked = pool.find(
      item =>
        (DEEP_MODEL_PATTERN.test(item.id) || DEEP_MODEL_PATTERN.test(item.label)) &&
        !FAST_MODEL_PATTERN.test(item.id),
    );
    if (!picked) {
      picked = pool.find(item => !FAST_MODEL_PATTERN.test(item.id));
    }
  }

  if (!picked && fallbackModel) {
    picked = pool.find(item => item.id === fallbackModel) ?? models.find(item => item.id === fallbackModel);
  }
  if (!picked) {
    picked = pool[0];
  }

  const resolvedId = picked?.id ?? (fallbackModel?.trim() || undefined);
  return {
    model: resolvedId,
    label: picked?.label ?? modelDisplayLabel(resolvedId, models),
    routedBy: 'auto',
    fallbackFromManual,
    tier,
  };
}

/**
 * Quote-preserving attempt helper for NoteSaveDialog site synthesis calls:
 * retains `{ requestId, maxCredits }` across retries for the same `(style, routeKey)`
 * until the user explicitly requests regeneration, changes intent/route, or receives
 * a `quote_changed` error.
 */
export function getOrCreateNoteAiAttempt(
  store: Map<string, NoteAiAttempt>,
  key: string,
  options: { forceNew?: boolean; createId?: () => string } = {},
): NoteAiAttempt {
  if (!options.forceNew) {
    const existing = store.get(key);
    if (existing) return existing;
  }
  const attempt: NoteAiAttempt = {
    requestId: (options.createId ?? (() => crypto.randomUUID()))(),
  };
  store.set(key, attempt);
  return attempt;
}

export function isQuoteChangedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { name?: unknown; code?: unknown };
  return candidate.name === 'QuoteChangedError' || candidate.code === 'quote_changed';
}

/**
 * Reconciles a routed site model with valid reasoningEffort and speed tiers so
 * cross-tier routing (e.g. mini -> reasoning-only sol, or fast -> nano) never
 * submits incompatible tutor settings to /api/study/notes/synthesize.
 */
export function resolveSiteNoteTutorSettings(
  routedModel: string | undefined,
  current: TutorSettings,
  availableModels: readonly TutorModel[],
): TutorSettings {
  const targetModel = routedModel?.trim() || current.model;
  const matchedInAvailable = availableModels.find(item => item.id === targetModel);
  if (matchedInAvailable) {
    return reconcileTutorSettings({ ...current, model: matchedInAvailable.id }, [matchedInAvailable])
      ?? { model: matchedInAvailable.id, reasoningEffort: DEFAULT_REASONING_EFFORT };
  }
  const matchedInCatalog = TUTOR_MODELS.find(item => item.id === targetModel || item.snapshots.includes(targetModel));
  if (matchedInCatalog) {
    const entry = matchedInCatalog.id === targetModel ? matchedInCatalog : { ...matchedInCatalog, id: targetModel };
    return reconcileTutorSettings({ ...current, model: targetModel }, [entry])
      ?? { model: targetModel, reasoningEffort: DEFAULT_REASONING_EFFORT };
  }
  return {
    model: targetModel,
    reasoningEffort: DEFAULT_REASONING_EFFORT,
    ...(current.speed ? { speed: 'auto' as const } : {}),
  };
}
