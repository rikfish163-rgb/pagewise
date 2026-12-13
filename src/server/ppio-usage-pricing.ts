// PPIO OpenAI-compatible usage pricing converted to USD per million tokens (CNY / 7.2).
// Reference rates verified Dec 2026: qwen/qwen3-vl-plus (1.008 / 10.038 CNY per 1M tokens).
const RATE_VERSION = '2026-12-13';
const CNY_PER_USD = 7.2;

type CnyRate = [inputCnyPerMillion: number, outputCnyPerMillion: number];

const PPIO_RATES: Record<string, CnyRate> = {
  'qwen/qwen3-vl-plus': [1.008, 10.038],
  'qwen/qwen3-vl-235b-a22b-instruct': [2.2, 8.8],
  'qwen/qwen2.5-vl-72b-instruct': [2.8, 8.4],
  'deepseek/deepseek-v3.2': [2.0, 3.0],
  'deepseek/deepseek-r1': [4.0, 16.0],
};

const DEFAULT_FALLBACK_RATE: CnyRate = [1.5, 10.0];

export function isPpioBaseUrl(baseUrl?: string): boolean {
  if (!baseUrl) return false;
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === 'api.ppio.com' || host.endsWith('.ppio.com') || host.endsWith('.ppinfra.com');
  } catch {
    return false;
  }
}

export function pricePpioUsage(
  model: string,
  usage: { inputTokens?: number; outputTokens?: number },
) {
  const { inputTokens, outputTokens } = usage;
  if (inputTokens == null || outputTokens == null || inputTokens < 0 || outputTokens < 0) {
    return undefined;
  }
  const normalized = model.trim().toLowerCase();
  const rate = PPIO_RATES[normalized]
    ?? Object.entries(PPIO_RATES).find(([k]) => normalized.includes(k))?.[1]
    ?? DEFAULT_FALLBACK_RATE;
  const cny = (inputTokens * rate[0] + outputTokens * rate[1]) / 1_000_000;
  const usd = cny / CNY_PER_USD;
  return {
    usd,
    tier: 'default' as const,
    model,
    rateVersion: RATE_VERSION,
    rates: {
      input: rate[0] / CNY_PER_USD,
      output: rate[1] / CNY_PER_USD,
      cached: (rate[0] / CNY_PER_USD) * 0.5,
      write30m: 0,
      write12h: 0,
    },
  };
}
