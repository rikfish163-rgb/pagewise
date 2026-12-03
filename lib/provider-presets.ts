import type { PersonalProtocol } from '../server/personal-api.ts';

export type AuthStyle = 'default' | 'bearer' | 'x-api-key';

export type ProviderEndpointVariant = {
  id: 'standard' | 'coding' | 'intl' | 'anthropic' | 'coding-intl' | 'coding-anthropic';
  label: string;
  base: string;
  protocol: PersonalProtocol;
  authStyle?: AuthStyle;
  note?: string;
};

export type ProviderPreset = {
  id: string;
  name: string;
  group: 'global' | 'china' | 'aggregator' | 'custom';
  base: string;
  protocol: PersonalProtocol;
  authStyle?: AuthStyle;
  suggestedModels: string[];
  badge?: string;
  note?: string;
  variants?: ProviderEndpointVariant[];
};

export type LocalGatewayPreset = {
  id: 'magpie' | 'cc-switch-responses' | 'cc-switch-chat' | 'cc-switch-anthropic' | 'custom-local';
  name: string;
  base: string;
  protocol: 'responses' | 'chat' | 'anthropic';
  authStyle: 'bearer' | 'x-api-key' | 'none';
  note: string;
};

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'openai',
    name: 'OpenAI (GPT)',
    group: 'global',
    base: 'https://api.openai.com/v1',
    protocol: 'responses',
    authStyle: 'default',
    suggestedModels: ['gpt-5.4', 'gpt-5.4-mini', 'o4-mini'],
    badge: '旗舰',
    note: '官方 OpenAI 接口，默认使用 Responses 协议，也可切换为 OpenAI Chat 兼容模式。',
    variants: [
      {
        id: 'standard',
        label: 'Responses（推荐）',
        base: 'https://api.openai.com/v1',
        protocol: 'responses',
        authStyle: 'default',
      },
      {
        id: 'intl',
        label: 'Chat Completions',
        base: 'https://api.openai.com/v1',
        protocol: 'chat',
        authStyle: 'default',
      },
    ],
  },
  {
    id: 'anthropic',
    name: 'Anthropic (Claude)',
    group: 'global',
    base: 'https://api.anthropic.com/v1',
    protocol: 'anthropic',
    authStyle: 'default',
    suggestedModels: ['claude-sonnet-4-5', 'claude-opus-4-5', 'claude-haiku-4-5'],
    badge: '旗舰',
    note: '原生 Anthropic Messages 协议，默认使用 x-api-key 认证。',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    group: 'global',
    base: 'https://generativelanguage.googleapis.com/v1beta',
    protocol: 'gemini',
    authStyle: 'default',
    suggestedModels: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    badge: '旗舰',
    note: '原生 Gemini REST 接口，支持长文档与视觉读图。',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    group: 'china',
    base: 'https://api.deepseek.com/v1',
    protocol: 'chat',
    authStyle: 'default',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    badge: '国产直连',
    note: '支持标准 OpenAI 兼容接口以及 Anthropic 协议路由。',
    variants: [
      {
        id: 'standard',
        label: '标准 OpenAI',
        base: 'https://api.deepseek.com/v1',
        protocol: 'chat',
        authStyle: 'default',
      },
      {
        id: 'anthropic',
        label: 'Anthropic 路由',
        base: 'https://api.deepseek.com/anthropic/v1',
        protocol: 'anthropic',
        authStyle: 'x-api-key',
        note: 'DeepSeek 官方 Anthropic 兼容入口。',
      },
    ],
  },
  {
    id: 'kimi',
    name: 'Kimi / Moonshot',
    group: 'china',
    base: 'https://api.moonshot.cn/v1',
    protocol: 'chat',
    authStyle: 'default',
    suggestedModels: ['kimi-k2.5', 'kimi-k2-thinking', 'moonshot-v1-128k'],
    badge: 'Coding Plan',
    note: '支持国内站、国际站及 Kimi Coding Plan 订阅专线。',
    variants: [
      {
        id: 'standard',
        label: '中国大陆标准',
        base: 'https://api.moonshot.cn/v1',
        protocol: 'chat',
        authStyle: 'default',
      },
      {
        id: 'intl',
        label: '国际站 Intl',
        base: 'https://api.moonshot.ai/v1',
        protocol: 'chat',
        authStyle: 'default',
      },
      {
        id: 'coding',
        label: 'Kimi Coding Plan',
        base: 'https://api.kimi.com/coding/v1',
        protocol: 'anthropic',
        authStyle: 'bearer',
        note: 'Kimi Coding Plan 专用地址，请使用 Coding 密钥（与开放平台余额独立）。',
      },
    ],
  },
  {
    id: 'qwen',
    name: '通义千问 / DashScope',
    group: 'china',
    base: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    protocol: 'chat',
    authStyle: 'default',
    suggestedModels: ['qwen3-max', 'qwen-plus', 'qwen-vl-max'],
    badge: 'Coding Plan',
    note: '阿里云百炼 DashScope，支持标准版、国际站与 Coding Plan。',
    variants: [
      {
        id: 'standard',
        label: '中国大陆标准',
        base: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        protocol: 'chat',
        authStyle: 'default',
      },
      {
        id: 'intl',
        label: '国际站 Intl',
        base: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
        protocol: 'chat',
        authStyle: 'default',
      },
      {
        id: 'coding',
        label: 'Coding Plan (Anthropic)',
        base: 'https://coding.dashscope.aliyuncs.com/apps/anthropic/v1',
        protocol: 'anthropic',
        authStyle: 'x-api-key',
        note: '百炼 Coding Plan 专用入口，密钥以 sk-sp- 开头（勿与普通 sk- 密钥混用）。',
      },
      {
        id: 'coding-intl',
        label: 'Coding Plan (OpenAI)',
        base: 'https://coding.dashscope.aliyuncs.com/v1',
        protocol: 'chat',
        authStyle: 'default',
        note: '百炼 Coding Plan OpenAI 兼容入口，需使用 sk-sp- 密钥。',
      },
    ],
  },
  {
    id: 'glm',
    name: '智谱 GLM',
    group: 'china',
    base: 'https://open.bigmodel.cn/api/paas/v4',
    protocol: 'chat',
    authStyle: 'default',
    suggestedModels: ['glm-4.7', 'glm-4.5-air', 'glm-4v-plus'],
    badge: 'Coding Plan',
    note: '支持智谱标准 API、GLM Coding Plan 与 Z.ai 国际站。',
    variants: [
      {
        id: 'standard',
        label: '标准 API',
        base: 'https://open.bigmodel.cn/api/paas/v4',
        protocol: 'chat',
        authStyle: 'default',
      },
      {
        id: 'coding',
        label: 'GLM Coding Plan',
        base: 'https://open.bigmodel.cn/api/coding/paas/v4',
        protocol: 'chat',
        authStyle: 'default',
        note: 'GLM Coding Plan 专用地址，请勿与普通按量密钥混用。',
      },
      {
        id: 'coding-anthropic',
        label: 'GLM Anthropic 路由',
        base: 'https://open.bigmodel.cn/api/anthropic/v1',
        protocol: 'anthropic',
        authStyle: 'x-api-key',
        note: '智谱 Anthropic 兼容入口。',
      },
      {
        id: 'intl',
        label: 'Z.ai 国际 Coding',
        base: 'https://api.z.ai/api/coding/paas/v4',
        protocol: 'chat',
        authStyle: 'default',
        note: 'Z.ai 国际站 GLM Coding Plan 地址。',
      },
    ],
  },
  {
    id: 'doubao',
    name: '豆包 / 火山方舟 Ark',
    group: 'china',
    base: 'https://ark.cn-beijing.volces.com/api/v3',
    protocol: 'chat',
    authStyle: 'default',
    suggestedModels: ['doubao-seed-1-6-250615', 'doubao-1-5-pro-32k'],
    badge: 'Coding Plan',
    note: '支持填写方舟推理接入点 ID（ep-...）或官方模型 ID。',
    variants: [
      {
        id: 'standard',
        label: '火山方舟标准',
        base: 'https://ark.cn-beijing.volces.com/api/v3',
        protocol: 'chat',
        authStyle: 'default',
      },
      {
        id: 'coding',
        label: 'Ark Coding Plan',
        base: 'https://ark.cn-beijing.volces.com/api/coding/v3',
        protocol: 'chat',
        authStyle: 'default',
        note: '火山方舟 Coding Plan OpenAI 兼容地址。',
      },
      {
        id: 'coding-anthropic',
        label: 'Ark Coding Anthropic',
        base: 'https://ark.cn-beijing.volces.com/api/coding/v1',
        protocol: 'anthropic',
        authStyle: 'x-api-key',
        note: '火山方舟 Coding Plan Anthropic 兼容地址。',
      },
    ],
  },
  {
    id: 'minimax',
    name: 'MiniMax',
    group: 'china',
    base: 'https://api.minimax.io/v1',
    protocol: 'chat',
    authStyle: 'default',
    suggestedModels: ['MiniMax-M2.5', 'MiniMax-M1'],
    badge: 'Token Plan',
    note: '支持标准 OpenAI 接口、中国大陆站与 Anthropic Token Plan。',
    variants: [
      {
        id: 'standard',
        label: '标准 OpenAI (Intl)',
        base: 'https://api.minimax.io/v1',
        protocol: 'chat',
        authStyle: 'default',
      },
      {
        id: 'intl',
        label: '中国大陆站',
        base: 'https://api.minimaxi.com/v1',
        protocol: 'chat',
        authStyle: 'default',
      },
      {
        id: 'coding',
        label: 'Anthropic Token Plan',
        base: 'https://api.minimax.io/anthropic/v1',
        protocol: 'anthropic',
        authStyle: 'bearer',
        note: 'MiniMax Token Plan Anthropic 兼容入口，默认使用 Bearer 认证。',
      },
    ],
  },
  {
    id: 'siliconflow',
    name: '硅基流动 SiliconFlow',
    group: 'aggregator',
    base: 'https://api.siliconflow.cn/v1',
    protocol: 'chat',
    authStyle: 'default',
    suggestedModels: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'],
    badge: '聚合',
    note: '托管 DeepSeek、Qwen、GLM 等主流开源模型。',
    variants: [
      {
        id: 'standard',
        label: '中国大陆',
        base: 'https://api.siliconflow.cn/v1',
        protocol: 'chat',
        authStyle: 'default',
      },
      {
        id: 'intl',
        label: '国际站',
        base: 'https://api.siliconflow.com/v1',
        protocol: 'chat',
        authStyle: 'default',
      },
    ],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    group: 'aggregator',
    base: 'https://openrouter.ai/api/v1',
    protocol: 'chat',
    authStyle: 'default',
    suggestedModels: ['anthropic/claude-sonnet-4.5', 'openai/gpt-5.4', 'google/gemini-2.5-pro'],
    badge: '聚合',
    note: '统一多厂商模型聚合路由，支持 OpenAI 与 Anthropic 格式。',
    variants: [
      {
        id: 'standard',
        label: 'OpenAI 兼容',
        base: 'https://openrouter.ai/api/v1',
        protocol: 'chat',
        authStyle: 'default',
      },
      {
        id: 'anthropic',
        label: 'Anthropic 兼容',
        base: 'https://openrouter.ai/api/v1',
        protocol: 'anthropic',
        authStyle: 'x-api-key',
      },
    ],
  },
  {
    id: 'custom',
    name: '自定义 HTTPS / Token Plan',
    group: 'custom',
    base: '',
    protocol: 'chat',
    authStyle: 'default',
    suggestedModels: [],
    badge: '自定义',
    note: '连接任意公网 HTTPS 兼容服务商、中转或企业 Token Plan。',
  },
];

