'use client';

import { BookOpen, CircleUserRound, LockKeyhole, Network, Sparkles, X } from 'lucide-react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { SiteAccount } from '../app/site-account';
import { getAgreementDocument, type AgreementKind } from '../lib/legal-agreements';
import { SPRING_GENTLE, SPRING_SNAPPY, resolveMotionTransition } from '../lib/motion-tokens';
import type { PasswordFormMode } from '../lib/password-form';
import styles from '../app/login/login.module.css';
import AmbientDustCanvas from './AmbientDustCanvas';
import EmailLoginForm from './EmailLoginForm';
import EmailPasswordForm from './EmailPasswordForm';
import LanguageSwitcher from './LanguageSwitcher';
import { useLocale } from './LocaleProvider';
import LumenRing from './LumenRing';
import MotionProvider from './MotionProvider';
import PagewiseLogo from './PagewiseLogo';
import PointerSpotlight from './PointerSpotlight';
import { SpringLayoutGroup, SpringPill } from './SpringPill';

const loginMethods = [
  { method: 'google', label: 'Google', logo: '/auth/google.png' },
  { method: 'github', label: 'GitHub', logo: '/auth/github.png' },
  { method: 'microsoft', label: 'Microsoft', logo: null },
  { method: 'linuxdo', label: 'LINUX DO', logo: null },
  { method: 'x', label: 'X', logo: null },
] as const;

type LoginMethodId = (typeof loginMethods)[number]['method'];

const SHOWCASE_SCENES = [
  { id: 'margin', label: '划词即解', caption: '选中任意公式，页边即时解惑并锚定原页' },
  { id: 'memory', label: '遗忘全接管', caption: '系统按遗忘曲线静默排期，无需手动建卡' },
  { id: 'graph', label: '星图自连', caption: '跨页概念与先修脉络自动织成知识星图' },
] as const;

type ShowcaseSceneIndex = 0 | 1 | 2;

