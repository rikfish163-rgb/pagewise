import { translate, type Locale } from './i18n.ts';

export type MultimodalPresetId =
  | 'derive_formula'
  | 'explain_diagram'
  | 'compare_concepts'
  | 'quiz_me'
  | 'save_figure_card';

export type MultimodalPreset = {
  id: MultimodalPresetId;
  label: string;
  shortLabel: string;
  kind: 'ask' | 'save';
  promptTemplate: string;
};

export const MULTIMODAL_CROP_PRESETS: readonly MultimodalPreset[] = [
  {
    id: 'derive_formula',
    label: '推导公式',
    shortLabel: '推导公式',
    kind: 'ask',
    promptTemplate: '请逐步推导框选区域中的公式或定理，解释每个符号的物理/数学含义、前提假设与易错边界。',
  },
  {
    id: 'explain_diagram',
    label: '解读图表',
    shortLabel: '解读图表',
    kind: 'ask',
    promptTemplate: '请逐元素解读这张图表/示意图的坐标轴、曲线变化或结构关系，用直观语言总结核心结论。',
  },
  {
    id: 'compare_concepts',
    label: '对比概念',
    shortLabel: '对比概念',
    kind: 'ask',
    promptTemplate: '请将框选内容与本讲义中容易混淆的相关概念做结构化对比辨析（定义、条件、适用场景与典型区别）。',
  },
  {
    id: 'quiz_me',
    label: '出 1 道自测题',
    shortLabel: '出 1 道自测题',
    kind: 'ask',
    promptTemplate: '请基于框选区域（第 {page} 页）出一道中等难度的期末自测题。先只给题目，等我作答后再逐步讲解。',
  },
  {
    id: 'save_figure_card',
    label: '存为图卡笔记',
    shortLabel: '存为图卡',
    kind: 'save',
    promptTemplate: '',
  },
] as const;

export function buildMultimodalPresetPrompt(
  presetId: Exclude<MultimodalPresetId, 'save_figure_card'>,
  page: number,
  locale: Locale = 'zh-CN',
): string {
  const preset = MULTIMODAL_CROP_PRESETS.find(item => item.id === presetId);
  if (!preset) return '';
  return translate(locale, preset.promptTemplate, { page });
}

export function buildFigureCardNoteContent({
  docTitle,
  page,
  sourceLink,
  imageUrl,
  rect,
  locale = 'zh-CN',
}: {
  docTitle: string;
  page: number;
  sourceLink: string;
  imageUrl?: string;
  rect?: readonly number[];
  locale?: Locale;
}): { title: string; text: string; tags: string[] } {
  const title = translate(locale, '{doc} · 第 {page} 页图卡', { doc: docTitle, page });
  const normalizedImageUrl = imageUrl && /^\/api\/study\/threads\/[0-9a-f-]{16,64}\/image$/i.test(imageUrl.trim())
    ? imageUrl.trim()
    : '';
  const imageAlt = locale === 'en' ? `Page ${page} figure card` : `第 ${page} 页图卡`;
  const imageBlock = normalizedImageUrl ? `![${imageAlt}](${normalizedImageUrl})` : '';
  const coords = !normalizedImageUrl && rect && rect.length === 4
    ? `(${Math.round(rect[0] * 100)}%, ${Math.round(rect[1] * 100)}% · ${Math.round(rect[2] * 100)}%×${Math.round(rect[3] * 100)}%)`
    : '';
  const blocks = [
    sourceLink,
    ...(imageBlock ? [imageBlock] : []),
    `## ${translate(locale, '图表 / 公式要点')}`,
    `- ${translate(locale, '来源位置')}：${translate(locale, '第 {0} 页', { 0: page })}${coords ? ` ${coords}` : ''}`,
    `- ${translate(locale, '核心结论')}：`,
    `- ${translate(locale, '符号 / 坐标说明')}：`,
    `## ${translate(locale, '自测提示')}`,
    `- ${translate(locale, '不看原图，试着复述它的推导或变化规律。')}`,
  ];
  return {
    title,
    text: blocks.join('\n\n'),
    tags: [translate(locale, '图卡'), translate(locale, '图表公式')],
  };
}
