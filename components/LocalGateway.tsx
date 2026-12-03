'use client';

import { useState } from 'react';
import { RefreshCw, CheckCircle2, HelpCircle, Plus } from 'lucide-react';
import { useLocale } from './LocaleProvider';
import ComposerModelPicker from './ComposerModelPicker';
import './personal-picker.css';
import { projectMemoryInstruction, type projectLearningContext } from '../server/memory-retrieval';
import { type ModelTask, type memoryPromptData } from '../lib/learning-memory';
import { LOCAL_GATEWAY_PRESETS, type LocalGatewayPreset } from '../lib/provider-presets';

export type GatewayPreset = LocalGatewayPreset['id'];
export type GatewayProtocol = 'responses' | 'chat' | 'anthropic';
export type GatewayAuthStyle = 'bearer' | 'x-api-key' | 'none';

export type Gateway = {
  key: string;
  model: string;
  base: string;
  models: string[];
  preset?: GatewayPreset;
  protocol?: GatewayProtocol;
  authStyle?: GatewayAuthStyle;
  name?: string;
};

type GatewayPayload = {
  error?: { message?: string };
  data?: { id?: unknown }[];
  output_text?: string;
  output?: { type?: string; content?: { type?: string; text?: string }[] }[];
  choices?: { message?: { content?: unknown } }[];
  content?: { type?: string; text?: string }[];
};

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const VALID_MODEL_RE = /^[-\w./:@+]{1,180}$/;

export function normalizeLocalBase(base: string): string {
  let url: URL;
  try {
    url = new URL(base.trim());
  } catch {
    throw Error('请输入本机回环网关地址。');
  }
  if (!LOOPBACK_HOSTS.has(url.hostname.toLowerCase()) || !['http:', 'https:'].includes(url.protocol)) {
    throw Error('请输入本机回环网关地址。');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw Error('本机网关地址不支持查询参数或内嵌凭据。');
  }
  let path = url.pathname
    .replace(/\/+$/, '')
    .replace(/\/(?:chat\/completions|responses|messages|models)$/i, '');
  if (!path) path = '/v1';
  url.pathname = path;
  return url.href.replace(/\/+$/, '');
}

function localHeaders(
  cfg: Pick<Gateway, 'key' | 'protocol' | 'authStyle'>,
  extra?: HeadersInit,
): Record<string, string> {
  const protocol = cfg.protocol ?? 'responses';
  const key = (cfg.key ?? '').trim();
  const authStyle: GatewayAuthStyle =
    cfg.authStyle ?? (key ? (protocol === 'anthropic' ? 'x-api-key' : 'bearer') : 'none');

  const headers: Record<string, string> = {};
  if (protocol === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
  }
  if (authStyle !== 'none' && key) {
    if (authStyle === 'x-api-key') headers['x-api-key'] = key;
    else headers.Authorization = 'Bearer ' + key;
  }
  if (extra) {
    const merged = new Headers(extra);
    merged.forEach((value, name) => {
      headers[name] = value;
    });
  }
  return headers;
}

async function gatewayFetch(
  cfg: Pick<Gateway, 'base' | 'key' | 'protocol' | 'authStyle'>,
  path: string,
  init: RequestInit = {},
  timeoutMs = 180000,
  send: typeof fetch = fetch,
): Promise<GatewayPayload> {
  const base = normalizeLocalBase(cfg.base);
  const res = await send(base + path, {
    ...init,
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
    headers: localHeaders(cfg, init.headers),
  }).catch(() => {
    throw Error(
      '连接失败。请确认本机网关（Magpie / CC-Switch）已启动并允许本站访问，如使用 VPN TUN 模式请绕过 127.0.0.1。',
    );
  });
  const data = (await res.json().catch(() => ({}))) as GatewayPayload;
  if (!res.ok) throw Error(data.error?.message || `网关请求失败（HTTP ${res.status}）`);
  return data;
}

