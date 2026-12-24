/**
 * Memory v4 Pre-Tokenizer, Math/Symbol Alias Expander, FTS5 Query Builder,
 * and Reciprocal Rank Fusion (RRF) Merger.
 *
 * SQLite FTS5 unicode61 treats contiguous CJK runs as single tokens unless spaced.
 * This module pre-segments CJK bi/tri-grams, preserves technical 2-letter abbreviations
 * & math symbols via canonical aliases, and safely escapes FTS5 MATCH queries.
 */

export function normalizeConceptKey(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu, '');
}

const CJK_BOILERPLATE =
  /上下文|为什么|讲义|选区|内容|解释|翻译|中文|英文|原文|保留|公式|术语|直观|例子|结合|给出|这个|如果|已经|如何|理解|图中|中的|一下|继续|问题|回答|说明|以及|一个|我们|可以|进行|相关|请|并|的|是|与|和|或|把|成|了|它/g;

const EN_BOILERPLATE = new Set(
  (
    'the and with for from into onto about above below under over between among through during without within before after this that these those their them they its our your you are was were been being have has had does did not can could would should will may might must also than then when where what which why how all any each other same such more most some only very using used use based given following shown show shows figure figures table tables example examples please explain explanation describe description translate translation understand understanding give keep already original text content context selected selection question answer course lecture'
  ).split(' '),
);

const FTS_RESERVED = new Set(['and', 'or', 'not', 'near']);

/** Whitelisted 2-char technical abbreviations that should never be dropped as noise. */
export const SHORT_TECH_TERMS = new Set([
  'rc', 'rl', 'lc', 'kl', 'dp', 'fs', 'hz', 'db', 'ac', 'dc',
  'qr', 'lu', 'nn', 'ai', 'ml', 'io', 'os', 'ip', 'ci', 'cd',
]);

