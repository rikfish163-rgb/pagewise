import type { PersonalProtocol } from '../server/personal-api.ts';

export type AuthStyle = 'default' | 'bearer' | 'x-api-key';
export type ProviderGroup = 'login' | 'vendor' | 'thirdparty' | 'cloud' | 'custom';
export type ProviderRegion = 'cn' | 'intl';
export type ProviderOAuthSupport =
  | 'openrouter_pkce'
  | 'github_copilot_device'
  | 'xai_device'
  | 'kimi_device'
  | 'openai_codex_device'
  | 'qwen_device'
  | 'google_gemini_pkce'
  | 'anthropic_claude_paste'
  | 'deepseek_paste';

export type ProviderEndpointVariant = {
  id: string;
  label: string;
  base: string;
  protocol: PersonalProtocol;
  authStyle?: AuthStyle;
  region?: ProviderRegion;
  plan?: string;
  note?: string;
};

export type ProviderPreset = {
  id: string;
  name: string;
  group: ProviderGroup;
  base: string;
  protocol: PersonalProtocol;
  authStyle?: AuthStyle;
  suggestedModels: string[];
  aliases?: string[];
  iconColor?: string;
  websiteUrl?: string;
  oauthSupport?: ProviderOAuthSupport;
  oauthNote?: string;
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

/** Aligned directly with cc-switch v7 presetGroups.ts categories. */
export const PROVIDER_GROUP_LABELS: Record<ProviderGroup, string> = {
  login: '账号登录',
  vendor: '模型厂商',
  thirdparty: '第三方平台',
  cloud: '云服务商',
  custom: '自定义配置',
};

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    "id": "openai",
    "name": "OpenAI",
    "group": "vendor",
    "base": "https://api.openai.com/v1",
    "protocol": "responses",
    "suggestedModels": [
      "gpt-5.4",
      "gpt-5.4-mini",
      "o4-mini",
      "gpt-6.1-sol"
    ],
    "aliases": [
      "gpt",
      "chatgpt",
      "codex",
      "OpenAI API",
      "platform",
      "OpenAI Official"
    ],
    "iconColor": "#10a37f",
    "websiteUrl": "https://platform.openai.com",
    "oauthSupport": "openai_codex_device",
    "oauthNote": "支持 ChatGPT / Codex 官方设备码 OAuth 登录并自动刷新令牌。",
    "variants": [
      {
        "id": "v-0",
        "label": "Responses",
        "base": "https://api.openai.com/v1",
        "protocol": "responses"
      },
      {
        "id": "v-1",
        "label": "Anthropic",
        "base": "https://api.openai.com",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-2",
        "label": "OpenAI 兼容",
        "base": "https://api.openai.com/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "anthropic",
    "name": "Anthropic (Claude)",
    "group": "vendor",
    "base": "https://api.anthropic.com/v1",
    "protocol": "anthropic",
    "authStyle": "x-api-key",
    "suggestedModels": [
      "claude-sonnet-4-5",
      "claude-opus-4-5",
      "claude-haiku-4-5"
    ],
    "aliases": [
      "anthropic",
      "claude",
      "sonnet",
      "opus",
      "Claude Official"
    ],
    "iconColor": "#d97757",
    "websiteUrl": "https://console.anthropic.com",
    "oauthSupport": "anthropic_claude_paste",
    "oauthNote": "支持 Claude 官方 OAuth PKCE 授权码粘贴登录并自动刷新令牌。"
  },
  {
    "id": "gemini",
    "name": "Google Gemini",
    "group": "vendor",
    "base": "https://generativelanguage.googleapis.com/v1beta",
    "protocol": "gemini",
    "suggestedModels": [
      "gemini-2.5-pro",
      "gemini-2.5-flash",
      "gemini-3.8-flash",
      "gemini-4-carbon"
    ],
    "aliases": [
      "google",
      "gemini",
      "谷歌",
      "aistudio",
      "Gemini Native",
      "Gemini",
      "Google Official"
    ],
    "iconColor": "#4285f4",
    "websiteUrl": "https://aistudio.google.com",
    "oauthSupport": "google_gemini_pkce",
    "oauthNote": "支持 Google Gemini 官方 OAuth 一键授权并自动刷新访问令牌。",
    "variants": [
      {
        "id": "v-0",
        "label": "Gemini · generativelanguage.googleapis.com/v1beta",
        "base": "https://generativelanguage.googleapis.com/v1beta",
        "protocol": "gemini"
      },
      {
        "id": "v-1",
        "label": "Gemini · generativelanguage.googleapis.com",
        "base": "https://generativelanguage.googleapis.com",
        "protocol": "gemini"
      },
      {
        "id": "v-2",
        "label": "Gemini · generativelanguage.googleapis.com/v1beta/openai/v1",
        "base": "https://generativelanguage.googleapis.com/v1beta/openai/v1",
        "protocol": "gemini"
      }
    ]
  },
  {
    "id": "github-copilot",
    "name": "GitHub Copilot",
    "group": "login",
    "base": "https://api.githubcopilot.com",
    "protocol": "chat",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-4.1",
      "claude-sonnet-4",
      "gemini-2.5-pro",
      "claude-sonnet-5",
      "gpt-6-astra"
    ],
    "aliases": [
      "github",
      "copilot",
      "gh"
    ],
    "iconColor": "#24292f",
    "websiteUrl": "https://github.com/features/copilot",
    "oauthSupport": "github_copilot_device",
    "oauthNote": "支持 GitHub Copilot 官方设备码 OAuth（含 GitHub Enterprise 域）与会话令牌自动刷新。",
    "variants": [
      {
        "id": "v-0",
        "label": "OpenAI 兼容",
        "base": "https://api.githubcopilot.com",
        "protocol": "chat",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Anthropic",
        "base": "https://api.githubcopilot.com",
        "protocol": "anthropic"
      },
      {
        "id": "v-2",
        "label": "Responses",
        "base": "https://api.githubcopilot.com",
        "protocol": "responses"
      }
    ]
  },
  {
    "id": "xai",
    "name": "xAI (Grok)",
    "group": "vendor",
    "base": "https://api.x.ai/v1",
    "protocol": "responses",
    "suggestedModels": [
      "grok-3",
      "grok-3-mini",
      "grok-4.7"
    ],
    "aliases": [
      "xai",
      "grok",
      "xAI (Grok) OAuth"
    ],
    "iconColor": "#18181b",
    "websiteUrl": "https://x.ai",
    "oauthSupport": "xai_device",
    "oauthNote": "支持 xAI (Grok) 官方设备码 OAuth 登录与访问令牌自动刷新。",
    "variants": [
      {
        "id": "v-0",
        "label": "Responses",
        "base": "https://api.x.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-1",
        "label": "Anthropic",
        "base": "https://api.x.ai/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "deepseek",
    "name": "DeepSeek",
    "group": "vendor",
    "base": "https://api.deepseek.com/v1",
    "protocol": "chat",
    "suggestedModels": [
      "deepseek-chat",
      "deepseek-reasoner",
      "deepseek-flash"
    ],
    "aliases": [
      "ds",
      "深度求索"
    ],
    "iconColor": "#3b66f5",
    "websiteUrl": "https://platform.deepseek.com",
    "oauthSupport": "deepseek_paste",
    "oauthNote": "支持 DeepSeek 开放平台官方账号 OAuth 回调粘贴登录。",
    "variants": [
      {
        "id": "v-0",
        "label": "OpenAI 兼容",
        "base": "https://api.deepseek.com/v1",
        "protocol": "chat"
      },
      {
        "id": "v-1",
        "label": "Anthropic",
        "base": "https://api.deepseek.com/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-2",
        "label": "Responses",
        "base": "https://api.deepseek.com",
        "protocol": "responses"
      }
    ]
  },
  {
    "id": "kimi",
    "name": "Kimi / Moonshot",
    "group": "vendor",
    "base": "https://api.moonshot.cn/v1",
    "protocol": "chat",
    "suggestedModels": [
      "kimi-k2.5",
      "kimi-k2-thinking",
      "kimi-k3.1-pro",
      "kimi-for-coding",
      "kimi-k3"
    ],
    "aliases": [
      "kimi",
      "moonshot",
      "月之暗面",
      "Kimi",
      "Kimi Global",
      "Kimi For Coding",
      "Kimi For Coding Global"
    ],
    "iconColor": "#1c1e26",
    "websiteUrl": "https://platform.moonshot.cn",
    "oauthSupport": "kimi_device",
    "oauthNote": "支持 Kimi 国内站与海外站设备码 OAuth 登录与令牌自动刷新。",
    "variants": [
      {
        "id": "v-0",
        "label": "OpenAI 兼容",
        "base": "https://api.moonshot.cn/v1",
        "protocol": "chat"
      },
      {
        "id": "v-1",
        "label": "编程订阅 · 国内 (Anthropic) · api.kimi.com/coding/v1",
        "base": "https://api.kimi.com/coding/v1",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "cn",
        "plan": "coding"
      },
      {
        "id": "v-2",
        "label": "按量付费 · 国内 (Anthropic)",
        "base": "https://api.moonshot.cn/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "cn",
        "plan": "payg"
      },
      {
        "id": "v-3",
        "label": "按量付费 · 海外 (Anthropic)",
        "base": "https://api.moonshot.ai/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "intl",
        "plan": "payg"
      },
      {
        "id": "v-4",
        "label": "编程订阅 · 国内 (Anthropic) · api.kimi.com/coding",
        "base": "https://api.kimi.com/coding",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "cn",
        "plan": "coding"
      },
      {
        "id": "v-5",
        "label": "编程订阅 · 海外 (Anthropic) · api.kimi.ai/coding",
        "base": "https://api.kimi.ai/coding",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "intl",
        "plan": "coding"
      },
      {
        "id": "v-6",
        "label": "按量付费 · 国内 (Responses)",
        "base": "https://api.moonshot.cn/v1",
        "protocol": "responses",
        "region": "cn",
        "plan": "payg"
      },
      {
        "id": "v-7",
        "label": "按量付费 · 海外 (Responses)",
        "base": "https://api.moonshot.ai/v1",
        "protocol": "responses",
        "region": "intl",
        "plan": "payg"
      },
      {
        "id": "v-8",
        "label": "编程订阅 · 国内 (Responses)",
        "base": "https://api.kimi.com/coding/v1",
        "protocol": "responses",
        "region": "cn",
        "plan": "coding"
      },
      {
        "id": "v-9",
        "label": "编程订阅 · 海外 (Responses)",
        "base": "https://api.kimi.ai/coding/v1",
        "protocol": "responses",
        "region": "intl",
        "plan": "coding"
      },
      {
        "id": "v-10",
        "label": "按量付费 · 海外 (OpenAI 兼容)",
        "base": "https://api.moonshot.ai/v1",
        "protocol": "chat",
        "region": "intl",
        "plan": "payg"
      },
      {
        "id": "v-11",
        "label": "编程订阅 · 海外 (Anthropic) · api.kimi.ai/coding/v1",
        "base": "https://api.kimi.ai/coding/v1",
        "protocol": "anthropic",
        "region": "intl",
        "plan": "coding"
      },
      {
        "id": "v-12",
        "label": "编程订阅 · 国内 (OpenAI 兼容)",
        "base": "https://api.kimi.com/coding/v1",
        "protocol": "chat",
        "region": "cn",
        "plan": "coding"
      },
      {
        "id": "v-13",
        "label": "编程订阅 · 海外 (OpenAI 兼容)",
        "base": "https://api.kimi.ai/coding/v1",
        "protocol": "chat",
        "region": "intl",
        "plan": "coding"
      }
    ]
  },
  {
    "id": "qwen",
    "name": "通义千问 / DashScope",
    "group": "vendor",
    "base": "https://dashscope.aliyuncs.com/compatible-mode/v1",
    "protocol": "chat",
    "suggestedModels": [
      "qwen3-max",
      "qwen-plus",
      "qwen-vl-max",
      "qwen3.8-max"
    ],
    "aliases": [
      "qwen",
      "dashscope",
      "aliyun",
      "bailian",
      "通义",
      "千问",
      "百炼",
      "阿里",
      "千问AI平台",
      "千问AI平台 Coding Plan",
      "千问AI平台 Token Plan"
    ],
    "iconColor": "#6366f1",
    "websiteUrl": "https://bailian.console.aliyun.com",
    "oauthSupport": "qwen_device",
    "oauthNote": "支持通义千问 Qwen Code 官方设备码 OAuth 登录与自动刷新。",
    "variants": [
      {
        "id": "v-0",
        "label": "OpenAI 兼容",
        "base": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "protocol": "chat"
      },
      {
        "id": "v-1",
        "label": "Coding Plan (Anthropic) · coding.dashscope.aliyuncs.com/apps/anthropic/v1",
        "base": "https://coding.dashscope.aliyuncs.com/apps/anthropic/v1",
        "protocol": "anthropic",
        "authStyle": "x-api-key",
        "region": "cn",
        "plan": "codingPlan"
      },
      {
        "id": "v-2",
        "label": "按量付费 (Anthropic)",
        "base": "https://maas.qianwenaiapi.com/apps/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "payg"
      },
      {
        "id": "v-3",
        "label": "Coding Plan (Anthropic) · coding.dashscope.aliyuncs.com/apps/anthropic",
        "base": "https://coding.dashscope.aliyuncs.com/apps/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "codingPlan"
      },
      {
        "id": "v-4",
        "label": "Token Plan (Anthropic) · token-plan.maas.qianwenaiapi.com/apps/anthropic",
        "base": "https://token-plan.maas.qianwenaiapi.com/apps/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "tokenPlan"
      },
      {
        "id": "v-5",
        "label": "按量付费 (Responses)",
        "base": "https://maas.qianwenaiapi.com/compatible-mode/v1",
        "protocol": "responses",
        "plan": "payg"
      },
      {
        "id": "v-6",
        "label": "Token Plan (Responses)",
        "base": "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1",
        "protocol": "responses",
        "plan": "tokenPlan"
      },
      {
        "id": "v-7",
        "label": "按量付费 (OpenAI 兼容)",
        "base": "https://maas.qianwenaiapi.com/compatible-mode/v1",
        "protocol": "chat",
        "plan": "payg"
      },
      {
        "id": "v-8",
        "label": "Token Plan (Anthropic) · token-plan.maas.qianwenaiapi.com/apps/anthropic/v1",
        "base": "https://token-plan.maas.qianwenaiapi.com/apps/anthropic/v1",
        "protocol": "anthropic",
        "plan": "tokenPlan"
      }
    ]
  },
  {
    "id": "glm",
    "name": "智谱 GLM",
    "group": "vendor",
    "base": "https://open.bigmodel.cn/api/paas/v4",
    "protocol": "chat",
    "suggestedModels": [
      "glm-4.7",
      "glm-4.5-air",
      "glm-5.3"
    ],
    "aliases": [
      "glm",
      "zhipu",
      "bigmodel",
      "z.ai",
      "zp",
      "智谱",
      "Zhipu GLM",
      "chatglm",
      "Zhipu GLM en"
    ],
    "iconColor": "#2563eb",
    "websiteUrl": "https://open.bigmodel.cn",
    "variants": [
      {
        "id": "v-0",
        "label": "OpenAI 兼容",
        "base": "https://open.bigmodel.cn/api/paas/v4",
        "protocol": "chat"
      },
      {
        "id": "v-1",
        "label": "Coding Plan · 海外 (OpenAI 兼容)",
        "base": "https://api.z.ai/api/coding/paas/v4",
        "protocol": "chat",
        "region": "intl",
        "plan": "codingPlan"
      },
      {
        "id": "v-2",
        "label": "国内 (Anthropic)",
        "base": "https://open.bigmodel.cn/api/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "cn"
      },
      {
        "id": "v-3",
        "label": "海外 (Anthropic)",
        "base": "https://api.z.ai/api/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "intl"
      },
      {
        "id": "v-4",
        "label": "国内 (Responses)",
        "base": "https://open.bigmodel.cn/api/v1",
        "protocol": "responses",
        "region": "cn"
      },
      {
        "id": "v-5",
        "label": "海外 (Responses)",
        "base": "https://api.z.ai/api/v1",
        "protocol": "responses",
        "region": "intl"
      },
      {
        "id": "v-6",
        "label": "国内 (OpenAI 兼容)",
        "base": "https://open.bigmodel.cn/api/coding/paas/v4",
        "protocol": "chat",
        "region": "cn"
      }
    ]
  },
  {
    "id": "doubao",
    "name": "火山引擎 / 豆包",
    "group": "vendor",
    "base": "https://ark.cn-beijing.volces.com/api/v3",
    "protocol": "chat",
    "suggestedModels": [
      "doubao-seed-1-6-250615",
      "doubao-1-5-pro-32k",
      "ark-code-latest",
      "doubao-seed-2-1-pro-260915"
    ],
    "aliases": [
      "doubao",
      "volcengine",
      "ark",
      "byteplus",
      "火山",
      "豆包",
      "方舟",
      "字节",
      "火山 Agent Plan",
      "火山 Coding Plan",
      "BytePlus",
      "Volcengine Doubao"
    ],
    "iconColor": "#0ea5e9",
    "websiteUrl": "https://console.volcengine.com/ark",
    "variants": [
      {
        "id": "v-0",
        "label": "OpenAI 兼容 · ark.cn-beijing.volces.com/api/v3",
        "base": "https://ark.cn-beijing.volces.com/api/v3",
        "protocol": "chat"
      },
      {
        "id": "v-1",
        "label": "Agent Plan (Anthropic)",
        "base": "https://ark.cn-beijing.volces.com/api/plan",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "agentPlan"
      },
      {
        "id": "v-2",
        "label": "Coding Plan (Anthropic)",
        "base": "https://ark.cn-beijing.volces.com/api/coding",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "codingPlan"
      },
      {
        "id": "v-3",
        "label": "Anthropic",
        "base": "https://ark.ap-southeast.bytepluses.com/api/coding",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-4",
        "label": "按量付费 (Anthropic)",
        "base": "https://ark.cn-beijing.volces.com/api/compatible",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "payg"
      },
      {
        "id": "v-5",
        "label": "Agent Plan (Responses)",
        "base": "https://ark.cn-beijing.volces.com/api/plan/v3",
        "protocol": "responses",
        "plan": "agentPlan"
      },
      {
        "id": "v-6",
        "label": "Coding Plan (Responses)",
        "base": "https://ark.cn-beijing.volces.com/api/coding/v3",
        "protocol": "responses",
        "plan": "codingPlan"
      },
      {
        "id": "v-7",
        "label": "Responses",
        "base": "https://ark.ap-southeast.bytepluses.com/api/coding/v3",
        "protocol": "responses"
      },
      {
        "id": "v-8",
        "label": "按量付费 (Responses)",
        "base": "https://ark.cn-beijing.volces.com/api/v3",
        "protocol": "responses",
        "plan": "payg"
      },
      {
        "id": "v-9",
        "label": "Agent Plan (OpenAI 兼容)",
        "base": "https://ark.cn-beijing.volces.com/api/plan/v3",
        "protocol": "chat",
        "plan": "agentPlan"
      },
      {
        "id": "v-10",
        "label": "Coding Plan (OpenAI 兼容)",
        "base": "https://ark.cn-beijing.volces.com/api/coding/v3",
        "protocol": "chat",
        "plan": "codingPlan"
      },
      {
        "id": "v-11",
        "label": "OpenAI 兼容 · ark.ap-southeast.bytepluses.com/api/coding/v3",
        "base": "https://ark.ap-southeast.bytepluses.com/api/coding/v3",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "minimax",
    "name": "MiniMax",
    "group": "vendor",
    "base": "https://api.minimax.io/v1",
    "protocol": "chat",
    "suggestedModels": [
      "MiniMax-M2.5",
      "MiniMax-M1",
      "MiniMax-M4"
    ],
    "aliases": [
      "minimaxi",
      "海螺",
      "MiniMax en"
    ],
    "iconColor": "#e11d48",
    "websiteUrl": "https://platform.minimaxi.com",
    "variants": [
      {
        "id": "v-0",
        "label": "OpenAI 兼容",
        "base": "https://api.minimax.io/v1",
        "protocol": "chat"
      },
      {
        "id": "v-1",
        "label": "Token Plan · 海外 (Anthropic)",
        "base": "https://api.minimax.io/anthropic/v1",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "intl",
        "plan": "tokenPlan"
      },
      {
        "id": "v-2",
        "label": "国内 (Anthropic)",
        "base": "https://api.minimax.cn/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "cn"
      },
      {
        "id": "v-3",
        "label": "海外 (Anthropic)",
        "base": "https://api.minimax.io/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "intl"
      },
      {
        "id": "v-4",
        "label": "国内 (Responses)",
        "base": "https://api.minimax.cn/v1",
        "protocol": "responses",
        "region": "cn"
      },
      {
        "id": "v-5",
        "label": "海外 (Responses)",
        "base": "https://api.minimax.io/v1",
        "protocol": "responses",
        "region": "intl"
      },
      {
        "id": "v-6",
        "label": "国内 (OpenAI 兼容)",
        "base": "https://api.minimax.cn/v1",
        "protocol": "chat",
        "region": "cn"
      }
    ]
  },
  {
    "id": "openrouter",
    "name": "OpenRouter",
    "group": "thirdparty",
    "base": "https://openrouter.ai/api/v1",
    "protocol": "chat",
    "suggestedModels": [
      "anthropic/claude-sonnet-4.5",
      "openai/gpt-5.4",
      "google/gemini-2.5-pro",
      "anthropic/claude-sonnet-5.5",
      "openai/gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "aliases": [
      "or"
    ],
    "iconColor": "#334155",
    "websiteUrl": "https://openrouter.ai",
    "oauthSupport": "openrouter_pkce",
    "oauthNote": "支持官方 Web OAuth PKCE 一键授权，无需手动复制 API Key。",
    "variants": [
      {
        "id": "v-0",
        "label": "OpenAI 兼容",
        "base": "https://openrouter.ai/api/v1",
        "protocol": "chat"
      },
      {
        "id": "v-1",
        "label": "Anthropic · openrouter.ai/api",
        "base": "https://openrouter.ai/api",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-2",
        "label": "Responses",
        "base": "https://openrouter.ai/api/v1",
        "protocol": "responses"
      },
      {
        "id": "v-3",
        "label": "Gemini",
        "base": "https://openrouter.ai/api",
        "protocol": "gemini"
      },
      {
        "id": "v-4",
        "label": "Anthropic · openrouter.ai/api/v1",
        "base": "https://openrouter.ai/api/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "siliconflow",
    "name": "硅基流动 SiliconFlow",
    "group": "thirdparty",
    "base": "https://api.siliconflow.cn/v1",
    "protocol": "chat",
    "suggestedModels": [
      "deepseek-ai/DeepSeek-V3",
      "Qwen/Qwen2.5-72B-Instruct",
      "deepseek-ai/DeepSeek-V4-Flash",
      "MiniMaxAI/MiniMax-M3",
      "moonshotai/Kimi-K3"
    ],
    "aliases": [
      "siliconflow",
      "sf",
      "硅基流动",
      "SiliconFlow",
      "SiliconFlow en"
    ],
    "iconColor": "#7c3aed",
    "websiteUrl": "https://siliconflow.cn",
    "variants": [
      {
        "id": "v-0",
        "label": "OpenAI 兼容",
        "base": "https://api.siliconflow.cn/v1",
        "protocol": "chat"
      },
      {
        "id": "v-1",
        "label": "国内 (Anthropic)",
        "base": "https://api.siliconflow.cn",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "cn"
      },
      {
        "id": "v-2",
        "label": "海外 (Anthropic)",
        "base": "https://api.siliconflow.com",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "intl"
      },
      {
        "id": "v-3",
        "label": "海外 (OpenAI 兼容)",
        "base": "https://api.siliconflow.com/v1",
        "protocol": "chat",
        "region": "intl"
      }
    ]
  },
  {
    "id": "ppio",
    "name": "PPIO 派欧云",
    "group": "thirdparty",
    "base": "https://api.ppinfra.com/openai/v1",
    "protocol": "chat",
    "suggestedModels": [
      "deepseek/deepseek-v4.1-flash",
      "qwen/qwen3-vl-plus"
    ],
    "aliases": [
      "ppio",
      "ppinfra",
      "派欧",
      "PPIO"
    ],
    "iconColor": "#0d9488",
    "websiteUrl": "https://ppio.com",
    "variants": [
      {
        "id": "v-0",
        "label": "OpenAI 兼容 · api.ppinfra.com/openai/v1",
        "base": "https://api.ppinfra.com/openai/v1",
        "protocol": "chat"
      },
      {
        "id": "v-1",
        "label": "Anthropic",
        "base": "https://api.ppio.com/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-2",
        "label": "OpenAI 兼容 · api.ppio.com/openai/v1",
        "base": "https://api.ppio.com/openai/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "bedrock",
    "name": "AWS Bedrock",
    "group": "cloud",
    "base": "https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1",
    "protocol": "chat",
    "authStyle": "bearer",
    "suggestedModels": [
      "anthropic.claude-sonnet-4-5-20250929-v1:0",
      "global.anthropic.claude-opus-5",
      "anthropic.claude-opus-5"
    ],
    "aliases": [
      "aws",
      "bedrock",
      "amazon",
      "亚马逊",
      "AWS Bedrock (AKSK)",
      "AWS Bedrock (API Key)"
    ],
    "iconColor": "#ff9900",
    "websiteUrl": "https://aws.amazon.com/bedrock",
    "variants": [
      {
        "id": "v-0",
        "label": "OpenAI 兼容 · bedrock-runtime.us-east-1.amazonaws.com/openai/v1",
        "base": "https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1",
        "protocol": "chat",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "OpenAI 兼容 · bedrock-runtime.us-west-2.amazonaws.com",
        "base": "https://bedrock-runtime.us-west-2.amazonaws.com",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "tokenplus",
    "name": "TokenPlus",
    "group": "thirdparty",
    "base": "https://api.tokenplus.cn",
    "protocol": "anthropic",
    "authStyle": "x-api-key",
    "suggestedModels": [
      "deepseek/deepseek-v4.1-flash-1017"
    ],
    "websiteUrl": "https://www.tokenplus.cn/",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.tokenplus.cn",
        "protocol": "anthropic",
        "authStyle": "x-api-key"
      },
      {
        "id": "v-1",
        "label": "OpenAI 兼容",
        "base": "https://api.tokenplus.cn/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "packycode",
    "name": "PackyCode",
    "group": "thirdparty",
    "base": "https://www.packyapi.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash",
      "claude-sonnet-5-5"
    ],
    "websiteUrl": "https://www.packyapi.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · www.packyapi.ai",
        "base": "https://www.packyapi.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://www.packyapi.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://www.packyapi.ai",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · www.packyapi.ai #4",
        "base": "https://www.packyapi.ai/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "apinebula",
    "name": "APINebula",
    "group": "thirdparty",
    "base": "https://apinebula.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://apinebula.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://apinebula.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://apinebula.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://apinebula.ai",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "OpenAI 兼容",
        "base": "https://apinebula.ai/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "aicodemirror",
    "name": "AICodeMirror",
    "group": "thirdparty",
    "base": "https://api.aicodemirror.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "iconColor": "#000000",
    "websiteUrl": "https://www.aicodemirror.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · api.aicodemirror.ai",
        "base": "https://api.aicodemirror.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.aicodemirror.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.aicodemirror.ai",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · api.aicodemirror.ai #4",
        "base": "https://api.aicodemirror.ai/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "patewayai",
    "name": "PatewayAI",
    "group": "thirdparty",
    "base": "https://api.pateway.ai",
    "protocol": "anthropic",
    "authStyle": "x-api-key",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://pateway.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.pateway.ai",
        "protocol": "anthropic",
        "authStyle": "x-api-key"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.pateway.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.pateway.ai",
        "protocol": "gemini"
      }
    ]
  },
  {
    "id": "modelflare",
    "name": "Modelflare",
    "group": "thirdparty",
    "base": "https://modelflare.dev",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://modelflare.dev",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://modelflare.dev",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://modelflare.dev/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://modelflare.dev",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "OpenAI 兼容",
        "base": "https://modelflare.dev/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "hao-ai",
    "name": "hao.ai",
    "group": "thirdparty",
    "base": "https://api.hao.ai/anthropic",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "openai/gpt-6.2-sol",
      "gemini-3.8-flash",
      "anthropic/claude-opus-5-5"
    ],
    "websiteUrl": "https://hao.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · api.hao.ai/anthropic",
        "base": "https://api.hao.ai/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.hao.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.hao.ai/gemini",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · api.hao.ai/anthropic/v1",
        "base": "https://api.hao.ai/anthropic/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "stringai",
    "name": "StringAI",
    "group": "thirdparty",
    "base": "https://www.string.ink",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://www.string.ink",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://www.string.ink",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://www.string.ink/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://www.string.ink",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "OpenAI 兼容",
        "base": "https://www.string.ink/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "fennoai",
    "name": "FennoAI",
    "group": "thirdparty",
    "base": "https://api.fenno.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3-flash-preview"
    ],
    "websiteUrl": "https://api.fenno.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.fenno.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.fenno.ai",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.fenno.ai",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "OpenAI 兼容",
        "base": "https://api.fenno.ai/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "runapi",
    "name": "RunAPI",
    "group": "thirdparty",
    "base": "https://runapi.host",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://runapi.host",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://runapi.host",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://runapi.host/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://runapi.host",
        "protocol": "gemini"
      }
    ]
  },
  {
    "id": "openmodel",
    "name": "OpenModel",
    "group": "thirdparty",
    "base": "https://api.openmodel.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-4-argon"
    ],
    "websiteUrl": "https://www.openmodel.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · api.openmodel.ai",
        "base": "https://api.openmodel.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.openmodel.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.openmodel.ai",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · api.openmodel.ai #4",
        "base": "https://api.openmodel.ai/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "grooroute-pro",
    "name": "GrooRoute Pro",
    "group": "thirdparty",
    "base": "https://grooroute.pro",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://grooroute.pro",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · grooroute.pro",
        "base": "https://grooroute.pro",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://grooroute.pro/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://grooroute.pro",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · grooroute.pro #4",
        "base": "https://grooroute.pro/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "buytoken",
    "name": "BuyToken",
    "group": "thirdparty",
    "base": "https://api.buytoken.work",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://buytoken.work",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · api.buytoken.work",
        "base": "https://api.buytoken.work",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.buytoken.work/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.buytoken.work",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · api.buytoken.work #4",
        "base": "https://api.buytoken.work/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "tokenfactory",
    "name": "TokenFactory",
    "group": "thirdparty",
    "base": "https://api.tokenfactory.cn/anthropic",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "glm-5.3"
    ],
    "aliases": [
      "词元工厂",
      "詞元工廠",
      "token",
      "factory"
    ],
    "websiteUrl": "https://tokenfactory.cn",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.tokenfactory.cn/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.tokenfactory.cn/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "OpenAI 兼容",
        "base": "https://api.tokenfactory.cn/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "fluxa-token-plan",
    "name": "FluxA Token Plan",
    "group": "thirdparty",
    "base": "https://api.baiduqianfan.ai/anthropic/tokenplan/team",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "deepseek-v4.1-flash",
      "deepseek-v4-flash-0731"
    ],
    "websiteUrl": "https://agentmarket.fluxapay.xyz/",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.baiduqianfan.ai/anthropic/tokenplan/team",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "OpenAI 兼容",
        "base": "https://api.baiduqianfan.ai/v2/tokenplan/team",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "sudocode",
    "name": "SudoCode",
    "group": "thirdparty",
    "base": "https://api.sudocode.chat",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "aliases": [
      "SudoCode.chat",
      "SudoCode.us"
    ],
    "websiteUrl": "https://sudocode.chat",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · api.sudocode.chat",
        "base": "https://api.sudocode.chat",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Anthropic · sudocode.us",
        "base": "https://sudocode.us",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-2",
        "label": "Responses · api.sudocode.chat",
        "base": "https://api.sudocode.chat/v1",
        "protocol": "responses"
      },
      {
        "id": "v-3",
        "label": "Responses · sudocode.us",
        "base": "https://sudocode.us/v1",
        "protocol": "responses"
      },
      {
        "id": "v-4",
        "label": "Gemini · api.sudocode.chat",
        "base": "https://api.sudocode.chat",
        "protocol": "gemini"
      },
      {
        "id": "v-5",
        "label": "Gemini · sudocode.us",
        "base": "https://sudocode.us",
        "protocol": "gemini"
      },
      {
        "id": "v-6",
        "label": "OpenAI 兼容 · api.sudocode.chat",
        "base": "https://api.sudocode.chat/v1",
        "protocol": "chat"
      },
      {
        "id": "v-7",
        "label": "OpenAI 兼容 · sudocode.us",
        "base": "https://sudocode.us/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "aigocode",
    "name": "AIGoCode",
    "group": "thirdparty",
    "base": "https://api.aigocode.dev",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash",
      "claude-fable-5-1"
    ],
    "iconColor": "#5B7FFF",
    "websiteUrl": "https://aigocode.net",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.aigocode.dev",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.aigocode.dev",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.aigocode.dev",
        "protocol": "gemini"
      }
    ]
  },
  {
    "id": "qiniu",
    "name": "Qiniu",
    "group": "thirdparty",
    "base": "https://api.qnaigc.com",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://s.qiniu.com/nMvAvy",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.qnaigc.com",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.qnaigc.com/bypass/openai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.qnaigc.com/bypass/vertex",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "OpenAI 兼容",
        "base": "https://api.qnaigc.com/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "aicoding",
    "name": "AICoding",
    "group": "thirdparty",
    "base": "https://api.aicoding.inc",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "iconColor": "#000000",
    "websiteUrl": "https://aicoding.inc",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.aicoding.inc",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.aicoding.inc",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.aicoding.inc",
        "protocol": "gemini"
      }
    ]
  },
  {
    "id": "subrouter",
    "name": "SubRouter",
    "group": "thirdparty",
    "base": "https://subrouter.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://subrouter.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://subrouter.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://subrouter.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://subrouter.ai/v1beta",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "OpenAI 兼容",
        "base": "https://subrouter.ai/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "ospreyai",
    "name": "OspreyAI",
    "group": "thirdparty",
    "base": "https://open.ospreyai.cn",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-4-argon"
    ],
    "websiteUrl": "https://open.ospreyai.cn",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · open.ospreyai.cn",
        "base": "https://open.ospreyai.cn",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://open.ospreyai.cn/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://open.ospreyai.cn",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · open.ospreyai.cn #4",
        "base": "https://open.ospreyai.cn/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "shengsuanyun",
    "name": "Shengsuanyun",
    "group": "thirdparty",
    "base": "https://router.shengsuanyun.com/api",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "anthropic/claude-sonnet-5.5",
      "openai/gpt-6.2-sol",
      "google/gemini-3.8-flash",
      "anthropic/claude-opus-5.5"
    ],
    "websiteUrl": "https://www.shengsuanyun.com/?from=CH_4HHXMRYF",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · router.shengsuanyun.com/api",
        "base": "https://router.shengsuanyun.com/api",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://router.shengsuanyun.com/api/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://router.shengsuanyun.com/api",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · router.shengsuanyun.com/api/v1",
        "base": "https://router.shengsuanyun.com/api/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "88api",
    "name": "88API",
    "group": "thirdparty",
    "base": "https://api.88api.net",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://88api.net",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · api.88api.net",
        "base": "https://api.88api.net",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.88api.net/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.88api.net",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · api.88api.net #4",
        "base": "https://api.88api.net/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "apikey-fun",
    "name": "APIKEY.FUN",
    "group": "thirdparty",
    "base": "https://api.apikey.fan",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://apikey.fan",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · api.apikey.fan",
        "base": "https://api.apikey.fan",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.apikey.fan/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.apikey.fan",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · api.apikey.fan #4",
        "base": "https://api.apikey.fan/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "9527code",
    "name": "9527CODE",
    "group": "thirdparty",
    "base": "https://9527.codes",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://9527.codes/register?channel=ccs",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · 9527.codes",
        "base": "https://9527.codes",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://9527.codes/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://9527.codes",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · 9527.codes #4",
        "base": "https://9527.codes/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "claudeapi",
    "name": "ClaudeAPI",
    "group": "thirdparty",
    "base": "https://gw.apito.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "claude-sonnet-4-5"
    ],
    "websiteUrl": "https://www.apito.ai"
  },
  {
    "id": "code0",
    "name": "Code0",
    "group": "thirdparty",
    "base": "https://code0.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://code0.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://code0.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://code0.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://code0.ai",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "OpenAI 兼容",
        "base": "https://code0.ai/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "teamorouter",
    "name": "TeamoRouter",
    "group": "thirdparty",
    "base": "https://api.teamorouter.com",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash",
      "claude-opus-5-5"
    ],
    "aliases": [
      "TeamoRouter Claude"
    ],
    "websiteUrl": "https://teamorouter.com",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · api.teamorouter.com",
        "base": "https://api.teamorouter.com",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.teamorouter.com/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.teamorouter.com",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "OpenAI 兼容",
        "base": "https://api.teamorouter.com/v1",
        "protocol": "chat"
      },
      {
        "id": "v-4",
        "label": "Anthropic · api.teamorouter.com #5",
        "base": "https://api.teamorouter.com/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "claudecn",
    "name": "ClaudeCN",
    "group": "thirdparty",
    "base": "https://claudecn.top",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol"
    ],
    "websiteUrl": "https://claudecn.top",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://claudecn.top",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://claudecn.top/v1",
        "protocol": "responses"
      }
    ]
  },
  {
    "id": "a6api",
    "name": "A6API",
    "group": "thirdparty",
    "base": "https://api.a6api.vip",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://www.a6api.vip",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.a6api.vip",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.a6api.vip/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.a6api.vip",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "OpenAI 兼容",
        "base": "https://api.a6api.vip/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "compshare",
    "name": "优云智算 Compshare",
    "group": "thirdparty",
    "base": "https://api.modelverse.cn",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "aliases": [
      "Compshare",
      "Compshare Coding Plan"
    ],
    "iconColor": "#000000",
    "websiteUrl": "https://www.compshare.cn",
    "variants": [
      {
        "id": "v-0",
        "label": "按量付费 (Anthropic) · api.modelverse.cn",
        "base": "https://api.modelverse.cn",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "payg"
      },
      {
        "id": "v-1",
        "label": "Coding Plan (Anthropic) · cp.compshare.cn",
        "base": "https://cp.compshare.cn",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "codingPlan"
      },
      {
        "id": "v-2",
        "label": "按量付费 (Responses)",
        "base": "https://api.modelverse.cn/v1",
        "protocol": "responses",
        "plan": "payg"
      },
      {
        "id": "v-3",
        "label": "Coding Plan (Responses)",
        "base": "https://cp.compshare.cn/v1",
        "protocol": "responses",
        "plan": "codingPlan"
      },
      {
        "id": "v-4",
        "label": "Gemini",
        "base": "https://api.modelverse.cn",
        "protocol": "gemini"
      },
      {
        "id": "v-5",
        "label": "按量付费 (Anthropic) · api.modelverse.cn #6",
        "base": "https://api.modelverse.cn/v1",
        "protocol": "anthropic",
        "plan": "payg"
      },
      {
        "id": "v-6",
        "label": "Coding Plan (Anthropic) · cp.compshare.cn #7",
        "base": "https://cp.compshare.cn/v1",
        "protocol": "anthropic",
        "plan": "codingPlan"
      }
    ]
  },
  {
    "id": "ccsub",
    "name": "CCSub",
    "group": "thirdparty",
    "base": "https://www.ccsub.net",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.5-flash"
    ],
    "websiteUrl": "https://www.ccsub.net",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://www.ccsub.net",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://www.ccsub.net/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://www.ccsub.net",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "OpenAI 兼容",
        "base": "https://www.ccsub.net/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "sssaicode",
    "name": "SSSAiCode",
    "group": "thirdparty",
    "base": "https://node-hk.sssaicodeapi.com/api",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "iconColor": "#000000",
    "websiteUrl": "https://sssaicodeapi.com",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · node-hk.sssaicodeapi.com/api",
        "base": "https://node-hk.sssaicodeapi.com/api",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://node-hk.sssaicodeapi.com/api/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://node-hk.sssaicodeapi.com/api",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · node-hk.sssaicodeapi.com/api/v1",
        "base": "https://node-hk.sssaicodeapi.com/api/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "soleapi",
    "name": "SoleAPI",
    "group": "thirdparty",
    "base": "https://soleapi.com",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash",
      "claude-opus-5-5"
    ],
    "websiteUrl": "https://soleapi.com",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · soleapi.com",
        "base": "https://soleapi.com",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://soleapi.com/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://soleapi.com",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · soleapi.com #4",
        "base": "https://soleapi.com/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "micu",
    "name": "Micu",
    "group": "thirdparty",
    "base": "https://www.micuapi.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash",
      "claude-fable-5-1"
    ],
    "iconColor": "#000000",
    "websiteUrl": "https://www.micuapi.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · www.micuapi.ai",
        "base": "https://www.micuapi.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://www.micuapi.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://www.micuapi.ai",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · www.micuapi.ai #4",
        "base": "https://www.micuapi.ai/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "rightcode",
    "name": "RightCode",
    "group": "thirdparty",
    "base": "https://www.rightapi.ai/claude",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol"
    ],
    "iconColor": "#E96B2C",
    "websiteUrl": "https://www.rightapi.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://www.rightapi.ai/claude",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://www.rightapi.ai/codex/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "OpenAI 兼容",
        "base": "https://www.rightapi.ai/codex/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "cubence",
    "name": "Cubence",
    "group": "thirdparty",
    "base": "https://api.cubence.com",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "iconColor": "#000000",
    "websiteUrl": "https://cubence.com",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · api.cubence.com",
        "base": "https://api.cubence.com",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.cubence.com/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.cubence.com",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · api.cubence.com #4",
        "base": "https://api.cubence.com/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "crazyrouter",
    "name": "CrazyRouter",
    "group": "thirdparty",
    "base": "https://cn.crazyrouter.com",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash",
      "claude-sonnet-5-5"
    ],
    "iconColor": "#000000",
    "websiteUrl": "https://www.crazyrouter.com",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · cn.crazyrouter.com",
        "base": "https://cn.crazyrouter.com",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://cn.crazyrouter.com/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://cn.crazyrouter.com",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · cn.crazyrouter.com #4",
        "base": "https://cn.crazyrouter.com/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "dmxapi",
    "name": "DMXAPI",
    "group": "thirdparty",
    "base": "https://www.dmxapi.cn",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://www.dmxapi.cn",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · www.dmxapi.cn",
        "base": "https://www.dmxapi.cn",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://www.dmxapi.cn/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://www.dmxapi.cn",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · www.dmxapi.cn #4",
        "base": "https://www.dmxapi.cn/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "xycai",
    "name": "XycAi",
    "group": "thirdparty",
    "base": "https://apicdn.xycai.us",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://xycai.us",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://apicdn.xycai.us",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://apicdn.xycai.us/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://apicdn.xycai.us",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "OpenAI 兼容",
        "base": "https://apicdn.xycai.us/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "alltokens",
    "name": "AllTokens",
    "group": "thirdparty",
    "base": "https://alltokens.cc",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "claude-sonnet-5.5",
      "gpt-6.2-sol",
      "gemini-3.8-flash",
      "gemini-3.8-flash-high"
    ],
    "aliases": [
      "AllTokens SI"
    ],
    "websiteUrl": "https://alltokens.cc",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · alltokens.cc",
        "base": "https://alltokens.cc",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Anthropic · alltokens.si",
        "base": "https://alltokens.si",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-2",
        "label": "Responses · alltokens.cc",
        "base": "https://alltokens.cc/v1",
        "protocol": "responses"
      },
      {
        "id": "v-3",
        "label": "Responses · alltokens.si",
        "base": "https://alltokens.si/v1",
        "protocol": "responses"
      },
      {
        "id": "v-4",
        "label": "Gemini · alltokens.cc",
        "base": "https://alltokens.cc",
        "protocol": "gemini"
      },
      {
        "id": "v-5",
        "label": "Gemini · alltokens.si",
        "base": "https://alltokens.si",
        "protocol": "gemini"
      },
      {
        "id": "v-6",
        "label": "OpenAI 兼容 · alltokens.cc",
        "base": "https://alltokens.cc/v1",
        "protocol": "chat"
      },
      {
        "id": "v-7",
        "label": "OpenAI 兼容 · alltokens.si",
        "base": "https://alltokens.si/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "apione",
    "name": "APIONE",
    "group": "thirdparty",
    "base": "https://api.apione.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://apione.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.apione.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.apione.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.apione.ai",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "OpenAI 兼容",
        "base": "https://api.apione.ai/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "fastaitoken",
    "name": "FastAIToken",
    "group": "thirdparty",
    "base": "https://www.fastaitoken.com",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://www.fastaitoken.com",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://www.fastaitoken.com",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://www.fastaitoken.com/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://www.fastaitoken.com",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "OpenAI 兼容",
        "base": "https://www.fastaitoken.com/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "tu-zi",
    "name": "Tu-zi",
    "group": "thirdparty",
    "base": "https://api.tu-zi.com",
    "protocol": "anthropic",
    "authStyle": "x-api-key",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "aliases": [
      "兔子",
      "兔子api",
      "tuzi"
    ],
    "websiteUrl": "https://api.tu-zi.com",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · api.tu-zi.com",
        "base": "https://api.tu-zi.com",
        "protocol": "anthropic",
        "authStyle": "x-api-key"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.tu-zi.com/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.tu-zi.com",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · api.tu-zi.com #4",
        "base": "https://api.tu-zi.com/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "amux",
    "name": "Amux",
    "group": "thirdparty",
    "base": "https://api.amux.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol"
    ],
    "websiteUrl": "https://amux.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.amux.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.amux.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "OpenAI 兼容",
        "base": "https://api.amux.ai/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "atlascloud",
    "name": "AtlasCloud",
    "group": "thirdparty",
    "base": "https://api.atlascloud.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "zai-org/glm-5.3"
    ],
    "websiteUrl": "https://www.atlascloud.ai/console/coding-plan",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.atlascloud.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "OpenAI 兼容",
        "base": "https://api.atlascloud.ai/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "soshow",
    "name": "Soshow",
    "group": "thirdparty",
    "base": "https://maas.so-show.com",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "claude-sonnet-5",
      "claude-opus-5"
    ],
    "websiteUrl": "https://aimarket.so-show.com",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · maas.so-show.com",
        "base": "https://maas.so-show.com",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://maas.so-show.com/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Anthropic · maas.so-show.com #3",
        "base": "https://maas.so-show.com/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "opencode",
    "name": "OpenCode",
    "group": "thirdparty",
    "base": "https://opencode.ai/zen/go",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "deepseek-v4.1-flash",
      "claude-sonnet-5-5",
      "glm-5.3",
      "gpt-6.2-sol"
    ],
    "aliases": [
      "OpenCode Go",
      "OpenCode Zen"
    ],
    "iconColor": "#211E1E",
    "websiteUrl": "https://opencode.ai/go",
    "variants": [
      {
        "id": "v-0",
        "label": "编程订阅 (Anthropic)",
        "base": "https://opencode.ai/zen/go",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "coding"
      },
      {
        "id": "v-1",
        "label": "按量付费 (Anthropic)",
        "base": "https://opencode.ai/zen",
        "protocol": "anthropic",
        "authStyle": "x-api-key",
        "plan": "payg"
      },
      {
        "id": "v-2",
        "label": "编程订阅 (OpenAI 兼容)",
        "base": "https://opencode.ai/zen/go/v1",
        "protocol": "chat",
        "plan": "coding"
      },
      {
        "id": "v-3",
        "label": "按量付费 (Responses)",
        "base": "https://opencode.ai/zen/v1",
        "protocol": "responses",
        "plan": "payg"
      }
    ]
  },
  {
    "id": "tencent",
    "name": "腾讯云 Tencent Cloud",
    "group": "vendor",
    "base": "https://api.lkeap.cloud.tencent.com/plan/anthropic",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "tc-code-latest",
      "auto",
      "hy3"
    ],
    "aliases": [
      "Tencent Token Plan",
      "腾讯",
      "混元",
      "hunyuan",
      "Tencent Token Plan (Intl)",
      "Tencent Token Plan Enterprise Pro",
      "Tencent Token Plan Enterprise Pro (Intl)",
      "Tencent Token Plan Enterprise Lite",
      "Tencent Token Plan Enterprise Lite (Intl)",
      "Tencent Hunyuan"
    ],
    "iconColor": "#0052D9",
    "websiteUrl": "https://cloud.tencent.com/product/tokenhub",
    "variants": [
      {
        "id": "v-0",
        "label": "Token Plan · 国内 (Anthropic)",
        "base": "https://api.lkeap.cloud.tencent.com/plan/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "cn",
        "plan": "tokenPlan"
      },
      {
        "id": "v-1",
        "label": "Token Plan · 海外 (Anthropic)",
        "base": "https://tokenhub-intl.tencentcloudmaas.com/plan/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "intl",
        "plan": "tokenPlan"
      },
      {
        "id": "v-2",
        "label": "企业 Pro · 国内 (Anthropic)",
        "base": "https://tokenhub.tencentmaas.com/plan/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "cn",
        "plan": "enterprisePro"
      },
      {
        "id": "v-3",
        "label": "按量付费 · 国内 (Responses)",
        "base": "https://tokenhub.tencentmaas.com/v1",
        "protocol": "responses",
        "region": "cn",
        "plan": "payg"
      },
      {
        "id": "v-4",
        "label": "Token Plan · 国内 (OpenAI 兼容)",
        "base": "https://api.lkeap.cloud.tencent.com/plan/v3",
        "protocol": "chat",
        "region": "cn",
        "plan": "tokenPlan"
      },
      {
        "id": "v-5",
        "label": "Token Plan · 海外 (OpenAI 兼容)",
        "base": "https://tokenhub-intl.tencentcloudmaas.com/plan/v3",
        "protocol": "chat",
        "region": "intl",
        "plan": "tokenPlan"
      },
      {
        "id": "v-6",
        "label": "企业 Pro · 国内 (OpenAI 兼容)",
        "base": "https://tokenhub.tencentmaas.com/plan/v3",
        "protocol": "chat",
        "region": "cn",
        "plan": "enterprisePro"
      }
    ]
  },
  {
    "id": "qianfan",
    "name": "百度千帆 Baidu Qianfan",
    "group": "vendor",
    "base": "https://qianfan.baidubce.com/anthropic/coding",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "qianfan-code-latest",
      "deepseek-v4-flash"
    ],
    "aliases": [
      "Baidu Qianfan Coding Plan",
      "百度",
      "千帆",
      "文心",
      "Baidu Qianfan Token Plan",
      "Baidu Qianfan"
    ],
    "iconColor": "#2932E1",
    "websiteUrl": "https://cloud.baidu.com/product/qianfan_modelbuilder",
    "variants": [
      {
        "id": "v-0",
        "label": "Coding Plan (Anthropic)",
        "base": "https://qianfan.baidubce.com/anthropic/coding",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "codingPlan"
      },
      {
        "id": "v-1",
        "label": "Token Plan (Anthropic)",
        "base": "https://qianfan.baidubce.com/anthropic/tokenplan/personal",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "tokenPlan"
      },
      {
        "id": "v-2",
        "label": "按量付费 (Responses)",
        "base": "https://qianfan.baidubce.com/v2",
        "protocol": "responses",
        "plan": "payg"
      },
      {
        "id": "v-3",
        "label": "Coding Plan (OpenAI 兼容)",
        "base": "https://qianfan.baidubce.com/v2/coding",
        "protocol": "chat",
        "plan": "codingPlan"
      },
      {
        "id": "v-4",
        "label": "Token Plan (OpenAI 兼容)",
        "base": "https://qianfan.baidubce.com/v2/tokenplan/personal",
        "protocol": "chat",
        "plan": "tokenPlan"
      }
    ]
  },
  {
    "id": "astron",
    "name": "讯飞星辰 Astron",
    "group": "vendor",
    "base": "https://maas-api.cn-huabei-1.xf-yun.com/anthropic",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "spark-x2.6",
      "astron-code-latest"
    ],
    "aliases": [
      "Astron MaaS",
      "讯飞",
      "星火",
      "星辰",
      "spark",
      "xfyun",
      "iflytek",
      "Astron Coding Plan"
    ],
    "websiteUrl": "https://maas.xfyun.cn",
    "variants": [
      {
        "id": "v-0",
        "label": "按量付费 (Anthropic)",
        "base": "https://maas-api.cn-huabei-1.xf-yun.com/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "payg"
      },
      {
        "id": "v-1",
        "label": "Coding Plan (Anthropic)",
        "base": "https://maas-coding-api.cn-huabei-1.xf-yun.com/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "codingPlan"
      },
      {
        "id": "v-2",
        "label": "Responses",
        "base": "https://maas-coding-api.cn-huabei-1.xf-yun.com/v1",
        "protocol": "responses"
      }
    ]
  },
  {
    "id": "qwencloud",
    "name": "QwenCloud",
    "group": "vendor",
    "base": "https://ap-southeast-1.maas.qwencloudapi.com/apps/anthropic",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "qwen3.8-max",
      "qwen3.7-plus"
    ],
    "aliases": [
      "通义",
      "阿里",
      "qwen",
      "QwenCloud For Coding",
      "QwenCloud Token Plan"
    ],
    "iconColor": "#6336E7",
    "websiteUrl": "https://home.qwencloud.com/?utm_content=g_20000002974",
    "variants": [
      {
        "id": "v-0",
        "label": "按量付费 (Anthropic) · ap-southeast-1.maas.qwencloudapi.com/apps/anthropic",
        "base": "https://ap-southeast-1.maas.qwencloudapi.com/apps/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "payg"
      },
      {
        "id": "v-1",
        "label": "编程订阅 (Anthropic) · coding-intl.dashscope.aliyuncs.com/apps/anthropic",
        "base": "https://coding-intl.dashscope.aliyuncs.com/apps/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "coding"
      },
      {
        "id": "v-2",
        "label": "Token Plan (Anthropic) · token-plan.maas.qwencloudapi.com/apps/anthropic",
        "base": "https://token-plan.maas.qwencloudapi.com/apps/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "tokenPlan"
      },
      {
        "id": "v-3",
        "label": "按量付费 (Responses)",
        "base": "https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1",
        "protocol": "responses",
        "plan": "payg"
      },
      {
        "id": "v-4",
        "label": "编程订阅 (OpenAI 兼容)",
        "base": "https://coding-intl.dashscope.aliyuncs.com/v1",
        "protocol": "chat",
        "plan": "coding"
      },
      {
        "id": "v-5",
        "label": "Token Plan (Responses)",
        "base": "https://token-plan.maas.qwencloudapi.com/compatible-mode/v1",
        "protocol": "responses",
        "plan": "tokenPlan"
      },
      {
        "id": "v-6",
        "label": "按量付费 (OpenAI 兼容)",
        "base": "https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1",
        "protocol": "chat",
        "plan": "payg"
      },
      {
        "id": "v-7",
        "label": "编程订阅 (Anthropic) · coding-intl.dashscope.aliyuncs.com/apps/anthropic/v1",
        "base": "https://coding-intl.dashscope.aliyuncs.com/apps/anthropic/v1",
        "protocol": "anthropic",
        "plan": "coding"
      },
      {
        "id": "v-8",
        "label": "Token Plan (Anthropic) · token-plan.maas.qwencloudapi.com/apps/anthropic/v1",
        "base": "https://token-plan.maas.qwencloudapi.com/apps/anthropic/v1",
        "protocol": "anthropic",
        "plan": "tokenPlan"
      },
      {
        "id": "v-9",
        "label": "按量付费 (Anthropic) · ap-southeast-1.maas.qwencloudapi.com/apps/anthropic/v1",
        "base": "https://ap-southeast-1.maas.qwencloudapi.com/apps/anthropic/v1",
        "protocol": "anthropic",
        "plan": "payg"
      }
    ]
  },
  {
    "id": "stepfun",
    "name": "阶跃星辰 StepFun",
    "group": "vendor",
    "base": "https://api.stepfun.com/step_plan",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "step-5-preview",
      "step-3.5-flash-2603",
      "step-3.7-flash",
      "step-3.5-flash"
    ],
    "aliases": [
      "StepFun",
      "阶跃星辰",
      "StepFun en",
      "StepFun API",
      "StepFun API en",
      "StepFun Step Plan"
    ],
    "iconColor": "#16D6D2",
    "websiteUrl": "https://platform.stepfun.com/step-plan",
    "variants": [
      {
        "id": "v-0",
        "label": "国内 (Anthropic)",
        "base": "https://api.stepfun.com/step_plan",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "cn"
      },
      {
        "id": "v-1",
        "label": "海外 (Anthropic)",
        "base": "https://api.stepfun.ai/step_plan",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "intl"
      },
      {
        "id": "v-2",
        "label": "按量付费 · 国内 (Responses)",
        "base": "https://api.stepfun.com/v1",
        "protocol": "responses",
        "region": "cn",
        "plan": "payg"
      },
      {
        "id": "v-3",
        "label": "按量付费 · 海外 (Responses)",
        "base": "https://api.stepfun.ai/v1",
        "protocol": "responses",
        "region": "intl",
        "plan": "payg"
      },
      {
        "id": "v-4",
        "label": "Step Plan · 国内 (OpenAI 兼容)",
        "base": "https://api.stepfun.com/step_plan/v1",
        "protocol": "chat",
        "region": "cn",
        "plan": "stepPlan"
      },
      {
        "id": "v-5",
        "label": "Step Plan · 海外 (OpenAI 兼容)",
        "base": "https://api.stepfun.ai/step_plan/v1",
        "protocol": "chat",
        "region": "intl",
        "plan": "stepPlan"
      }
    ]
  },
  {
    "id": "modelscope",
    "name": "ModelScope",
    "group": "thirdparty",
    "base": "https://api-inference.modelscope.cn",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "ZhipuAI/GLM-5.2"
    ],
    "aliases": [
      "魔搭"
    ],
    "iconColor": "#624AFF",
    "websiteUrl": "https://modelscope.cn",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api-inference.modelscope.cn",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "OpenAI 兼容",
        "base": "https://api-inference.modelscope.cn/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "streamlake",
    "name": "快手万擎 StreamLake",
    "group": "vendor",
    "base": "https://wanqing.streamlakeapi.com/api/gateway/v1/endpoints/kat-coder-pro-v2.5/claude-code-proxy",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "kat-coder-pro-v2.5"
    ],
    "aliases": [
      "StreamLake",
      "快手",
      "万擎",
      "vanchin",
      "kat-coder",
      "kwaikat",
      "StreamLake en"
    ],
    "websiteUrl": "https://www.streamlake.com",
    "variants": [
      {
        "id": "v-0",
        "label": "国内 (Anthropic)",
        "base": "https://wanqing.streamlakeapi.com/api/gateway/v1/endpoints/kat-coder-pro-v2.5/claude-code-proxy",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "cn"
      },
      {
        "id": "v-1",
        "label": "海外 (Anthropic)",
        "base": "https://vanchin.streamlake.ai/api/gateway/v1/endpoints/kat-coder-pro-v2.5/claude-code-proxy",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "region": "intl"
      },
      {
        "id": "v-2",
        "label": "国内 (Responses)",
        "base": "https://wanqing.streamlakeapi.com/api/gateway/v1/endpoints",
        "protocol": "responses",
        "region": "cn"
      },
      {
        "id": "v-3",
        "label": "海外 (Responses)",
        "base": "https://vanchin.streamlake.ai/api/gateway/v1/endpoints",
        "protocol": "responses",
        "region": "intl"
      },
      {
        "id": "v-4",
        "label": "国内 (OpenAI 兼容)",
        "base": "https://wanqing.streamlakeapi.com/api/gateway/v1/endpoints",
        "protocol": "chat",
        "region": "cn"
      },
      {
        "id": "v-5",
        "label": "海外 (OpenAI 兼容)",
        "base": "https://vanchin.streamlake.ai/api/gateway/v1/endpoints",
        "protocol": "chat",
        "region": "intl"
      }
    ]
  },
  {
    "id": "longcat",
    "name": "Longcat",
    "group": "vendor",
    "base": "https://api.longcat.chat/anthropic",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "LongCat-2.0"
    ],
    "aliases": [
      "美团"
    ],
    "iconColor": "#29E154",
    "websiteUrl": "https://longcat.chat/platform",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.longcat.chat/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.longcat.chat/openai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "OpenAI 兼容",
        "base": "https://api.longcat.chat/openai/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "xingchenagi",
    "name": "XingChenAGI",
    "group": "vendor",
    "base": "https://api-maas.teleai.com.cn",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "Xing4.1-Preview"
    ],
    "aliases": [
      "TeleAI",
      "天翼",
      "中国电信",
      "星辰",
      "xing",
      "telechat"
    ],
    "websiteUrl": "https://www.teleai.com.cn",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api-maas.teleai.com.cn",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api-maas.teleai.com.cn/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "OpenAI 兼容",
        "base": "https://api-maas.teleai.com.cn/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "bailing",
    "name": "BaiLing",
    "group": "vendor",
    "base": "https://api.ant-ling.com/anthropic",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "Ling-2.6-1T"
    ],
    "aliases": [
      "蚂蚁",
      "百灵",
      "ling"
    ],
    "websiteUrl": "https://developer.ant-ling.com/zh-CN/docs/",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.ant-ling.com/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "OpenAI 兼容",
        "base": "https://api.ant-ling.com/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "aihubmix",
    "name": "AiHubMix",
    "group": "thirdparty",
    "base": "https://aihubmix.com",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "claude-opus-5-5"
    ],
    "iconColor": "#006FFB",
    "websiteUrl": "https://aihubmix.com",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · aihubmix.com",
        "base": "https://aihubmix.com",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://aihubmix.com/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Anthropic · aihubmix.com #3",
        "base": "https://aihubmix.com/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "cherryin",
    "name": "CherryIN",
    "group": "thirdparty",
    "base": "https://open.cherryin.net",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "anthropic/claude-sonnet-5.5",
      "openai/gpt-6.2-sol",
      "google/gemini-3.8-flash",
      "anthropic/claude-opus-5.5"
    ],
    "websiteUrl": "https://open.cherryin.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · open.cherryin.net",
        "base": "https://open.cherryin.net",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://open.cherryin.net/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://open.cherryin.net",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · open.cherryin.net #4",
        "base": "https://open.cherryin.net/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "relaxycode",
    "name": "RelaxyCode",
    "group": "thirdparty",
    "base": "https://www.relaxycode.com",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol"
    ],
    "websiteUrl": "https://www.relaxycode.com",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://www.relaxycode.com",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://www.relaxycode.com/v1",
        "protocol": "responses"
      }
    ]
  },
  {
    "id": "e-flowcode",
    "name": "E-FlowCode",
    "group": "thirdparty",
    "base": "https://e-flowcode.cc",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "iconColor": "#000000",
    "websiteUrl": "https://e-flowcode.cc",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://e-flowcode.cc",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://e-flowcode.cc/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://e-flowcode.cc",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "OpenAI 兼容",
        "base": "https://e-flowcode.cc/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "therouter",
    "name": "TheRouter",
    "group": "thirdparty",
    "base": "https://api.therouter.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "anthropic/claude-sonnet-5-5",
      "openai/gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://therouter.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.therouter.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.therouter.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.therouter.ai",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "OpenAI 兼容",
        "base": "https://api.therouter.ai/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "baseten",
    "name": "Baseten",
    "group": "thirdparty",
    "base": "https://inference.baseten.co",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "zai-org/GLM-5.3"
    ],
    "websiteUrl": "https://www.baseten.co",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://inference.baseten.co",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "OpenAI 兼容",
        "base": "https://inference.baseten.co/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "novita-ai",
    "name": "Novita AI",
    "group": "thirdparty",
    "base": "https://api.novita.ai/anthropic",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "zai-org/glm-5.3"
    ],
    "iconColor": "#000000",
    "websiteUrl": "https://novita.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.novita.ai/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "OpenAI 兼容 · api.novita.ai/openai/v1",
        "base": "https://api.novita.ai/openai/v1",
        "protocol": "chat"
      },
      {
        "id": "v-2",
        "label": "OpenAI 兼容 · api.novita.ai/openai",
        "base": "https://api.novita.ai/openai",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "ollama-cloud",
    "name": "Ollama Cloud",
    "group": "cloud",
    "base": "https://ollama.com",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "glm-5.3"
    ],
    "websiteUrl": "https://ollama.com",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://ollama.com",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://ollama.com/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "OpenAI 兼容",
        "base": "https://ollama.com/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "meta-model-api",
    "name": "Meta Model API",
    "group": "vendor",
    "base": "https://api.meta.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "muse-wonder-1.0"
    ],
    "aliases": [
      "muse",
      "facebook"
    ],
    "websiteUrl": "https://dev.meta.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.meta.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.meta.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "OpenAI 兼容",
        "base": "https://api.meta.ai/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "deepinfra",
    "name": "DeepInfra",
    "group": "thirdparty",
    "base": "https://api.deepinfra.com/anthropic",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "deepseek-ai/DeepSeek-V4.1-Flash-1017"
    ],
    "aliases": [
      "deep",
      "infra"
    ],
    "websiteUrl": "https://deepinfra.com",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.deepinfra.com/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.deepinfra.com/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "OpenAI 兼容",
        "base": "https://api.deepinfra.com/v1/openai",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "vercel-ai-gateway",
    "name": "Vercel AI Gateway",
    "group": "thirdparty",
    "base": "https://ai-gateway.vercel.sh/claude-code",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "anthropic/claude-sonnet-5.5",
      "openai/gpt-6.2-sol",
      "anthropic/claude-opus-5.5"
    ],
    "websiteUrl": "https://vercel.com/ai-gateway",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://ai-gateway.vercel.sh/claude-code",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://ai-gateway.vercel.sh/codex/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "OpenAI 兼容",
        "base": "https://ai-gateway.vercel.sh/coding-agent/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "nebius-token-factory",
    "name": "Nebius Token Factory",
    "group": "thirdparty",
    "base": "https://api.tokenfactory.nebius.com",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "zai-org/GLM-5.3"
    ],
    "aliases": [
      "ai",
      "studio",
      "nbis"
    ],
    "websiteUrl": "https://nebius.com/token-factory",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.tokenfactory.nebius.com",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.tokenfactory.nebius.com/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "OpenAI 兼容",
        "base": "https://api.tokenfactory.nebius.com/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "clinepass",
    "name": "ClinePass",
    "group": "thirdparty",
    "base": "https://api.cline.bot/api/v1",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "cline-pass/kimi-k3.1-pro"
    ],
    "websiteUrl": "https://docs.cline.bot/getting-started/clinepass",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.cline.bot/api/v1",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "OpenAI 兼容",
        "base": "https://api.cline.bot/api/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "groq",
    "name": "Groq",
    "group": "thirdparty",
    "base": "https://api.groq.com/openai/v1",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "openai/gpt-oss-120b"
    ],
    "websiteUrl": "https://groq.com",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.groq.com/openai/v1",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "OpenAI 兼容",
        "base": "https://api.groq.com/openai/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "sambanova",
    "name": "SambaNova",
    "group": "cloud",
    "base": "https://api.sambanova.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "MiniMax-M3"
    ],
    "aliases": [
      "sambacloud"
    ],
    "websiteUrl": "https://sambanova.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.sambanova.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.sambanova.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "OpenAI 兼容",
        "base": "https://api.sambanova.ai/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "digitalocean",
    "name": "DigitalOcean",
    "group": "cloud",
    "base": "https://inference.do-ai.run",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "openai-gpt-6-1-sol",
      "glm-5.3"
    ],
    "aliases": [
      "gradient",
      "do",
      "digital",
      "ocean"
    ],
    "websiteUrl": "https://www.digitalocean.com/products/ai-platform",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://inference.do-ai.run",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://inference.do-ai.run/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "OpenAI 兼容",
        "base": "https://inference.do-ai.run/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "hugging-face",
    "name": "Hugging Face",
    "group": "thirdparty",
    "base": "https://router.huggingface.co",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "zai-org/GLM-5.3:baseten"
    ],
    "aliases": [
      "hf",
      "huggingface",
      "抱抱脸"
    ],
    "websiteUrl": "https://huggingface.co/inference/models",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://router.huggingface.co",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "OpenAI 兼容",
        "base": "https://router.huggingface.co/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "microsoft-foundry",
    "name": "Microsoft Foundry",
    "group": "cloud",
    "base": "https://your-resource.services.ai.azure.com/anthropic",
    "protocol": "anthropic",
    "suggestedModels": [
      "claude-opus-5-5"
    ],
    "aliases": [
      "azure",
      "微软",
      "ai",
      "foundry",
      "claude"
    ],
    "iconColor": "#0078D4",
    "websiteUrl": "https://azure.microsoft.com/en-us/products/ai-foundry"
  },
  {
    "id": "fireworks",
    "name": "Fireworks AI",
    "group": "cloud",
    "base": "https://api.fireworks.ai/inference",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "accounts/fireworks/models/glm-5p3"
    ],
    "websiteUrl": "https://fireworks.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.fireworks.ai/inference",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.fireworks.ai/inference/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "OpenAI 兼容",
        "base": "https://api.fireworks.ai/inference/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "mistral-ai",
    "name": "Mistral AI",
    "group": "vendor",
    "base": "https://api.mistral.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "mistral-large-4"
    ],
    "aliases": [
      "codestral",
      "la",
      "plateforme",
      "le",
      "chat",
      "vibe",
      "法国"
    ],
    "websiteUrl": "https://mistral.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.mistral.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "OpenAI 兼容",
        "base": "https://api.mistral.ai/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "cloudflare-ai-gateway",
    "name": "Cloudflare AI Gateway",
    "group": "cloud",
    "base": "https://gateway.ai.cloudflare.com/v1/YOUR_ACCOUNT_ID/default/openai",
    "protocol": "responses",
    "suggestedModels": [
      "claude-sonnet-5-5",
      "gpt-6.1-sol",
      "openai/gpt-6.1-sol"
    ],
    "aliases": [
      "cf",
      "aig",
      "workers",
      "ai"
    ],
    "websiteUrl": "https://developers.cloudflare.com/ai-gateway/",
    "variants": [
      {
        "id": "v-0",
        "label": "Responses",
        "base": "https://gateway.ai.cloudflare.com/v1/YOUR_ACCOUNT_ID/default/openai",
        "protocol": "responses"
      },
      {
        "id": "v-1",
        "label": "OpenAI 兼容",
        "base": "https://api.cloudflare.com/client/v4/accounts/YOUR_ACCOUNT_ID/ai/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "codex",
    "name": "Codex",
    "group": "login",
    "base": "https://chatgpt.com/backend-api/codex",
    "protocol": "anthropic",
    "suggestedModels": [
      "gpt-5.6-sol"
    ],
    "aliases": [
      "chatgpt",
      "openai",
      "gpt"
    ],
    "iconColor": "#000000",
    "websiteUrl": "https://openai.com/chatgpt/pricing"
  },
  {
    "id": "nvidia",
    "name": "Nvidia",
    "group": "thirdparty",
    "base": "https://integrate.api.nvidia.com",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "moonshotai/kimi-k2.6"
    ],
    "iconColor": "#000000",
    "websiteUrl": "https://build.nvidia.com",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://integrate.api.nvidia.com",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "OpenAI 兼容",
        "base": "https://integrate.api.nvidia.com/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "pipellm",
    "name": "PIPELLM",
    "group": "thirdparty",
    "base": "https://cc-api.pipellm.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "claude-opus-5-5",
      "gpt-6.2-sol"
    ],
    "websiteUrl": "https://code.pipellm.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://cc-api.pipellm.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://cc-api.pipellm.ai/v1",
        "protocol": "responses"
      }
    ]
  },
  {
    "id": "mimo",
    "name": "小米 MiMo",
    "group": "vendor",
    "base": "https://api.xiaomimimo.com/anthropic",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "mimo-v2.6-pro"
    ],
    "aliases": [
      "Xiaomi MiMo",
      "小米",
      "Xiaomi MiMo Token Plan (China)"
    ],
    "iconColor": "#000000",
    "websiteUrl": "https://platform.xiaomimimo.com",
    "variants": [
      {
        "id": "v-0",
        "label": "按量付费 (Anthropic)",
        "base": "https://api.xiaomimimo.com/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "payg"
      },
      {
        "id": "v-1",
        "label": "Token Plan (Anthropic)",
        "base": "https://token-plan-cn.xiaomimimo.com/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "tokenPlan"
      },
      {
        "id": "v-2",
        "label": "按量付费 (Responses)",
        "base": "https://api.xiaomimimo.com/v1",
        "protocol": "responses",
        "plan": "payg"
      },
      {
        "id": "v-3",
        "label": "Token Plan (Responses)",
        "base": "https://token-plan-cn.xiaomimimo.com/v1",
        "protocol": "responses",
        "plan": "tokenPlan"
      },
      {
        "id": "v-4",
        "label": "按量付费 (OpenAI 兼容)",
        "base": "https://api.xiaomimimo.com/v1",
        "protocol": "chat",
        "plan": "payg"
      },
      {
        "id": "v-5",
        "label": "Token Plan (OpenAI 兼容)",
        "base": "https://token-plan-cn.xiaomimimo.com/v1",
        "protocol": "chat",
        "plan": "tokenPlan"
      }
    ]
  },
  {
    "id": "jiekou-ai",
    "name": "JieKou AI",
    "group": "thirdparty",
    "base": "https://api.jiekou.ai/anthropic",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "claude-fable-5-1"
    ],
    "iconColor": "#000000",
    "websiteUrl": "https://jiekou.ai/#model-library",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.jiekou.ai/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "OpenAI 兼容",
        "base": "https://api.jiekou.ai/openai/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "aicodewith",
    "name": "AICodeWith",
    "group": "thirdparty",
    "base": "https://api.aicodewith.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-4-argon",
      "claude-sonnet-5-5"
    ],
    "iconColor": "#3A3B40",
    "websiteUrl": "https://aicodewith.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · api.aicodewith.ai",
        "base": "https://api.aicodewith.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.aicodewith.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.aicodewith.ai/gemini_cli",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · api.aicodewith.ai #4",
        "base": "https://api.aicodewith.ai/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "command-code",
    "name": "Command Code",
    "group": "thirdparty",
    "base": "https://api.commandcode.ai/provider",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "deepseek/deepseek-v4.1-flash"
    ],
    "websiteUrl": "https://commandcode.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://api.commandcode.ai/provider",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.commandcode.ai/provider/v1",
        "protocol": "responses"
      }
    ]
  },
  {
    "id": "moark",
    "name": "模力方舟",
    "group": "thirdparty",
    "base": "https://moark.com/anthropic",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "deepseek-v4.1-flash"
    ],
    "websiteUrl": "https://moark.com",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://moark.com/anthropic",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://moark.com/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "OpenAI 兼容",
        "base": "https://api.moark.com/v1",
        "protocol": "chat"
      }
    ]
  },
  {
    "id": "soruxgpt",
    "name": "SoruxGPT",
    "group": "thirdparty",
    "base": "https://ai.soruxgpt.com",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-4-argon"
    ],
    "aliases": [
      "SoruxGPT Coding Plan"
    ],
    "websiteUrl": "https://ai.soruxgpt.com",
    "variants": [
      {
        "id": "v-0",
        "label": "按量付费 (Anthropic)",
        "base": "https://ai.soruxgpt.com",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "payg"
      },
      {
        "id": "v-1",
        "label": "Coding Plan (Anthropic)",
        "base": "https://app.soruxgpt.com/api/cc",
        "protocol": "anthropic",
        "authStyle": "bearer",
        "plan": "codingPlan"
      },
      {
        "id": "v-2",
        "label": "按量付费 (Responses)",
        "base": "https://ai.soruxgpt.com/v1",
        "protocol": "responses",
        "plan": "payg"
      },
      {
        "id": "v-3",
        "label": "Coding Plan (Responses)",
        "base": "https://app.soruxgpt.com/api/codex",
        "protocol": "responses",
        "plan": "codingPlan"
      },
      {
        "id": "v-4",
        "label": "Gemini",
        "base": "https://ai.soruxgpt.com",
        "protocol": "gemini"
      },
      {
        "id": "v-5",
        "label": "Anthropic",
        "base": "https://ai.soruxgpt.com/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "ikuncode",
    "name": "IKunCode",
    "group": "thirdparty",
    "base": "https://api.ikuncode.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-4-argon"
    ],
    "websiteUrl": "https://api.ikuncode.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · api.ikuncode.ai",
        "base": "https://api.ikuncode.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.ikuncode.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.ikuncode.ai",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · api.ikuncode.ai #4",
        "base": "https://api.ikuncode.ai/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "runtoken",
    "name": "RunToken",
    "group": "thirdparty",
    "base": "https://www.runtoken.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-4-argon"
    ],
    "websiteUrl": "https://www.runtoken.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · www.runtoken.ai",
        "base": "https://www.runtoken.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://www.runtoken.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://www.runtoken.ai",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · www.runtoken.ai #4",
        "base": "https://www.runtoken.ai/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "botcf",
    "name": "BotCF",
    "group": "thirdparty",
    "base": "https://botcf.com",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol"
    ],
    "websiteUrl": "https://botcf.com",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · botcf.com",
        "base": "https://botcf.com",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://botcf.com/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Anthropic · botcf.com #3",
        "base": "https://botcf.com/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "yylx",
    "name": "YYLX",
    "group": "thirdparty",
    "base": "https://app.yylx.io",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "aliases": [
      "鱼鱼连线",
      "yylx.io"
    ],
    "websiteUrl": "https://yylx.io",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · app.yylx.io",
        "base": "https://app.yylx.io",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://app.yylx.io/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://app.yylx.io",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · app.yylx.io #4",
        "base": "https://app.yylx.io/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "tokenflux",
    "name": "TokenFlux",
    "group": "thirdparty",
    "base": "https://tokenflux.com",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-3.8-flash"
    ],
    "websiteUrl": "https://tokenflux.com",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · tokenflux.com",
        "base": "https://tokenflux.com",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://tokenflux.com/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://tokenflux.com",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · tokenflux.com #4",
        "base": "https://tokenflux.com/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "nekocode",
    "name": "NekoCode",
    "group": "thirdparty",
    "base": "https://nekoapi.ai",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "claude-opus-5-5"
    ],
    "websiteUrl": "https://nekoapi.ai",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · nekoapi.ai",
        "base": "https://nekoapi.ai",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://nekoapi.ai/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Anthropic · nekoapi.ai #3",
        "base": "https://nekoapi.ai/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "aicoming",
    "name": "AIComing",
    "group": "thirdparty",
    "base": "https://api.aicoming.top",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "gpt-6.2-sol",
      "gemini-4-argon"
    ],
    "websiteUrl": "https://aicoming.top",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic · api.aicoming.top",
        "base": "https://api.aicoming.top",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://api.aicoming.top/v1",
        "protocol": "responses"
      },
      {
        "id": "v-2",
        "label": "Gemini",
        "base": "https://api.aicoming.top",
        "protocol": "gemini"
      },
      {
        "id": "v-3",
        "label": "Anthropic · api.aicoming.top #4",
        "base": "https://api.aicoming.top/v1",
        "protocol": "anthropic"
      }
    ]
  },
  {
    "id": "genesis",
    "name": "Genesis",
    "group": "thirdparty",
    "base": "https://token.moi.matrixorigin.cn",
    "protocol": "anthropic",
    "authStyle": "bearer",
    "suggestedModels": [
      "kimi-k3"
    ],
    "websiteUrl": "https://genesis.moi.matrixorigin.cn/taas/",
    "variants": [
      {
        "id": "v-0",
        "label": "Anthropic",
        "base": "https://token.moi.matrixorigin.cn",
        "protocol": "anthropic",
        "authStyle": "bearer"
      },
      {
        "id": "v-1",
        "label": "Responses",
        "base": "https://token.moi.matrixorigin.cn/v1",
        "protocol": "responses"
      }
    ]
  },
  {
    "id": "azure-openai",
    "name": "Azure OpenAI",
    "group": "cloud",
    "base": "https://your-resource.openai.azure.com/openai",
    "protocol": "responses",
    "suggestedModels": [
      "gpt-5.6-sol"
    ],
    "aliases": [
      "microsoft",
      "微软",
      "foundry"
    ],
    "iconColor": "#0078D4",
    "websiteUrl": "https://learn.microsoft.com/en-us/azure/ai-foundry/openai/how-to/codex"
  },
  {
    "id": "custom",
    "name": "自定义配置",
    "group": "custom",
    "base": "",
    "protocol": "chat",
    "authStyle": "default",
    "suggestedModels": [],
    "aliases": [
      "custom",
      "newapi",
      "oneapi",
      "relay",
      "proxy",
      "自定义",
      "中转"
    ],
    "note": "手动填写任意公网 HTTPS 请求地址、协议与 API Key。"
  }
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
    name: '自定义本机网关 (Ollama / LM Studio / vLLM)',
    base: 'http://127.0.0.1:11434/v1',
    protocol: 'chat',
    authStyle: 'none',
    note: '仅允许本机回环地址（127.0.0.1 / localhost / [::1]），支持 Ollama (:11434)、LM Studio (:1234)、llama.cpp / vLLM。',
  },
];

