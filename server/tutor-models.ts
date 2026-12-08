import { intersectTutorModels, type TutorModel, type TutorModelDiscovery } from '../lib/tutor-models.ts';

const PREFERRED_COMPAT_MODELS = [
  'qwen/qwen3-vl-plus',
  'deepseek/deepseek-v4-flash-vision-exp',
  'deepseek/deepseek-v4.1-flash',
  'deepseek/deepseek-v4-pro',
  'qwen/qwen3.8-flash',
  'qwen/qwen4-max',
  'zai-org/glm-5.4',
  'zai-org/glm-5.3-flash',
  'moonshotai/kimi-k3.1-pro',
  'minimax/minimax-m4',
];

function compatModelEntry(id: string): TutorModel {
  const shortLabel = id.includes('/') ? id.split('/').slice(1).join('/') : id;
  const isVision = /vl|vision|omni|4o|gemini/i.test(id);
  return {
    id,
    label: shortLabel,
    description: isVision ? '多模态 · 支持文字与图表讲解' : '通用讲解模型',
    reasoningEfforts: ['low', 'medium', 'high'],
    speeds: ['auto', 'standard'],
    documentation: '',
    snapshots: [],
  };
}

/** Metadata only; does not run billable inference or return account/owner details. */
export async function discoverTutorModels(
  key: string,
  send: typeof fetch = fetch,
  options?: { baseUrl?: string; defaultModel?: string },
): Promise<TutorModelDiscovery> {
  const unavailable = (message: string): TutorModelDiscovery => ({ status: 'unavailable', models: [], message });
  if (!key) return unavailable('管理员尚未配置模型 API 密钥，暂无法查询模型。');
  const customBase = options?.baseUrl?.trim().replace(/\/+$/, '');
  const endpoint = customBase ? `${customBase}/models` : 'https://api.openai.com/v1/models';
  try {
    const response = await send(endpoint, {
      method: 'GET',
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return unavailable(response.status === 401 || response.status === 403
      ? '模型列表查询受限，暂无法核实权限；仍可尝试已授权的模型。'
      : '模型列表暂不可用，稍后可重新查询。');
    const data: unknown = await response.json();
    if (!data || typeof data !== 'object' || !('data' in data) || !Array.isArray(data.data)
      || !data.data.every(item => item && typeof item === 'object' && typeof item.id === 'string')) {
      return unavailable('模型列表响应无效，稍后可重新查询。');
    }
    const rawIds = data.data.map(item => item.id as string);
    if (!customBase) {
      const models = intersectTutorModels(rawIds);
      return models.length
        ? { status: 'ready', models, message: '已按本站 API 项目的模型列表筛选。' }
        : { status: 'empty', models: [], message: '本站 API 项目暂未列出兼容文字与图片讲解的模型。' };
    }
    const available = new Set(rawIds);
    const ordered: string[] = [];
    const defaultId = options?.defaultModel?.trim();
    if (defaultId && available.has(defaultId)) ordered.push(defaultId);
    for (const id of PREFERRED_COMPAT_MODELS) {
      if (available.has(id) && !ordered.includes(id)) ordered.push(id);
    }
    for (const id of rawIds) {
      if (!ordered.includes(id) && !/embed|rerank|tts|whisper|audio|image-gen/i.test(id)) {
        ordered.push(id);
      }
    }
    const models = ordered.slice(0, 30).map(compatModelEntry);
    return models.length
      ? { status: 'ready', models, message: '已从本站配置的模型接口读取可用模型。' }
      : { status: 'empty', models: [], message: '本站模型接口暂未返回可用模型。' };
  } catch {
    return unavailable('无法连接模型列表服务，稍后可重新查询。');
  }
}