export const LOCAL_GATEWAY_PRESETS: readonly LocalGatewayPreset[] = [
  {
    id: 'magpie',
    name: 'Magpie (:3425)',
    base: 'http://127.0.0.1:3425/v1',
    protocol: 'responses',
    authStyle: 'bearer',
    note: '在 Magpie 的「允许调用 magpie 的网页」中添加本站，再读取模型。',
  },
  {
    id: 'cc-switch-responses',
    name: 'CC-Switch Codex / Responses (:15721)',
    base: 'http://127.0.0.1:15721/v1',
    protocol: 'responses',
    authStyle: 'bearer',
    note: '连接本机 CC-Switch Codex / Responses 路由；若开启 VPN TUN 模式请绕过 127.0.0.1。',
  },
  {
    id: 'cc-switch-chat',
    name: 'CC-Switch OpenAI Chat (:15721)',
    base: 'http://127.0.0.1:15721/v1',
    protocol: 'chat',
    authStyle: 'bearer',
    note: '连接本机 CC-Switch OpenAI Chat 兼容代理；未设置本机密钥时可留空。',
  },
  {
    id: 'cc-switch-anthropic',
    name: 'CC-Switch Claude / Anthropic (:15721)',
    base: 'http://127.0.0.1:15721/v1',
    protocol: 'anthropic',
    authStyle: 'x-api-key',
    note: '连接本机 CC-Switch Claude / Anthropic 代理；若未开放模型列表可直接手填模型 ID。',
  },
  {
    id: 'custom-local',
    name: '自定义本机网关',
    base: 'http://127.0.0.1:11434/v1',
    protocol: 'chat',
    authStyle: 'none',
    note: '仅允许本机回环地址（127.0.0.1 / localhost / [::1]），如 Ollama 或自定义本地代理。',
  },
];

