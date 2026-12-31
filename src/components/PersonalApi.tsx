'use client';

import { useLocale } from './LocaleProvider';
import StudyAccount from './StudyAccount';
import { creditNumber, useStudyCredits } from './useStudyCredits';
import { ANSWER_BUDGETS, REASONING_EFFORTS, REASONING_LABELS } from '../lib/tutor-models';
import ProviderOAuthPanel from './ProviderOAuthPanel';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PersonalProfile } from '../server/personal-api';
import './personal-api.css';
import { encryptVaultPayload, decryptVaultPayload, passphraseFeedback, VaultPassphraseError } from '../lib/e2ee-vault';
import type { E2EEVaultEnvelope, GatewayHealthResult } from '../lib/v3-contract';
import {
  PROVIDER_PRESETS,
  findPresetForBase,
  matchesProviderQuery,
  type AuthStyle,
  type ProviderEndpointVariant,
  type ProviderPreset,
} from '../lib/provider-presets';
import { getProviderIconSvg } from './provider-icons';
import {
  Sparkles,
  Plus,
  Check,
  X,
  Eye as EyeIcon,
  EyeOff,
  Loader2,
  CircleHelp,
  Trash2,
  Search,
  SlidersHorizontal,
  ArrowLeft,
  Pencil,
  ExternalLink,
  ChevronRight,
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
  oauthProvider?: string;
  accountLabel?: string;
};
export type PublicStoredProfile = PublicProfile & { id: string };
export type VaultResponse = {
  profile: PublicProfile | null;
  profiles: PublicStoredProfile[];
  activeProfileId: string | null;
  importedCount?: number;
  visionProbe?: 'unknown';
};

type ProbeResult = { protocol: Protocol; ok: boolean; message: string };
type TestResult = ProbeResult & { label: string };
type DialogTab = 'default' | 'personal' | 'vault';
type PanelView = 'list' | 'create' | 'edit' | 'routing';
type AuthMode = 'oauth' | 'apikey';
export type SiteModelStatus = 'loading' | 'ready' | 'empty' | 'unavailable';
export type PersonalCredentialValidation = {
  field: 'base' | 'key';
  message: string;
  hint?: string;
};
export const OPEN_MODEL_SOURCE_EVENT = 'pagewise:open-model-source';

export function validatePersonalCredentials({
  base,
  key,
  canReuseKey,
}: {
  base: string;
  key: string;
  canReuseKey: boolean;
}): PersonalCredentialValidation | null {
  const trimmedBase = base.trim();
  if (!trimmedBase) {
    return { field: 'base', message: '填写完整的 HTTPS Base URL。' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmedBase);
    if (parsed.protocol !== 'https:') throw Error();
  } catch {
    return {
      field: 'base',
      message: 'Base URL 需要以 https:// 开头。',
      hint: '云端连接仅支持公网 https:// 接口地址。',
    };
  }
  if (
    parsed.port || parsed.username || parsed.password || parsed.search || parsed.hash ||
    !/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(parsed.hostname) ||
    /(?:^|\.)(?:localhost|local|internal|test|home|lan|arpa|invalid|onion)$/i.test(parsed.hostname)
  ) {
    return {
      field: 'base',
      message: '仅支持公网 HTTPS 服务地址，不接受本机、IP、查询参数或内嵌凭据。',
      hint: '云端连接仅支持公网 https:// 接口地址。',
    };
  }
  if (!key.trim() && !canReuseKey) {
    return { field: 'key', message: '填写 API Key；已保存的密钥仅能用于原地址。' };
  }
  return null;
}

