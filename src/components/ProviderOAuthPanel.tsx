'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { KeyRound } from 'lucide-react';
import type { ProviderOAuthSupport, ProviderPreset, ProviderRegion } from '../lib/provider-presets';
import type { PublicProfile, VaultResponse } from './PersonalApi';
import { useLocale } from './LocaleProvider';

type Props = {
  preset: ProviderPreset;
  isConnectedOAuth: boolean;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onConnected: (profile: PublicProfile, vault: VaultResponse) => void;
};

type OAuthFlow =
  | { kind: 'redirect'; path: 'openrouter'; label: string }
  | { kind: 'device'; provider: 'github_copilot' | 'xai' | 'kimi' | 'qwen' }
  | { kind: 'codex_dual' }
  | { kind: 'paste'; provider: 'anthropic_claude' | 'deepseek' };

const flows: Record<ProviderOAuthSupport, OAuthFlow> = {
  openrouter_pkce: { kind: 'redirect', path: 'openrouter', label: '一键授权 OpenRouter 账号' },
  github_copilot_device: { kind: 'device', provider: 'github_copilot' },
  xai_device: { kind: 'device', provider: 'xai' },
  kimi_device: { kind: 'device', provider: 'kimi' },
  openai_codex_device: { kind: 'codex_dual' },
  qwen_device: { kind: 'device', provider: 'qwen' },
  anthropic_claude_paste: { kind: 'paste', provider: 'anthropic_claude' },
  deepseek_paste: { kind: 'paste', provider: 'deepseek' },
};

type DeviceStart = {
  flowId: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
};
type Connected = { status: 'connected'; profile: PublicProfile; vault: VaultResponse };
type DevicePoll = Connected
  | { status: 'pending'; interval: number }
  | { status: 'expired' | 'denied' | 'error'; error: string };
type PasteStart = { flowId: string; authorizeUrl: string; expiresIn: number; hint: string };
type Request = { controller: AbortController; release: () => void };

const requestError = '授权请求失败，请稍后重试。';
const expiredError = '授权已过期，请重新发起授权。';

async function post<T>(path: string, signal: AbortSignal, body?: object): Promise<T> {
  const response = await fetch('/api/study/provider-oauth/' + path, {
    method: 'POST',
    cache: 'no-store',
    signal,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const data = (await response.json().catch(() => {
    throw new Error(requestError);
  })) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || requestError);
  return data;
}

function authorizationUrl(value: string): string {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url?.protocol !== 'https:') throw new Error(requestError);
  return url.href;
}

function waitToPoll(seconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    function finish() {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    }
    const timer = window.setTimeout(finish, seconds * 1000);
    signal.addEventListener('abort', finish, { once: true });
  });
}

export default function ProviderOAuthPanel(props: Props) {
  const { id, oauthSupport } = props.preset;
  if (!oauthSupport) return null;
  return <OAuthPanel key={`${id}:${oauthSupport}`} {...props} flow={flows[oauthSupport]} />;
}

