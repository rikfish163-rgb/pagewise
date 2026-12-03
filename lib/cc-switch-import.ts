import type { PersonalProtocol } from '../server/personal-api.ts';
import { findPresetForBase, type AuthStyle } from './provider-presets.ts';

export type ImportedRemoteProfile = {
  id: string;
  name: string;
  base: string;
  key: string;
  maskedKey: string;
  protocol: PersonalProtocol;
  authStyle: AuthStyle;
  model: string;
  models: string[];
  sourceFormat: 'cc-switch' | 'claude-settings' | 'codex' | 'gemini';
  presetId?: string;
};

export type ImportedLocalGateway = {
  id: string;
  name: string;
  base: string;
  key: string;
  protocol: 'responses' | 'chat' | 'anthropic';
  authStyle: 'bearer' | 'x-api-key' | 'none';
  model: string;
  sourceFormat: 'cc-switch' | 'claude-settings' | 'codex' | 'gemini';
};

export type SkippedImportEntry = {
  name: string;
  reason: string;
};

export type CcSwitchImportResult = {
  remoteProfiles: ImportedRemoteProfile[];
  localGateways: ImportedLocalGateway[];
  skipped: SkippedImportEntry[];
};

const MAX_IMPORT_BYTES = 512 * 1024;
const VALID_MODEL_RE = /^[-\w./:@+]{1,180}$/;
const VALID_KEY_RE = /^[!-~]{1,4096}$/;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const PUBLIC_HOST_RE = /^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/;
const PRIVATE_HOST_SUFFIX_RE = /(?:^|\.)(?:localhost|local|internal|test|home|lan|arpa|invalid|onion)$/;
const SAFE_PATH_RE = /^\/(?:[\w./~-]*)$/;

type RawCandidate = {
  id?: string;
  name?: string;
  appType?: string;
  apiFormat?: string;
  base?: string;
  key?: string;
  authStyleHint?: AuthStyle;
  models?: string[];
  sourceFormat: 'cc-switch' | 'claude-settings' | 'codex' | 'gemini';
  wireApi?: string;
};