export const DEV_ALLOWED_PROVIDER_HOSTS: readonly string[] = [
  "9527.codes",
  "ai-gateway.vercel.sh",
  "ai.soruxgpt.com",
  "aihubmix.com",
  "alltokens.cc",
  "alltokens.si",
  "anyrouter.top",
  "chatgpt.com",
  "portal.qwen.ai",
  "ap-southeast-1.maas.qwencloudapi.com",
  "api-inference.modelscope.cn",
  "api-maas.teleai.com.cn",
  "api.88api.net",
  "api.a6api.vip",
  "api.aicodemirror.ai",
  "api.aicodewith.ai",
  "api.aicoding.inc",
  "api.aicoming.top",
  "api.aigocode.dev",
  "api.amux.ai",
  "api.ant-ling.com",
  "api.anthropic.com",
  "api.apikey.fan",
  "api.apione.ai",
  "api.atlascloud.ai",
  "api.baiduqianfan.ai",
  "api.buytoken.work",
  "api.cline.bot",
  "api.cloudflare.com",
  "api.commandcode.ai",
  "api.cubence.com",
  "api.deepinfra.com",
  "api.deepseek.com",
  "api.fenno.ai",
  "api.fireworks.ai",
  "api.githubcopilot.com",
  "api.groq.com",
  "api.hao.ai",
  "api.ikuncode.ai",
  "api.jiekou.ai",
  "api.kimi.ai",
  "api.kimi.com",
  "api.lkeap.cloud.tencent.com",
  "api.longcat.chat",
  "api.meta.ai",
  "api.minimax.cn",
  "api.minimax.io",
  "api.mistral.ai",
  "api.moark.com",
  "api.modelverse.cn",
  "api.moonshot.ai",
  "api.moonshot.cn",
  "api.novita.ai",
  "api.openai.com",
  "api.openmodel.ai",
  "api.pateway.ai",
  "api.ppinfra.com",
  "api.ppio.com",
  "api.qnaigc.com",
  "api.sambanova.ai",
  "api.siliconflow.cn",
  "api.siliconflow.com",
  "api.stepfun.ai",
  "api.stepfun.com",
  "api.sudocode.chat",
  "api.teamorouter.com",
  "api.therouter.ai",
  "api.tokenfactory.cn",
  "api.tokenfactory.nebius.com",
  "api.tokenplus.cn",
  "api.tu-zi.com",
  "api.x.ai",
  "api.xiaomimimo.com",
  "api.z.ai",
  "apicdn.xycai.us",
  "apinebula.ai",
  "app.soruxgpt.com",
  "app.yylx.io",
  "ark.ap-southeast.bytepluses.com",
  "ark.cn-beijing.volces.com",
  "bedrock-runtime.us-east-1.amazonaws.com",
  "bedrock-runtime.us-west-2.amazonaws.com",
  "botcf.com",
  "cc-api.pipellm.ai",
  "chatgpt.com",
  "claudecn.top",
  "cn.crazyrouter.com",
  "code0.ai",
  "coding-intl.dashscope.aliyuncs.com",
  "coding.dashscope.aliyuncs.com",
  "cp.compshare.cn",
  "dashscope.aliyuncs.com",
  "e-flowcode.cc",
  "gateway.ai.cloudflare.com",
  "generativelanguage.googleapis.com",
  "grooroute.pro",
  "gw.apito.ai",
  "inference.baseten.co",
  "inference.do-ai.run",
  "integrate.api.nvidia.com",
  "maas-api.cn-huabei-1.xf-yun.com",
  "maas-coding-api.cn-huabei-1.xf-yun.com",
  "maas.qianwenaiapi.com",
  "maas.so-show.com",
  "moark.com",
  "modelflare.dev",
  "nekoapi.ai",
  "node-hk.sssaicodeapi.com",
  "ollama.com",
  "open.bigmodel.cn",
  "open.cherryin.net",
  "open.ospreyai.cn",
  "opencode.ai",
  "openrouter.ai",
  "qianfan.baidubce.com",
  "router.huggingface.co",
  "router.shengsuanyun.com",
  "runapi.host",
  "soleapi.com",
  "subrouter.ai",
  "sudocode.us",
  "token-plan-cn.xiaomimimo.com",
  "token-plan.maas.qianwenaiapi.com",
  "token-plan.maas.qwencloudapi.com",
  "token.moi.matrixorigin.cn",
  "tokenflux.com",
  "tokenhub-intl.tencentcloudmaas.com",
  "tokenhub.tencentmaas.com",
  "vanchin.streamlake.ai",
  "wanqing.streamlakeapi.com",
  "www.ccsub.net",
  "www.dmxapi.cn",
  "www.fastaitoken.com",
  "www.micuapi.ai",
  "www.packyapi.ai",
  "www.relaxycode.com",
  "www.rightapi.ai",
  "www.runtoken.ai",
  "www.string.ink",
  "your-resource.openai.azure.com",
  "your-resource.services.ai.azure.com"
];

export function matchesProviderQuery(preset: ProviderPreset, rawQuery: string): boolean {
  const q = rawQuery.trim().toLocaleLowerCase();
  if (!q) return true;
  const parts = q.split(/\s+/).filter(Boolean);
  const haystacks = [
    preset.id,
    preset.name,
    preset.note ?? '',
    preset.base,
    preset.websiteUrl ?? '',
    ...(preset.aliases ?? []),
    ...(preset.variants ?? []).flatMap((variant) => [variant.label, variant.base, variant.note ?? '']),
  ]
    .join(' ')
    .toLocaleLowerCase();
  return parts.every((part) => haystacks.includes(part));
}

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
