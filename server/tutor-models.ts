import { buildCompatFallbackModels, compatTutorModel, intersectTutorModels, PPIO_FALLBACK_MODELS, type TutorModelDiscovery } from '../lib/tutor-models.ts';

const DISCOVERY_TTL_MS = 5 * 60 * 1000;
const compatDiscoveryCache = new Map<string, { expiresAt: number; result: TutorModelDiscovery }>();

/** Metadata only; does not run billable inference or return account/owner details. */
export async function discoverTutorModels(
  key: string,
  send: typeof fetch = fetch,
  options?: { baseUrl?: string; defaultModel?: string },
): Promise<TutorModelDiscovery> {
  const unavailable = (message: string): TutorModelDiscovery => ({ status: 'unavailable', models: [], message });
  if (!key) return unavailable('管理员尚未配置模型 API 密钥，暂无法查询模型。');
  const customBase = options?.baseUrl?.trim().replace(/\/+$/, '');
  const defaultId = options?.defaultModel?.trim();
  const cacheKey = customBase && send === fetch ? `${customBase}::${defaultId}` : undefined;
  if (cacheKey) {
    const cached = compatDiscoveryCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.result;
    if (cached) compatDiscoveryCache.delete(cacheKey);
  }
  const onDiscoveryFailure = (message: string): TutorModelDiscovery => customBase
    ? { status: 'ready', models: buildCompatFallbackModels(defaultId), message: '已载入本站 PPIO 预设模型列表。' }
    : unavailable(message);
  const endpoint = customBase ? `${customBase}/models` : 'https://api.openai.com/v1/models';
  try {
    const response = await send(endpoint, {
      method: 'GET',
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return onDiscoveryFailure(response.status === 401 || response.status === 403
      ? '模型列表查询受限，暂无法核实权限；仍可尝试已授权的模型。'
      : '模型列表暂不可用，稍后可重新查询。');
    const data: unknown = await response.json();
    if (!data || typeof data !== 'object' || !('data' in data) || !Array.isArray(data.data)
      || !data.data.every(item => item && typeof item === 'object' && typeof item.id === 'string')) {
      return onDiscoveryFailure('模型列表响应无效，稍后可重新查询。');
    }
    if (!customBase) {
      const models = intersectTutorModels(data.data.map(item => item.id as string));
      return models.length
        ? { status: 'ready', models, message: '已按本站 API 项目的模型列表筛选。' }
        : { status: 'empty', models: [], message: '本站 API 项目暂未列出兼容文字与图片讲解的模型。' };
    }
    const available = new Map<string, { display_name?: unknown; input_modalities?: unknown }>();
    for (const item of data.data) {
      if (item.id.trim() && !available.has(item.id)) available.set(item.id, item);
    }
    const ordered = new Set<string>();
    if (defaultId && available.has(defaultId)) ordered.add(defaultId);
    for (const { id } of PPIO_FALLBACK_MODELS) {
      if (available.has(id)) ordered.add(id);
    }
    for (const id of available.keys()) {
      if (!/embed|rerank|tts|whisper|audio|image-gen/i.test(id)) ordered.add(id);
    }
    const models = Array.from(ordered).slice(0, 30).map(id => {
      const { display_name, input_modalities } = available.get(id)!;
      return compatTutorModel(
        id,
        typeof display_name === 'string' ? display_name : undefined,
        Array.isArray(input_modalities) && input_modalities.every(value => typeof value === 'string')
          ? input_modalities : undefined,
      );
    });
    if (!models.length) return onDiscoveryFailure('本站模型接口暂未返回可用模型。');
    const result: TutorModelDiscovery = { status: 'ready', models, message: '已从本站配置的模型接口读取可用模型。' };
    // Let the next request retry discovery after a transient failure.
    if (cacheKey) compatDiscoveryCache.set(cacheKey, { expiresAt: Date.now() + DISCOVERY_TTL_MS, result });
    return result;
  } catch {
    return onDiscoveryFailure('无法连接模型列表服务，稍后可重新查询。');
  }
}
