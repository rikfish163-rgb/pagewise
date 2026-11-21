// Official text + image input models. Account-level model access is checked by OpenAI.
// https://developers.openai.com/api/docs/models/gpt-5.4-mini
// https://developers.openai.com/api/docs/models/gpt-5.4
export const REASONING_EFFORTS = ['none', 'low', 'medium', 'high', 'xhigh'] as const;
export type ReasoningEffort = typeof REASONING_EFFORTS[number];
export const TUTOR_MODELS = [
  { id: 'gpt-5.4-mini', label: 'GPT-5.4 mini', description: '更快，适合翻译与日常讲解', reasoningEfforts: REASONING_EFFORTS },
  { id: 'gpt-5.4', label: 'GPT-5.4', description: '更强，适合复杂推导与图表', reasoningEfforts: REASONING_EFFORTS },
] as const;
export type TutorModelId = typeof TUTOR_MODELS[number]['id'];
export type TutorSettings = { model: TutorModelId; reasoningEffort: ReasoningEffort };
export const DEFAULT_TUTOR_MODEL: TutorModelId = 'gpt-5.4-mini';
export const DEFAULT_REASONING_EFFORT: ReasoningEffort = 'low';

/** Omission preserves the original mini/low contract; malformed values never silently downgrade. */
export function resolveTutorSettings(input: { model?: unknown; reasoningEffort?: unknown }): TutorSettings {
  const model = input.model === undefined ? DEFAULT_TUTOR_MODEL : input.model;
  const configuration = TUTOR_MODELS.find(item => item.id === model);
  if (!configuration) throw new Error('请选择受支持的讲解模型。');
  const reasoningEffort = input.reasoningEffort === undefined ? DEFAULT_REASONING_EFFORT : input.reasoningEffort;
  if (!configuration.reasoningEfforts.some(effort => effort === reasoningEffort)) {
    throw new Error('请选择该模型支持的思考强度。');
  }
  return { model: configuration.id, reasoningEffort: reasoningEffort as ReasoningEffort };
}