/** Bidirectional STEM abbreviation & mathematical symbol alias table. */
const SYMBOL_AND_ABBREV_ALIASES: ReadonlyArray<{
  patterns: readonly RegExp[];
  tokens: readonly string[];
  aliases: readonly string[];
}> = [
  {
    patterns: [/ω|\\omega\b/i, /角频率|angular\s+frequency/i],
    tokens: ['sym_omega', 'omega', '角频率', 'angular', 'frequency'],
    aliases: ['ω', '角频率', 'angular frequency'],
  },
  {
    patterns: [/∇|\\nabla\b/i, /梯度|散度|旋度|gradient/i],
    tokens: ['sym_nabla', 'nabla', 'gradient', '梯度', '散度', '旋度'],
    aliases: ['∇', '梯度', 'gradient'],
  },
  {
    patterns: [/∂|\\partial\b/i, /偏导|偏微分|partial\s+derivative/i],
    tokens: ['sym_partial', 'partial', '偏导', '偏微分'],
    aliases: ['∂', '偏导', 'partial derivative'],
  },
  {
    patterns: [/λ|\\lambda\b/i, /特征值|eigenvalue/i],
    tokens: ['sym_lambda', 'lambda', 'eigenvalue', '特征值'],
    aliases: ['λ', '特征值', 'eigenvalue'],
  },
  {
    patterns: [/∫|\\int\b/i, /积分|integral/i],
    tokens: ['sym_integral', 'integral', '积分'],
    aliases: ['∫', '积分', 'integral'],
  },
  {
    patterns: [/∑|\\sum\b/i, /求和|级数|summation/i],
    tokens: ['sym_sum', 'summation', '求和', '级数'],
    aliases: ['∑', '求和', 'summation'],
  },
  {
    patterns: [/\bdft\b/i, /离散傅里叶变换|discrete\s+fourier\s+transform|频域离散化/i],
    tokens: ['dft', 'discrete', 'fourier', 'transform', '离散傅里叶变换', '离散', '傅里叶', '频域离散化'],
    aliases: ['DFT', '离散傅里叶变换', 'discrete fourier transform'],
  },
  {
    patterns: [/\bfft\b/i, /快速傅里叶变换|fast\s+fourier\s+transform/i],
    tokens: ['fft', 'fast', 'fourier', 'transform', '快速傅里叶变换', '傅里叶'],
    aliases: ['FFT', '快速傅里叶变换'],
  },
  {
    patterns: [/\bdtft\b/i, /离散时间傅里叶变换/i],
    tokens: ['dtft', 'fourier', '离散时间傅里叶变换', '傅里叶'],
    aliases: ['DTFT', '离散时间傅里叶变换'],
  },
  {
    patterns: [/\bkl\b|kl散度|kullback/i, /相对熵|relative\s+entropy/i],
    tokens: ['kl', 'kullback', 'leibler', 'kl散度', '相对熵', 'relative', 'entropy'],
    aliases: ['KL', 'KL散度', '相对熵'],
  },
  {
    patterns: [/\bsvd\b/i, /奇异值分解|singular\s+value\s+decomposition/i],
    tokens: ['svd', 'singular', '奇异值分解', '奇异值'],
    aliases: ['SVD', '奇异值分解'],
  },
  {
    patterns: [/\bpca\b/i, /主成分分析|principal\s+component\s+analysis/i],
    tokens: ['pca', 'principal', '主成分分析', '主成分'],
    aliases: ['PCA', '主成分分析'],
  },
  {
    patterns: [/\brc\b|rc电路/i, /时间常数|电阻电容/i],
    tokens: ['rc', 'rc电路', '电阻电容', '时间常数', 'resistor', 'capacitor'],
    aliases: ['RC', 'RC电路'],
  },
  {
    patterns: [/\bkcl\b/i, /基尔霍夫电流/i],
    tokens: ['kcl', 'kirchhoff', '基尔霍夫电流定律', '基尔霍夫'],
    aliases: ['KCL', '基尔霍夫电流定律'],
  },
  {
    patterns: [/\bkvl\b/i, /基尔霍夫电压/i],
    tokens: ['kvl', 'kirchhoff', '基尔霍夫电压定律', '基尔霍夫'],
    aliases: ['KVL', '基尔霍夫电压定律'],
  },
  {
    patterns: [/\blti\b/i, /线性时不变/i],
    tokens: ['lti', 'linear', 'invariant', '线性时不变'],
    aliases: ['LTI', '线性时不变'],
  },
  {
    patterns: [/\bnyquist\b|奈奎斯特/i, /混叠|aliasing|采样定理|采样频率/i],
    tokens: ['nyquist', 'aliasing', 'sampling', '奈奎斯特', '混叠', '采样定理', '采样频率'],
    aliases: ['Nyquist', '奈奎斯特', '混叠', '采样定理'],
  },
  {
    patterns: [/\bmle\b/i, /极大似然|maximum\s+likelihood/i],
    tokens: ['mle', 'likelihood', '极大似然估计', '极大似然'],
    aliases: ['MLE', '极大似然估计'],
  },
  {
    patterns: [/\bdp\b/i, /动态规划|dynamic\s+programming/i],
    tokens: ['dp', 'dynamic', 'programming', '动态规划'],
    aliases: ['DP', '动态规划'],
  },
];

/** Extracts automatic canonical aliases for a concept label or text snippet. */
export function extractConceptAliases(text: string): string[] {
  const result = new Set<string>();
  const trimmed = text.trim();
  if (!trimmed) return [];
  result.add(trimmed);
  for (const entry of SYMBOL_AND_ABBREV_ALIASES) {
    if (entry.patterns.some(pattern => pattern.test(trimmed))) {
      for (const alias of entry.aliases) result.add(alias);
    }
  }
  // Extract parenthetical abbreviations, e.g. "离散傅里叶变换（DFT）" -> "DFT", "离散傅里叶变换"
  for (const match of trimmed.matchAll(/[（(]\s*([A-Za-z][A-Za-z0-9_-]{1,15})\s*[）)]/g)) {
    if (match[1]) result.add(match[1]);
  }
  const strippedParens = trimmed.replace(/[（(][^）)]+[）)]/g, '').trim();
  if (strippedParens && strippedParens !== trimmed) result.add(strippedParens);
  return [...result];
}

/**
 * Extracts normalized, FTS5-friendly search tokens from CJK + English + math text.
 * Strips generic conversational boilerplate so prompts like "解释这个选区" produce [].
 */
