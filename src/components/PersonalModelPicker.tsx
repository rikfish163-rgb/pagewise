'use client';

import { useId } from 'react';
import ComposerModelPicker from './ComposerModelPicker';
import { useLocale } from './LocaleProvider';
import type { PublicProfile } from './PersonalApi';
import './personal-picker.css';

export default function PersonalModelPicker({ profile, model, choose, image }: {
  profile: PublicProfile;
  model: string;
  choose: (id: string) => void;
  image: boolean;
}) {
  const { t } = useLocale();
  const hintId = useId();
  const models = profile.models ?? [profile.model];
  const visionModels = profile.visionModels ?? (profile.vision ? [profile.model] : []);
  const capability = visionModels.includes(model) ? t('图片已验证')
    : image ? t('未验证看图，请在模型来源中测试此型号或切换模型。') : t('仅文字');

  return (
    <div className="personal-picker">
      <ComposerModelPicker label={t('本次提问使用的自带模型')} value={model} lowCredits={false} onChange={choose} describedBy={hintId}
        options={models.map(id => ({
          value: id,
          label: id,
          description: visionModels.includes(id) ? t('图片已验证') : t('仅文字'),
        }))}
      />
      <small id={hintId}>{t('{0} · 发送至 {1}', { 0: capability, 1: new URL(profile.base).host })}</small>
    </div>
  );
}