export const DEV_ALLOWED_PROVIDER_HOSTS: readonly string[] = [
  'api.openai.com',
  'api.anthropic.com',
  'api.deepseek.com',
  'openrouter.ai',
  'api.groq.com',
  'api.mistral.ai',
  'api.siliconflow.cn',
  'api.siliconflow.com',
  'dashscope.aliyuncs.com',
  'dashscope-intl.aliyuncs.com',
  'dashscope-us.aliyuncs.com',
  'coding.dashscope.aliyuncs.com',
  'coding-intl.dashscope.aliyuncs.com',
  'api.moonshot.cn',
  'api.moonshot.ai',
  'api.kimi.com',
  'api.kimi.ai',
  'open.bigmodel.cn',
  'api.z.ai',
  'ark.cn-beijing.volces.com',
  'api.minimax.io',
  'api.minimaxi.com',
  'api.minimax.chat',
  'anyrouter.top',
  'generativelanguage.googleapis.com',
];

export function findPresetForBase(base: string): ProviderPreset | undefined {
  let host: string;
  try {
    host = new URL(base).hostname.toLowerCase();
  } catch {
    return undefined;
  }
  for (const preset of PROVIDER_PRESETS) {
    if (preset.id === 'custom') continue;
    const candidates = [preset.base, ...(preset.variants ?? []).map((v) => v.base)];
    for (const candidate of candidates) {
      if (!candidate) continue;
      try {
        if (new URL(candidate).hostname.toLowerCase() === host) return preset;
      } catch {
        // ignore invalid candidate
      }
    }
  }
  return undefined;
}
