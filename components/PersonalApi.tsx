'use client';

import { useLocale } from './LocaleProvider';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PersonalProfile } from '../server/personal-api';
import './personal-api.css';
import { LocalGateway, type Gateway } from './LocalGateway';
import {
  PROVIDER_PRESETS,
  findPresetForBase,
  matchesProviderQuery,
  type AuthStyle,
  type ProviderEndpointVariant,
  type ProviderPreset,
} from '../lib/provider-presets';
import {
  parseCcSwitchConfig,
  type CcSwitchImportResult,
  type ImportedLocalGateway,
} from '../lib/cc-switch-import';
import {
  Plug,
  Plus,
  Check,
  Trash2,
  Upload,
  FileCode2,
  ShieldCheck,
  Server,
  AlertTriangle,
  Search,
  KeyRound,
  Sparkles,
} from 'lucide-react';

type Protocol = 'chat' | 'responses' | 'anthropic' | 'gemini';
type VendorFilter = 'all' | 'login' | 'vendor' | 'thirdparty' | 'cloud';
export type PublicProfile = Omit<PersonalProfile, 'key' | 'protocol' | 'models' | 'visionModels'> & {
  protocol: Protocol;
  models?: string[];
  visionModels?: string[];
  authStyle?: AuthStyle;
  presetId?: string;
  authType?: 'api_key' | 'oauth';
  accountLabel?: string;
};
export type PublicStoredProfile = PublicProfile & { id: string };
export type VaultResponse = {
  profile: PublicProfile | null;
  profiles: PublicStoredProfile[];
  activeProfileId: string | null;
  importedCount?: number;
};

type ProbeResult = { protocol: Protocol; ok: boolean; message: string };
type TestResult = ProbeResult & { label: string };
type DialogTab = 'default' | 'personal' | 'magpie' | 'import';

const protocols: { id: Protocol; label: string }[] = [
  { id: 'chat', label: 'OpenAI 兼容' },
  { id: 'responses', label: 'OpenAI Responses' },
  { id: 'anthropic', label: 'Anthropic' },
  { id: 'gemini', label: 'Gemini' },
];

const authStyles: { id: AuthStyle; label: string }[] = [
  { id: 'default', label: '自动默认' },
  { id: 'bearer', label: 'Bearer Token' },
  { id: 'x-api-key', label: 'x-api-key' },
];

const MAX_IMPORT_FILE_BYTES = 512 * 1024;

type ProviderMonogram = { glyph: string; bg: string; fg: string };

const PROVIDER_MONOGRAMS: Record<string, ProviderMonogram> = {
  openai: { glyph: 'OA', bg: 'linear-gradient(135deg, #10a37f, #0d7a5f)', fg: '#ffffff' },
  anthropic: { glyph: 'CL', bg: 'linear-gradient(135deg, #d97757, #b45335)', fg: '#ffffff' },
  gemini: { glyph: 'GM', bg: 'linear-gradient(135deg, #4285f4, #8b5cf6)', fg: '#ffffff' },
  xai: { glyph: 'xA', bg: 'linear-gradient(135deg, #18181b, #3f3f46)', fg: '#ffffff' },
  'github-copilot': { glyph: 'GH', bg: 'linear-gradient(135deg, #24292f, #4c566a)', fg: '#ffffff' },
  mistral: { glyph: 'MS', bg: 'linear-gradient(135deg, #f97316, #ea580c)', fg: '#ffffff' },
  groq: { glyph: 'GQ', bg: 'linear-gradient(135deg, #f55036, #c8331c)', fg: '#ffffff' },
  nvidia: { glyph: 'NV', bg: 'linear-gradient(135deg, #76b900, #4e7d00)', fg: '#ffffff' },
  'azure-openai': { glyph: 'AZ', bg: 'linear-gradient(135deg, #0078d4, #005a9e)', fg: '#ffffff' },
  bedrock: { glyph: 'AW', bg: 'linear-gradient(135deg, #ff9900, #d97706)', fg: '#111827' },
  deepseek: { glyph: 'DS', bg: 'linear-gradient(135deg, #3b66f5, #2346c4)', fg: '#ffffff' },
  kimi: { glyph: 'KM', bg: 'linear-gradient(135deg, #1c1e26, #3c4257)', fg: '#ffffff' },
  qwen: { glyph: 'QW', bg: 'linear-gradient(135deg, #6366f1, #4f46e5)', fg: '#ffffff' },
  glm: { glyph: 'GL', bg: 'linear-gradient(135deg, #2563eb, #1d4ed8)', fg: '#ffffff' },
  doubao: { glyph: 'DB', bg: 'linear-gradient(135deg, #0ea5e9, #0284c7)', fg: '#ffffff' },
  minimax: { glyph: 'MM', bg: 'linear-gradient(135deg, #e11d48, #be123c)', fg: '#ffffff' },
  qianfan: { glyph: 'QF', bg: 'linear-gradient(135deg, #2932e1, #1d4ed8)', fg: '#ffffff' },
  tencent: { glyph: 'HY', bg: 'linear-gradient(135deg, #0052d9, #003cab)', fg: '#ffffff' },
  stepfun: { glyph: 'ST', bg: 'linear-gradient(135deg, #0891b2, #0e7490)', fg: '#ffffff' },
  mimo: { glyph: 'MI', bg: 'linear-gradient(135deg, #ff6900, #e05a00)', fg: '#ffffff' },
  astron: { glyph: 'XF', bg: 'linear-gradient(135deg, #0284c7, #0369a1)', fg: '#ffffff' },
  modelscope: { glyph: 'MD', bg: 'linear-gradient(135deg, #7c3aed, #6d28d9)', fg: '#ffffff' },
  openrouter: { glyph: 'OR', bg: 'linear-gradient(135deg, #334155, #1e293b)', fg: '#ffffff' },
  ppio: { glyph: 'PP', bg: 'linear-gradient(135deg, #0d9488, #0f766e)', fg: '#ffffff' },
  siliconflow: { glyph: 'SF', bg: 'linear-gradient(135deg, #7c3aed, #5b21b6)', fg: '#ffffff' },
  aihubmix: { glyph: 'AH', bg: 'linear-gradient(135deg, #db2777, #9d174d)', fg: '#ffffff' },
  fireworks: { glyph: 'FW', bg: 'linear-gradient(135deg, #ea580c, #b91c1c)', fg: '#ffffff' },
  deepinfra: { glyph: 'DI', bg: 'linear-gradient(135deg, #4338ca, #312e81)', fg: '#ffffff' },
  custom: { glyph: 'API', bg: 'linear-gradient(135deg, #57534e, #3f3c38)', fg: '#ffffff' },
  magpie: { glyph: 'MG', bg: 'linear-gradient(135deg, #d97706, #92400e)', fg: '#ffffff' },
  'cc-switch-responses': { glyph: 'CC', bg: 'linear-gradient(135deg, #059669, #047857)', fg: '#ffffff' },
  'cc-switch-chat': { glyph: 'CC', bg: 'linear-gradient(135deg, #059669, #047857)', fg: '#ffffff' },
  'cc-switch-anthropic': { glyph: 'CC', bg: 'linear-gradient(135deg, #059669, #047857)', fg: '#ffffff' },
  'custom-local': { glyph: 'GW', bg: 'linear-gradient(135deg, #475569, #334155)', fg: '#ffffff' },
};