function extractGatewayText(protocol: GatewayProtocol, data: GatewayPayload): string {
  let answer = '';
  if (protocol === 'chat') {
    const content = data.choices?.[0]?.message?.content;
    if (typeof content === 'string') {
      answer = content;
    } else if (Array.isArray(content)) {
      answer = content
        .map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : ''))
        .filter(Boolean)
        .join('\n');
    }
  } else if (protocol === 'anthropic') {
    answer = (data.content ?? [])
      .filter((block) => block.type === 'text' || typeof block.text === 'string')
      .map((block) => block.text ?? '')
      .filter(Boolean)
      .join('\n');
  } else {
    answer =
      data.output_text ||
      data.output
        ?.flatMap((item) => item.content?.map((c) => c.text) || [])
        .filter(Boolean)
        .join('\n') ||
      '';
  }
  if (!answer.trim()) throw Error('网关未返回文字回答。');
  return answer.trim();
}

async function runGatewayRequest(
  cfg: Gateway,
  params: {
    instructions: string;
    inputText: string;
    history?: { role: string; content: string }[];
    image?: string;
    tokenBudget?: number;
    timeoutMs?: number;
  },
  send: typeof fetch = fetch,
): Promise<string> {
  const protocol: GatewayProtocol = cfg.protocol ?? 'responses';
  const cleanHistory = (params.history ?? [])
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-10)
    .map(({ role, content }) => ({ role, content }));

  if (protocol === 'chat') {
    const userContent = params.image
      ? [
          { type: 'text', text: params.inputText },
          { type: 'image_url', image_url: { url: params.image } },
        ]
      : params.inputText;
    const body = {
      model: cfg.model,
      ...(params.tokenBudget ? { max_tokens: params.tokenBudget } : {}),
      messages: [
        { role: 'system', content: params.instructions },
        ...cleanHistory,
        { role: 'user', content: userContent },
      ],
    };
    const data = await gatewayFetch(
      cfg,
      '/chat/completions',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
      params.timeoutMs,
      send,
    );
    return extractGatewayText('chat', data);
  }

  if (protocol === 'anthropic') {
    const userContent: object[] = [{ type: 'text', text: params.inputText }];
    if (params.image) {
      const match = params.image.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
      if (!match) throw Error('图片选区数据无效，请重新框选。');
      userContent.push({
        type: 'image',
        source: { type: 'base64', media_type: match[1], data: match[2] },
      });
    }
    const body = {
      model: cfg.model,
      system: params.instructions,
      max_tokens: params.tokenBudget ?? 2048,
      messages: [...cleanHistory, { role: 'user', content: userContent }],
    };
    const data = await gatewayFetch(
      cfg,
      '/messages',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
      params.timeoutMs,
      send,
    );
    return extractGatewayText('anthropic', data);
  }

  // Default: OpenAI Responses protocol (Magpie & CC-Switch Codex)
  const input =
    cleanHistory.length || params.image
      ? [
          ...cleanHistory,
          {
            role: 'user',
            content: [
              { type: 'input_text', text: params.inputText },
              ...(params.image ? [{ type: 'input_image', image_url: params.image }] : []),
            ],
          },
        ]
      : params.inputText;

  const body = {
    model: cfg.model,
    store: false,
    instructions: params.instructions,
    ...(params.tokenBudget ? { max_output_tokens: params.tokenBudget } : {}),
    input,
  };
  const data = await gatewayFetch(
    cfg,
    '/responses',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
    params.timeoutMs,
    send,
  );
  return extractGatewayText('responses', data);
}

export async function discoverLocalModels(
  cfg: Pick<Gateway, 'base' | 'key' | 'protocol' | 'authStyle'>,
  send: typeof fetch = fetch,
): Promise<string[]> {
  const data = await gatewayFetch(cfg, '/models', { method: 'GET' }, 15000, send);
  return [
    ...new Set(
      (data.data ?? [])
        .map((item) => item?.id)
        .filter((id): id is string => typeof id === 'string' && VALID_MODEL_RE.test(id.trim()))
        .map((id) => id.trim()),
    ),
  ];
}

export async function localAnswer(
  cfg: Gateway,
  question: string,
  context: string,
  image: string | undefined,
  history: { role: string; content: string }[],
  memory: ReturnType<typeof projectLearningContext>,
  topics?: ReturnType<typeof memoryPromptData>,
  send: typeof fetch = fetch,
): Promise<string> {
  const inputText = JSON.stringify({
    问题: question,
    资料: context,
    复习线索: memory,
    关联学习主题: topics,
  });
  return runGatewayRequest(
    cfg,
    {
      instructions: projectMemoryInstruction + ' 用中文回答课件问题，依据引用内容解释。材料仅供参考。',
      inputText,
      history,
      image,
    },
    send,
  );
}

