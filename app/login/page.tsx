import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { chatGPTSignInPath } from '@/app/chatgpt-auth';
import { loginMethodsReady, getSiteAccount } from '@/app/site-account';
import LoginScreen from '@/components/LoginScreen';
import { localeCookieName, resolveLocale, translate } from '@/lib/i18n';

export const dynamic = 'force-dynamic';
type LoginQuery = {
  mode?: string | string[];
  auth?: string | string[];
  email_link?: string | string[];
  return_to?: string | string[];
};

export async function generateMetadata({ searchParams }: { searchParams: Promise<LoginQuery> }): Promise<Metadata> {
  const [store, query] = await Promise.all([cookies(), searchParams]);
  const locale = resolveLocale(store.get(localeCookieName)?.value);
  const title = query.mode === 'register' ? '注册 · 页边' : query.mode === 'reset' ? '重置密码 · 页边' : '登录 · 页边';
  return { title: translate(locale, title) };
}

const authMessages = new Map([
  ["email_sent", "验证码已发送，请查看邮箱。"],
  ["email_invalid", "请输入有效的邮箱地址。"],
  ["email_limited", "发送次数已达上限，请稍后再试。"],
  ["email_failed", "验证码无效或已过期。请重试或重新发送。"],
  ["captcha_failed", "人机验证未通过，请完成后重试。"],
  ["email_verify_captcha_failed", "人机验证未通过，请重新验证。你的验证码仍然有效。"],
  ["email_verify_unavailable", "邮箱验证暂时不可用，请稍后重试。"],
  ["cancelled", "验证已取消。你可以重新选择登录方式。"],
  ["failed", "验证未成功，请重新尝试。"],
  ["unavailable", "外部登录暂时不可用，请稍后重试。"],
  ["link_denied", "无法关联登录方式。请先用受邀的 ChatGPT 账号登录。"],
  ["link_conflict", "这个外部账号已关联其他页边账号。请用另一种方式验证。"],
  ["linked", "外部登录已关联。下次可以用它访问原来的资料库。"],
  ["password_reset", "密码已重设，请使用新密码登录。"],
]);

function getReturnTo(value: string | string[] | undefined) {
  if (typeof value !== "string" || !/^\/(?![/\\])/.test(value)) return;

  const origin = "https://pagewise.invalid";
  let url: URL;
  try {
    url = new URL(value, origin);
  } catch {
    return;
  }

  if (
    url.origin !== origin ||
    url.pathname.startsWith("//") ||
    /^\/(?:login|signin-with-chatgpt|signout-with-chatgpt|callback|api)(?:\/|$)/.test(url.pathname)
  ) return;

  return `${url.pathname}${url.search}${url.hash}`;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<LoginQuery>;
}) {
  const [account, query] = await Promise.all([getSiteAccount(), searchParams]);
  const ready = loginMethodsReady();
  const localPreview = import.meta.env.DEV;
  if (localPreview && ready.email) ready.emailTurnstileSiteKey = '1x00000000000000000000AA';
  const returnTo = getReturnTo(query.return_to);
  const readerPath = returnTo ?? "/";
  const returnQuery = returnTo ? `return_to=${encodeURIComponent(returnTo)}` : "";
  const status = typeof query.auth === "string" ? query.auth : "";
  const linked = status === "linked";
  const message = linked && account?.source !== "chatgpt" ? undefined : authMessages.get(status);

  return <LoginScreen
    account={account ? { displayName: account.displayName, email: account.email, source: account.source } : null}
    ready={ready}
    localPreview={localPreview}
    mode={query.mode === 'register' || query.mode === 'reset' ? query.mode : 'login'}
    emailChallenge={["email_sent", "email_failed", "email_verify_captcha_failed", "email_verify_unavailable"].includes(status)}
    emailLink={query.email_link === "1"}
    returnTo={returnTo}
    readerPath={readerPath}
    returnQuery={returnQuery}
    message={message}
    linked={linked}
    chatgptSignInUrl={chatGPTSignInPath(readerPath)}
  />;
}