function ProviderIcon({ method, logo }: { method: LoginMethodId; logo: string | null }) {
  if (logo) {
    return <Image className={styles.providerLogo} data-provider={method} src={logo} alt="" width={18} height={18} unoptimized />;
  }
  if (method === 'microsoft') {
    return (
      <svg className={styles.providerLogo} data-provider={method} viewBox="0 0 21 21" width={16} height={16} aria-hidden="true">
        <rect x="1" y="1" width="9" height="9" fill="#f25022" />
        <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
        <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
        <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
      </svg>
    );
  }
  if (method === 'linuxdo') {
    return (
      <svg className={styles.providerLogo} data-provider={method} viewBox="0 0 120 120" width={18} height={18} aria-hidden="true">
        <circle cx="60" cy="60" r="56" fill="#f0f0f0" />
        <path d="M9.89 35A56 56 0 0 1 110.11 35Z" fill="#1c1c1e" />
        <path d="M110.11 85A56 56 0 0 1 9.89 85Z" fill="#ffb003" />
        <circle cx="60" cy="60" r="56" fill="none" stroke="rgba(0,0,0,0.08)" strokeWidth="3" />
      </svg>
    );
  }
  return (
    <svg className={styles.providerLogo} data-provider={method} viewBox="0 0 24 24" width={16} height={16} aria-hidden="true" fill="currentColor">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

const SCENE_DURATION_MS = 4200;
const DIALOG_FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function LiveAtelierShowcase({ allowMotion, reduced }: { allowMotion: boolean; reduced: boolean }) {
  const { t } = useLocale();
  const showcaseTabsId = useId();
  const [sceneIndex, setSceneIndex] = useState<ShowcaseSceneIndex>(0);
  const [paused, setPaused] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const remainingMsRef = useRef(SCENE_DURATION_MS);
  const prevSceneRef = useRef<ShowcaseSceneIndex>(0);
  const startedAtRef = useRef(0);

  useEffect(() => {
    if (prevSceneRef.current !== sceneIndex) {
      remainingMsRef.current = SCENE_DURATION_MS;
      prevSceneRef.current = sceneIndex;
    }
    if (!allowMotion || reduced || paused) return;
    startedAtRef.current = performance.now();
    const delay = Math.max(50, remainingMsRef.current);
    const timer = window.setTimeout(() => {
      startedAtRef.current = 0;
      remainingMsRef.current = SCENE_DURATION_MS;
      setSceneIndex(prev => ((prev + 1) % SHOWCASE_SCENES.length) as ShowcaseSceneIndex);
    }, delay);
    return () => {
      window.clearTimeout(timer);
      if (startedAtRef.current > 0) {
        const elapsed = performance.now() - startedAtRef.current;
        remainingMsRef.current = Math.max(0, remainingMsRef.current - elapsed);
        startedAtRef.current = 0;
      }
    };
  }, [allowMotion, reduced, paused, sceneIndex]);

  const handleStageMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!allowMotion || reduced || event.pointerType !== 'mouse') return;
    const node = stageRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    node.dataset.tilting = 'true';
    node.style.setProperty('--tilt-x', `${(-(ny - 0.5) * 16).toFixed(2)}deg`);
    node.style.setProperty('--tilt-y', `${((nx - 0.5) * 16).toFixed(2)}deg`);
    node.style.setProperty('--sheen-x', `${(nx * 100).toFixed(1)}%`);
    node.style.setProperty('--sheen-y', `${(ny * 100).toFixed(1)}%`);
    node.style.setProperty('--sheen-opacity', '1');
  };

  const handleStageLeave = () => {
    const node = stageRef.current;
    if (!node) return;
    delete node.dataset.tilting;
    node.style.setProperty('--tilt-x', '0deg');
    node.style.setProperty('--tilt-y', '0deg');
    node.style.setProperty('--sheen-opacity', '0');
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (sceneIndex + 1) % SHOWCASE_SCENES.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (sceneIndex - 1 + SHOWCASE_SCENES.length) % SHOWCASE_SCENES.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = SHOWCASE_SCENES.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    setSceneIndex(nextIndex as ShowcaseSceneIndex);
    tabRefs.current[nextIndex]?.focus();
  };

  const activeScene = SHOWCASE_SCENES[sceneIndex];
  const cardTransition = resolveMotionTransition(SPRING_GENTLE, reduced);
  const liveMotion = allowMotion && !reduced;
  const folioIndex = `${String(sceneIndex + 1).padStart(2, '0')} / ${String(SHOWCASE_SCENES.length).padStart(2, '0')}`;

  return (
    <div
      ref={stageRef}
      className={styles.atelierShowcase}
      data-showcase="live-atelier"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => {
        setPaused(false);
        handleStageLeave();
      }}
      onPointerMove={handleStageMove}
      onPointerCancel={handleStageLeave}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <div className={styles.showcaseFolio}>
        <span className={styles.showcaseFolioIndex} aria-live="polite">{folioIndex}</span>
        <span className={styles.showcaseFolioLabel}>PAGEWISE ATELIER</span>
      </div>

      <div className={styles.showcaseStage}>
        <AnimatePresence initial={false} mode="wait">
          <m.div
            key={activeScene.id}
            className={`${styles.showcaseCard} pw-glass-2`}
            data-scene={activeScene.id}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.975 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              reduced
                ? { opacity: 0, transition: { duration: 0 } }
                : { opacity: 0, y: -8, scale: 0.985, transition: { duration: 0.12, ease: [0.4, 0, 1, 1] as const } }
            }
            transition={cardTransition}
          >
            <span className={styles.showcaseSheen} aria-hidden="true" />
            {sceneIndex === 0 && (
              <div className={styles.showcaseMarginScene}>
                <div className={styles.showcasePaperSlab}>
                  <span className={styles.showcasePaperLabel}>NYQUIST · §2.4</span>
                  <span className={styles.showcaseFormula}>
                    <span className={styles.showcaseHighlightSweep}>
                      <em className={styles.showcaseMathVar}>f</em><sub>s</sub> &gt; 2<em className={styles.showcaseMathVar}>f</em><sub>max</sub>
                    </span>
                  </span>
                  <span className={styles.showcasePageChip}>P.14</span>
                </div>
                <div className={styles.showcaseMarginAnswer}>
                  <span className={`pw-light-rail ${styles.showcaseLightRail}`} aria-hidden="true" />
                  <div className={styles.showcaseAnswerBody}>
                    <span className={styles.showcaseAnswerMeta}>
                      <Sparkles size={12} aria-hidden="true" />
                      <span>Pagewise</span>
                    </span>
                    <p>{t('采样频率需严格大于最高频率两倍，否则频谱发生折叠混叠。')}</p>
                  </div>
                </div>
              </div>
            )}

            {sceneIndex === 1 && (
              <div className={styles.showcaseMemoryScene}>
                <div className={styles.showcaseRingWrap}>
                  <LumenRing
                    size={88}
                    state="due_retain"
                    progress={0.78}
                    label="3m"
                    sublabel={t('今日心流')}
                    ariaLabel={t('今日心流')}
                  />
                </div>
                <div className={styles.showcaseMemoryInfo}>
                  <div className={styles.showcaseScheduleHead}>
                    <m.span
                      className={styles.showcaseAuroraDot}
                      aria-hidden="true"
                      animate={liveMotion ? { scale: [1, 1.32, 1], opacity: [0.8, 1, 0.8] } : undefined}
                      transition={liveMotion ? { duration: 2.6, repeat: Infinity, ease: 'easeInOut' } : undefined}
                    />
                    <span>{t('今日巩固完成 → 3 天后自动复测')}</span>
                  </div>
                  <div className={styles.showcaseStabilityTrack} aria-hidden="true">
                    <span className={styles.showcaseStabilityFill} style={{ width: '88%' }} />
                  </div>
                  <p className={styles.showcaseMemorySub}>{t('采样定理 · 掌握度 88% · 稳定区')}</p>
                </div>
              </div>
            )}

            {sceneIndex === 2 && (
              <div className={styles.showcaseGraphScene}>
                <div className={styles.showcaseGraphHead}>
                  <Network size={12} aria-hidden="true" />
                  <span>{t('星图自连')}</span>
                  <span className={styles.showcaseGraphMeta}>3 NODES · 2 LINKS</span>
                </div>
                <svg
                  className={styles.showcaseGraphSvg}
                  viewBox="0 0 340 112"
                  fill="none"
                  role="img"
                  aria-label={t('跨页概念与先修脉络自动织成知识星图')}
                >
                  <line x1="20" y1="56" x2="320" y2="56" className={styles.showcaseGraphAxis} />
                  <path
                    d="M56 78 C 102 78, 124 38, 170 36"
                    className={styles.showcaseFilamentCool}
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                  <path
                    d="M170 36 C 216 34, 238 66, 284 60"
                    className={styles.showcaseFilamentAurora}
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                  <g className={styles.showcaseStarNode}>
                    <m.circle
                      cx="56"
                      cy="78"
                      r="9"
                      className={styles.showcaseStarHaloCool}
                      style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                      animate={liveMotion ? { scale: [1, 1.32, 1], opacity: [0.55, 0.9, 0.55] } : undefined}
                      transition={liveMotion ? { duration: 3, repeat: Infinity, ease: 'easeInOut' } : undefined}
                    />
                    <circle cx="56" cy="78" r="3.5" className={styles.showcaseStarCoreCool} />
                    <text x="56" y="101" textAnchor="middle">{t('傅里叶级数')}</text>
                  </g>
                  <g className={styles.showcaseStarNode}>
                    <m.circle
                      cx="170"
                      cy="36"
                      r="10"
                      className={styles.showcaseStarHaloWarm}
                      style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                      animate={liveMotion ? { scale: [1, 1.32, 1], opacity: [0.6, 0.95, 0.6] } : undefined}
                      transition={liveMotion ? { duration: 3, delay: 0.45, repeat: Infinity, ease: 'easeInOut' } : undefined}
                    />
                    <circle cx="170" cy="36" r="4" className={styles.showcaseStarCoreWarm} />
                    <text x="170" y="17" textAnchor="middle">{t('周期频谱搬移')}</text>
                  </g>
                  <g className={styles.showcaseStarNode}>
                    <m.circle
                      cx="284"
                      cy="60"
                      r="9"
                      className={styles.showcaseStarHaloAurora}
                      style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                      animate={liveMotion ? { scale: [1, 1.32, 1], opacity: [0.55, 0.9, 0.55] } : undefined}
                      transition={liveMotion ? { duration: 3, delay: 0.9, repeat: Infinity, ease: 'easeInOut' } : undefined}
                    />
                    <circle cx="284" cy="60" r="3.5" className={styles.showcaseStarCoreAurora} />
                    <text x="284" y="84" textAnchor="middle">{t('奈奎斯特准则')}</text>
                  </g>
                </svg>
              </div>
            )}

            <p className={styles.showcaseSceneCaption}>{t(activeScene.caption)}</p>
          </m.div>
        </AnimatePresence>
      </div>

      <SpringLayoutGroup id={showcaseTabsId}>
        <div
          className={styles.showcaseTabs}
          role="tablist"
          aria-label={t('产品功能预演')}
          onKeyDown={handleTabKeyDown}
        >
          {SHOWCASE_SCENES.map((scene, idx) => {
            const active = idx === sceneIndex;
            return (
              <button
                key={scene.id}
                ref={el => {
                  tabRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                tabIndex={active ? 0 : -1}
                aria-selected={active}
                className={styles.showcaseTab}
                onClick={() => setSceneIndex(idx as ShowcaseSceneIndex)}
              >
                {active && <SpringPill layoutId={`${showcaseTabsId}-pill`} className={styles.showcaseTabPill} />}
                <span className={styles.showcaseTabLabel}>{t(scene.label)}</span>
                {active && liveMotion && (
                  <span
                    key={`progress-${scene.id}`}
                    className={styles.showcaseTabProgress}
                    data-paused={paused ? 'true' : undefined}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </SpringLayoutGroup>
    </div>
  );
}

function DevLogin({
  readerPath,
  expanded,
  registering,
  onToggleMode,
  beforeSubmit,
}: {
  readerPath: string;
  expanded: boolean;
  registering: boolean;
  onToggleMode?: (nextMode: 'login' | 'register') => void;
  beforeSubmit?: () => boolean;
}) {
  const {t} = useLocale();
  const fieldId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const [isOpen, setIsOpen] = useState(expanded);
  const [error,setError] = useState('');
  const [errorField,setErrorField] = useState<string>('');
  const [pending,setPending] = useState(false);
  return <details open={isOpen} onToggle={event => setIsOpen(event.currentTarget.open)} className={styles.devNotice}>
    <summary className={styles.devSummary}>{t('邮箱密码认证（本地预览）')}</summary>
    <form ref={formRef} className={styles.passwordForm} method="post" action="/api/auth/dev-login" onSubmit={async event => {
      event.preventDefault();
      if (pending) return;
      if (beforeSubmit && !beforeSubmit()) return;
      const form = event.currentTarget;
      setPending(true);
      setError('');
      setErrorField('');
      try {
        const response = await fetch(form.action,{method:'POST',body:new FormData(form)});
        const result = await response.json() as {ok?:boolean;error?:string;field?:string};
        if (response.ok && result.ok) {
          window.location.assign(readerPath);
        } else {
          setError(result.error || '登录请求无效。');
          const nextField = typeof result.field === 'string' ? result.field : '';
          setErrorField(nextField);
          requestAnimationFrame(() => {
            const targetInput = nextField
              ? formRef.current?.querySelector<HTMLInputElement>(`input[name="${nextField}"]`)
              : null;
            if (targetInput) targetInput.focus();
            else errorRef.current?.focus();
          });
        }
      } catch {
        setError('登录暂时失败，请重试。');
        requestAnimationFrame(() => errorRef.current?.focus());
      } finally {
        setPending(false);
      }
    }}>
      <input type="hidden" name="mode" value={registering?'register':'login'}/>
      {registering && <div className={styles.field}>
        <label htmlFor={`${fieldId}-name`}>{t('账号名称')}</label>
        <input
          id={`${fieldId}-name`}
          name="name"
          autoComplete="nickname"
          placeholder={t('你的名字或昵称')}
          aria-label={t('账号名称')}
          aria-invalid={errorField === 'name'}
          required
          minLength={2}
          maxLength={30}
        />
      </div>}
      <div className={styles.field}>
        <label htmlFor={`${fieldId}-email`}>{t('邮箱地址')}</label>
        <input
          id={`${fieldId}-email`}
          name="email"
          type="email"
          autoComplete={registering ? 'email' : 'username'}
          placeholder="name@example.com"
          aria-label={t('邮箱地址')}
          aria-invalid={errorField === 'email'}
          required
        />
      </div>
      <div className={styles.field}>
        <label htmlFor={`${fieldId}-password`}>{t('密码')}</label>
        <input
          id={`${fieldId}-password`}
          name="password"
          type="password"
          autoComplete={registering?'new-password':'current-password'}
          placeholder={t(registering ? '设置至少 8 位密码' : '输入你的密码')}
          aria-label={t('密码')}
          aria-invalid={errorField === 'password'}
          required
          minLength={8}
          maxLength={128}
        />
      </div>
      {error && <p ref={errorRef} tabIndex={-1} role="alert" className={styles.fieldError}>{t(error)}</p>}
      <button type="submit" className={styles.primary} aria-disabled={pending}>{registering?t('创建账号'):t('登录')}</button>
      <button type="button" className={styles.textAction} aria-disabled={pending} onClick={()=>{
        if (pending) return;
        setError('');
        setErrorField('');
        onToggleMode?.(registering ? 'login' : 'register');
      }}>
        {registering?t('已有账号？返回登录'):t('还没有账号？立即注册')}
      </button>
    </form>
  </details>;
}

type LoginScreenProps = {
  account: Pick<SiteAccount, 'displayName' | 'email' | 'source'> | null;
  ready: { google: boolean; github: boolean; microsoft: boolean; linuxdo: boolean; x: boolean; email: boolean; emailTurnstileSiteKey: string | null };
  localPreview?: boolean;
  mode: PasswordFormMode;
  emailChallenge: boolean;
  emailLink: boolean;
  returnTo?: string;
  readerPath: string;
  returnQuery: string;
  message?: string;
  linked: boolean;
};

function LoginScreenContent({ account, ready, localPreview = false, mode, emailChallenge, emailLink, returnTo, readerPath, returnQuery, message, linked }: LoginScreenProps) {
  const { locale, t } = useLocale();
  const reduced = Boolean(useReducedMotion());
  const agreementId = useId();
  const authNavId = useId();
  const agreementCheckboxRef = useRef<HTMLInputElement>(null);
  const agreementDialogRef = useRef<HTMLElement>(null);
  const agreementCloseRef = useRef<HTMLButtonElement>(null);
  const agreementTriggerRef = useRef<HTMLElement | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [agreementError, setAgreementError] = useState('');
  const [openAgreement, setOpenAgreement] = useState<AgreementKind | null>(null);
  const isAgreementOpen = Boolean(openAgreement);
  const closeAgreementDialog = useCallback(() => {
    setOpenAgreement(null);
    const trigger = agreementTriggerRef.current;
    agreementTriggerRef.current = null;
    if (trigger) queueMicrotask(() => trigger.focus());
  }, []);
  const openAgreementDialog = useCallback((kind: AgreementKind, trigger: HTMLElement | null) => {
    agreementTriggerRef.current = trigger;
    setOpenAgreement(kind);
  }, []);
  const [allowMotion, setAllowMotion] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const devAuthOnly = process.env.NODE_ENV !== 'production' && localPreview && !ready.email;
  const [clientModeOverride, setClientModeOverride] = useState<{ forMode: PasswordFormMode; mode: 'login' | 'register' } | null>(null);
  const canSwitchClientMode = !account && !emailChallenge && mode !== 'reset';
  const activeMode: PasswordFormMode = canSwitchClientMode
    ? (clientModeOverride?.forMode === mode ? clientModeOverride.mode : (mode === 'register' ? 'register' : 'login'))
    : mode;

  const ensureAgreed = useCallback(() => {
    if (agreed) return true;
    setAgreementError('请先阅读并勾选同意《用户服务协议》与《隐私政策》后再继续。');
    agreementCheckboxRef.current?.scrollIntoView?.({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
    agreementCheckboxRef.current?.focus();
    return false;
  }, [agreed, reduced]);

  useEffect(() => {
    if (!isAgreementOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    agreementCloseRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeAgreementDialog();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = agreementDialogRef.current;
      if (!dialog) return;
      const focusables = Array.from(dialog.querySelectorAll<HTMLElement>(DIALOG_FOCUSABLE_SELECTOR));
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (event.shiftKey) {
        if (!active || active === first || !dialog.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [isAgreementOpen, closeAgreementDialog]);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#reader') {
      try {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch {
        /* Ignore history errors in restricted environments. */
      }
    }
  }, []);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setAllowMotion(!media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  const authPath = (destination: PasswordFormMode) => {
    const search = new URLSearchParams({
      ...(destination !== 'login' ? { mode: destination } : {}),
      ...(returnTo ? { return_to: returnTo } : {}),
    });
    return '/login' + (search.size ? `?${search}` : '');
  };
  const switchAuthMode = (nextMode: 'login' | 'register') => {
    setClientModeOverride({ forMode: mode, mode: nextMode });
    try {
      window.history.replaceState(null, '', authPath(nextMode));
    } catch {
      /* Ignore history errors in restricted environments. */
    }
  };
  const handleModeTabClick = (nextMode: 'login' | 'register') => (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!canSwitchClientMode) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    switchAuthMode(nextMode);
  };
  const returnToContext = useMemo(() => {
    if (!returnTo || !returnTo.includes('?')) return null;
    try {
      const parsed = new URL(returnTo, 'https://pagewise.invalid');
      const docParam = parsed.searchParams.get('document');
      const pageParam = parsed.searchParams.get('page');
      if (!docParam && !pageParam) return null;
      return { page: pageParam ? Number(pageParam) : null };
    } catch {
      return null;
    }
  }, [returnTo]);
  const title = account ? '我的账号' : emailChallenge ? '查看你的邮箱'
    : activeMode === 'register' ? '创建页边账号' : activeMode === 'reset' ? '重设登录密码' : '欢迎回到页边';
  useEffect(() => {
    if (typeof document !== 'undefined') {
      const pageTitle = activeMode === 'register' ? '注册 · 页边' : activeMode === 'reset' ? '重置密码 · 页边' : '登录 · 页边';
      document.title = t(pageTitle);
    }
  }, [activeMode, t]);
  const intro = account ? '你已登录，可以继续阅读。' : emailChallenge ? '验证码已发送，继续完成登录。'
    : activeMode === 'register' ? '注册后，资料和笔记会保存在你的账号中。'
      : activeMode === 'reset' ? '验证邮箱后，为你的账号设置新密码。' : '登录后，继续你的阅读与笔记。';
  const activeMethods = loginMethods.filter(({ method }) => ready[method]);
  const canLinkMore = ready.email || activeMethods.length > 0;
  const modeSpring = resolveMotionTransition(SPRING_SNAPPY, reduced);
  const providers = activeMethods.length > 0 ? (
    <div className={styles.methods} data-linking={Boolean(account)} data-count={activeMethods.length}>
      {activeMethods.map(({ method, label, logo }) => account ? (
        <form key={method} method="post" action={`/api/auth/login?intent=link&method=${method}`}>
          {returnTo && <input type="hidden" name="return_to" value={returnTo} />}
          <button className={styles.method} type="submit">
            <PointerSpotlight />
            <span className={styles.methodContent}>
              <ProviderIcon method={method} logo={logo} />{t(label)}
            </span>
          </button>
        </form>
      ) : (
        <a key={method} className={styles.method}
          href={`/api/auth/login?method=${method}${returnQuery ? `&${returnQuery}` : ''}`}
          onClick={event => {
            if (!ensureAgreed()) event.preventDefault();
          }}>
          <PointerSpotlight />
          <span className={styles.methodContent}>
            <ProviderIcon method={method} logo={logo} />{t(label)}
          </span>
        </a>
      ))}
    </div>
  ) : null;

  const formViewKey = account ? 'account' : devAuthOnly ? `dev-${activeMode}` : emailChallenge ? 'challenge' : activeMode;

  return (
    <div className={styles.shell}>
      <aside className={styles.atelierPane} aria-label={t('产品功能预演')}>
        {/* eslint-disable-next-line @next/next/no-img-element -- Pre-sized architectural gallery still */}
        <img
          className={styles.atelierStill}
          src="/art/login-atrium.webp"
          width={1080}
          height={1920}
          alt=""
          aria-hidden="true"
          fetchPriority="high"
        />
        {allowMotion && (
          <video
            className={`${styles.atelierVideo} ${videoReady ? styles.atelierVideoReady : ''}`}
            src="/art/login-atrium-loop.mp4"
            poster="/art/login-atrium.webp"
            autoPlay
            loop
            muted
            playsInline
            preload="metadata"
            aria-hidden="true"
            onCanPlay={() => setVideoReady(true)}
            onError={() => setVideoReady(false)}
          />
        )}
        <div className={styles.atelierHaze} aria-hidden="true">
          <span className={styles.atelierHazeWarm} />
          <span className={styles.atelierHazeCool} />
          <span className={styles.atelierHazeAurora} />
        </div>
        <div className={styles.atelierGrid} aria-hidden="true" />
        <div className={styles.atelierScrim} aria-hidden="true" />
        <div className={styles.atelierOverlay}>
          <div className={styles.atelierWordmark}>
            <span className={styles.brandMark}><PagewiseLogo size={18} /></span>
            <span>{t('页边')}{locale === 'zh-CN' && <span className={styles.brandEnglish}>Pagewise</span>}</span>
          </div>

          <LiveAtelierShowcase allowMotion={allowMotion} reduced={reduced} />

          <div className={styles.atelierCaption}>
            <p className={styles.atelierLead}>
              {locale === 'en' ? 'Read closely. Think in the margins.' : '深入阅读，在页边思考。'}
            </p>
            <p className={styles.atelierSub}>
              {locale === 'en' ? 'Open your slides and build lasting understanding beside the page.' : '翻开讲义，在原文旁建立持久的理解。'}
            </p>
          </div>
        </div>
      </aside>

      <div className={styles.authColumn}>
        <AmbientDustCanvas seed={108} count={36} />
        <header className={styles.header}>
          <Link className={styles.brand} href="/" prefetch={false} aria-label={t('页边首页')}>
            <span className={styles.brandMark}><PagewiseLogo size={18} /></span>
            <span>{t('页边')}<span className={styles.brandEnglish}>Pagewise</span></span>
          </Link>
          <nav className={styles.nav} aria-label={t('页边导航')}>
            {account ? (
              <a className={styles.navItem} href={readerPath}><BookOpen size={15} aria-hidden="true" />{t('我的阅读器')}</a>
            ) : (
              <Link className={styles.navItem} href="/" prefetch={false}><BookOpen size={15} aria-hidden="true" />{t('返回首页')}</Link>
            )}
            <LanguageSwitcher compact />
          </nav>
        </header>

        <main className={styles.main}>
          <section className={styles.authCard} aria-label={t(account ? '当前账号' : '登录与注册')}>
            <div className={styles.welcome}>
              <div className={styles.asideHeader}>
                <h1>{t(title)}</h1>
                <p className={styles.intro}>{t(intro)}</p>
                {!account && returnToContext && (
                  <p className={styles.notice} role="status">
                    {returnToContext.page && Number.isFinite(returnToContext.page)
                      ? t('登录后将打开目标讲义（第 {0} 页）。', { 0: returnToContext.page })
                      : t('登录后将打开目标讲义。')}
                  </p>
                )}
                {activeMode === 'reset' && !account && <p className={styles.recoveryHelp}>
                  {t('曾用邮箱验证码登录？也可以在这里设置密码。')}
                </p>}
              </div>
            </div>
            <div className={styles.formPane}>
              {!account && !emailChallenge && (activeMode === 'reset' ? (
                <a className={styles.backToLogin} href={authPath('login')}>{t('返回登录')}</a>
              ) : (
                <SpringLayoutGroup id={authNavId}>
                  <nav className={styles.authNavigation} aria-label={t('登录与注册')}>
                    <a
                      href={authPath('login')}
                      aria-current={activeMode === 'login' ? 'page' : undefined}
                      onClick={handleModeTabClick('login')}
                    >
                      {activeMode === 'login' && <SpringPill layoutId={`${authNavId}-pill`} className={styles.authNavPill} />}
                      <span className={styles.authNavLabel}>{t('登录')}</span>
                    </a>
                    <a
                      href={authPath('register')}
                      aria-current={activeMode === 'register' ? 'page' : undefined}
                      onClick={handleModeTabClick('register')}
                    >
                      {activeMode === 'register' && <SpringPill layoutId={`${authNavId}-pill`} className={styles.authNavPill} />}
                      <span className={styles.authNavLabel}>{t('注册')}</span>
                    </a>
                  </nav>
                </SpringLayoutGroup>
              ))}
              {process.env.NODE_ENV !== 'production' && localPreview && !account && activeMode !== 'reset' && (
                <DevLogin
                  readerPath={readerPath}
                  expanded={!ready.email}
                  registering={activeMode === 'register'}
                  onToggleMode={switchAuthMode}
                  beforeSubmit={ensureAgreed}
                />
              )}
              {devAuthOnly && !account && activeMode === 'reset' && (
                <p className={styles.notice} role="status">
                  {t('本地预览模式下暂不支持邮箱验证码重设密码，请返回登录或使用其他测试账号。')}
                </p>
              )}
              {message && <p className={styles.notice}
                role={linked || message === '验证码已发送，请查看邮箱。' || message === '密码已重设，请使用新密码登录。' ? 'status' : 'alert'}>
                {t(message)}
              </p>}
              <AnimatePresence initial={false} mode="wait">
                <m.div
                  key={formViewKey}
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={
                    reduced
                      ? { opacity: 0, transition: { duration: 0 } }
                      : { opacity: 0, y: -6, transition: { duration: 0.12, ease: [0.4, 0, 1, 1] as const } }
                  }
                  transition={modeSpring}
                >
                  {account ? (<>
                      <div className={styles.identity}>
                        <CircleUserRound size={24} aria-hidden="true" />
                        <div>
                          <h2>{account.displayName || account.email || t('页边账号')}</h2>
                          {account.email && account.email !== account.displayName && <p>{account.email}</p>}
                        </div>
                      </div>
                      <a className={styles.primary} href={readerPath}>{t('继续阅读')}</a>
                      <form method="post" action="/api/auth/logout" style={{ marginTop: 10 }}>
                        <button type="submit" className={styles.textAction} style={{ width: '100%', justifyContent: 'center' }}>
                          {t('退出登录 / 切换账号')}
                        </button>
                      </form>
                  </>) : devAuthOnly ? null : emailChallenge ? (
                    <EmailLoginForm ready={ready.email} siteKey={ready.emailTurnstileSiteKey}
                      challenge={!emailLink && emailChallenge} returnTo={returnTo} beforeSubmit={ensureAgreed} />
                  ) : (
                    <EmailPasswordForm mode={activeMode} ready={ready.email} siteKey={ready.emailTurnstileSiteKey}
                      returnTo={returnTo} hasAlternativeMethods={activeMethods.length > 0} beforeSubmit={ensureAgreed} />
                  )}
                </m.div>
              </AnimatePresence>
              {!account && activeMode !== 'reset' && providers && <>
                <div className={styles.divider}><span>{t('或使用以下方式继续')}</span></div>
                {providers}
              </>}
              {!account && !(devAuthOnly && activeMode === 'reset') && (
                <div className={`${styles.agreementBox} ${agreementError ? styles.agreementBoxError : ''}`}>
                  <label className={styles.agreementLabel} htmlFor={agreementId}>
                    <input
                      ref={agreementCheckboxRef}
                      id={agreementId}
                      type="checkbox"
                      className={styles.agreementCheckbox}
                      checked={agreed}
                      aria-invalid={Boolean(agreementError)}
                      aria-describedby={agreementError ? `${agreementId}-error` : undefined}
                      onChange={event => {
                        setAgreed(event.target.checked);
                        if (event.target.checked) setAgreementError('');
                      }}
                    />
                    <span className={styles.agreementText}>
                      {t('我已阅读并同意')}{' '}
                      <button type="button" className={styles.agreementLink} onClick={event => openAgreementDialog('terms', event.currentTarget)}>
                        {t('《用户服务协议》')}
                      </button>{' '}
                      {t('与')}{' '}
                      <button type="button" className={styles.agreementLink} onClick={event => openAgreementDialog('privacy', event.currentTarget)}>
                        {t('《隐私政策》')}
                      </button>
                    </span>
                  </label>
                  {agreementError && (
                    <p id={`${agreementId}-error`} className={styles.agreementError} role="alert">
                      {t(agreementError)}
                    </p>
                  )}
                </div>
              )}
              {account && canLinkMore && (
                <section className={styles.secondary} aria-labelledby="link-login-title">
                  <h2 id="link-login-title">{t('添加登录方式')}</h2>
                  <p>{t('关联新的登录方式，下次仍可进入同一资料库。')}</p>
                  {providers}
                  {ready.email && (
                    <EmailLoginForm ready={ready.email} siteKey={ready.emailTurnstileSiteKey}
                      link challenge={emailLink && emailChallenge} returnTo={returnTo} />
                  )}
                </section>
              )}
            </div>
          </section>
        </main>
        <footer className={styles.footer}>
          <LockKeyhole size={14} aria-hidden="true" />
          <p>{t('你的资料、笔记和讨论仅限你的账号访问。')}</p>
        </footer>
      </div>
      <AnimatePresence initial={false}>
        {openAgreement && (() => {
          const doc = getAgreementDocument(openAgreement, locale);
          return (
            <m.div
              key="agreement-backdrop"
              className={styles.agreementBackdrop}
              role="presentation"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={
                reduced
                  ? { opacity: 0, transition: { duration: 0 } }
                  : { opacity: 0, transition: { duration: 0.12, ease: [0.4, 0, 1, 1] as const } }
              }
              transition={reduced ? { duration: 0 } : { duration: 0.18, ease: [0.22, 1, 0.36, 1] as const }}
              onClick={event => {
                if (event.target === event.currentTarget) closeAgreementDialog();
              }}
            >
              <m.section
                ref={agreementDialogRef}
                className={styles.agreementDialog}
                role="dialog"
                aria-modal="true"
                aria-labelledby={`${agreementId}-dialog-title`}
                initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={
                  reduced
                    ? { opacity: 0, transition: { duration: 0 } }
                    : { opacity: 0, scale: 0.985, y: 6, transition: { duration: 0.12, ease: [0.4, 0, 1, 1] as const } }
                }
                transition={reduced ? { duration: 0 } : { duration: 0.18, ease: [0.22, 1, 0.36, 1] as const }}
              >
                <header className={styles.agreementDialogHeader}>
                  <div className={styles.agreementTabs} role="tablist" aria-label={t('服务协议与隐私政策')}>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={openAgreement === 'terms'}
                      className={styles.agreementTab}
                      onClick={() => setOpenAgreement('terms')}
                    >
                      {t('用户服务协议')}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={openAgreement === 'privacy'}
                      className={styles.agreementTab}
                      onClick={() => setOpenAgreement('privacy')}
                    >
                      {t('隐私政策')}
                    </button>
                  </div>
                  <button
                    ref={agreementCloseRef}
                    type="button"
                    className={styles.agreementClose}
                    aria-label={t('关闭')}
                    onClick={closeAgreementDialog}
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                </header>
                <div className={styles.agreementDialogBody}>
                  <h2 id={`${agreementId}-dialog-title`}>{doc.title}</h2>
                  <p className={styles.agreementMeta}>{doc.updatedAt}</p>
                  <p className={styles.agreementLead}>{doc.lead}</p>
                  {doc.sections.map(section => (
                    <div key={section.heading} className={styles.agreementSection}>
                      <h3>{section.heading}</h3>
                      {section.paragraphs.map((paragraph, index) => (
                        <p key={index}>{paragraph}</p>
                      ))}
                    </div>
                  ))}
                </div>
                <footer className={styles.agreementDialogFooter}>
                  <button type="button" className={styles.agreementSecondaryBtn} onClick={closeAgreementDialog}>
                    {t('关闭')}
                  </button>
                  <button
                    type="button"
                    className={styles.agreementPrimaryBtn}
                    onClick={() => {
                      setAgreed(true);
                      setAgreementError('');
                      closeAgreementDialog();
                    }}
                  >
                    {t('阅读并同意')}
                  </button>
                </footer>
              </m.section>
            </m.div>
          );
        })()}
      </AnimatePresence>
    </div>
  );
}

export default function LoginScreen(props: LoginScreenProps) {
  return (
    <MotionProvider>
      <LoginScreenContent {...props} />
    </MotionProvider>
  );
}