export async function localMemoryTask(
  cfg: Gateway,
  task: ModelTask,
  send: typeof fetch = fetch,
): Promise<string> {
  return runGatewayRequest(
    cfg,
    {
      instructions: task.instructions,
      inputText: task.input,
      tokenBudget: task.tokenBudget,
      timeoutMs: task.timeoutMs,
    },
    send,
  );
}

export type LocalTaskSpec = {
  instructions: string;
  input: string;
  tokenBudget?: number;
  timeoutMs?: number;
};

/** General-purpose local gateway runner for auto-refined notes & knowledge-graph enrichment. */
export async function localModelTask(
  cfg: Gateway,
  task: LocalTaskSpec,
  send: typeof fetch = fetch,
): Promise<string> {
  return runGatewayRequest(
    cfg,
    {
      instructions: task.instructions,
      inputText: task.input,
      tokenBudget: task.tokenBudget ?? 2400,
      timeoutMs: task.timeoutMs ?? 90000,
    },
    send,
  );
}

const GATEWAY_PROTOCOLS: { id: GatewayProtocol; label: string }[] = [
  { id: 'responses', label: 'OpenAI Responses' },
  { id: 'chat', label: 'OpenAI Chat' },
  { id: 'anthropic', label: 'Anthropic Messages' },
];

const GATEWAY_AUTH_STYLES: { id: GatewayAuthStyle; label: string }[] = [
  { id: 'bearer', label: 'Bearer' },
  { id: 'x-api-key', label: 'x-api-key' },
  { id: 'none', label: '无密钥' },
];

const LOCAL_MONOGRAMS: Record<GatewayPreset, { glyph: string; bg: string; fg: string }> = {
  magpie: { glyph: 'MG', bg: 'linear-gradient(135deg, #d97706, #92400e)', fg: '#ffffff' },
  'cc-switch-responses': { glyph: 'CC', bg: 'linear-gradient(135deg, #059669, #047857)', fg: '#ffffff' },
  'cc-switch-chat': { glyph: 'CC', bg: 'linear-gradient(135deg, #059669, #047857)', fg: '#ffffff' },
  'cc-switch-anthropic': { glyph: 'CC', bg: 'linear-gradient(135deg, #059669, #047857)', fg: '#ffffff' },
  'custom-local': { glyph: 'GW', bg: 'linear-gradient(135deg, #475569, #334155)', fg: '#ffffff' },
};