export function SiteDefaultPanel({
  siteModelStatus,
  hasActivePersonal,
  onUseSiteDefault,
  onGoPersonal,
  onOpenCredits,
}: {
  siteModelStatus: SiteModelStatus;
  hasActivePersonal: boolean;
  onUseSiteDefault: () => void;
  onGoPersonal: () => void;
  onOpenCredits: () => void;
}) {
  const { t } = useLocale();
  const empty = siteModelStatus === 'empty' || siteModelStatus === 'unavailable';
  const { account, loading, error, refresh } = useStudyCredits();
  return (
    <section
      id="personal-panel-default"
      role="tabpanel"
      aria-labelledby="personal-tab-default"
      className="personal-site-default"
    >
      <h3>{t('站点提供的模型与额度')}</h3>
      <div className="personal-quote">
        <div role="status">
          {loading ? t('正在读取学习额度…') : account ? <>
            <strong>{t('可用 {n} 积分', { n: creditNumber.format(account.availableBalance) })}</strong>
          </> : <>{t(error)} <button type="button" className="personal-link" onClick={() => void refresh()}>{t('重新读取')}</button></>}
        </div>
        <button type="button" className="personal-link" aria-haspopup="dialog" onClick={onOpenCredits}>
          {t('学习积分')} <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
      {empty ? (
        <>
          <p className="personal-site-empty-note" role="status">
            {t('当前环境未配置站点默认模型，建议在“我的模型”中添加个人 API 供应商。')}
          </p>
          <div className="personal-site-actions">
            <button type="button" className="personal-primary" onClick={onGoPersonal}>
              {t('前往配置我的模型')}
            </button>
            {hasActivePersonal && (
              <button type="button" className="personal-secondary-btn" onClick={onUseSiteDefault}>
                {t('使用站点默认')}
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <p>{t('无需填写密钥。在提问区选择模型、思考强度与速度。')}</p>
          <strong>{t('思考强度与输出预算')}</strong>
          <p>{t('需要更细的推导时，可以调高思考强度。回答可能更长，积分按实际用量和费率结算。')}</p>
          <details className="personal-ratios">
            <summary>
              {t('倍率明细')}
              <CircleHelp size={13} className="personal-ratios-help" aria-hidden="true" />
            </summary>
            <dl className="personal-efforts">
              {REASONING_EFFORTS.map(effort => (
                <div key={effort}>
                  <dt>{t(REASONING_LABELS[effort])}</dt>
                  <dd>{Number((ANSWER_BUDGETS[effort].tokens / ANSWER_BUDGETS.low.tokens).toFixed(2))}×</dd>
                </div>
              ))}
            </dl>
            <p>{t('倍率按低档的 {n} token 输出上限计算，含思考与正文。可选档位因模型而异。积分按实际用量和费率结算，没有固定扣分倍率。', {n: creditNumber.format(ANSWER_BUDGETS.low.tokens)})}</p>
          </details>
          <div className="personal-site-actions">
            <button type="button" className="personal-primary" onClick={onUseSiteDefault}>
              {t('使用站点默认')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

const PROTOCOL_ONLY_VARIANT_LABELS = new Set(['Responses', 'Anthropic', 'OpenAI 兼容', 'Gemini']);

function distinctVariants(preset?: ProviderPreset): ProviderEndpointVariant[] {
  const list = preset?.variants;
  if (!list || list.length <= 1) return [];
  return list.some((variant) => !PROTOCOL_ONLY_VARIANT_LABELS.has(variant.label)) ? list : [];
}

function safeHttpsUrl(value?: string): string | undefined {
  if (!value) return undefined;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' ? value : undefined;
  } catch {
    return undefined;
  }
}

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

function initialsFor(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const chars = words.map((word) => Array.from(word)[0]).filter(Boolean).join('');
  return Array.from(chars || name.trim()).slice(0, 2).join('').toUpperCase() || 'AI';
}

function ProviderBrandIcon({
  presetId,
  base,
  name,
  preset,
  compact = false,
}: {
  presetId?: string;
  base?: string;
  name?: string;
  preset?: ProviderPreset;
  compact?: boolean;
}) {
  const { locale, t } = useLocale();
  const resolved =
    preset ??
    (presetId ? PROVIDER_PRESETS.find((item) => item.id === presetId) : undefined) ??
    (base ? findPresetForBase(base) : undefined);
  const id = resolved?.id ?? presetId;
  const cls = compact ? 'preset-icon-box is-compact' : 'preset-icon-box';

  if (id === 'custom') {
    return (
      <span className={cls} aria-hidden="true">
        <SlidersHorizontal size={compact ? 14 : 16} strokeWidth={1.6} />
      </span>
    );
  }
  const svg = getProviderIconSvg(id);
  if (svg) {
    return (
      <span className={cls} aria-hidden="true">
        <span className="preset-icon-svg" dangerouslySetInnerHTML={{ __html: svg }} />
      </span>
    );
  }
  const rawLabel = resolved?.name || name || (base ? hostOf(base) : 'AI');
  const translatedLabel = locale === 'en' ? t(rawLabel) : rawLabel;
  const effectiveLabel = locale === 'en' && /[\u4e00-\u9fff]/.test(translatedLabel)
    ? (resolved?.id || (base ? hostOf(base) : 'AI'))
    : translatedLabel;
  return (
    <span className={`${cls} is-fallback`} aria-hidden="true">
      {initialsFor(effectiveLabel)}
    </span>
  );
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

const selectionKey = 'pagewise.personal.selection';

export function rememberPersonalSelection(profile: PublicProfile | null, model = profile?.model) {
  try {
    if (profile) localStorage.setItem(selectionKey, JSON.stringify({revision:profile.revision, model}));
    else localStorage.removeItem(selectionKey);
  } catch {
    // Browsers with storage disabled can still use the current session.
  }
}

function selectedProfile(profile: PublicProfile | null) {
  if (!profile) return null;
  try {
    const choice = JSON.parse(localStorage.getItem(selectionKey) ?? 'null');
    if (choice?.revision !== profile.revision) return null;
    if (!profile.models?.includes(choice.model)) return profile;
    const visionModels = profile.visionModels ?? (profile.vision ? [profile.model] : []);
    return {...profile, model:choice.model, visionModels, vision:visionModels.includes(choice.model)};
  } catch {
    return null;
  }
}

export async function restorePersonalSelection(signal?: AbortSignal) {
  const {profile} = await request<VaultResponse>('', 'GET', undefined, signal);
  return selectedProfile(profile);
}

function Eye({ visible }: { visible: boolean }) {
  return visible ? (
    <EyeOff size={16} strokeWidth={1.75} aria-hidden="true" />
  ) : (
    <EyeIcon size={16} strokeWidth={1.75} aria-hidden="true" />
  );
}

function hostOf(base: string): string {
  try {
    return new URL(base).hostname;
  } catch {
    return base;
  }
}

export function matchesProviderFilter(item: ProviderPreset, filter: VendorFilter) {
  if (filter === 'all') return true;
  if (filter === 'login') return item.group === 'login' || Boolean(item.oauthSupport);
  return item.group === filter;
}

export function PersonalApiEditor({
  profile,
  profileId,
  createNew = false,
  openRouting = false,
  activeRevision,
  onSave,
  onProfileChange,
  onRemove,
  onCancel,
  onBusyChange = () => {},
}: {
  profile: PublicProfile | null;
  profileId?: string;
  createNew?: boolean;
  openRouting?: boolean;
  activeRevision?: string;
  onSave: (profile: PublicProfile, vault?: VaultResponse) => void;
  onProfileChange: (profile: PublicProfile, vault?: VaultResponse) => void;
  onRemove: (vault?: VaultResponse) => void;
  onCancel?: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t, locale } = useLocale();
  const routing = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (openRouting && routing.current) {
      routing.current.open = true;
      routing.current.querySelector('input')?.focus({preventScroll:true});
      routing.current.scrollIntoView({block:'start'});
    }
  }, [openRouting]);
  const [visionNotice, setVisionNotice] = useState('');
  const [routingSaved, setRoutingSaved] = useState(false);
  const [saved, setSaved] = useState(profile);
  const detectedPreset = useMemo(() => {
    if (profile?.presetId) return PROVIDER_PRESETS.find((item) => item.id === profile.presetId);
    if (profile?.base) return findPresetForBase(profile.base);
    return undefined;
  }, [profile]);

  const [presetId, setPresetId] = useState<string>(detectedPreset?.id ?? '');
  const [pickerOpen, setPickerOpen] = useState<boolean>(!profile);
  const [authMode, setAuthMode] = useState<AuthMode>(() => {
    if (!createNew && profile) return profile.authType === 'oauth' ? 'oauth' : 'apikey';
    return detectedPreset?.oauthSupport ? 'oauth' : 'apikey';
  });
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
  const [mapping, setMapping] = useState(JSON.stringify(profile?.modelMap ?? {}, null, 2));
  const [priority, setPriority] = useState(String(profile?.failoverPriority ?? 100));
  const [backup, setBackup] = useState(profile?.backupEnabled ?? false);
  const [health, setHealth] = useState<GatewayHealthResult>();
  const [manual, setManual] = useState('');
  const [visible, showKey] = useState(false);
  const [savedKey, showSavedKey] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [onlySelected, filterSelected] = useState(false);
  const [busy, setBusy] = useState('');
  const [oauthBusy, setOAuthBusy] = useState(false);
  const editorBusy = Boolean(busy) || oauthBusy;
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState<PersonalCredentialValidation | null>(null);
  const [results, setResults] = useState<TestResult[]>([]);
  const [confirmBulk, setConfirmBulk] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [stopping, setStopping] = useState(false);
  const stopRequested = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const revealRequest = useRef<AbortController | null>(null);
  const running = useRef(false);
  const connection = useRef<HTMLDetailsElement>(null);
  const baseInput = useRef<HTMLInputElement>(null);
  const keyInput = useRef<HTMLInputElement>(null);
  const manualInput = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (error) {
      errorRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    }
  }, [error]);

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
    setPickerOpen(false);
    setAuthMode(preset.oauthSupport ? 'oauth' : 'apikey');
    setError('');
    setFieldError(null);
    setKey('');
    setManual('');
    filterSelected(false);
    setRoutingSaved(false);
    setHealth(undefined);
    setName(preset.id === 'custom' ? '' : preset.name);
    setBase(preset.base);
    setProtocol(preset.protocol);
    setAuthStyle(preset.authStyle ?? 'default');
    setAvailable([...preset.suggestedModels]);
    setSelected(preset.suggestedModels.slice(0, 1));
    setModel(preset.suggestedModels[0] ?? '');
    invalidate();
    if (preset.id === 'custom') requestAnimationFrame(() => baseInput.current?.focus());
  }

  function applyVariant(variant: ProviderEndpointVariant) {
    clearReveal();
    if (variant.base !== base) setKey('');
    setBase(variant.base);
    setProtocol(variant.protocol);
    setAuthStyle(variant.authStyle ?? 'default');
    setFieldError(null);
    setError('');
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
    const problem = validatePersonalCredentials({ base, key, canReuseKey });
    if (problem) {
      setFieldError(problem);
      setError(problem.message);
      if (problem.field === 'base' && connection.current) connection.current.open = true;
      const target = problem.field === 'base' ? baseInput.current : keyInput.current;
      target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      target?.focus();
      return false;
    }
    setFieldError(null);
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

  async function saveRouting() {
    if (!saved) return;
    setRoutingSaved(false);
    await run('正在保存备用设置…', async signal => {
      let modelMap: unknown;
      try { modelMap = JSON.parse(mapping.trim() || '{}'); }
      catch { throw Error('模型名映射需要有效的 JSON 格式。'); }
      if (!priority) throw Error('请填写备用线路优先级。');
      const data = await request<VaultResponse>('/failover', 'POST', {
        profileId, revision: saved.revision, modelMap, backupEnabled: backup, failoverPriority: Number(priority),
      }, signal);
      const updated = profileId ? data.profiles.find(p => p.id === profileId) : data.profile;
      if (updated) {
        setSaved(updated);
        setHealth(undefined);
        setRoutingSaved(true);
        onProfileChange(updated, data);
      }
    });
  }

  async function vision(id: string) {
    if (!saved) return;
    setVisionNotice('');
    await run('正在验证图片输入…', async (signal) => {
      const data = await request<VaultResponse>(
        '/vision',
        'POST',
        { revision: saved.revision, model: id, ...(profileId ? { profileId } : {}) },
        signal,
      );
      if (data.visionProbe === 'unknown') {
        setVisionNotice(id);
        return;
      }
      const updated =
        (profileId ? data.profiles?.find((item) => item.id === profileId) : data.profile) ?? data.profile;
      if (updated) {
        setSaved(updated);
        onProfileChange(updated, data);
      }
    });
  }

  const shown = onlySelected ? available.filter((id) => selected.includes(id)) : available;
  const nonCustomPresets = useMemo(() => PROVIDER_PRESETS.filter((item) => item.id !== 'custom'), []);
  const customPreset = useMemo(() => PROVIDER_PRESETS.find((item) => item.id === 'custom'), []);
  const searchedPresets = useMemo(() => {
    const trimmed = presetQuery.trim();
    if (!trimmed) return nonCustomPresets;
    return nonCustomPresets.filter((item) => matchesProviderQuery(item, trimmed));
  }, [nonCustomPresets, presetQuery]);
  const shownPresets = useMemo(() => {
    const filtered = searchedPresets.filter((item) => matchesProviderFilter(item, presetFilter));
    if (presetFilter === 'all' && !presetQuery.trim() && customPreset) {
      return [customPreset, ...filtered];
    }
    return filtered;
  }, [customPreset, presetFilter, presetQuery, searchedPresets]);
  const presetNote = activeVariant?.note || activePreset?.note;
  const selectableVariants = useMemo(() => distinctVariants(activePreset), [activePreset]);
  const presetWebsiteUrl = useMemo(() => safeHttpsUrl(activePreset?.websiteUrl), [activePreset]);
  const hasOAuth = Boolean(activePreset?.oauthSupport);
  const showOAuthPanel = hasOAuth && authMode === 'oauth';
  const showApiFields = !showOAuthPanel;
  const showOAuthEditFields = showOAuthPanel && isOAuthSaved && !createNew;
  const showConfigForm = showApiFields || showOAuthEditFields;
  const vendorFilters: { id: VendorFilter; label: string; count: number }[] = useMemo(
    () => [
      { id: 'all', label: '全部', count: searchedPresets.length },
      { id: 'login', label: '账号登录', count: searchedPresets.filter((item) => matchesProviderFilter(item, 'login')).length },
      { id: 'vendor', label: '模型厂商', count: searchedPresets.filter((item) => matchesProviderFilter(item, 'vendor')).length },
      { id: 'thirdparty', label: '第三方平台', count: searchedPresets.filter((item) => matchesProviderFilter(item, 'thirdparty')).length },
      { id: 'cloud', label: '云服务商', count: searchedPresets.filter((item) => matchesProviderFilter(item, 'cloud')).length },
    ],
    [searchedPresets],
  );

  return (
    <form
      className="personal-editor"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (editorBusy || pickerOpen || !showConfigForm) return;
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
      {pickerOpen ? (
        <div className="preset-picker is-fullstep" role="group" aria-label={t('快速选择服务商预设')}>
          {onCancel && (
            <div className="preset-step-head">
              <button
                type="button"
                className="preset-back-btn"
                disabled={editorBusy}
                onClick={onCancel}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                <span>{t('返回列表')}</span>
              </button>
              <span className="preset-step-title">{t('选择供应商')}</span>
            </div>
          )}
          <p className="preset-onboarding-tip">
            {t('保存线路后可一键测速、按延迟排序。添加第二条线路后，可设置自动故障转移。')}
          </p>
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
              disabled={editorBusy}
              placeholder={t('搜索供应商、网址或模型 ID')}
              onChange={(event) => setPresetQuery(event.target.value)}
            />
            {presetQuery && (
              <button
                type="button"
                className="preset-search-clear"
                aria-label={t('清除搜索')}
                onClick={() => setPresetQuery('')}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
            {(activePreset || base) && (
              <button
                type="button"
                className="preset-collapse-btn"
                disabled={editorBusy}
                onClick={() => setPickerOpen(false)}
              >
                {t('收起')}
              </button>
            )}
          </div>
          <div className="preset-picker-body">
            <div className="preset-nav" role="group" aria-label={t('预设分类')}>
              {vendorFilters.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={presetFilter === item.id}
                  onClick={() => setPresetFilter(item.id)}
                >
                  {t(item.label)}
                  <small className="preset-filter-count">{item.count}</small>
                  <small>{t('家')}</small>
                </button>
              ))}
            </div>
            <div className="preset-list-pane">
              {shownPresets.length > 0 ? (
                <div className="preset-grid">
                  {shownPresets.map((preset) => {
                    const variantCount = preset.variants?.length || 1;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        className="preset-tile"
                        aria-pressed={presetId === preset.id}
                        disabled={editorBusy}
                        onClick={() => applyPreset(preset)}
                      >
                        <ProviderBrandIcon presetId={preset.id} base={preset.base} name={preset.name} preset={preset} />
                        <span className="preset-tile-body">
                          <span className="preset-tile-head">
                            <span className="preset-tile-name">{t(preset.name)}</span>
                            {preset.oauthSupport && <small className="preset-tile-badge is-oauth">OAuth</small>}
                          </span>
                          <span className="preset-tile-domain">
                            {preset.id === 'custom' ? t('手动填写任意 HTTPS 地址') : hostOf(preset.base)}
                          </span>
                          {preset.id !== 'custom' && <small className="preset-counts">
                            <span>{t('{n} 个推荐模型', {n:preset.suggestedModels.length})}</span>
                            <span>{t('{n} 条线路', {n:variantCount})}</span>
                          </small>}
                        </span>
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
                    disabled={editorBusy}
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
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="preset-gallery" role="group" aria-label={t('快速选择服务商预设')}>
            <div className="preset-selected-bar">
              {saved && !createNew && onCancel ? (
                <button
                  type="button"
                  className="preset-back-btn"
                  disabled={editorBusy}
                  onClick={onCancel}
                >
                  <ArrowLeft size={14} aria-hidden="true" />
                  <span>{t('返回列表')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="preset-back-btn"
                  disabled={editorBusy}
                  onClick={() => setPickerOpen(true)}
                >
                  <ArrowLeft size={14} aria-hidden="true" />
                  <span>{t('返回')}</span>
                </button>
              )}
              <ProviderBrandIcon
                presetId={presetId || (base ? undefined : 'custom')}
                base={base}
                name={name}
                preset={activePreset}
              />
              <div className="preset-selected-copy">
                <strong>{activePreset ? t(activePreset.name) : name || t('自定义配置')}</strong>
                <span>{base ? hostOf(base) : t('手动填写任意 HTTPS 地址')}</span>
              </div>
              <div className="preset-selected-actions">
                {presetWebsiteUrl && (
                  <a
                    className="preset-website-link"
                    href={presetWebsiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span>{t('官网 / 密钥')}</span>
                    <ExternalLink size={12} aria-hidden="true" />
                  </a>
                )}
                <button
                  type="button"
                  className="preset-change-btn"
                  disabled={editorBusy}
                  onClick={() => setPickerOpen(true)}
                >
                  {t('更换供应商')}
                </button>
              </div>
            </div>

            {hasOAuth && (
              <div className="personal-auth-switch" role="group" aria-label={t('认证方式')}>
                <button
                  type="button"
                  disabled={editorBusy}
                  aria-pressed={authMode === 'oauth'}
                  onClick={() => {
                    setError('');
                    clearReveal();
                    setKey('');
                    setAuthMode('oauth');
                  }}
                >
                  {t('账号登录 (OAuth)')}
                </button>
                <button
                  type="button"
                  disabled={editorBusy}
                  aria-pressed={authMode === 'apikey'}
                  onClick={() => {
                    setError('');
                    setAuthMode('apikey');
                  }}
                >
                  API Key
                </button>
              </div>
            )}

            {showOAuthPanel && activePreset && (
              <ProviderOAuthPanel
                preset={activePreset}
                isConnectedOAuth={isOAuthSaved && (saved?.presetId ?? detectedPreset?.id) === activePreset.id}
                disabled={Boolean(busy)}
                onBusyChange={(value) => {
                  setOAuthBusy(value);
                  onBusyChange(value);
                }}
                onConnected={onSave}
              />
            )}
          </div>

          {showConfigForm && (
            <>
              <fieldset className="personal-fields" disabled={editorBusy}>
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

                {showApiFields && (
                  <>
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
                            aria-invalid={fieldError?.field === 'key' || undefined}
                            aria-describedby={fieldError?.field === 'key' ? 'personal-key-error' : undefined}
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
                              if (fieldError?.field === 'key') {
                                setFieldError(null);
                                setError('');
                              }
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
                        {fieldError?.field === 'key' && (
                          <p id="personal-key-error" className="personal-field-error" role="alert">
                            {t(fieldError.message)}
                          </p>
                        )}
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

                    {selectableVariants.length > 1 && (
                      selectableVariants.length > 6 ? (
                        <div className="preset-variants-select">
                          <select
                            aria-label={t('切换套餐与线路')}
                            value={activeVariant?.id ?? ''}
                            onChange={(event) => {
                              const picked = selectableVariants.find((variant) => variant.id === event.target.value);
                              if (picked) applyVariant(picked);
                            }}
                          >
                            {selectableVariants.map((variant) => (
                              <option key={variant.id} value={variant.id}>
                                {t(variant.label)}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <div className="preset-variants" role="group" aria-label={t('切换套餐与线路')}>
                          {selectableVariants.map((variant) => (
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
                    <details className="personal-connection" ref={connection} key={presetId}
                      open={!activePreset || activePreset.id === 'custom'}>
                      <summary>{t('自定义连接参数')}</summary>
                      <div className="personal-row">
                        <label htmlFor="personal-base">Base URL</label>
                        <div>
                          <input
                            ref={baseInput}
                            id="personal-base"
                            type="url"
                            autoComplete="url"
                            value={base}
                            aria-invalid={fieldError?.field === 'base' || undefined}
                            aria-describedby={fieldError?.field === 'base' ? 'personal-base-error' : undefined}
                            placeholder="https://api.example.com/v1"
                            onChange={(event) => {
                              clearReveal();
                              setBase(event.target.value);
                              if (fieldError?.field === 'base') {
                                setFieldError(null);
                                setError('');
                              }
                              invalidate();
                            }}
                          />
                          {fieldError?.field === 'base' && (
                            <p id="personal-base-error" className="personal-field-error" role="alert">
                              {t(fieldError.message)}
                              {fieldError.hint ? ` ${t(fieldError.hint)}` : ''}
                            </p>
                          )}
                          {presetNote && <p className="personal-hint">{t(presetNote)}</p>}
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
                          </div>
                        </div>
                      </div>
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
                                disabled={editorBusy}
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
                    </details>
                  </>
                )}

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
                              {selected.includes(id) ? (
                                <Check size={12} strokeWidth={2.4} />
                              ) : (
                                <Plus size={12} strokeWidth={2.2} />
                              )}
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
                  </div>
                </div>
              </fieldset>

              {!!results.length && (
                <section className="personal-results" aria-label={t('检测结果')} aria-live="polite">
                  <h3>{t('检测结果')}</h3>
                  {results.map((result, index) => (
                    <div key={index} className={result.ok ? 'is-ok' : 'is-failed'}>
                      <span className="personal-result-icon" aria-hidden="true">
                        {result.ok ? <Check size={14} strokeWidth={2.4} /> : <X size={14} strokeWidth={2.4} />}
                      </span>
                      <div>
                        <strong>
                          {t(result.label)} <small>{result.protocol}</small>
                        </strong>
                        <p>{t(result.message)}</p>
                      </div>
                      {result.ok && protocol !== result.protocol && showApiFields && (
                        <button type="button" disabled={editorBusy} onClick={() => setProtocol(result.protocol)}>
                          {t('使用此协议')}
                        </button>
                      )}
                    </div>
                  ))}
                </section>
              )}

              {error && (
                <p ref={errorRef} className="personal-error" role="alert">
                  {t(error)}
                </p>
              )}

              {!!busy && (
                <div className="personal-progress" role="status">
                  <span className="pw-light-rail" aria-hidden="true" />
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

              <details className="personal-advanced" ref={routing}>
                <summary>
                  <ChevronRight size={14} className="personal-advanced-chevron" aria-hidden="true" />
                  <span>{t('连接测试与高级选项')}</span>
                  {showApiFields && authStyle !== 'default' && <span className="cc-tag">{authStyle}</span>}
                </summary>
                <div className="personal-advanced-body">
                  {saved && !createNew && (
                    <fieldset className="pw-routing" onChange={() => setRoutingSaved(false)} disabled={editorBusy || !unchanged}>
                      <legend>{t('备用线路与测速')}</legend>
                      <label>{t('模型名映射')}
                        <textarea rows={3} spellCheck={false} value={mapping} onChange={e => setMapping(e.target.value)} />
                      </label>
                      <small>{t('示例 {"gpt-*":"relay-*","*":"fallback"}。修改映射后需重新验证图片能力。')}</small>
                      <label className="pw-backup"><input type="checkbox" checked={backup} onChange={e => setBackup(e.target.checked)} />
                        {t('允许主线路暂时不可用时自动切换到此配置')}
                      </label>
                      <small>{t('备用服务商可能收到问题、历史、选区、图片、课程记忆、学习偏好和工具上传内容，并按其规则计费。')}</small>
                      <label>{t('备用线路优先级')}
                        <input type="number" min={0} max={999} value={priority} onChange={e => setPriority(e.target.value)} />
                      </label>
                      <small>{t('数字越小越优先。只会使用已启用的备用配置。')}</small>
                      <div className="pw-vault-actions">
                        <button type="button" onClick={() => void saveRouting()}>{t('保存备用设置')}</button>
                        <button type="button" onClick={() => void run('正在测速…', async signal => {
                          setHealth(undefined);
                          setHealth(await request<GatewayHealthResult>('/stream-check', 'POST', {
                            profileId, revision: saved.revision, model,
                          }, signal));
                        })}>{t('测试响应速度')}</button>
                      </div>
                      {routingSaved && <p role="status" className="routing-saved">
                        {locale === 'en' ? 'Backup and speed settings saved.' : '已保存备用线路设置。'}
                      </p>}
                      <small>{t('测速会向已保存的模型发送 1 次短请求，可能计费。')}</small>
                      {health && <LatencyPill sample={health} />}
                    </fieldset>
                  )}
                  {showApiFields && (
                    <>
                      <div className="personal-row">
                        <span className="personal-label">{t('检测')}</span>
                        <div>
                          <div className="personal-tools">
                            <button type="button" disabled={editorBusy} onClick={() => void probe('connect')}>
                              {t('测试连通性')}
                            </button>
                            <button type="button" disabled={editorBusy} onClick={() => void probe('protocol')}>
                              {t('检测协议')}
                            </button>
                          </div>
                          <p className="personal-hint">
                            {t('连通性读取服务元数据；协议检测最多发送 4 次文字请求，按服务商计费。')}
                          </p>
                        </div>
                      </div>
                    </>
                  )}

                  <div className="personal-row">
                    <span className="personal-label">{t('模型测试')}</span>
                    <div>
                      <div className="personal-tools">
                        <button type="button" disabled={editorBusy || !model} onClick={() => void probe('model')}>
                          {t('测试当前模型')}
                        </button>
                        <button
                          type="button"
                          disabled={editorBusy || !selected.length}
                          onClick={() => setConfirmBulk((value) => !value)}
                        >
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
                                : saved.unsupportedVisionModels?.includes(id) ? t('不支持图片输入') : t('图片能力未确认')}
                              {visionNotice === id && t(' · 本次未确认，保留上次结果')}
                            </small>
                          </span>
                          <button type="button" disabled={editorBusy} onClick={() => void vision(id)}>
                            {t('重测图片')}
                          </button>
                        </div>
                      ))}
                    </section>
                  )}
                </div>
              </details>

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
                      disabled={editorBusy}
                      onClick={() => setConfirmRemove((value) => !value)}
                    >
                      {t('移除配置')}
                    </button>
                  )}
                  {onCancel && (
                    <button
                      type="button"
                      className="personal-secondary-btn"
                      disabled={editorBusy}
                      onClick={onCancel}
                    >
                      {t('取消')}
                    </button>
                  )}
                  <button type="submit" className="personal-primary" disabled={editorBusy || !selected.length}>
                    {unchanged ? t('使用已保存配置') : t('保存并使用')}
                  </button>
                </div>
                {confirmRemove && (
                  <div className="personal-confirm">
                    <p>{t('移除此账户保存的地址和密钥，并切回站点默认；已有讨论保留。')}</p>
                    <button type="button" disabled={editorBusy} onClick={() => setConfirmRemove(false)}>
                      {t('取消')}
                    </button>
                    <button
                      type="button"
                      className="personal-danger"
                      disabled={editorBusy}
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
            </>
          )}
        </>
      )}
    </form>
  );
}

export default function PersonalApi({
  active,
  onChange,
  autoOpen = false,
  initialTab,
  initialSiteModelStatus,
  onBeforeOpen,
  triggerClassName = 'bar-control source-trigger',
  hideTrigger = false,
}: {
  active: PublicProfile | null;
  onChange: (profile: PublicProfile | null) => void;
  autoOpen?: boolean;
  initialTab?: DialogTab;
  initialSiteModelStatus?: SiteModelStatus;
  onBeforeOpen?: () => HTMLElement | null;
  triggerClassName?: string;
  hideTrigger?: boolean;
}) {
  const { t } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const [saved, setSaved] = useState<PublicProfile | null>(null);
  const [profiles, setProfiles] = useState<PublicStoredProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [panelView, setPanelView] = useState<PanelView>('create');
  const [sortLatency, setSortLatency] = useState(false);
  const [samples, setSamples] = useState<Record<string, GatewayHealthResult | string>>({});
  const [testing, setTesting] = useState(false);
  const speedRequest = useRef<AbortController | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [tab, setTab] = useState<DialogTab>(initialTab ?? (active ? 'personal' : 'default'));
  const [siteModelStatus, setSiteModelStatus] = useState<SiteModelStatus>(initialSiteModelStatus ?? 'loading');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyCloseHint, setBusyCloseHint] = useState(false);
  const [error, setError] = useState('');
  const [opened, setOpened] = useState(false);
  const [showCredits, setShowCredits] = useState(false);
  const loadingRequest = useRef<AbortController | null>(null);
  const openHandlerRef = useRef<(requestedTab?: DialogTab) => Promise<void>>(async () => {});

  useEffect(() => {
    if (!busyCloseHint) return;
    const timer = window.setTimeout(() => setBusyCloseHint(false), 2600);
    return () => window.clearTimeout(timer);
  }, [busyCloseHint]);

  const autoOpenedRef = useRef(false);
  useEffect(() => () => {
    loadingRequest.current?.abort();
    speedRequest.current?.abort();
    autoOpenedRef.current = false;
  }, []);
  useEffect(() => {
    if (autoOpen || active || opened) return;
    const abort = new AbortController();
    restorePersonalSelection(abort.signal).then(restored => {
      if (restored && !abort.signal.aborted) onChange(restored);
    }).catch(() => {
      if (!abort.signal.aborted) setError('配置暂时无法读取。');
    });
    return () => abort.abort();
  }, [autoOpen, active, opened, onChange]);

  function chooseProfile(profile: PublicProfile | null) {
    rememberPersonalSelection(profile);
    onChange(profile);
  }

  function syncVault(data: VaultResponse, syncActiveToParent = false) {
    const list = data.profiles ?? [];
    setSaved(data.profile ?? null);
    setProfiles(list);
    setActiveProfileId(data.activeProfileId ?? null);
    setEditingId(data.activeProfileId ?? list[0]?.id ?? null);
    setPanelView(list.length > 0 ? 'list' : 'create');
    setConfirmDeleteId(null);
    if (syncActiveToParent) chooseProfile(data.profile ?? null);
  }

  function close() {
    if (busy) return;
    loadingRequest.current?.abort();
    dialog.current?.close();
    setOpened(false);
    setSaved(null);
    setConfirmDeleteId(null);
  }

  async function open(requestedTab?: DialogTab) {
    returnFocusRef.current = onBeforeOpen?.() ?? document.activeElement as HTMLElement | null;
    setSamples({});
    setSortLatency(false);
    setProfiles([]);
    setSaved(null);
    setError('');
    setConfirmDeleteId(null);
    setPanelView('create');
    setTab(requestedTab ?? (active ? 'personal' : 'default'));
    setOpened(true);
    setLoading(true);
    if (!initialSiteModelStatus) setSiteModelStatus('loading');
    dialog.current?.showModal();
    const abort = new AbortController();
    loadingRequest.current = abort;

    const modelsCheck = initialSiteModelStatus
      ? Promise.resolve(initialSiteModelStatus)
      : fetch('/api/study/models', { cache: 'no-store', signal: abort.signal })
          .then((res) => (res.ok ? (res.json() as Promise<{ status?: string }>) : null))
          .then((data): SiteModelStatus => {
            if (abort.signal.aborted) return 'loading';
            const nextStatus: SiteModelStatus =
              data?.status === 'ready' || data?.status === 'empty' || data?.status === 'unavailable'
                ? data.status
                : data?.status === 'unconfigured'
                  ? 'empty'
                  : 'unavailable';
            setSiteModelStatus(nextStatus);
            return nextStatus;
          })
          .catch((): SiteModelStatus => {
            if (!abort.signal.aborted) setSiteModelStatus('unavailable');
            return 'unavailable';
          });

    try {
      const [data, resolvedSiteStatus] = await Promise.all([
        request<VaultResponse>('', 'GET', undefined, abort.signal),
        modelsCheck,
      ]);
      if (!abort.signal.aborted) {
        syncVault(data);
        const restored = selectedProfile(data.profile);
        if (!active && restored) {
          onChange(restored);
          if (!requestedTab) setTab('personal');
        } else if (!requestedTab && !active && (resolvedSiteStatus === 'empty' || resolvedSiteStatus === 'unavailable')) {
          setTab('personal');
        }
      }
    } catch (reason) {
      if (!abort.signal.aborted) {
        setError(reason instanceof Error ? reason.message : '配置暂时无法读取。');
      }
    } finally {
      if (!abort.signal.aborted) setLoading(false);
    }
  }
  useEffect(() => {
    openHandlerRef.current = open;
  });
  useEffect(() => {
    if (autoOpen && !autoOpenedRef.current) {
      autoOpenedRef.current = true;
      void openHandlerRef.current(initialTab);
    }
  }, [autoOpen, initialTab]);
  useEffect(() => {
    const handleGlobalOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ tab?: DialogTab }>).detail;
      const requestedTab = detail?.tab === 'default' || detail?.tab === 'personal' || detail?.tab === 'vault'
        ? detail.tab
        : undefined;
      if (!dialog.current?.open) {
        void openHandlerRef.current(requestedTab);
      } else if (requestedTab) {
        setTab(requestedTab);
      }
    };
    window.addEventListener(OPEN_MODEL_SOURCE_EVENT, handleGlobalOpen);
    return () => window.removeEventListener(OPEN_MODEL_SOURCE_EVENT, handleGlobalOpen);
  }, []);

  async function activateProfile(profileId: string, targetRevision?: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    setConfirmDeleteId(null);
    try {
      const data = await request<VaultResponse>('/activate', 'POST', {
        profileId, targetRevision,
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
    setConfirmDeleteId(null);
    try {
      const data = await request<VaultResponse>(`/profiles/${encodeURIComponent(profileId)}`, 'DELETE');
      syncVault(data, true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '删除配置失败。');
    } finally {
      setBusy(false);
    }
  }

  const primary = profiles.find(p => p.id === activeProfileId && p.revision === active?.revision);
  const backups = profiles.filter(p => p !== primary && p.backupEnabled)
    .sort((a,b) => (a.failoverPriority ?? 999) - (b.failoverPriority ?? 999));
  const routeModel = (p: PublicStoredProfile) => p === primary ? active!.model : p.model;
  const sampleKey = (p: PublicStoredProfile) => JSON.stringify([p.id, p.revision, routeModel(p)]);
  function latency(p: PublicStoredProfile) {
    const result = samples[sampleKey(p)];
    return typeof result === 'object' && result.ok ? result.ttftMs ?? Infinity : Infinity;
  }
  const listed = sortLatency ? [...profiles].sort((a,b) => latency(a) - latency(b)) : profiles;

  async function measureRoutes() {
    const controller = new AbortController();
    speedRequest.current = controller;
    setTesting(true);
    setBusy(true);
    setSamples({});
    // Only test the model each route would use, with at most three requests in flight.
    const queue = profiles.values();
    async function worker() {
      for (const item of queue) {
        if (controller.signal.aborted) break;
        let result: GatewayHealthResult | string;
        try {
          result = await request<GatewayHealthResult>('/stream-check', 'POST', {
            profileId: item.id, revision: item.revision, model: routeModel(item),
          }, AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]));
        } catch (reason) {
          if (controller.signal.aborted) break;
          result = reason instanceof Error && reason.name === 'TimeoutError' ? '测速超时，请重试。'
            : reason instanceof Error ? reason.message : '测试失败。';
        }
        setSamples(prev => ({...prev, [sampleKey(item)]:result}));
      }
    }
    try {
      await Promise.all([worker(), worker(), worker()]);
    } finally {
      setTesting(false);
      setBusy(false);
    }
  }

  const editingProfile: PublicProfile | null =
    panelView === 'edit' || panelView === 'routing' ? profiles.find((item) => item.id === editingId) ?? saved : null;

  const activeSourceLabel = active ? active.name || hostOf(active.base) : '';

  const tabs: { id: DialogTab; label: string }[] = [
    { id: 'default', label: '站点默认' },
    { id: 'personal', label: '我的模型' },
    { id: 'vault', label: '加密云同步' },
  ];

  return (
    <>
      {!hideTrigger && (
        <button
          className={triggerClassName}
          aria-haspopup="dialog"
          type="button"
          aria-label={t('模型来源')}
          title={t('模型来源')}
          onClick={() => void open()}
        >
          <Sparkles size={15} className="pw-warm-icon" />
          {activeSourceLabel ? (
            <span className="source-trigger-active">
              <i className="source-trigger-dot" aria-hidden="true" />
              {activeSourceLabel}
            </span>
          ) : (
            <span>{t('模型来源')}</span>
          )}
        </button>
      )}

      <dialog
        ref={dialog}
        className={`personal-dialog${showCredits ? ' is-recessed' : ''}`}
        aria-labelledby="personal-title"
        onCancel={(event) => {
          if (busy) {
            event.preventDefault();
            setBusyCloseHint(true);
          }
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            const rect = event.currentTarget.getBoundingClientRect();
            if (
              event.clientX < rect.left ||
              event.clientX > rect.right ||
              event.clientY < rect.top ||
              event.clientY > rect.bottom
            ) {
              if (busy) {
                setBusyCloseHint(true);
              } else {
                close();
              }
            }
          }
        }}
        onClose={() => {
          setOpened(false);
          setSaved(null);
          setBusyCloseHint(false);
          loadingRequest.current?.abort();
          const target = returnFocusRef.current;
          requestAnimationFrame(() => {
            if (target?.isConnected && !document.querySelector('dialog[open]')) target.focus();
          });
        }}
      >
        <header className="personal-header">
          <div>
            <h2 id="personal-title">{t('模型来源')}</h2>
            <p>{t('为你的学习空间连接云端 API 或订阅套餐')}</p>
          </div>
          <button
            type="button"
            className="personal-close"
            aria-label={t('关闭模型来源')}
            disabled={busy}
            onClick={close}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        {busy && busyCloseHint && (
          <p className="personal-busy-hint" role="status">
            {t('当前操作进行中，请稍候完成后再关闭。')}
          </p>
        )}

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
          <span className="personal-tab-thumb" aria-hidden="true"
            style={{ transform: `translateX(${tabs.findIndex(item => item.id === tab) * 100}%)` }} />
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
            (tab === 'vault' ? (
              <section id="personal-panel-vault" role="tabpanel" aria-labelledby="personal-tab-vault">
                <VaultSync profiles={profiles} disabled={loading || busy} onBusyChange={setBusy}
                  onActivate={data => { syncVault(data, true); close(); }} />
              </section>
            ) : tab === 'default' ? (
              <SiteDefaultPanel
                siteModelStatus={siteModelStatus}
                hasActivePersonal={Boolean(active)}
                onGoPersonal={() => setTab('personal')}
                onOpenCredits={() => setShowCredits(true)}
                onUseSiteDefault={() => {
                  chooseProfile(null);
                  close();
                }}
              />
            ) : (
              <section id="personal-panel-personal" role="tabpanel" aria-labelledby="personal-tab-personal">
                {loading ? (
                  <div className="personal-loading-skeleton" role="status">
                    <div className="personal-loading-head">
                      <Loader2 size={14} className="personal-loading-spinner" aria-hidden="true" />
                      <span>{t('正在读取此账户的配置…')}</span>
                    </div>
                    <div className="personal-skeleton-row" aria-hidden="true">
                      <span className="personal-skeleton-icon" />
                      <div className="personal-skeleton-lines">
                        <span className="personal-skeleton-line is-title" />
                        <span className="personal-skeleton-line is-meta" />
                      </div>
                    </div>
                    <div className="personal-skeleton-row" aria-hidden="true">
                      <span className="personal-skeleton-icon" />
                      <div className="personal-skeleton-lines">
                        <span className="personal-skeleton-line is-title" />
                        <span className="personal-skeleton-line is-meta" />
                      </div>
                    </div>
                  </div>
                ) : error && !profiles.length && !saved ? (
                  <button type="button" className="personal-retry" onClick={() => void open()}>
                    {t('重新读取配置')}
                  </button>
                ) : panelView === 'list' && profiles.length > 0 ? (
                  <div className="vault-list-view" aria-label={t('已保存的云端配置')}>
                    <div className="vault-list-head">
                      <div className="vault-list-heading">
                        <h3>{t('已保存的供应商')}</h3>
                        <span className="cc-tag is-muted">{profiles.length} / 20</span>
                      </div>
                      <button
                        type="button"
                        className="personal-primary vault-add-primary"
                        disabled={busy || profiles.length >= 20}
                        onClick={() => {
                          setConfirmDeleteId(null);
                          setEditingId(null);
                          setPanelView('create');
                        }}
                      >
                        <Plus size={14} aria-hidden="true" />
                        <span>{t('添加供应商')}</span>
                      </button>
                    </div>
                    <div className="personal-routes">
                      {testing && <span className="pw-light-rail" aria-hidden="true" />}
                      <div className="pw-vault-actions">
                        <button type="button" className="vault-activate-btn" disabled={busy && !testing}
                          onClick={() => testing ? speedRequest.current?.abort() : void measureRoutes()}>
                          {testing ? t('停止测速') : t('一键测速')}
                        </button>
                        <button type="button" className="vault-activate-btn" aria-pressed={sortLatency}
                          disabled={testing || !Object.keys(samples).length} onClick={() => setSortLatency(!sortLatency)}>
                          {sortLatency ? t('恢复原顺序') : t('按首字延迟排序')}
                        </button>
                        <small>{t('仅调整显示排序，不影响备用顺序。')}</small>
                      </div>
                      <div className="personal-route-order">
                        <strong>{t('自动故障转移')}</strong>
                        {primary ? [primary, ...backups].map(p => (p.name || hostOf(p.base)) + ' / ' + routeModel(p)).join(' → ') : t('启用个人模型后生效')}
                        {!backups.length && <span>{t('尚未设置备用线路')}</span>}
                      </div>
                    </div>
                    <div className="vault-list-cards">
                      {listed.map((item) => {
                        const isActive = item === primary;
                        const sample = samples[sampleKey(item)];
                        const confirmingDelete = confirmDeleteId === item.id;
                        return (
                          <div
                            key={item.id}
                            className={`vault-row-card ${isActive ? 'is-active' : ''}`}
                          >
                            <div className="vault-row-info">
                              <ProviderBrandIcon presetId={item.presetId} base={item.base} name={item.name} />
                              <div className="vault-card-copy">
                                <div className="vault-card-title">
                                  {isActive && <i className="vault-dot" aria-hidden="true" />}
                                  <strong>{item.name || hostOf(item.base)}</strong>
                                  {item.authType === 'oauth' && <span className="cc-tag is-oauth">OAuth</span>}
                                  <span className="cc-tag is-muted">{item.protocol}</span>
                                </div>
                                <div className="vault-card-meta">
                                  <span>{routeModel(item)}</span>
                                  <span>·</span>
                                  <span>{item.accountLabel || hostOf(item.base)}</span>
                                </div>
                                {sample ? <LatencyPill sample={sample} /> : (
                                  <output className="personal-sample">{t(testing ? '正在测速…' : '未测速')}</output>
                                )}
                              </div>
                            </div>
                            <div className="vault-card-actions">
                              {confirmingDelete ? (
                                <div className="vault-delete-confirm">
                                  <button
                                    type="button"
                                    className="vault-activate-btn personal-danger"
                                    disabled={busy}
                                    onClick={() => void deleteProfile(item.id)}
                                  >
                                    {t('确认删除')}
                                  </button>
                                  <button
                                    type="button"
                                    className="vault-activate-btn"
                                    disabled={busy}
                                    onClick={() => setConfirmDeleteId(null)}
                                  >
                                    {t('取消')}
                                  </button>
                                </div>
                              ) : (
                                <>
                                  {isActive ? (
                                    <span className="vault-active-badge">
                                      <Check size={13} aria-hidden="true" /> {t('当前启用')}
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      className="vault-activate-btn"
                                      disabled={busy}
                                      onClick={() => void activateProfile(item.id, item.revision)}
                                    >
                                      {t('启用')}
                                    </button>
                                  )}
                                  <button type="button" className="vault-edit-btn" disabled={busy}
                                    aria-label={t('设置 {name} 的自动故障转移', {name:item.name || item.model})}
                                    onClick={() => {
                                      setConfirmDeleteId(null);
                                      setEditingId(item.id);
                                      setPanelView('routing');
                                    }}>
                                    {isActive ? t('主线路') : item.backupEnabled ? t('备用 · {n}', {n:item.failoverPriority ?? 999}) : t('设置备用')}
                                  </button>
                                  <button
                                    type="button"
                                    className="vault-edit-btn"
                                    disabled={busy}
                                    onClick={() => {
                                      setConfirmDeleteId(null);
                                      setEditingId(item.id);
                                      setPanelView('edit');
                                    }}
                                  >
                                    <Pencil size={13} aria-hidden="true" />
                                    <span>{t('编辑')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="vault-delete-btn"
                                    aria-label={t('删除配置 {0}', { 0: item.name || item.model })}
                                    disabled={busy}
                                    onClick={() => setConfirmDeleteId(item.id)}
                                  >
                                    <Trash2 size={14} aria-hidden="true" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <PersonalApiEditor
                    key={
                      panelView === 'create'
                        ? 'create-new'
                        : editingProfile
                          ? editingId || 'default'
                          : 'new'
                    }
                    profile={editingProfile}
                    profileId={editingProfile ? editingId ?? undefined : undefined}
                    createNew={panelView === 'create' && profiles.length > 0}
                    openRouting={panelView === 'routing'}
                    activeRevision={saved?.revision}
                    onCancel={
                      profiles.length > 0
                        ? () => {
                            setConfirmDeleteId(null);
                            setPanelView('list');
                          }
                        : undefined
                    }
                    onBusyChange={setBusy}
                    onSave={(profile, vault) => {
                      if (!vault && editingId && editingId !== activeProfileId) {
                        void activateProfile(editingId, profile.revision);
                        return;
                      }
                      if (vault) syncVault(vault, false);
                      chooseProfile(profile);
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
                      if (active && active.revision === saved?.revision) {
                        const updated = vault?.profile ?? profile;
                        chooseProfile(updated.models?.includes(active.model)
                          ? {...updated, model:active.model, vision:!!updated.visionModels?.includes(active.model)}
                          : updated);
                      }
                    }}
                    onRemove={(vault) => {
                      if (vault && vault.profile) {
                        syncVault(vault, true);
                      } else {
                        setSaved(null);
                        setProfiles([]);
                        setActiveProfileId(null);
                        setPanelView('create');
                        chooseProfile(null);
                        dialog.current?.close();
                        setOpened(false);
                      }
                    }}
                  />
                )}
              </section>
            ))}
        </div>
      </dialog>
      {showCredits && <StudyAccount onClose={() => {
        setShowCredits(false);
        window.dispatchEvent(new Event('pagewise:credits-changed'));
      }} />}
    </>
  );
}

type BackupProfile = PublicStoredProfile & { key: string };

export function LatencyPill({ sample }: { sample: GatewayHealthResult | string }) {
  const { t, locale } = useLocale();
  const en = locale === 'en';
  if (typeof sample === 'string' || !sample.ok) {
    return <output className="personal-latency is-error">
      {en ? 'Failed' : '失败'} · {t(typeof sample === 'string' ? sample : sample.message)}
    </output>;
  }
  const first = sample.ttftMs;
  const slow = first === null || first >= 1000;
  const label = first === null ? t('总耗时') : slow ? (en ? 'Slow' : '较慢') : (en ? 'Fast' : '快');
  return (
    <output className={`personal-latency ${slow ? 'is-warning' : 'is-success'}`}>
      {label} · {first ?? sample.totalMs}ms
      <span className="sr-only">{sample.model} · {t('总耗时')} {sample.totalMs}ms · {t(sample.message)}</span>
    </output>
  );
}

export function VaultSync({ profiles, disabled, onBusyChange, onActivate }: {
  onActivate: (data: VaultResponse) => void;
  profiles: PublicStoredProfile[];
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const { t } = useLocale();
  const [showPhrase, setShowPhrase] = useState(false);
  const [cloud, setCloud] = useState<'checking' | 'present' | 'absent' | 'unknown'>('checking');
  const [phrase, setPhrase] = useState('');
  const [status, setStatus] = useState('');
  const [revision, setRevision] = useState('');
  const [unlocked, setUnlocked] = useState<BackupProfile[]>([]);
  const [visible, setVisible] = useState<number>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const feedback = passphraseFeedback(phrase);
  const strength = !phrase ? 0 : !feedback.canUpload ? 1 : feedback.strength === '弱' ? 2 : feedback.strength === '中等' ? 3 : 4;
  useEffect(() => {
    if (!showPhrase) return;
    const timer = window.setTimeout(() => setShowPhrase(false), 12_000);
    return () => window.clearTimeout(timer);
  }, [showPhrase]);
  useEffect(() => {
    if (visible === undefined) return;
    const timer = window.setTimeout(() => setVisible(undefined), 12_000);
    return () => window.clearTimeout(timer);
  }, [visible]);
  const url = '/api/study/vault-e2ee';
  useEffect(() => {
    const abort = new AbortController();
    async function check() {
      const response = await fetch(url + '?view=status', {
        cache: 'no-store', redirect: 'error', signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)]),
      });
      if (!response.ok) throw Error();
      const { exists } = await response.json() as { exists?: unknown };
      if (typeof exists !== 'boolean') throw Error();
      if (!abort.signal.aborted) setCloud(exists ? 'present' : 'absent');
    }
    check().catch(() => { if (!abort.signal.aborted) setCloud('unknown'); });
    return () => abort.abort();
  }, []);
  const eligible = profiles.filter(item => item.authType !== 'oauth');

  function lock() {
    setUnlocked([]);
    setRevision('');
    setVisible(undefined);
    setConfirmDelete(false);
    setStatus('');
  }

  async function activate(snapshot: BackupProfile) {
    onBusyChange(true);
    try {
      const data = await request<VaultResponse>('/activate', 'POST', {
        profileId: snapshot.id, targetRevision: snapshot.revision,
      });
      lock();
      setPhrase('');
      onActivate(data);
    } catch {
      setStatus('该配置已变更或不在当前账号中。可在本机查看备份。');
    } finally {
      onBusyChange(false);
    }
  }

  async function sync(action: 'push' | 'pull' | 'delete') {
    if (disabled) return;
    onBusyChange(true);
    setVisible(undefined);
    setConfirmDelete(false);
    if (action === 'pull') lock();
    setStatus('正在同步…');
    setShowPhrase(false);
    const signal = AbortSignal.timeout(60_000);
    try {
      if (action === 'pull') {
        const response = await fetch(url, { cache: 'no-store', redirect: 'error', signal });
        if (response.status === 404) {
          setCloud('absent');
          return setStatus('还没有备份。输入新口令后可首次上传。');
        }
        if (!response.ok) throw Error();
        setCloud('present');
        const envelope: E2EEVaultEnvelope = await response.json();
        const snapshot = await decryptVaultPayload<{ profiles: BackupProfile[] }>(envelope, phrase);
        if (!Array.isArray(snapshot.profiles) || !snapshot.profiles.every(p =>
          typeof p?.id === 'string' && typeof p.revision === 'string' && typeof p.key === 'string' && typeof p.model === 'string' && typeof p.base === 'string' &&
          typeof p.name === 'string' && typeof p.protocol === 'string')) throw Error();
        setUnlocked(snapshot.profiles);
        setRevision(envelope.revision);
        setStatus('已在此设备解密并验证完整性。');
        return;
      }
      const headers = new Headers();
      if (revision) headers.set('If-Match', JSON.stringify(revision));
      if (action === 'delete') {
        const response = await fetch(url, { method: 'DELETE', headers, redirect: 'error', signal });
        if (response.status === 409) {
          lock();
          setCloud('unknown');
          return setStatus('版本已变化，请重新拉取。');
        }
        if (!response.ok) throw Error();
        lock();
        setPhrase('');
        setCloud('absent');
        setStatus('已删除云端备份。');
        return;
      }
      const snapshot: BackupProfile[] = [];
      for (const profile of eligible) {
        const { key } = await request<{ key: string }>('/reveal', 'POST', {
          profileId: profile.id, revision: profile.revision,
        }, signal);
        snapshot.push({ ...profile, key });
      }
      const envelope = await encryptVaultPayload({ profiles: snapshot }, phrase);
      headers.set('Content-Type', 'application/json');
      const response = await fetch(url, { method: 'PUT', headers, body: JSON.stringify(envelope), redirect: 'error', signal });
      if (response.status === 409) {
        lock();
        setCloud('unknown');
        return setStatus('已有其他版本，请先拉取并解锁。');
      }
      if (!response.ok) throw Error();
      lock();
      setPhrase('');
      setCloud('present');
      setStatus('已加密并上传备份，可在其他设备用口令恢复。');
    } catch (reason) {
      setStatus(reason instanceof VaultPassphraseError ? reason.message : '同步失败，请检查网络或配置版本。');
    } finally {
      onBusyChange(false);
    }
  }

  return (
    <div className="pw-vault">
      <div className="personal-cloud-head">
        <h3>{t('加密同步备份')}</h3>
        <span role="status">{t({
          checking:'正在检查云端备份…', present:'已有云端备份', absent:'暂无云端备份', unknown:'云端状态未确认',
        }[cloud])}</span>
      </div>
      <p>{t('换设备时，用同一句口令就能打开备份。请记好口令，忘记后无法找回。')}</p>
      <small className="personal-trust">{t('本地加密后同步，服务器无法查看明文 (AES-256-GCM)')}</small>
      <details className="personal-boundaries">
        <summary>{t('备份和日常提问有什么区别？')}</summary>
        <div className="personal-data-flow">
          <strong>{t('浏览器端备份')}</strong>
          <p>{t('浏览器取回你保存的密钥，在这台设备上加密后再上传备份。口令只留在本机。')}</p>
          <strong>{t('服务端代理调用')}</strong>
          <p>{t('日常提问时，服务器会解密另存的密钥来联系模型。锁定或删除备份后，模型仍可使用。OAuth 凭据不参与备份。')}</p>
        </div>
      </details>
      <label htmlFor="personal-phrase">{t('同步口令')}</label>
      <div className="personal-phrase">
        <input id="personal-phrase" type={showPhrase ? 'text' : 'password'} autoComplete={cloud === 'absent' ? 'new-password' : 'current-password'}
          spellCheck={false} autoCapitalize="none" disabled={disabled} value={phrase} aria-describedby="personal-strength"
          placeholder={t('设置或输入至少 12 个字符的口令')}
          onChange={e => { lock(); setPhrase(e.target.value); }} />
        <button type="button" disabled={disabled} aria-label={t(showPhrase ? '隐藏口令' : '显示口令')}
          onClick={() => setShowPhrase(!showPhrase)}><Eye visible={showPhrase} /></button>
      </div>
      <div className="personal-strength-bars" aria-hidden="true" data-strength={strength}>
        {[1, 2, 3, 4].map(level => <span key={level} className={level <= strength ? 'is-filled' : undefined} />)}
      </div>
      <small id="personal-strength" role="status">
        {t('{n} 个字符', {n:feedback.length})}
        {phrase && t(' · 强度参考 {level}', {level:t(feedback.strength)})}
        {!feedback.canUpload && t(' · 上传至少需要 12 个字符，不能全为空格')}
      </small>
      {cloud === 'present' && !revision && <small>{t('先下载并解锁，核对内容后再覆盖备份。')}</small>}
      <div className="pw-vault-actions">
        <button type="button" className={cloud === 'absent' ? undefined : 'personal-primary'}
          disabled={disabled || !phrase || cloud === 'checking'}
          onClick={() => void sync('pull')}>{t('下载并解锁')}</button>
        <button type="button" className={cloud === 'absent' ? 'personal-primary' : undefined}
          disabled={disabled || !eligible.length || !feedback.canUpload || cloud === 'checking' || (cloud === 'present' && !revision)}
          onClick={() => void sync('push')}>{t(revision ? '用当前配置覆盖备份' : '加密并上传')} ({eligible.length})</button>
        {phrase && <button type="button" disabled={disabled} onClick={() => { lock(); setShowPhrase(false); setPhrase(''); }}>{t('锁定')}</button>}
      </div>
      <p role="status">{t(status)}</p>
      {unlocked.map((p, i) => (
        <div className="pw-vault-entry" key={i}>
          <strong>{p.name || p.model}</strong>
          <code>{p.protocol} · {p.base} · {p.model}</code>
          <button type="button" disabled={disabled} onClick={() => setVisible(visible === i ? undefined : i)}>
            {t(visible === i ? '隐藏密钥' : '在本机查看密钥')}
          </button>
          {visible === i && <code>{p.key}</code>}
          {eligible.some(item => item.id === p.id && item.revision === p.revision && item.base === p.base) ? (
            <button type="button" disabled={disabled} onClick={() => void activate(p)}>
              {t('启用已验证的配置')}
            </button>
          ) : <small>{t('配置已删除或变更。请在本机查看密钥，到「我的模型」按备份地址、协议和模型重新添加并验证。覆盖备份会移除旧配置。')}</small>}
        </div>
      ))}
      {revision && <button type="button" disabled={disabled}
        onClick={() => confirmDelete ? void sync('delete') : setConfirmDelete(true)}>
        {t(confirmDelete ? '确认永久删除云端备份' : '删除云端备份')}
      </button>}
    </div>
  );
}