export function extractMemoryTokens(text: string, extraAliases: readonly string[] = []): string[] {
  const combined = [text, ...extraAliases].filter(Boolean).join(' ');
  const normalized = combined.normalize('NFKC').toLowerCase().trim();
  if (!normalized) return [];

  const tokens = new Set<string>();

  // 1. Expand known STEM symbols and abbreviations before stripping punctuation.
  for (const entry of SYMBOL_AND_ABBREV_ALIASES) {
    if (entry.patterns.some(pattern => pattern.test(combined))) {
      for (const tok of entry.tokens) tokens.add(tok.toLowerCase());
    }
  }

  // 2. Strip generic boilerplate.
  const stripped = normalized.replace(CJK_BOILERPLATE, ' ');

  // 3. CJK runs -> whole run (<= 8 chars) + overlapping 2-grams and 3-grams.
  for (const run of stripped.match(/[\p{Script=Han}]+/gu) ?? []) {
    if (run.length >= 2 && run.length <= 8) tokens.add(run);
    for (let i = 0; i + 2 <= run.length; i++) tokens.add(run.slice(i, i + 2));
    for (let i = 0; i + 3 <= run.length; i++) tokens.add(run.slice(i, i + 3));
  }

  // 4. Latin / alphanumeric terms (3+ chars or whitelisted 2-char STEM terms).
  for (const word of stripped.match(/[a-z][a-z0-9_-]{1,}/g) ?? []) {
    if (EN_BOILERPLATE.has(word) || FTS_RESERVED.has(word)) continue;
    if (word.length >= 3 || SHORT_TECH_TERMS.has(word)) {
      tokens.add(word);
    }
  }

  return [...tokens];
}

/**
 * Produces the pre-tokenized whitespace-delimited string stored in `memory_search_docs.tokens`
 * and indexed by `memory_fts`.
 */
export function tokenizeForMemoryFts(text: string, extraAliases: readonly string[] = []): string {
  return extractMemoryTokens(text, extraAliases).join(' ').slice(0, 2400);
}

/**
 * Builds a safe SQLite FTS5 MATCH expression (`"tok1" OR "tok2" ...`).
 * Returns `null` when the query contains no meaningful concept tokens (abstains on generic prompts).
 */
export function buildFtsMatchQuery(text: string, maxTerms = 18): string | null {
  const tokens = extractMemoryTokens(text)
    .filter(tok => tok.length >= 2 && !FTS_RESERVED.has(tok))
    // Prefer longer, more specific anchors (3+ Han chars, full tech words, sym_*) first.
    .sort((a, b) => b.length - a.length)
    .slice(0, maxTerms);

  if (!tokens.length) return null;
  return tokens
    .map(tok => `"${tok.replace(/"/g, '""')}"`)
    .join(' OR ');
}

/* ==================== Reciprocal Rank Fusion (RRF) ==================== */

export type RrfChannelName = 'exact' | 'fts' | 'graph' | 'context';

export type RrfChannelInput = {
  channel: RrfChannelName;
  weight: number;
  /** Ordered candidate keys from best (rank 1) to worst. */
  keys: readonly string[];
};

export type RrfFusedCandidate = {
  key: string;
  score: number;
  channels: RrfChannelName[];
};

export const DEFAULT_RRF_K = 60;

/**
 * Reciprocal Rank Fusion:
 *   RRF(c) = sum_i ( w_i / (k + rank_i(c)) )
 */
export function fuseRrfChannels(
  channels: readonly RrfChannelInput[],
  k = DEFAULT_RRF_K,
): RrfFusedCandidate[] {
  const scores = new Map<string, { score: number; channels: Set<RrfChannelName> }>();

  for (const { channel, weight, keys } of channels) {
    if (!keys.length || weight <= 0) continue;
    const seenInChannel = new Set<string>();
    let rank = 0;
    for (const key of keys) {
      if (!key || seenInChannel.has(key)) continue;
      seenInChannel.add(key);
      rank++;
      const contribution = weight / (k + rank);
      const entry = scores.get(key) ?? { score: 0, channels: new Set<RrfChannelName>() };
      entry.score += contribution;
      entry.channels.add(channel);
      scores.set(key, entry);
    }
  }

  return [...scores.entries()]
    .map(([key, entry]) => ({
      key,
      score: entry.score,
      channels: [...entry.channels],
    }))
    .sort((a, b) => b.score - a.score || b.channels.length - a.channels.length || a.key.localeCompare(b.key));
}