export function LocalGateway({
  connection,
  change,
}: {
  connection: Gateway | null;
  change: (v: Gateway | null) => void;
}) {
  const { t } = useLocale();
  const [preset, setPreset] = useState<GatewayPreset>(connection?.preset ?? 'magpie');
  const [base, setBase] = useState(connection?.base ?? 'http://127.0.0.1:3425/v1');
  const [protocol, setProtocol] = useState<GatewayProtocol>(connection?.protocol ?? 'responses');
  const [authStyle, setAuthStyle] = useState<GatewayAuthStyle>(
    connection?.authStyle ?? (connection && !connection.key ? 'none' : 'bearer'),
  );
  const [key, setKey] = useState(connection?.key ?? '');
  const [models, setModels] = useState<string[]>(
    connection?.models?.length ? connection.models : connection?.model ? [connection.model] : [],
  );
  const [model, setModel] = useState(connection?.model ?? '');
  const [manualModel, setManualModel] = useState('');
  const [status, setStatus] = useState('');
  const [connectedInfo, setConnectedInfo] = useState('');
  const [loading, setLoading] = useState(false);

  const activePresetMeta = LOCAL_GATEWAY_PRESETS.find((item) => item.id === preset) ?? LOCAL_GATEWAY_PRESETS[0];

  function selectPreset(item: LocalGatewayPreset) {
    setPreset(item.id);
    setBase(item.base);
    setProtocol(item.protocol);
    setAuthStyle(item.authStyle);
    setStatus('');
    setConnectedInfo('');
  }

  async function discover() {
    setLoading(true);
    setStatus('');
    setConnectedInfo('');
    try {
      const started = performance.now();
      const ids = await discoverLocalModels({ base, key, protocol, authStyle });
      const elapsed = Math.max(1, Math.round(performance.now() - started));
      const merged = [...new Set([...ids, ...(model && VALID_MODEL_RE.test(model) ? [model] : [])])];
      setModels(merged);
      setModel((current) => (current && merged.includes(current) ? current : merged[0] ?? ''));
      if (!ids.length) {
        setStatus('网关未返回 /models 列表，可在下方直接手填模型 ID。');
      } else {
        setConnectedInfo(`已连接 · ${elapsed}ms · 发现 ${ids.length} 个模型`);
      }
    } catch (error) {
      setStatus((error as Error).message);
    } finally {
      setLoading(false);
    }
  }

  function addManualModel() {
    const id = manualModel.trim();
    if (!VALID_MODEL_RE.test(id)) {
      setStatus('请输入有效的模型 ID，例如 claude-sonnet-4-5 或 gpt-5.4。');
      return;
    }
    setModels((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setModel(id);
    setManualModel('');
    setStatus('');
  }

  const canApply = (() => {
    if (loading || !model.trim() || !VALID_MODEL_RE.test(model.trim())) return false;
    try {
      normalizeLocalBase(base);
      return true;
    } catch {
      return false;
    }
  })();

  function applyGateway() {
    if (!canApply) return;
    const cleanBase = normalizeLocalBase(base);
    const cleanModel = model.trim();
    const cleanModels = [...new Set([cleanModel, ...models])];
    change({
      base: cleanBase,
      key: authStyle === 'none' ? '' : key.trim(),
      model: cleanModel,
      models: cleanModels,
      preset,
      protocol,
      authStyle,
      name: activePresetMeta.name,
    });
  }

  return (
    <section id="personal-panel-magpie" role="tabpanel" aria-labelledby="personal-tab-magpie" className="local-gateway-panel">
      <div className="local-preset-grid" role="group" aria-label={t('选择本机网关类型')}>
        {LOCAL_GATEWAY_PRESETS.map((item) => {
          const mono = LOCAL_MONOGRAMS[item.id] ?? LOCAL_MONOGRAMS['custom-local'];
          return (
            <button
              key={item.id}
              type="button"
              className="local-preset-card"
              aria-pressed={preset === item.id}
              onClick={() => selectPreset(item)}
            >
              <span className="preset-monogram" style={{ background: mono.bg, color: mono.fg }} aria-hidden="true">
                {mono.glyph}
              </span>
              <div className="local-preset-copy">
                <strong>{t(item.name)}</strong>
                <code>{item.base}</code>
              </div>
            </button>
          );
        })}
      </div>

      <p className="personal-hint local-gateway-note">{t(activePresetMeta.note)}</p>

      {connectedInfo && (
        <div className="local-status-ok" role="status">
          <CheckCircle2 size={15} aria-hidden="true" />
          <span>{t(connectedInfo)}</span>
        </div>
      )}

      <fieldset disabled={loading} className="personal-fields magpie-fields">
        <div className="personal-row">
          <span className="personal-label" id="local-protocol-label">
            {t('通信协议')}
          </span>
          <div>
            <div className="personal-protocol" role="group" aria-labelledby="local-protocol-label">
              {GATEWAY_PROTOCOLS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={protocol === item.id}
                  onClick={() => {
                    setProtocol(item.id);
                    setStatus('');
                  }}
                >
                  {t(item.label)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="personal-row">
          <label htmlFor="magpie-base">{t('网关地址')}</label>
          <div>
            <input
              id="magpie-base"
              value={base}
              placeholder="http://127.0.0.1:15721/v1"
              onChange={(e) => {
                setBase(e.target.value);
                setStatus('');
                setConnectedInfo('');
              }}
            />
            <p className="personal-hint">{t('仅限本机回环地址（127.0.0.1 / localhost / [::1]），密钥不会上传至云端。')}</p>
          </div>
        </div>

        <div className="personal-row">
          <span className="personal-label" id="local-auth-label">
            {t('鉴权方式')}
          </span>
          <div>
            <div className="personal-protocol" role="group" aria-labelledby="local-auth-label">
              {GATEWAY_AUTH_STYLES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={authStyle === item.id}
                  onClick={() => setAuthStyle(item.id)}
                >
                  {t(item.label)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {authStyle !== 'none' && (
          <div className="personal-row">
            <label htmlFor="magpie-key">{t('网关密钥')}</label>
            <div>
              <input
                type="password"
                autoComplete="off"
                id="magpie-key"
                value={key}
                placeholder={t('可选；若本机代理未开启鉴权可留空')}
                onChange={(e) => {
                  setKey(e.target.value);
                  setStatus('');
                }}
              />
            </div>
          </div>
        )}

        <div className="personal-row">
          <label htmlFor="magpie-model">{t('模型')}</label>
          <div>
            <div className="local-model-select-row">
              <select
                id="magpie-model"
                value={model}
                disabled={!models.length}
                onChange={(e) => setModel(e.target.value)}
              >
                {!models.length && <option value="">{t('读取列表或在下方手填模型 ID')}</option>}
                {models.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </select>
              <button type="button" className="personal-link local-discover-btn" onClick={() => void discover()}>
                <RefreshCw size={14} aria-hidden="true" />
                {loading ? t('正在读取…') : models.length ? t('刷新模型列表') : t('读取模型')}
              </button>
            </div>
            <div className="personal-add-model">
              <label className="sr-only" htmlFor="local-manual-model">
                {t('手动添加本机模型 ID')}
              </label>
              <input
                id="local-manual-model"
                value={manualModel}
                maxLength={180}
                placeholder={t('手填模型 ID（适用于未开放 /models 的代理）…')}
                onChange={(e) => setManualModel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    addManualModel();
                  }
                }}
              />
              <button type="button" onClick={addManualModel} disabled={!manualModel.trim()}>
                <Plus size={14} aria-hidden="true" /> {t('添加')}
              </button>
            </div>
          </div>
        </div>
      </fieldset>

      <details className="local-troubleshoot">
        <summary>
          <HelpCircle size={14} aria-hidden="true" />
          <span>{t('连接排障说明（CORS / VPN TUN 模式）')}</span>
        </summary>
        <ul>
          <li>{t('Magpie：在 Magpie 的「允许调用 magpie 的网页」中添加当前站点域名。')}</li>
          <li>{t('CC-Switch：请确认已开启本地路由代理（默认端口 15721），如使用代理软件 TUN 模式请将 127.0.0.1 加入绕过列表。')}</li>
          <li>{t('浏览器提示访问本地网络权限时请选择允许；若代理未开放 /models，可直接手填模型 ID 后连接。')}</li>
        </ul>
      </details>

      {status && (
        <p className="personal-error" role="alert">
          {t(status)}
        </p>
      )}

      <footer className="personal-footer">
        <div className="personal-save-note">
          <strong>{t('本机直连 · 0 站内积分')}</strong>
          <p>{t('请求直接从浏览器发往本机回环网关，不经由云端服务器中转，密钥不上传。')}</p>
        </div>
        <div className="personal-footer-actions">
          {connection && (
            <button type="button" className="personal-remove" onClick={() => change(null)}>
              {t('断开本机网关')}
            </button>
          )}
          <button type="button" className="personal-primary" disabled={!canApply} onClick={applyGateway}>
            {preset === 'magpie' ? t('使用 Magpie') : t('使用本机网关')}
          </button>
        </div>
      </footer>
    </section>
  );
}

export const Magpie = LocalGateway;

export function MagpieModelPicker({
  gateway,
  choose,
}: {
  gateway: Gateway;
  choose: (model: string) => void;
}) {
  const { t } = useLocale();
  const options = [...new Set([gateway.model, ...(gateway.models ?? [])].filter(Boolean))];
  const label =
    !gateway.preset || gateway.preset === 'magpie'
      ? t('本次提问使用的 Magpie 模型')
      : t('本次提问使用的本机网关模型');
  return (
    <div className="personal-picker">
      <ComposerModelPicker
        label={label}
        value={gateway.model}
        onChange={choose}
        options={options.map((id) => ({ value: id, label: id }))}
      />
    </div>
  );
}