export function maskApiKey(key: string): string {
  const clean = key.trim();
  if (!clean) return '••••';
  if (clean.length <= 6) return '••••';
  if (clean.length <= 10) return `••••${clean.slice(-4)}`;
  const prefix = clean.startsWith('sk-') ? 'sk-' : clean.slice(0, 3);
  return `${prefix}••••${clean.slice(-4)}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeProtocol(apiFormat?: string, appType?: string, wireApi?: string, base?: string): PersonalProtocol {
  const fmt = (apiFormat || '').toLowerCase().trim().replace(/[-\s]+/g, '_');
  if (fmt === 'anthropic' || fmt === 'anthropic_messages' || fmt === 'messages') return 'anthropic';
  if (fmt === 'openai_responses' || fmt === 'responses') return 'responses';
  if (fmt === 'openai_chat' || fmt === 'chat' || fmt === 'chat_completions' || fmt === 'openai_chat_completions') return 'chat';
  if (fmt === 'gemini_native' || fmt === 'gemini') return 'gemini';

  const wire = (wireApi || '').toLowerCase().trim().replace(/[-\s]+/g, '_');
  if (wire === 'openai_responses' || wire === 'responses') return 'responses';
  if (wire === 'openai_chat' || wire === 'chat' || wire === 'chat_completions') return 'chat';
  if (wire === 'anthropic' || wire === 'anthropic_messages') return 'anthropic';

  const app = (appType || '').toLowerCase().trim();
  if (app === 'claude' || app === 'anthropic') return 'anthropic';
  if (app === 'gemini') return 'gemini';
  if (app === 'codex') return 'responses';

  if (base) {
    const preset = findPresetForBase(base);
    if (preset) return preset.protocol;
  }
  return 'chat';
}

function normalizeEndpointBase(rawBase: string, protocol: PersonalProtocol, isLoopback: boolean): string {
  const u = new URL(rawBase.trim());
  let pathname = u.pathname.replace(/\/+$/, '');
  if (protocol === 'anthropic') {
    if (pathname.endsWith('/v1/messages')) {
      pathname = pathname.slice(0, -'/messages'.length);
    } else if (pathname.endsWith('/messages')) {
      pathname = pathname.slice(0, -'/messages'.length);
    }
    if (!isLoopback) {
      // Preserve explicit subpath Anthropic proxies (e.g. /anthropic, /apps/anthropic, /coding)
      // with /v1 so Pagewise's askPersonal (+ '/messages') hits .../v1/messages.
      if (pathname && !/\/v\d+(?:beta\d*)?$/i.test(pathname) && /(?:^|\/)(?:anthropic|coding)$/i.test(pathname)) {
        pathname = `${pathname}/v1`;
      }
    }
  } else if (protocol === 'chat') {
    pathname = pathname.replace(/\/chat\/completions$/i, '');
  } else if (protocol === 'responses') {
    pathname = pathname.replace(/\/responses$/i, '');
  } else if (protocol === 'gemini') {
    pathname = pathname.replace(/\/models(?:\/.*)?$/i, '');
  }
  pathname = pathname.replace(/\/models$/i, '');
  if (isLoopback && !pathname) {
    pathname = '/v1';
  }
  u.pathname = pathname || '/';
  return u.href.replace(/\/+$/, '');
}

function defaultBaseForProtocol(protocol: PersonalProtocol): string {
  if (protocol === 'anthropic') return 'https://api.anthropic.com/v1';
  if (protocol === 'gemini') return 'https://generativelanguage.googleapis.com/v1beta';
  return 'https://api.openai.com/v1';
}

function defaultModelForProtocol(protocol: PersonalProtocol, presetId?: string): string {
  if (protocol === 'anthropic') return 'claude-sonnet-4-5';
  if (protocol === 'gemini') return 'gemini-2.5-pro';
  if (presetId === 'deepseek') return 'deepseek-chat';
  if (presetId === 'kimi') return 'kimi-k2.5';
  if (presetId === 'qwen') return 'qwen3-max';
  if (presetId === 'glm') return 'glm-4.7';
  if (presetId === 'minimax') return 'MiniMax-M2.5';
  return 'gpt-5.4';
}

function parseCodexToml(toml: string): { baseUrl: string; model: string; wireApi: string } {
  let baseUrl = '';
  let model = '';
  let wireApi = '';
  let activeProvider = '';
  let currentSection = '';
  const providerTables: Record<string, { baseUrl?: string; wireApi?: string }> = {};

  for (const rawLine of toml.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const sectionMatch = line.match(/^\[([^\]]+)\]$/);
    if (sectionMatch) {
      currentSection = sectionMatch[1].trim();
      continue;
    }
    const kvMatch = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s#]+))$/);
    if (!kvMatch) continue;
    const key = kvMatch[1].trim();
    const val = (kvMatch[2] ?? kvMatch[3] ?? kvMatch[4] ?? '').trim();

    if (!currentSection) {
      if (key === 'model' && !model) model = val;
      else if (key === 'base_url' && !baseUrl) baseUrl = val;
      else if (key === 'wire_api' && !wireApi) wireApi = val;
      else if (key === 'model_provider' && !activeProvider) activeProvider = val;
    } else if (currentSection.startsWith('model_providers.')) {
      const providerKey = currentSection.slice('model_providers.'.length).replace(/^["']|["']$/g, '');
      providerTables[providerKey] ??= {};
      if (key === 'base_url') providerTables[providerKey].baseUrl = val;
      if (key === 'wire_api') providerTables[providerKey].wireApi = val;
    } else {
      if (key === 'base_url' && !baseUrl) baseUrl = val;
      if (key === 'wire_api' && !wireApi) wireApi = val;
      if (key === 'model' && !model) model = val;
    }
  }

  if (activeProvider && providerTables[activeProvider]) {
    baseUrl = providerTables[activeProvider].baseUrl || baseUrl;
    wireApi = providerTables[activeProvider].wireApi || wireApi;
  } else if (!baseUrl) {
    const first = Object.values(providerTables).find((entry) => entry.baseUrl);
    if (first?.baseUrl) {
      baseUrl = first.baseUrl;
      wireApi = first.wireApi || wireApi;
    }
  }

  return { baseUrl, model, wireApi };
}

function candidateFromSettingsConfig(
  settingsConfig: unknown,
  meta: {
    id?: string;
    name?: string;
    appType?: string;
    apiFormat?: string;
    sourceFormat: RawCandidate['sourceFormat'];
  },
): RawCandidate | null {
  const cfg = asRecord(settingsConfig);
  if (!cfg) return null;

  const env = asRecord(cfg.env);
  const auth = asRecord(cfg.auth);
  const tomlText = typeof cfg.config === 'string' ? cfg.config : '';
  const configObj = asRecord(cfg.config);

  const hasAnthropic =
    meta.appType === 'claude' ||
    !!(env && (env.ANTHROPIC_BASE_URL || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_API_KEY || env.ANTHROPIC_MODEL));
  const hasGemini =
    meta.appType === 'gemini' ||
    !!(env && (env.GEMINI_API_KEY || env.GOOGLE_GEMINI_BASE_URL || env.GEMINI_BASE_URL || env.GEMINI_MODEL));
  const hasCodex =
    meta.appType === 'codex' ||
    !!auth ||
    !!tomlText ||
    !!configObj ||
    !!(env && (env.OPENAI_API_KEY || env.OPENAI_BASE_URL));

  if (hasAnthropic) {
    const authToken = asString(env?.ANTHROPIC_AUTH_TOKEN);
    const apiKey = asString(env?.ANTHROPIC_API_KEY);
    const key = authToken || apiKey;
    const base = asString(env?.ANTHROPIC_BASE_URL) || defaultBaseForProtocol('anthropic');
    const models = [
      asString(env?.ANTHROPIC_MODEL),
      asString(env?.ANTHROPIC_DEFAULT_SONNET_MODEL),
      asString(env?.ANTHROPIC_DEFAULT_OPUS_MODEL),
      asString(env?.ANTHROPIC_DEFAULT_HAIKU_MODEL),
      asString(env?.ANTHROPIC_SMALL_FAST_MODEL),
    ].filter(Boolean);

    let authStyleHint: AuthStyle = 'default';
    if (authToken && !apiKey) {
      try {
        authStyleHint = new URL(base).hostname === 'api.anthropic.com' ? 'default' : 'bearer';
      } catch {
        authStyleHint = 'bearer';
      }
    } else if (apiKey) {
      authStyleHint = 'x-api-key';
    }

    return {
      id: meta.id,
      name: meta.name,
      appType: meta.appType || 'claude',
      apiFormat: meta.apiFormat,
      base,
      key,
      authStyleHint,
      models,
      sourceFormat: meta.sourceFormat,
    };
  }

  if (hasGemini) {
    const key = asString(env?.GEMINI_API_KEY);
    const base =
      asString(env?.GOOGLE_GEMINI_BASE_URL) ||
      asString(env?.GEMINI_BASE_URL) ||
      defaultBaseForProtocol('gemini');
    const models = [asString(env?.GEMINI_MODEL)].filter(Boolean);
    return {
      id: meta.id,
      name: meta.name,
      appType: meta.appType || 'gemini',
      apiFormat: meta.apiFormat,
      base,
      key,
      authStyleHint: 'default',
      models,
      sourceFormat: meta.sourceFormat,
    };
  }

  if (hasCodex) {
    const parsedToml = tomlText ? parseCodexToml(tomlText) : { baseUrl: '', model: '', wireApi: '' };
    const key = asString(auth?.OPENAI_API_KEY) || asString(env?.OPENAI_API_KEY);
    const base =
      parsedToml.baseUrl ||
      asString(configObj?.base_url) ||
      asString(auth?.OPENAI_BASE_URL) ||
      asString(env?.OPENAI_BASE_URL) ||
      defaultBaseForProtocol('responses');
    const wireApi = parsedToml.wireApi || asString(configObj?.wire_api);
    const models = [
      parsedToml.model,
      asString(configObj?.model),
      asString(env?.OPENAI_MODEL),
    ].filter(Boolean);
    return {
      id: meta.id,
      name: meta.name,
      appType: meta.appType || 'codex',
      apiFormat: meta.apiFormat,
      wireApi,
      base,
      key,
      authStyleHint: 'default',
      models,
      sourceFormat: meta.sourceFormat,
    };
  }

  return null;
}

function extractProviderEntry(
  entry: unknown,
  fallbackAppType?: string,
  sourceFormat: RawCandidate['sourceFormat'] = 'cc-switch',
): RawCandidate | null {
  const obj = asRecord(entry);
  if (!obj) return null;

  let settingsConfig: unknown = obj.settingsConfig ?? obj.settings_config;
  if (typeof settingsConfig === 'string') {
    try {
      settingsConfig = JSON.parse(settingsConfig);
    } catch {
      return null;
    }
  }

  let metaObj = asRecord(obj.meta);
  if (!metaObj && typeof obj.meta === 'string') {
    try {
      metaObj = asRecord(JSON.parse(obj.meta));
    } catch {
      metaObj = null;
    }
  }

  const appType = asString(obj.appType ?? obj.app_type) || fallbackAppType;
  const apiFormat = asString(metaObj?.apiFormat ?? metaObj?.api_format ?? obj.apiFormat ?? obj.protocol);
  const id = asString(obj.id);
  const name = asString(obj.name);

  if (settingsConfig) {
    return candidateFromSettingsConfig(settingsConfig, {
      id,
      name,
      appType,
      apiFormat,
      sourceFormat,
    });
  }

  // Also support simplified provider objects with direct base/key fields
  const directBase = asString(obj.base ?? obj.baseUrl ?? obj.base_url ?? obj.endpoint);
  const directKey = asString(obj.key ?? obj.apiKey ?? obj.api_key ?? obj.token);
  const directWireApi = asString(obj.wireApi ?? obj.wire_api);
  if (directBase || directKey) {
    const models = [
      asString(obj.model),
      ...(Array.isArray(obj.models) ? obj.models.map(asString) : []),
    ].filter(Boolean);
    return {
      id,
      name,
      appType,
      apiFormat,
      wireApi: directWireApi || undefined,
      base: directBase,
      key: directKey,
      models,
      sourceFormat,
    };
  }

  return null;
}

function parseSqlValuesTuples(valuesBody: string): (string | null)[][] {
  const rows: (string | null)[][] = [];
  let i = 0;
  const len = valuesBody.length;

  const skipWhitespace = () => {
    while (i < len && /\s/.test(valuesBody[i])) i++;
  };

  while (i < len) {
    skipWhitespace();
    if (valuesBody[i] === ';') break;
    if (valuesBody[i] === ',') {
      i++;
      continue;
    }
    if (valuesBody[i] !== '(') break;
    i++; // consume '('

    const row: (string | null)[] = [];
    while (i < len) {
      skipWhitespace();
      if (valuesBody[i] === ')') {
        i++;
        break;
      }
      if (valuesBody[i] === "'") {
        i++; // consume opening quote
        let str = '';
        while (i < len) {
          if (valuesBody[i] === "'") {
            if (valuesBody[i + 1] === "'") {
              str += "'";
              i += 2;
              continue;
            }
            i++; // closing quote
            break;
          }
          str += valuesBody[i++];
        }
        row.push(str);
      } else {
        const start = i;
        while (i < len && valuesBody[i] !== ',' && valuesBody[i] !== ')') i++;
        const token = valuesBody.slice(start, i).trim();
        row.push(/^null$/i.test(token) ? null : token);
      }
      skipWhitespace();
      if (valuesBody[i] === ',') {
        i++;
      } else if (valuesBody[i] === ')') {
        i++;
        break;
      }
    }
    if (row.length) rows.push(row);
  }
  return rows;
}

const DEFAULT_SQL_COLUMNS = [
  'id',
  'app_type',
  'name',
  'settings_config',
  'website_url',
  'category',
  'created_at',
  'sort_index',
  'notes',
  'icon',
  'icon_color',
  'meta',
  'is_current',
  'in_failover_queue',
];

function parseCcSwitchSql(raw: string, skipped: SkippedImportEntry[]): RawCandidate[] {
  const candidates: RawCandidate[] = [];
  const insertRe =
    /INSERT\s+(?:OR\s+(?:REPLACE|IGNORE)\s+)?INTO\s+["`[]?providers["`\]]?\s*(?:\(([^)]+)\))?\s*VALUES\s*/gi;

  let match: RegExpExecArray | null;
  while ((match = insertRe.exec(raw)) !== null) {
    const columns = match[1]
      ? match[1].split(',').map((col) => col.trim().replace(/^["'`[]|["'`\]]$/g, '').toLowerCase())
      : DEFAULT_SQL_COLUMNS;

    // Scan from match end to terminating semicolon outside SQL single-quoted strings
    let i = match.index + match[0].length;
    let inQuote = false;
    while (i < raw.length) {
      const ch = raw[i];
      if (inQuote) {
        if (ch === "'") {
          if (raw[i + 1] === "'") {
            i += 2;
            continue;
          }
          inQuote = false;
        }
      } else {
        if (ch === "'") inQuote = true;
        else if (ch === ';') break;
      }
      i++;
    }
    const valuesSlice = raw.slice(match.index + match[0].length, i);
    const tuples = parseSqlValuesTuples(valuesSlice);

    for (const tuple of tuples) {
      const record: Record<string, unknown> = {};
      for (let c = 0; c < columns.length && c < tuple.length; c++) {
        record[columns[c]] = tuple[c];
      }
      const name = asString(record.name) || asString(record.id) || 'SQL 条目';
      if (typeof record.settings_config === 'string') {
        try {
          record.settings_config = JSON.parse(record.settings_config);
        } catch {
          skipped.push({ name, reason: 'SQL 备份中的 settings_config JSON 损坏，已跳过。' });
          continue;
        }
      }
      if (typeof record.meta === 'string' && record.meta.trim()) {
        try {
          record.meta = JSON.parse(record.meta);
        } catch {
          record.meta = undefined;
        }
      }
      const candidate = extractProviderEntry(record, asString(record.app_type), 'cc-switch');
      if (candidate) candidates.push(candidate);
      else skipped.push({ name, reason: '未能从 SQL 记录中识别有效的服务商配置。' });
    }
    insertRe.lastIndex = i + 1;
  }
  return candidates;
}

function parseDeepLink(line: string, skipped: SkippedImportEntry[]): RawCandidate | null {
  let u: URL;
  try {
    u = new URL(line.trim());
  } catch {
    skipped.push({ name: 'ccswitch:// 链接', reason: '深链接 URL 格式无效。' });
    return null;
  }
  const resource = (u.searchParams.get('resource') || 'provider').toLowerCase();
  if (resource !== 'provider') {
    skipped.push({ name: u.searchParams.get('name') || 'ccswitch:// 链接', reason: `不支持的深链接资源类型：${resource}。` });
    return null;
  }
  const app = (u.searchParams.get('app') || u.searchParams.get('appType') || '').toLowerCase();
  const name = (u.searchParams.get('name') || '').trim();
  const apiKey = (u.searchParams.get('apiKey') || u.searchParams.get('api_key') || u.searchParams.get('key') || '').trim();
  const endpointParam = (u.searchParams.get('endpoint') || u.searchParams.get('baseUrl') || u.searchParams.get('base') || '').trim();
  const endpoints = endpointParam
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const firstEndpoint = endpoints.find((ep) => /^https?:\/\//i.test(ep)) || endpoints[0] || '';
  const model = (u.searchParams.get('model') || '').trim();
  const apiFormat = (u.searchParams.get('apiFormat') || u.searchParams.get('protocol') || '').trim();
  const wireApi = (u.searchParams.get('wireApi') || u.searchParams.get('wire_api') || '').trim();
  const authStyle = (u.searchParams.get('authStyle') || '').trim();

  const protocol = normalizeProtocol(apiFormat, app, wireApi, firstEndpoint);
  const base = firstEndpoint || defaultBaseForProtocol(protocol);

  return {
    name: name || `${app || 'CC-Switch'} 导入`,
    appType: app || undefined,
    apiFormat: apiFormat || undefined,
    wireApi: wireApi || undefined,
    base,
    key: apiKey,
    authStyleHint:
      authStyle === 'bearer' || authStyle === 'x-api-key' || authStyle === 'default'
        ? authStyle
        : protocol === 'anthropic' && !base.includes('api.anthropic.com')
          ? 'bearer'
          : 'default',
    models: model ? [model] : [],
    sourceFormat: 'cc-switch',
  };
}

function classifyCandidate(
  candidate: RawCandidate,
  index: number,
  remoteProfiles: ImportedRemoteProfile[],
  localGateways: ImportedLocalGateway[],
  skipped: SkippedImportEntry[],
) {
  const protocol = normalizeProtocol(candidate.apiFormat, candidate.appType, candidate.wireApi, candidate.base);
  const rawBase = (candidate.base || '').trim() || defaultBaseForProtocol(protocol);
  const fallbackName = candidate.name || candidate.id || `导入配置 #${index + 1}`;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawBase);
  } catch {
    skipped.push({ name: fallbackName, reason: 'Base URL 格式无效，已跳过。' });
    return;
  }

  const host = parsedUrl.hostname.toLowerCase();
  const isLoopback = LOOPBACK_HOSTS.has(host) && (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:');

  if (isLoopback) {
    if (protocol === 'gemini') {
      skipped.push({ name: fallbackName, reason: '本机网关暂不支持 Gemini 原生协议，请改用 OpenAI 或 Anthropic 路由。' });
      return;
    }
    const base = normalizeEndpointBase(rawBase, protocol, true);
    const cleanKey = (candidate.key || '').trim();
    const authStyle: ImportedLocalGateway['authStyle'] = !cleanKey
      ? 'none'
      : candidate.authStyleHint === 'x-api-key'
        ? 'x-api-key'
        : candidate.authStyleHint === 'bearer'
          ? 'bearer'
          : protocol === 'anthropic'
            ? 'x-api-key'
            : 'bearer';
    const validModels = (candidate.models ?? []).filter((m) => VALID_MODEL_RE.test(m));
    localGateways.push({
      id: candidate.id || `local-${index + 1}`,
      name: fallbackName.slice(0, 60),
      base,
      key: cleanKey,
      protocol,
      authStyle,
      model: validModels[0] || defaultModelForProtocol(protocol),
      sourceFormat: candidate.sourceFormat,
    });
    return;
  }

  // Remote profile validation (mirrors server/personal-api.ts profileFrom strict public-HTTPS checks)
  if (parsedUrl.protocol !== 'https:') {
    skipped.push({ name: fallbackName, reason: '云端配置仅支持公网 HTTPS 地址（非本机回环不支持 HTTP）。' });
    return;
  }
  if (
    parsedUrl.port ||
    parsedUrl.username ||
    parsedUrl.password ||
    parsedUrl.search ||
    parsedUrl.hash ||
    parsedUrl.href.length > 480 ||
    !PUBLIC_HOST_RE.test(host) ||
    PRIVATE_HOST_SUFFIX_RE.test(host) ||
    !SAFE_PATH_RE.test(parsedUrl.pathname)
  ) {
    skipped.push({ name: fallbackName, reason: '不支持内网域名、IP 地址、自定义端口、查询参数或内嵌凭据。' });
    return;
  }

  const cleanKey = (candidate.key || '').trim();
  if (!cleanKey || !VALID_KEY_RE.test(cleanKey)) {
    skipped.push({ name: fallbackName, reason: '缺少有效的 API Key，已跳过。' });
    return;
  }

  const base = normalizeEndpointBase(rawBase, protocol, false);
  const preset = findPresetForBase(base);
  const validModels = [...new Set((candidate.models ?? []).filter((m) => VALID_MODEL_RE.test(m)))];
  const defaultModel = validModels[0] || defaultModelForProtocol(protocol, preset?.id);
  const models = validModels.length ? validModels : [defaultModel];
  const authStyle: AuthStyle =
    candidate.authStyleHint === 'bearer' || candidate.authStyleHint === 'x-api-key'
      ? candidate.authStyleHint
      : 'default';

  remoteProfiles.push({
    id: candidate.id || `import-${index + 1}`,
    name: (candidate.name || preset?.name || host).slice(0, 60),
    base,
    key: cleanKey,
    maskedKey: maskApiKey(cleanKey),
    protocol,
    authStyle,
    model: defaultModel,
    models,
    sourceFormat: candidate.sourceFormat,
    ...(preset ? { presetId: preset.id } : {}),
  });
}

function collectProvidersFromBucket(
  bucket: unknown,
  appType: string | undefined,
  candidates: RawCandidate[],
) {
  if (Array.isArray(bucket)) {
    for (const item of bucket) {
      const c = extractProviderEntry(item, appType, 'cc-switch');
      if (c) candidates.push(c);
    }
    return;
  }
  const map = asRecord(bucket);
  if (!map) return;
  for (const [key, item] of Object.entries(map)) {
    const obj = asRecord(item);
    if (!obj) continue;
    const c = extractProviderEntry({ id: obj.id ?? key, ...obj }, appType, 'cc-switch');
    if (c) candidates.push(c);
  }
}

export function parseCcSwitchConfig(raw: string): CcSwitchImportResult {
  const remoteProfiles: ImportedRemoteProfile[] = [];
  const localGateways: ImportedLocalGateway[] = [];
  const skipped: SkippedImportEntry[] = [];

  if (typeof raw !== 'string') return { remoteProfiles, localGateways, skipped };
  const byteLength = new TextEncoder().encode(raw).length;
  if (byteLength > MAX_IMPORT_BYTES) {
    skipped.push({ name: '导入内容', reason: '导入内容超过 512 KiB 限制，请拆分后重试。' });
    return { remoteProfiles, localGateways, skipped };
  }

  const trimmed = raw.trim();
  if (!trimmed) return { remoteProfiles, localGateways, skipped };

  const candidates: RawCandidate[] = [];

  // (d) CC-Switch deep link URL(s)
  if (/^ccswitch:\/\//im.test(trimmed)) {
    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^ccswitch:\/\//i.test(l));
    for (const line of lines) {
      const c = parseDeepLink(line, skipped);
      if (c) candidates.push(c);
    }
  } else if (/INSERT\s+(?:OR\s+(?:REPLACE|IGNORE)\s+)?INTO\s+["`[]?providers["`\]]?/i.test(trimmed)) {
    // (b) CC-Switch v3/v4 SQLite .sql backup export
    candidates.push(...parseCcSwitchSql(trimmed, skipped));
  } else {
    // Try JSON (CC-Switch config.json, Provider[], single Provider, Claude settings.json, Gemini env JSON, Codex auth.json)
    let parsedJson: unknown;
    let jsonOk = false;
    try {
      parsedJson = JSON.parse(trimmed);
      jsonOk = true;
    } catch {
      jsonOk = false;
    }

    if (jsonOk) {
      if (Array.isArray(parsedJson)) {
        for (const item of parsedJson) {
          const c = extractProviderEntry(item, undefined, 'cc-switch');
          if (c) candidates.push(c);
        }
      } else {
        const root = asRecord(parsedJson);
        if (root) {
          let matchedStructured = false;

          // CC-Switch multi-app config.json: { claude: { providers }, codex: { providers }, gemini: { providers } }
          for (const appKey of ['claude', 'codex', 'gemini', 'opencode'] as const) {
            const section = asRecord(root[appKey]);
            if (section && section.providers) {
              matchedStructured = true;
              collectProvidersFromBucket(section.providers, appKey, candidates);
            }
          }

          // Top-level { providers: ... }
          if (root.providers) {
            matchedStructured = true;
            collectProvidersFromBucket(root.providers, asString(root.appType ?? root.app_type) || undefined, candidates);
          }

          // Single CC-Switch Provider object { id, name, settingsConfig }
          if (!matchedStructured && (root.settingsConfig || root.settings_config)) {
            matchedStructured = true;
            const c = extractProviderEntry(root, undefined, 'cc-switch');
            if (c) candidates.push(c);
          }

          // Native live config: Claude ~/.claude/settings.json, Gemini env JSON, Codex auth.json
          if (!matchedStructured) {
            const env = asRecord(root.env);
            if (env && (env.ANTHROPIC_BASE_URL || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_API_KEY || env.ANTHROPIC_MODEL)) {
              const c = candidateFromSettingsConfig(root, { name: 'Claude Code 配置', appType: 'claude', sourceFormat: 'claude-settings' });
              if (c) candidates.push(c);
            } else if (env && (env.GEMINI_API_KEY || env.GOOGLE_GEMINI_BASE_URL || env.GEMINI_BASE_URL || env.GEMINI_MODEL)) {
              const c = candidateFromSettingsConfig(root, { name: 'Gemini CLI 配置', appType: 'gemini', sourceFormat: 'gemini' });
              if (c) candidates.push(c);
            } else if (root.OPENAI_API_KEY || root.OPENAI_BASE_URL || root.auth || root.config) {
              const settings = root.auth || root.config ? root : { auth: root };
              const c = candidateFromSettingsConfig(settings, { name: 'Codex 配置', appType: 'codex', sourceFormat: 'codex' });
              if (c) candidates.push(c);
            } else if (root.GEMINI_API_KEY || root.GOOGLE_GEMINI_BASE_URL || root.GEMINI_BASE_URL) {
              const c = candidateFromSettingsConfig({ env: root }, { name: 'Gemini CLI 配置', appType: 'gemini', sourceFormat: 'gemini' });
              if (c) candidates.push(c);
            } else if (root.ANTHROPIC_API_KEY || root.ANTHROPIC_AUTH_TOKEN || root.ANTHROPIC_BASE_URL) {
              const c = candidateFromSettingsConfig({ env: root }, { name: 'Claude Code 配置', appType: 'claude', sourceFormat: 'claude-settings' });
              if (c) candidates.push(c);
            } else {
              skipped.push({ name: 'JSON 配置', reason: '未检测到 CC-Switch、Claude、Codex 或 Gemini 的有效配置字段。' });
            }
          }
        }
      }
    } else {
      // Non-JSON: check combined Codex auth.json + config.toml paste, or standalone config.toml
      let extractedAuthKey = '';
      let extractedAuthBase = '';
      let tomlRemainder = trimmed;

      const jsonBlockMatch = trimmed.match(/\{[\s\S]*?"OPENAI_API_KEY"[\s\S]*?\}/);
      if (jsonBlockMatch) {
        try {
          const authObj = asRecord(JSON.parse(jsonBlockMatch[0]));
          if (authObj) {
            extractedAuthKey = asString(authObj.OPENAI_API_KEY);
            extractedAuthBase = asString(authObj.OPENAI_BASE_URL);
            tomlRemainder = trimmed.replace(jsonBlockMatch[0], '');
          }
        } catch {
          // fall through to TOML-only parsing
        }
      }

      const toml = parseCodexToml(tomlRemainder);
      if (extractedAuthKey || toml.baseUrl || toml.model || toml.wireApi) {
        candidates.push({
          name: 'Codex 配置',
          appType: 'codex',
          wireApi: toml.wireApi,
          base: toml.baseUrl || extractedAuthBase || defaultBaseForProtocol('responses'),
          key: extractedAuthKey,
          models: toml.model ? [toml.model] : [],
          sourceFormat: 'codex',
        });
      } else {
        skipped.push({ name: '粘贴内容', reason: '无法识别该配置格式。请粘贴 CC-Switch JSON / SQL 备份、Claude settings.json、Codex 配置或 ccswitch:// 链接。' });
      }
    }
  }

  candidates.forEach((candidate, index) => {
    classifyCandidate(candidate, index, remoteProfiles, localGateways, skipped);
  });

  return { remoteProfiles, localGateways, skipped };
}