function monogramFor(id?: string, base?: string, preset?: ProviderPreset): ProviderMonogram {
  if (id && PROVIDER_MONOGRAMS[id]) return PROVIDER_MONOGRAMS[id];
  const resolved = preset ?? (id ? PROVIDER_PRESETS.find((item) => item.id === id) : undefined) ?? (base ? findPresetForBase(base) : undefined);
  if (resolved && PROVIDER_MONOGRAMS[resolved.id]) return PROVIDER_MONOGRAMS[resolved.id];
  if (resolved) {
    const ascii = resolved.name.replace(/[^A-Za-z0-9]/g, '');
    const glyph = ascii.length >= 2 ? ascii.slice(0, 2).toUpperCase() : resolved.name.trim().slice(0, 1).toUpperCase() || 'AI';
    const bg = resolved.iconColor && /^#[0-9a-fA-F]{3,8}$/.test(resolved.iconColor)
      ? resolved.iconColor
      : 'linear-gradient(135deg, #475569, #334155)';
    return { glyph, bg, fg: '#ffffff' };
  }
  return PROVIDER_MONOGRAMS.custom;
}

async function request<T>(path: string, method = 'POST', body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/study/personal-api' + path, {
    method,
    cache: 'no-store',
    signal,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) throw Error(data.error || '操作未完成，请稍后重试。');
  return data;
}

function Eye({ visible }: { visible: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {visible && <path d="m3 3 18 18" />}
    </svg>
  );
}

function hostOf(base: string): string {
  try {
    return new URL(base).hostname;
  } catch {
    return base;
  }
}