function OAuthPanel({ preset, isConnectedOAuth, disabled, onBusyChange, onConnected, flow }: Props & { flow: OAuthFlow }) {
  const { t } = useLocale();
  const id = useId();
  const [region, setRegion] = useState<ProviderRegion>('cn');
  const [codexMethod, setCodexMethod] = useState<'browser' | 'device'>('browser');
  const [githubDomain, setGitHubDomain] = useState('');
  const [pending, setPending] = useState(false);
  const [device, setDevice] = useState<(DeviceStart & { expiresAt: number }) | null>(null);
  const [paste, setPaste] = useState<(PasteStart & { expiresAt: number }) | null>(null);
  const [pastedInput, setPastedInput] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<Request | null>(null);

  useEffect(() => () => {
    const current = request.current;
    request.current = null;
    current?.controller.abort();
    current?.release();
  }, []);

  useEffect(() => {
    if (!device) return;
    const timer = window.setInterval(() => {
      setSecondsLeft(Math.max(0, Math.ceil((device.expiresAt - Date.now()) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [device]);

  async function run(task: (signal: AbortSignal) => Promise<void>) {
    if (disabled || request.current) return;
    const controller = new AbortController();
    const current = { controller, release: () => onBusyChange(false) };
    request.current = current;
    setError('');
    setPending(true);
    onBusyChange(true);
    try {
      await task(controller.signal);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : requestError);
      }
    } finally {
      if (request.current === current) {
        request.current = null;
        setPending(false);
        current.release();
      }
    }
  }

  function reset() {
    const current = request.current;
    request.current = null;
    current?.controller.abort();
    current?.release();
    setPending(false);
    setError('');
    setDevice(null);
    setPaste(null);
    setPastedInput('');
    setCopied(false);
  }

  async function pollDevice(start: DeviceStart, signal: AbortSignal) {
    const expiresAt = Date.now() + start.expiresIn * 1000;
    setDevice({ ...start, expiresAt });
    setSecondsLeft(start.expiresIn);
    const expiryTimer = window.setTimeout(() => {
      reset();
      setError(expiredError);
    }, start.expiresIn * 1000);

    try {
      let interval = start.interval;
      while (!signal.aborted) {
        await waitToPoll(interval, signal);
        if (signal.aborted) return;
        const data = await post<DevicePoll>('device/poll', signal, { flowId: start.flowId });
        if (signal.aborted) return;
        if (data.status === 'pending') {
          interval = data.interval;
          continue;
        }
        if (data.status !== 'connected') {
          throw new Error(data.error || (data.status === 'expired' ? expiredError : requestError));
        }
        onConnected(data.profile, data.vault);
        return;
      }
    } finally {
      window.clearTimeout(expiryTimer);
      if (!signal.aborted) {
        setDevice(null);
        setCopied(false);
      }
    }
  }

  function start() {
    void run(async (signal) => {
      if (flow.kind === 'redirect') {
        const data = await post<{ authorizeUrl: string }>(flow.path, signal);
        if (!signal.aborted) window.location.assign(authorizationUrl(data.authorizeUrl));
      } else if (flow.kind === 'device' || (flow.kind === 'codex_dual' && codexMethod === 'device')) {
        const provider = flow.kind === 'codex_dual' ? 'openai_codex' : flow.provider;
        const domain = githubDomain.trim();
        const data = await post<DeviceStart>('device/start', signal, {
          provider,
          ...(provider === 'kimi' ? { region } : {}),
          ...(provider === 'github_copilot' && domain ? { githubDomain: domain } : {}),
        });
        if (!signal.aborted) {
          await pollDevice({ ...data, verificationUri: authorizationUrl(data.verificationUri) }, signal);
        }
      } else {
        const provider = flow.kind === 'codex_dual' ? 'openai_codex' : flow.provider;
        const data = await post<PasteStart>('paste/start', signal, { provider });
        if (!signal.aborted) {
          setPaste({
            ...data,
            authorizeUrl: authorizationUrl(data.authorizeUrl),
            expiresAt: Date.now() + data.expiresIn * 1000,
          });
        }
      }
    });
  }

  function completePaste() {
    if (!paste || !pastedInput.trim()) return;
    if (Date.now() >= paste.expiresAt) {
      reset();
      setError(expiredError);
      return;
    }
    void run(async (signal) => {
      const data = await post<Connected>('paste/complete', signal, {
        flowId: paste.flowId,
        pastedInput: pastedInput.trim(),
      });
      if (signal.aborted) return;
      if (data.status !== 'connected') throw new Error(requestError);
      setPaste(null);
      setPastedInput('');
      onConnected(data.profile, data.vault);
    });
  }

  async function copyCode(code: string) {
    const signal = request.current?.controller.signal;
    try {
      await navigator.clipboard.writeText(code);
      if (signal && !signal.aborted && request.current?.controller.signal === signal) {
        setCopied(true);
        setError('');
      }
    } catch {
      if (signal && !signal.aborted && request.current?.controller.signal === signal) {
        setError('无法自动复制，请选择并复制授权码。');
      }
    }
  }

  const isDeviceMode = flow.kind === 'device' || (flow.kind === 'codex_dual' && codexMethod === 'device');
  const description = flow.kind === 'redirect'
    ? t('在官方页面授权，返回后自动启用账号。')
    : isDeviceMode
      ? t('在官方页面输入设备授权码，授权后自动启用账号。')
      : t('从官方页面复制授权结果，粘贴到此处完成连接。');
  const accountName = flow.kind === 'codex_dual'
    ? 'ChatGPT / Codex'
    : t(preset.name);
  const startLabel = flow.kind === 'redirect'
    ? isConnectedOAuth ? t('重新授权…') : t(flow.label)
    : isDeviceMode ? t('获取设备授权码') : t('打开官方授权页');

  return (
    <section className="provider-oauth-card" aria-labelledby={id}>
      {pending && <span className="pw-light-rail" aria-hidden="true" />}
      <div className="provider-oauth-copy">
        <strong id={id}>
          <KeyRound size={14} aria-hidden="true" />
          {t('{provider} 账号授权', { provider: accountName })}
        </strong>
        {!device && !paste && <p>{description}</p>}
      </div>

      {!device && !paste && (
        <>
          {flow.kind === 'codex_dual' && (
            <div className="provider-oauth-options">
              <div className="provider-oauth-region" role="group" aria-label={t('ChatGPT 登录方式')}>
                <button type="button" disabled={disabled || pending} aria-pressed={codexMethod === 'browser'} onClick={() => { setError(''); setCodexMethod('browser'); }}>
                  {t('浏览器登录（推荐）')}
                </button>
                <button type="button" disabled={disabled || pending} aria-pressed={codexMethod === 'device'} onClick={() => { setError(''); setCodexMethod('device'); }}>
                  {t('设备码登录')}
                </button>
              </div>
            </div>
          )}
          {flow.kind === 'device' && flow.provider === 'kimi' && (
            <div className="provider-oauth-options">
              <div className="provider-oauth-region" role="group" aria-label={t('Kimi 账号地区')}>
                <button type="button" disabled={disabled || pending} aria-pressed={region === 'cn'} onClick={() => setRegion('cn')}>
                  {t('中国大陆 (kimi.com)')}
                </button>
                <button type="button" disabled={disabled || pending} aria-pressed={region === 'intl'} onClick={() => setRegion('intl')}>
                  {t('海外国际站 (kimi.ai)')}
                </button>
              </div>
            </div>
          )}
          {flow.kind === 'device' && flow.provider === 'github_copilot' && (
            <details className="provider-oauth-options">
              <summary>{t('GitHub Enterprise 域名（选填）')}</summary>
              <input
                aria-label={t('GitHub Enterprise 域名（选填）')}
                placeholder={t('github.com（企业版可填自定义域名）')}
                value={githubDomain}
                disabled={disabled || pending}
                onChange={(event) => setGitHubDomain(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  start();
                }}
                autoCapitalize="none"
                spellCheck={false}
              />
            </details>
          )}
          <button type="button" className="personal-primary provider-oauth-btn" disabled={disabled || pending} onClick={start}>
            {startLabel}
          </button>
          {pending && <p className="provider-oauth-status" role="status">{t('正在启动授权…')}</p>}
        </>
      )}

      {device && (
        <div className="provider-oauth-steps">
          <div className="provider-oauth-actions">
            <code className="provider-oauth-code" aria-label={t('设备授权码')}>{device.userCode}</code>
            <button type="button" className="provider-oauth-secondary" disabled={disabled} onClick={() => void copyCode(device.userCode)}>
              {copied ? t('授权码已复制') : t('复制授权码')}
            </button>
            <a className="provider-oauth-secondary" href={device.verificationUri} target="_blank" rel="noopener noreferrer">
              {t('打开授权页面')}
            </a>
          </div>
          <div className="provider-oauth-actions">
            <p className="provider-oauth-status" role="status">{t('正在等待浏览器完成授权…')}</p>
            <span className="provider-oauth-countdown">{t('剩余 {seconds} 秒', { seconds: secondsLeft })}</span>
            <button type="button" className="provider-oauth-secondary" onClick={reset}>{t('取消授权')}</button>
          </div>
        </div>
      )}

      {paste && (
        <div className="provider-oauth-steps">
          <a className="provider-oauth-secondary" href={paste.authorizeUrl} target="_blank" rel="noopener noreferrer">
            {t('打开官方授权页')}
          </a>
          <label htmlFor={`${id}-callback`}>{t('授权码或回调 URL')}</label>
          <p className="provider-oauth-hint" id={`${id}-hint`}>{t(paste.hint)}</p>
          <input
            id={`${id}-callback`}
            aria-describedby={`${id}-hint`}
            placeholder={t('粘贴 code#state 或完整回调 URL')}
            value={pastedInput}
            disabled={disabled || pending}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            onChange={(event) => setPastedInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
              event.preventDefault();
              completePaste();
            }}
          />
          <div className="provider-oauth-actions">
            <button type="button" className="personal-primary provider-oauth-btn" disabled={disabled || pending || !pastedInput.trim()} onClick={completePaste}>
              {t('完成授权并保存')}
            </button>
            <button type="button" className="provider-oauth-secondary" disabled={pending} onClick={reset}>{t('取消')}</button>
            {pending && <p className="provider-oauth-status" role="status">{t('正在保存授权…')}</p>}
          </div>
        </div>
      )}

      {error && <p className="provider-oauth-error" role="alert">{t(error)}</p>}
    </section>
  );
}