export function PersonalApiEditor({
  profile,
  profileId,
  createNew = false,
  activeRevision,
  onSave,
  onProfileChange,
  onRemove,
  onBusyChange = () => {},
}: {
  profile: PublicProfile | null;
  profileId?: string;
  createNew?: boolean;
  activeRevision?: string;
  onSave: (profile: PublicProfile, vault?: VaultResponse) => void;
  onProfileChange: (profile: PublicProfile, vault?: VaultResponse) => void;
  onRemove: (vault?: VaultResponse) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t } = useLocale();
  const [saved, setSaved] = useState(profile);
  const detectedPreset = useMemo(() => {
    if (profile?.presetId) return PROVIDER_PRESETS.find((item) => item.id === profile.presetId);
    if (profile?.base) return findPresetForBase(profile.base);
    return undefined;
  }, [profile]);

  const [presetId, setPresetId] = useState<string>(detectedPreset?.id ?? '');
  const [presetFilter, setPresetFilter] = useState<VendorFilter>('all');
  const [presetQuery, setPresetQuery] = useState('');
  const [name, setName] = useState(profile?.name || '');
  const [base, setBase] = useState(profile?.base || '');
  const [key, setKey] = useState('');
  const [protocol, setProtocol] = useState<Protocol>(profile?.protocol || 'chat');
  const [authStyle, setAuthStyle] = useState<AuthStyle>(profile?.authStyle || 'default');
  const initialModels = profile?.models?.length ? profile.models : profile?.model ? [profile.model] : [];
  const [available, setAvailable] = useState<string[]>(initialModels);
  const [selected, setSelected] = useState<string[]>(initialModels);
  const [model, setModel] = useState(profile?.model || '');
  const [manual, setManual] = useState('');
  const [visible, showKey] = useState(false);
  const [savedKey, showSavedKey] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [onlySelected, filterSelected] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [results, setResults] = useState<TestResult[]>([]);
  const [confirmBulk, setConfirmBulk] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [stopping, setStopping] = useState(false);
  const stopRequested = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const revealRequest = useRef<AbortController | null>(null);
  const running = useRef(false);
  const baseInput = useRef<HTMLInputElement>(null);
  const keyInput = useRef<HTMLInputElement>(null);
  const manualInput = useRef<HTMLInputElement>(null);

  useEffect(
    () => () => {
      controller.current?.abort();
      revealRequest.current?.abort();
    },
    [],
  );

  const activePreset = useMemo(
    () => PROVIDER_PRESETS.find((item) => item.id === presetId),
    [presetId],
  );
  const activeVariant = useMemo(() => {
    if (!activePreset?.variants?.length) return undefined;
    const cleanBase = base.trim().replace(/\/+$/, '');
    return activePreset.variants.find(
      (variant) => variant.base.replace(/\/+$/, '') === cleanBase && variant.protocol === protocol,
    );
  }, [activePreset, base, protocol]);

  const canReuseKey = !createNew && !!saved && base.trim().replace(/\/+$/, '') === saved.base.replace(/\/+$/, '');
  const isOAuthSaved = !createNew && saved?.authType === 'oauth';
  const unchanged =
    !createNew &&
    !!saved &&
    name === saved.name &&
    canReuseKey &&
    !key.trim() &&
    protocol === saved.protocol &&
    (authStyle || 'default') === (saved.authStyle || 'default') &&
    model === saved.model &&
    JSON.stringify([...selected].sort()) ===
      JSON.stringify([...(saved.models?.length ? saved.models : [saved.model])].sort());

  const payload = (chosenModel = model) => ({
    name,
    base: base.trim(),
    key: key.trim(),
    protocol,
    ...(authStyle !== 'default' ? { authStyle } : { authStyle: 'default' }),
    ...(presetId && presetId !== 'custom' ? { presetId } : {}),
    model: chosenModel,
    models: selected,
    ...(profileId && !createNew ? { profileId } : {}),
    ...(createNew ? { createNew: true, ...(activeRevision ? { revision: activeRevision } : {}) } : saved ? { revision: saved.revision } : {}),
  });

  function clearReveal() {
    revealRequest.current?.abort();
    showSavedKey(null);
    showKey(false);
    setRevealing(false);
  }

  function applyPreset(preset: ProviderPreset) {
    clearReveal();
    setPresetId(preset.id);
    if (preset.id === 'custom') {
      if (!base) setBase('');
      setAuthStyle('default');
      invalidate();
      baseInput.current?.focus();
      return;
    }
    const prevPresetName = activePreset?.name;
    if (!name.trim() || (prevPresetName && name.trim() === prevPresetName)) {
      setName(preset.name);
    }
    setBase(preset.base);
    setProtocol(preset.protocol);
    setAuthStyle(preset.authStyle ?? 'default');
    if (preset.suggestedModels.length) {
      setAvailable((prev) => [...new Set([...preset.suggestedModels, ...prev])]);
      setSelected((prev) => {
        if (prev.length && prev.some((id) => preset.suggestedModels.includes(id))) return prev;
        return [preset.suggestedModels[0]];
      });
      setModel((prev) => (prev && preset.suggestedModels.includes(prev) ? prev : preset.suggestedModels[0]));
    }
    invalidate();
  }

  function applyVariant(variant: ProviderEndpointVariant) {
    clearReveal();
    setBase(variant.base);
    setProtocol(variant.protocol);
    setAuthStyle(variant.authStyle ?? 'default');
    invalidate();
  }

  async function toggleSecret() {
    if (visible || savedKey || revealing) {
      clearReveal();
      return;
    }
    if (key) {
      showKey(true);
      return;
    }
    if (!saved || !canReuseKey) {
      keyInput.current?.focus();
      return;
    }
    const abort = new AbortController();
    revealRequest.current = abort;
    setRevealing(true);
    setError('');
    try {
      const data = await request<{ key: string }>(
        '/reveal',
        'POST',
        { revision: saved.revision, ...(profileId ? { profileId } : {}) },
        abort.signal,
      );
      if (!abort.signal.aborted) showSavedKey(data.key);
    } catch (reason) {
      if (!abort.signal.aborted) setError(reason instanceof Error ? reason.message : '密钥暂时无法显示。');
    } finally {
      if (!abort.signal.aborted) setRevealing(false);
    }
  }

  function credentials() {
    if (!base.trim()) {
      setError('填写完整的 HTTPS Base URL。');
      baseInput.current?.focus();
      return false;
    }
    try {
      if (new URL(base).protocol !== 'https:') throw Error();
    } catch {
      setError('Base URL 需要以 https:// 开头。');
      baseInput.current?.focus();
      return false;
    }
    if (!key.trim() && !canReuseKey) {
      setError('填写 API Key；已保存的密钥仅能用于原地址。');
      keyInput.current?.focus();
      return false;
    }
    return true;
  }

  async function run(label: string, task: (signal: AbortSignal) => Promise<void>) {
    if (running.current) return;
    running.current = true;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(label);
    onBusyChange(true);
    setError('');
    clearReveal();
    try {
      await task(abort.signal);
    } catch (reason) {
      if (!abort.signal.aborted) setError(reason instanceof Error ? reason.message : '操作失败，请重试。');
    } finally {
      running.current = false;
      setBusy('');
      onBusyChange(false);
    }
  }

  function invalidate() {
    setResults([]);
    setConfirmBulk(false);
  }

  function toggle(id: string) {
    const next = selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id];
    setSelected(next);
    if (!next.includes(model)) setModel(next[0] || '');
    setConfirmBulk(false);
  }

  function add() {
    const id = manual.trim();
    if (!/^[-\w./:@+]{1,180}$/.test(id)) {
      setError('填写有效的模型 ID，例如 gpt-5.4-mini。');
      manualInput.current?.focus();
      return;
    }
    setAvailable((value) => (value.includes(id) ? value : [...value, id]));
    setSelected((value) => (value.includes(id) ? value : [...value, id]));
    if (!model) setModel(id);
    setManual('');
    setError('');
    setConfirmBulk(false);
  }

  async function list() {
    if (!credentials()) return;
    await run('正在读取模型列表…', async (signal) => {
      const data = await request<{ models: string[] }>('/models', 'POST', payload(), signal);
      setAvailable([...new Set([...selected, ...data.models])]);
      if (!data.models.length) setError('服务商返回空列表。仍可手填模型 ID。');
    });
  }

  async function probe(kind: 'connect' | 'model' | 'protocol', chosenModel = model) {
    if (!credentials()) return;
    if (kind !== 'connect' && !chosenModel) {
      setError('先选择或手填一个模型 ID，再做测试。');
      manualInput.current?.focus();
      return;
    }
    setResults([]);
    await run(kind === 'protocol' ? '正在检测协议…' : '正在测试…', async (signal) => {
      const data = await request<{ results: ProbeResult[] }>(
        '/probe',
        'POST',
        { ...payload(chosenModel), kind },
        signal,
      );
      setResults(
        data.results.map((result) => ({
          ...result,
          label: kind === 'connect' ? '连通性' : chosenModel,
        })),
      );
    });
  }

  async function testSelected() {
    if (!credentials() || !selected.length) return;
    stopRequested.current = false;
    setStopping(false);
    setConfirmBulk(false);
    setResults([]);
    await run(`正在逐个测试 ${selected.length} 个模型…`, async (signal) => {
      for (const id of selected) {
        if (signal.aborted || stopRequested.current) break;
        try {
          const data = await request<{ results: ProbeResult[] }>(
            '/probe',
            'POST',
            { ...payload(id), kind: 'model' },
            signal,
          );
          if (!signal.aborted) {
            setResults((previous) => [
              ...previous,
              ...data.results.map((result) => ({ ...result, label: id })),
            ]);
          }
        } catch (reason) {
          if (!signal.aborted) {
            setResults((previous) => [
              ...previous,
              {
                label: id,
                protocol,
                ok: false,
                message: reason instanceof Error ? reason.message : '测试失败。',
              },
            ]);
          }
        }
      }
    });
  }

  async function vision(id: string) {
    if (!saved) return;
    await run('正在验证图片输入…', async (signal) => {
      const data = await request<VaultResponse>(
        '/vision',
        'POST',
        { revision: saved.revision, model: id, ...(profileId ? { profileId } : {}) },
        signal,
      );
      const updated =
        (profileId ? data.profiles?.find((item) => item.id === profileId) : data.profile) ?? data.profile;
      if (updated) {
        setSaved(updated);
        onProfileChange(updated, data);
      }
    });
  }

  async function startOpenRouterOAuthFlow() {
    await run('正在跳转至 OpenRouter 授权…', async (signal) => {
      const response = await fetch('/api/study/provider-oauth/openrouter', {
        method: 'POST',
        cache: 'no-store',
        signal,
      });
      const data = (await response.json()) as { authorizeUrl?: string; error?: string };
      if (!response.ok || !data.authorizeUrl) {
        throw Error(data.error || '无法启动 OpenRouter 授权，请稍后重试。');
      }
      window.location.assign(data.authorizeUrl);
    });
  }

  const shown = onlySelected ? available.filter((id) => selected.includes(id)) : available;
  const nonCustomPresets = useMemo(() => PROVIDER_PRESETS.filter((item) => item.id !== 'custom'), []);
  const customPreset = useMemo(() => PROVIDER_PRESETS.find((item) => item.id === 'custom'), []);
  const matchesFilter = (item: ProviderPreset, filter: VendorFilter) => {
    if (filter === 'all') return true;
    if (filter === 'login') return item.group === 'login' || Boolean(item.oauthSupport);
    return item.group === filter;
  };
  const searchedPresets = useMemo(() => {
    const trimmed = presetQuery.trim();
    if (!trimmed) return nonCustomPresets;
    return nonCustomPresets.filter((item) => matchesProviderQuery(item, trimmed));
  }, [nonCustomPresets, presetQuery]);
  const shownPresets = useMemo(() => {
    const filtered = searchedPresets.filter((item) => matchesFilter(item, presetFilter));
    if (presetFilter === 'all' && !presetQuery.trim() && customPreset) {
      return [customPreset, ...filtered];
    }
    return filtered;
  }, [customPreset, presetFilter, presetQuery, searchedPresets]);
  const presetNote = activeVariant?.note || activePreset?.note;
  const vendorFilters: { id: VendorFilter; label: string; count: number }[] = useMemo(
    () => [
      { id: 'all', label: '全部', count: searchedPresets.length },
      { id: 'login', label: '账号登录', count: searchedPresets.filter((item) => matchesFilter(item, 'login')).length },
      { id: 'vendor', label: '模型厂商', count: searchedPresets.filter((item) => matchesFilter(item, 'vendor')).length },
      { id: 'thirdparty', label: '第三方平台', count: searchedPresets.filter((item) => matchesFilter(item, 'thirdparty')).length },
      { id: 'cloud', label: '云服务商', count: searchedPresets.filter((item) => matchesFilter(item, 'cloud')).length },
    ],
    [searchedPresets],
  );

  return (
    <form
      className="personal-editor"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (unchanged && saved) {
          clearReveal();
          onSave(saved);
          return;
        }
        if (!credentials()) return;
        if (!model || !selected.includes(model)) {
          setError('至少选择一个模型，并指定默认模型。');
          manualInput.current?.focus();
          return;
        }
        void run('正在保存并测试默认模型图片输入…', async (signal) => {
          const data = await request<VaultResponse>('', 'POST', payload(), signal);
          if (data.profile) onSave(data.profile, data);
        });
      }}
    >
      <div className="preset-gallery" role="group" aria-label={t('快速选择服务商预设')}>
        <div className="preset-gallery-head">
          <span>{t('预设供应商')}</span>
          <div className="preset-filter" role="group" aria-label={t('预设分类')}>
            {vendorFilters.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={presetFilter === item.id}
                onClick={() => setPresetFilter(item.id)}
              >
                {t(item.label)}
                <small className="preset-filter-count">{item.count}</small>
              </button>
            ))}
          </div>
        </div>
        <div className="preset-search-wrap">
          <Search size={14} className="preset-search-icon" aria-hidden="true" />
          <label className="sr-only" htmlFor="personal-preset-search">
            {t('搜索预设供应商')}
          </label>
          <input
            id="personal-preset-search"
            type="search"
            className="preset-search-input"
            value={presetQuery}
            disabled={!!busy}
            placeholder={t('搜索名称或网址，例如 kimi、智谱、openrouter')}
            onChange={(event) => setPresetQuery(event.target.value)}
          />
          {presetQuery && (
            <button
              type="button"
              className="preset-search-clear"
              aria-label={t('清除搜索')}
              onClick={() => setPresetQuery('')}
            >
              ×
            </button>
          )}
        </div>
        {shownPresets.length > 0 ? (
          <div className="preset-grid">
            {shownPresets.map((preset) => {
              const mono = monogramFor(preset.id, preset.base, preset);
              return (
                <button
                  key={preset.id}
                  type="button"
                  className="preset-tile"
                  aria-pressed={presetId === preset.id}
                  disabled={!!busy}
                  onClick={() => applyPreset(preset)}
                >
                  <span className="preset-monogram" style={{ background: mono.bg, color: mono.fg }} aria-hidden="true">
                    {mono.glyph}
                  </span>
                  <span className="preset-tile-name">{t(preset.name)}</span>
                  {preset.oauthSupport === 'openrouter_pkce' ? (
                    <small className="preset-tile-badge is-oauth">OAuth</small>
                  ) : preset.variants && preset.variants.length > 1 ? (
                    <small className="preset-tile-badge">{preset.variants.length}</small>
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="preset-empty">
            <span>{t('没有匹配的预设供应商，可改用自定义配置手动填写。')}</span>
            <button
              type="button"
              className="personal-link"
              onClick={() => {
                setPresetQuery('');
                setPresetFilter('all');
                if (customPreset) applyPreset(customPreset);
              }}
            >
              {t('用自定义配置添加')}
            </button>
          </div>
        )}

        {activePreset?.oauthSupport === 'openrouter_pkce' && (
          <div className="provider-oauth-card">
            <div className="provider-oauth-copy">
              <strong>
                <Sparkles size={14} aria-hidden="true" />
                {t('OpenRouter 一键 OAuth 授权')}
              </strong>
              <p>{t('无需手动复制密钥，授权后由页边加密托管并自动启用。')}</p>
            </div>
            <button
              type="button"
              className="personal-primary provider-oauth-btn"
              disabled={!!busy}
              onClick={() => void startOpenRouterOAuthFlow()}
            >
              <KeyRound size={14} aria-hidden="true" />
              <span>
                {isOAuthSaved && saved?.presetId === 'openrouter'
                  ? t('重新授权 OpenRouter 账号')
                  : t('一键授权 OpenRouter 账号')}
              </span>
            </button>
          </div>
        )}

        {activePreset?.oauthSupport && activePreset.oauthSupport !== 'openrouter_pkce' && (
          <div className="provider-oauth-planned" role="note">
            <span className="cc-tag is-muted">{t('OAuth 即将支持')}</span>
            <span>{t(activePreset.oauthNote || '原生设备码 OAuth 登录即将上线，当前支持 API Key 接入。')}</span>
          </div>
        )}
      </div>

      <fieldset className="personal-fields" disabled={!!busy}>
        <div className="personal-row">
          <label htmlFor="personal-name">{t('名称')}</label>
          <div>
            <input
              id="personal-name"
              value={name}
              maxLength={60}
              placeholder={t('我的学习模型（可选）')}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
        </div>

        <div className="personal-row">
          <span className="personal-label" id="personal-protocol-label">
            {t('接口协议')}
          </span>
          <div>
            <div className="personal-protocol" role="group" aria-labelledby="personal-protocol-label">
              {protocols.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  aria-pressed={protocol === item.id}
                  onClick={() => {
                    setProtocol(item.id);
                    invalidate();
                  }}
                >
                  {t(item.label)}
                </button>
              ))}
              <button type="button" disabled title={t('分类决策接口，不生成学习讲解')}>
                System One
              </button>
            </div>
            <p className="personal-hint">{t('System One 是分类决策接口，不生成学习讲解。')}</p>
          </div>
        </div>

        <div className="personal-row">
          <label htmlFor="personal-base">Base URL</label>
          <div>
            {activePreset?.variants && activePreset.variants.length > 1 && (
              activePreset.variants.length > 6 ? (
                <div className="preset-variants-select">
                  <select
                    aria-label={t('切换套餐与线路')}
                    value={activeVariant?.id ?? ''}
                    onChange={(event) => {
                      const picked = activePreset.variants?.find((variant) => variant.id === event.target.value);
                      if (picked) applyVariant(picked);
                    }}
                  >
                    {activePreset.variants.map((variant) => (
                      <option key={variant.id} value={variant.id}>
                        {t(variant.label)}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="preset-variants" role="group" aria-label={t('切换套餐与线路')}>
                  {activePreset.variants.map((variant) => (
                    <button
                      key={variant.id}
                      type="button"
                      aria-pressed={activeVariant?.id === variant.id}
                      onClick={() => applyVariant(variant)}
                    >
                      {t(variant.label)}
                    </button>
                  ))}
                </div>
              )
            )}
            <input
              ref={baseInput}
              id="personal-base"
              type="url"
              autoComplete="url"
              value={base}
              placeholder="https://api.example.com/v1"
              onChange={(event) => {
                clearReveal();
                setBase(event.target.value);
                invalidate();
              }}
            />
            {presetNote && <p className="personal-hint">{t(presetNote)}</p>}
          </div>
        </div>

        {(protocol === 'anthropic' || authStyle !== 'default') && (
          <div className="personal-row">
            <span className="personal-label" id="personal-auth-style-label">
              {t('认证头')}
            </span>
            <div>
              <div className="personal-protocol" role="group" aria-labelledby="personal-auth-style-label">
                {authStyles.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={authStyle === item.id}
                    onClick={() => {
                      setAuthStyle(item.id);
                      invalidate();
                    }}
                  >
                    {t(item.label)}
                  </button>
                ))}
              </div>
              <p className="personal-hint">
                {t('部分 Anthropic 兼容 Coding / Token 套餐要求 Bearer Token，按服务商文档选择即可。')}
              </p>
            </div>
          </div>
        )}

        <div className="personal-row">
          <label htmlFor="personal-key">API Key</label>
          <div>
            <div className="personal-secret">
              <input
                ref={keyInput}
                id="personal-key"
                type={visible ? 'text' : 'password'}
                autoComplete="new-password"
                spellCheck={false}
                value={key}
                placeholder={
                  canReuseKey
                    ? isOAuthSaved
                      ? t('已通过 OAuth 授权托管 · 留空继续使用，或粘贴新 Key 切换为手动密钥')
                      : t('已保存 · 留空沿用此地址的密钥')
                    : t('粘贴服务商提供的密钥')
                }
                onChange={(event) => {
                  clearReveal();
                  setKey(event.target.value);
                  invalidate();
                }}
              />
              {!(isOAuthSaved && !key) && (
                <button
                  type="button"
                  aria-label={visible || savedKey || revealing ? t('隐藏密钥') : t('显示密钥')}
                  aria-pressed={!!(visible || savedKey || revealing)}
                  onClick={() => void toggleSecret()}
                >
                  <Eye visible={!!(visible || savedKey)} />
                </button>
              )}
            </div>
            {savedKey && (
              <div className="personal-revealed">
                <output aria-label={t('已保存的密钥')}>{savedKey}</output>
                <small>{t('仅供查看；不会作为新输入提交。')}</small>
              </div>
            )}
            {revealing && (
              <p className="personal-hint" role="status">
                {t('正在读取本人保存的密钥…')}
              </p>
            )}
            <p className="personal-hint">
              {isOAuthSaved && canReuseKey
                ? t('当前凭据由 OAuth 加密托管，不支持明文查看；留空即可沿用，输入新密钥将切换为手动 API Key。')
                : t('按当前账户隔离保存。眼睛可查看本次输入；留空时查看此地址已保存的密钥。')}
            </p>
          </div>
        </div>

        <div className="personal-row">
          <span className="personal-label">{t('检测')}</span>
          <div>
            <div className="personal-tools">
              <button type="button" onClick={() => void probe('connect')}>
                {t('测试连通性')}
              </button>
              <button type="button" onClick={() => void probe('protocol')}>
                {t('检测协议')}
              </button>
            </div>
            <p className="personal-hint">
              {t('连通性读取服务元数据；协议检测最多发送 4 次文字请求，按服务商计费。')}
            </p>
          </div>
        </div>

        <div className="personal-row personal-models-row">
          <span className="personal-label" id="personal-model-label">
            {t('模型')}
          </span>
          <div>
            <div className="personal-model-toolbar">
              <div className="personal-view" role="group" aria-label={t('模型列表显示')}>
                <button type="button" aria-pressed={!onlySelected} onClick={() => filterSelected(false)}>
                  {t('供应商列表')}
                </button>
                <button type="button" aria-pressed={onlySelected} onClick={() => filterSelected(true)}>
                  {t('仅已选 ')}
                  <span>{selected.length}</span>
                </button>
              </div>
              <button type="button" className="personal-link" onClick={() => void list()}>
                {t('读取列表')}
              </button>
            </div>
            <div className="personal-selection-tools">
              <button
                type="button"
                disabled={!available.length}
                onClick={() => {
                  setSelected(available);
                  if (!available.includes(model)) setModel(available[0] || '');
                  setConfirmBulk(false);
                }}
              >
                {t('全选')}
              </button>
              <button
                type="button"
                disabled={!selected.length}
                onClick={() => {
                  setSelected([]);
                  setModel('');
                  setConfirmBulk(false);
                }}
              >
                {t('清除选择')}
              </button>
              <span>{t('已选 {0} / {1}', { 0: selected.length, 1: available.length })}</span>
            </div>
            <div className="personal-model-chips" role="group" aria-labelledby="personal-model-label">
              {shown.length ? (
                shown.map((id) => (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={selected.includes(id)}
                    className="personal-model-chip"
                    onClick={() => toggle(id)}
                  >
                    <span className="personal-chip-check" aria-hidden="true">
                      {selected.includes(id) ? '✓' : '+'}
                    </span>
                    <span>{id}</span>
                    {id === model && <small>{t('默认')}</small>}
                  </button>
                ))
              ) : (
                <p className="personal-model-empty">
                  {onlySelected ? t('还没有选择模型。') : t('读取供应商列表，或在下方添加模型 ID。')}
                </p>
              )}
            </div>
            <div className="personal-add-model">
              <label className="sr-only" htmlFor="personal-manual-model">
                {t('添加模型 ID')}
              </label>
              <input
                ref={manualInput}
                id="personal-manual-model"
                value={manual}
                maxLength={180}
                placeholder={t('添加模型 ID…')}
                onChange={(event) => setManual(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    add();
                  }
                }}
              />
              <button type="button" onClick={add} disabled={!manual.trim()}>
                {t('添加模型')}
              </button>
            </div>
            <div className="personal-default-model">
              <label htmlFor="personal-default-model">{t('默认模型')}</label>
              <select
                id="personal-default-model"
                value={model}
                disabled={!selected.length}
                onChange={(event) => {
                  setModel(event.target.value);
                  invalidate();
                }}
              >
                {!selected.length && <option value="">{t('先选择模型')}</option>}
                {selected.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </select>
            </div>
            <div className="personal-tools">
              <button type="button" disabled={!model} onClick={() => void probe('model')}>
                {t('测试当前模型')}
              </button>
              <button type="button" disabled={!selected.length} onClick={() => setConfirmBulk((value) => !value)}>
                {t('逐个测试已选模型')}
              </button>
            </div>
            <p className="personal-hint">
              {t('当前模型测试发送 1 次文字请求；逐个测试按已选数量发送请求，均由服务商计费。')}
            </p>
            {confirmBulk && (
              <div className="personal-confirm">
                <p>{t('将向 {0} 个模型各发送一次文字测试，可能产生费用。', { 0: selected.length })}</p>
                <button type="button" className="personal-primary" onClick={() => void testSelected()}>
                  {t('开始逐个测试')}
                </button>
                <button type="button" onClick={() => setConfirmBulk(false)}>
                  {t('取消')}
                </button>
              </div>
            )}
          </div>
        </div>
      </fieldset>

      {!!results.length && (
        <section className="personal-results" aria-label={t('检测结果')} aria-live="polite">
          <h3>{t('检测结果')}</h3>
          {results.map((result, index) => (
            <div key={index} className={result.ok ? 'is-ok' : 'is-failed'}>
              <span aria-hidden="true">{result.ok ? '✓' : '×'}</span>
              <div>
                <strong>
                  {t(result.label)} <small>{result.protocol}</small>
                </strong>
                <p>{t(result.message)}</p>
              </div>
              {result.ok && protocol !== result.protocol && (
                <button type="button" disabled={!!busy} onClick={() => setProtocol(result.protocol)}>
                  {t('使用此协议')}
                </button>
              )}
            </div>
          ))}
        </section>
      )}

      {saved && !createNew && (
        <section className="personal-vision">
          <div>
            <h3>{t('图片输入实测')}</h3>
            <p>{t('仅测试色卡，不发送讲义。每次测试产生 1 次图片请求费用。')}</p>
          </div>
          {(saved.models?.length ? saved.models : [saved.model]).map((id) => (
            <div className="personal-vision-model" key={id}>
              <span>
                {id}
                <small>
                  {saved.visionModels?.includes(id) || (id === saved.model && saved.vision)
                    ? t('已通过图片实测')
                    : t('未通过或尚未实测')}
                </small>
              </span>
              <button type="button" disabled={!!busy} onClick={() => void vision(id)}>
                {t('重测图片')}
              </button>
            </div>
          ))}
        </section>
      )}

      {error && (
        <p className="personal-error" role="alert">
          {t(error)}
        </p>
      )}

      {!!busy && (
        <div className="personal-progress" role="status">
          <span />
          {t(busy)}
          {busy.startsWith('正在逐个') && (
            <>
              <small>{t('已发出的请求可能计费。')}</small>
              <button
                type="button"
                disabled={stopping}
                onClick={() => {
                  stopRequested.current = true;
                  setStopping(true);
                }}
              >
                {stopping ? t('当前请求完成后停止') : t('停止后续测试')}
              </button>
            </>
          )}
        </div>
      )}

      <footer className="personal-footer">
        <div className="personal-save-note">
          <strong>
            {unchanged ? t('直接使用已有配置，不重复测试或计费') : t('保存时实测默认模型的图片输入')}
          </strong>
          <p>
            {unchanged
              ? t('连接后，选区、问题与相关记忆会发往此服务商。')
              : t('发送 1 次随机色卡请求，可能产生少量费用。讲义、问题与相关记忆会发往此服务商。')}
          </p>
        </div>
        <div className="personal-footer-actions">
          {saved && !createNew && (
            <button
              type="button"
              className="personal-remove"
              disabled={!!busy}
              onClick={() => setConfirmRemove((value) => !value)}
            >
              {t('移除配置')}
            </button>
          )}
          <button type="submit" className="personal-primary" disabled={!!busy || !selected.length}>
            {unchanged ? t('使用已保存配置') : t('保存并使用')}
          </button>
        </div>
        {confirmRemove && (
          <div className="personal-confirm">
            <p>{t('移除此账户保存的地址和密钥，并切回站点默认；已有讨论保留。')}</p>
            <button type="button" disabled={!!busy} onClick={() => setConfirmRemove(false)}>
              {t('取消')}
            </button>
            <button
              type="button"
              className="personal-danger"
              disabled={!!busy}
              onClick={() =>
                void run('正在移除配置…', async (signal) => {
                  const endpoint = profileId ? `/profiles/${encodeURIComponent(profileId)}` : '';
                  const data = await request<VaultResponse>(endpoint, 'DELETE', undefined, signal);
                  onRemove(data);
                })
              }
            >
              {t('确认移除配置')}
            </button>
          </div>
        )}
      </footer>
    </form>
  );
}

function CcSwitchImportPanel({
  activeRevision,
  onImported,
  onApplyLocalGateway,
  onBusyChange,
}: {
  activeRevision?: string;
  onImported: (vault: VaultResponse) => void;
  onApplyLocalGateway: (gateway: Gateway) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const { t } = useLocale();
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState('');
  const [deselectedIds, setDeselectedIds] = useState<string[]>([]);
  const [activateFirst, setActivateFirst] = useState(true);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const parsed: CcSwitchImportResult = useMemo(() => parseCcSwitchConfig(rawText), [rawText]);
  const hasParsedEntries =
    parsed.remoteProfiles.length > 0 || parsed.localGateways.length > 0 || parsed.skipped.length > 0;
  const selectedIds = useMemo(
    () => parsed.remoteProfiles.map((item) => item.id).filter((id) => !deselectedIds.includes(id)),
    [parsed.remoteProfiles, deselectedIds],
  );

  async function onFileSelected(file: File | undefined) {
    if (!file) return;
    setError('');
    setNotice('');
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setError('文件大小超过 512 KiB 限制，请仅导出提供商配置或分段粘贴。');
      return;
    }
    try {
      const text = await file.text();
      setFileName(file.name);
      setRawText(text);
      setDeselectedIds([]);
    } catch {
      setError('无法读取所选文件，请重试。');
    }
  }

  function toggleRemote(id: string) {
    setDeselectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  async function submitImport() {
    const chosen = parsed.remoteProfiles.filter((item) => selectedIds.includes(item.id));
    if (!chosen.length) {
      setError('请先勾选至少一个云端配置。');
      return;
    }
    setImporting(true);
    onBusyChange(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        activateFirst,
        ...(activeRevision ? { revision: activeRevision } : {}),
        profiles: chosen.map((item) => ({
          id: item.id,
          name: item.name,
          base: item.base,
          key: item.key,
          protocol: item.protocol,
          authStyle: item.authStyle,
          model: item.model,
          models: item.models,
          ...(item.presetId ? { presetId: item.presetId } : {}),
        })),
      };
      const data = await request<VaultResponse>('/import', 'POST', payload);
      setNotice(`已导入 ${data.importedCount ?? chosen.length} 个云端配置（未消耗测试费用）。`);
      onImported(data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '导入失败，请检查配置内容。');
    } finally {
      setImporting(false);
      onBusyChange(false);
    }
  }

  function applyLocal(item: ImportedLocalGateway) {
    onApplyLocalGateway({
      base: item.base,
      key: item.key,
      model: item.model,
      models: [item.model],
      protocol: item.protocol,
      authStyle: item.authStyle,
      preset:
        item.base.includes(':3425')
          ? 'magpie'
          : item.protocol === 'anthropic'
            ? 'cc-switch-anthropic'
            : item.protocol === 'chat'
              ? 'cc-switch-chat'
              : 'cc-switch-responses',
      name: item.name,
    });
  }

  return (
    <section id="personal-panel-import" role="tabpanel" aria-labelledby="personal-tab-import" className="cc-import-panel">
      <div className="cc-import-intro">
        <div className="cc-import-badges">
          <span><FileCode2 size={13} aria-hidden="true" /> CC-Switch .sql / config.json</span>
          <span>Claude settings.json</span>
          <span>Codex auth.json + config.toml</span>
          <span>ccswitch://</span>
        </div>
        <p className="personal-hint">
          {t('本地解析配置文件，自动区分公网云端 API 与本机回环代理（127.0.0.1 / localhost 绝不上传至云端）。批量导入不会自动触发费用测试。')}
        </p>
      </div>

      <div className="cc-import-input-bar">
        <input
          ref={fileInput}
          type="file"
          accept=".json,.sql,.toml,.txt"
          className="sr-only"
          id="cc-import-file"
          onChange={(event) => void onFileSelected(event.target.files?.[0])}
        />
        <button
          type="button"
          className="cc-upload-btn"
          disabled={importing}
          onClick={() => fileInput.current?.click()}
        >
          <Upload size={15} aria-hidden="true" />
          <span>{fileName ? t('更换文件（{0}）', { 0: fileName }) : t('上传配置文件 (.json / .sql / .toml)')}</span>
        </button>
        {rawText && (
          <button
            type="button"
            className="personal-link"
            disabled={importing}
            onClick={() => {
              setRawText('');
              setFileName('');
              setDeselectedIds([]);
              setError('');
              setNotice('');
            }}
          >
            {t('清空')}
          </button>
        )}
      </div>

      <label className="sr-only" htmlFor="cc-import-textarea">
        {t('粘贴 CC-Switch 或 CLI 配置内容')}
      </label>
      <textarea
        id="cc-import-textarea"
        className={`cc-import-textarea${hasParsedEntries ? ' is-compact' : ''}`}
        rows={hasParsedEntries ? 2 : 5}
        spellCheck={false}
        disabled={importing}
        value={rawText}
        onChange={(event) => {
          setRawText(event.target.value);
          setDeselectedIds([]);
          setError('');
          setNotice('');
        }}
        placeholder={t('直接粘贴 CC-Switch JSON / SQL 备份、~/.claude/settings.json、Codex config.toml 或 ccswitch://v1/import?... 链接…')}
      />

      {parsed.remoteProfiles.length > 0 && (
        <div className="cc-preview-group">
          <div className="cc-preview-head">
            <h3>
              <ShieldCheck size={15} aria-hidden="true" />
              {t('可导入至云端配置库（{0}）', { 0: parsed.remoteProfiles.length })}
            </h3>
            <label className="cc-activate-toggle">
              <input
                type="checkbox"
                checked={activateFirst}
                onChange={(event) => setActivateFirst(event.target.checked)}
              />
              <span>{t('导入后启用首个配置')}</span>
            </label>
          </div>
          <ul className="cc-preview-list">
            {parsed.remoteProfiles.map((item) => {
              const checked = selectedIds.includes(item.id);
              const mono = monogramFor(item.presetId, item.base);
              return (
                <li key={item.id} className={checked ? 'is-selected' : ''}>
                  <label>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={importing}
                      onChange={() => toggleRemote(item.id)}
                    />
                    <span className="preset-monogram cc-row-monogram" style={{ background: mono.bg, color: mono.fg }} aria-hidden="true">
                      {mono.glyph}
                    </span>
                    <div className="cc-preview-body">
                      <div className="cc-preview-top">
                        <strong>{item.name}</strong>
                        <span className="cc-tag">{item.protocol}</span>
                        {item.authStyle !== 'default' && <span className="cc-tag">{item.authStyle}</span>}
                        <span className="cc-tag is-muted">{item.sourceFormat}</span>
                      </div>
                      <div className="cc-preview-meta">
                        <code>{item.base}</code>
                        <span>·</span>
                        <code>{item.maskedKey}</code>
                        <span>·</span>
                        <code>{item.model}</code>
                      </div>
                    </div>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {parsed.localGateways.length > 0 && (
        <div className="cc-preview-group">
          <div className="cc-preview-head">
            <h3>
              <Server size={15} aria-hidden="true" />
              {t('检测到本机回环网关（仅限本机直连，不上传云端）')}
            </h3>
          </div>
          <ul className="cc-preview-list">
            {parsed.localGateways.map((item) => {
              const localKey = item.base.includes(':3425')
                ? 'magpie'
                : item.base.includes(':15721')
                  ? 'cc-switch-responses'
                  : 'custom-local';
              const mono = monogramFor(localKey);
              return (
                <li key={item.id} className="cc-local-row">
                  <span className="preset-monogram cc-row-monogram" style={{ background: mono.bg, color: mono.fg }} aria-hidden="true">
                    {mono.glyph}
                  </span>
                  <div className="cc-preview-body">
                    <div className="cc-preview-top">
                      <strong>{item.name}</strong>
                      <span className="cc-tag">{item.protocol}</span>
                      <span className="cc-tag is-muted">{item.authStyle}</span>
                    </div>
                    <div className="cc-preview-meta">
                      <code>{item.base}</code>
                      <span>·</span>
                      <code>{item.model}</code>
                    </div>
                  </div>
                  <button type="button" className="personal-primary cc-local-apply" onClick={() => applyLocal(item)}>
                    {t('应用到本机网关')}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {parsed.skipped.length > 0 && (
        <div className="cc-preview-group is-skipped">
          <div className="cc-preview-head">
            <h3>
              <AlertTriangle size={15} aria-hidden="true" />
              {t('已跳过（{0}）', { 0: parsed.skipped.length })}
            </h3>
          </div>
          <ul className="cc-skipped-list">
            {parsed.skipped.map((item, idx) => (
              <li key={`${item.name}-${idx}`}>
                <strong>{item.name}</strong>
                <span>{t(item.reason)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && (
        <p className="personal-error cc-import-msg" role="alert">
          {t(error)}
        </p>
      )}
      {notice && (
        <p className="local-status-ok cc-import-msg" role="status">
          <Check size={15} aria-hidden="true" />
          <span>{t(notice)}</span>
        </p>
      )}

      <footer className="personal-footer">
        <div className="personal-save-note">
          <strong>{t('零费用批量导入')}</strong>
          <p>{t('导入前展示掩码密钥核对，保存后不会自动发起计费测试；需要看图时可随时单独实测。')}</p>
        </div>
        <div className="personal-footer-actions">
          <button
            type="button"
            className="personal-primary"
            disabled={importing || selectedIds.length === 0}
            onClick={() => void submitImport()}
          >
            {importing
              ? t('正在导入…')
              : t('导入选中的 {0} 个云端配置', { 0: selectedIds.length })}
          </button>
        </div>
      </footer>
    </section>
  );
}

export default function PersonalApi({
  active,
  onChange,
  connection,
  gatewayActive,
  onGateway,
  onApplyGateway,
  autoOpen = false,
}: {
  connection: Gateway | null;
  gatewayActive: boolean;
  onGateway: (connection: Gateway | null) => void;
  onApplyGateway?: (connection: Gateway | null) => void;
  active: PublicProfile | null;
  onChange: (profile: PublicProfile | null) => void;
  autoOpen?: boolean;
}) {
  const { t } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const [saved, setSaved] = useState<PublicProfile | null>(null);
  const [profiles, setProfiles] = useState<PublicStoredProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [tab, setTab] = useState<DialogTab>('default');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [opened, setOpened] = useState(false);
  const loadingRequest = useRef<AbortController | null>(null);

  const autoOpenedRef = useRef(false);
  useEffect(() => () => loadingRequest.current?.abort(), []);
  useEffect(() => {
    if (autoOpen && !autoOpenedRef.current) {
      autoOpenedRef.current = true;
      void open();
    }
  });

  function syncVault(data: VaultResponse, syncActiveToParent = false) {
    setSaved(data.profile ?? null);
    setProfiles(data.profiles ?? []);
    setActiveProfileId(data.activeProfileId ?? null);
    setEditingId(data.activeProfileId ?? data.profiles?.[0]?.id ?? null);
    setCreatingNew(false);
    if (syncActiveToParent) onChange(data.profile ?? null);
  }

  function close() {
    if (busy) return;
    loadingRequest.current?.abort();
    dialog.current?.close();
    setOpened(false);
    setSaved(null);
  }

  async function open() {
    setSaved(null);
    setError('');
    setCreatingNew(false);
    setTab(gatewayActive ? 'magpie' : active ? 'personal' : 'default');
    setOpened(true);
    setLoading(true);
    dialog.current?.showModal();
    const abort = new AbortController();
    loadingRequest.current = abort;
    try {
      const data = await request<VaultResponse>('', 'GET', undefined, abort.signal);
      if (!abort.signal.aborted) syncVault(data, false);
    } catch (reason) {
      if (!abort.signal.aborted) {
        setError(reason instanceof Error ? reason.message : '配置暂时无法读取。');
      }
    } finally {
      if (!abort.signal.aborted) setLoading(false);
    }
  }

  async function activateProfile(profileId: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const data = await request<VaultResponse>('/activate', 'POST', {
        profileId,
        ...(saved?.revision ? { revision: saved.revision } : {}),
      });
      syncVault(data, true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '切换配置失败。');
    } finally {
      setBusy(false);
    }
  }

  async function deleteProfile(profileId: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const data = await request<VaultResponse>(`/profiles/${encodeURIComponent(profileId)}`, 'DELETE');
      syncVault(data, true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '删除配置失败。');
    } finally {
      setBusy(false);
    }
  }

  const editingProfile: PublicProfile | null = creatingNew
    ? null
    : profiles.find((item) => item.id === editingId) ?? saved;

  const activeSourceLabel = gatewayActive
    ? connection?.name || (connection?.preset?.startsWith('cc-switch') ? 'CC-Switch' : 'Magpie')
    : active
      ? active.name || hostOf(active.base)
      : '';

  const tabs: { id: DialogTab; label: string }[] = [
    { id: 'default', label: '站点默认' },
    { id: 'personal', label: '云端 API / 订阅' },
    { id: 'magpie', label: '本地网关 (Magpie / CC-Switch)' },
    { id: 'import', label: '导入 CC-Switch 配置' },
  ];

  return (
    <>
      <button
        className="bar-control source-trigger"
        aria-haspopup="dialog"
        type="button"
        aria-label={t('模型来源')}
        title={t('模型来源')}
        onClick={() => void open()}
      >
        <Plug size={16} />
        {activeSourceLabel ? (
          <span className="source-trigger-active">
            <i className="source-trigger-dot" aria-hidden="true" />
            {activeSourceLabel}
          </span>
        ) : (
          <span>{t('模型来源')}</span>
        )}
      </button>

      <dialog
        ref={dialog}
        className="personal-dialog"
        aria-labelledby="personal-title"
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClose={() => {
          setOpened(false);
          setSaved(null);
          loadingRequest.current?.abort();
        }}
      >
        <header className="personal-header">
          <div>
            <h2 id="personal-title">{t('模型来源')}</h2>
            <p>{t('为你的学习空间连接云端 API、订阅套餐或本机网关')}</p>
          </div>
          <button
            type="button"
            className="personal-close"
            aria-label={t('关闭模型来源')}
            disabled={busy}
            onClick={close}
          >
            ×
          </button>
        </header>

        <div
          className="personal-tabs"
          role="tablist"
          aria-label={t('模型来源')}
          onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            if (busy) return;
            const order = tabs.map((item) => item.id);
            const next =
              order[
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? order.length - 1
                    : (order.indexOf(tab) + (event.key === 'ArrowRight' ? 1 : order.length - 1)) % order.length
              ];
            setTab(next);
            event.currentTarget.querySelector<HTMLButtonElement>(`#personal-tab-${next}`)?.focus();
          }}
        >
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              id={`personal-tab-${item.id}`}
              role="tab"
              aria-controls={`personal-panel-${item.id}`}
              aria-selected={tab === item.id}
              tabIndex={tab === item.id ? 0 : -1}
              disabled={busy}
              onClick={() => setTab(item.id)}
            >
              {t(item.label)}
            </button>
          ))}
        </div>

        <div className="personal-content">
          {tab === 'personal' && error && (
            <p className="personal-error" role="alert">
              {t(error)}
            </p>
          )}
          {opened &&
            (tab === 'magpie' ? (
              <LocalGateway
                connection={connection}
                change={(value) => {
                  onGateway(value);
                  onApplyGateway?.(value);
                  close();
                }}
              />
            ) : tab === 'import' ? (
              <CcSwitchImportPanel
                activeRevision={saved?.revision}
                onBusyChange={setBusy}
                onImported={(vault) => {
                  syncVault(vault, true);
                  setTab('personal');
                }}
                onApplyLocalGateway={(gateway) => {
                  onGateway(gateway);
                  onApplyGateway?.(gateway);
                  close();
                }}
              />
            ) : tab === 'default' ? (
              <section
                id="personal-panel-default"
                role="tabpanel"
                aria-labelledby="personal-tab-default"
                className="personal-site-default"
              >
                <h3>{t('站点提供的模型与额度')}</h3>
                <p>{t('无需填写密钥。在提问区选择模型、思考强度与速度。')}</p>
                <button
                  type="button"
                  className="personal-primary"
                  onClick={() => {
                    onChange(null);
                    close();
                  }}
                >
                  {t('使用站点默认')}
                </button>
              </section>
            ) : (
              <section id="personal-panel-personal" role="tabpanel" aria-labelledby="personal-tab-personal">
                {loading ? (
                  <p className="personal-loading" role="status">
                    {t('正在读取此账户的配置…')}
                  </p>
                ) : error && !profiles.length && !saved ? (
                  <button type="button" className="personal-retry" onClick={() => void open()}>
                    {t('重新读取配置')}
                  </button>
                ) : (
                  <>
                    {profiles.length > 0 && (
                      <div className="vault-strip" aria-label={t('已保存的云端配置')}>
                        <div className="vault-strip-head">
                          <span>{t('已保存配置（{0} / 20）', { 0: profiles.length })}</span>
                          <button
                            type="button"
                            className="vault-add-btn"
                            disabled={busy || profiles.length >= 20}
                            onClick={() => {
                              setCreatingNew(true);
                              setEditingId(null);
                            }}
                          >
                            <Plus size={14} aria-hidden="true" />
                            <span>{t('新建配置')}</span>
                          </button>
                        </div>
                        <div className="vault-cards">
                          {profiles.map((item) => {
                            const isActive = item.id === activeProfileId;
                            const isEditing = !creatingNew && item.id === editingId;
                            const mono = monogramFor(item.presetId, item.base);
                            return (
                              <div
                                key={item.id}
                                className={`vault-card ${isActive ? 'is-active' : ''} ${isEditing ? 'is-editing' : ''}`}
                              >
                                <button
                                  type="button"
                                  className="vault-card-main"
                                  disabled={busy}
                                  onClick={() => {
                                    setCreatingNew(false);
                                    setEditingId(item.id);
                                  }}
                                >
                                  <span className="preset-monogram vault-monogram" style={{ background: mono.bg, color: mono.fg }} aria-hidden="true">
                                    {mono.glyph}
                                  </span>
                                  <div className="vault-card-copy">
                                    <div className="vault-card-title">
                                      {isActive && <i className="vault-dot" aria-hidden="true" />}
                                      <strong>{item.name || hostOf(item.base)}</strong>
                                      {item.authType === 'oauth' && <span className="cc-tag is-oauth">OAuth</span>}
                                      <span className="cc-tag">{item.protocol}</span>
                                    </div>
                                    <div className="vault-card-meta">
                                      <span>{item.model}</span>
                                      <span>·</span>
                                      <span>{item.accountLabel || hostOf(item.base)}</span>
                                    </div>
                                  </div>
                                </button>
                                <div className="vault-card-actions">
                                  {isActive ? (
                                    <span className="vault-active-badge">
                                      <Check size={13} aria-hidden="true" /> {t('当前启用')}
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      className="vault-activate-btn"
                                      disabled={busy}
                                      onClick={() => void activateProfile(item.id)}
                                    >
                                      {t('启用')}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="vault-delete-btn"
                                    aria-label={t('删除配置 {0}', { 0: item.name || item.model })}
                                    disabled={busy}
                                    onClick={() => void deleteProfile(item.id)}
                                  >
                                    <Trash2 size={13} aria-hidden="true" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <PersonalApiEditor
                      key={creatingNew ? 'create-new' : editingProfile ? `${editingId || 'default'}-${editingProfile.revision}` : 'new'}
                      profile={editingProfile}
                      profileId={creatingNew ? undefined : editingId ?? undefined}
                      createNew={creatingNew}
                      activeRevision={saved?.revision}
                      onBusyChange={setBusy}
                      onSave={(profile, vault) => {
                        if (vault) syncVault(vault, false);
                        onChange(profile);
                        dialog.current?.close();
                        setOpened(false);
                        setSaved(null);
                      }}
                      onProfileChange={(profile, vault) => {
                        if (vault) {
                          setProfiles(vault.profiles ?? []);
                          setActiveProfileId(vault.activeProfileId ?? null);
                          setSaved(vault.profile ?? profile);
                        } else {
                          setSaved(profile);
                        }
                        if (active?.revision === saved?.revision) onChange(vault?.profile ?? profile);
                      }}
                      onRemove={(vault) => {
                        if (vault && vault.profile) {
                          syncVault(vault, true);
                        } else {
                          setSaved(null);
                          setProfiles([]);
                          setActiveProfileId(null);
                          onChange(null);
                          dialog.current?.close();
                          setOpened(false);
                        }
                      }}
                    />
                  </>
                )}
              </section>
            ))}
        </div>
      </dialog>
    </>
  );
}
