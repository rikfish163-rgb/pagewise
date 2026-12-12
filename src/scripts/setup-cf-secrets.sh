#!/usr/bin/env bash
set -euo pipefail

if [ -f "$HOME/.cloudflare-pagewise.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "$HOME/.cloudflare-pagewise.env"
  set +a
fi

cd "$(dirname "$0")/.."
WRANGLER="./node_modules/.bin/wrangler"

echo "=== 为 Cloudflare Worker (pagewise) 安全写入生产 Secrets ==="
echo "直接回车可跳过暂时不需要配置的项。"
echo ""

SECRETS=(
  "AUTH_EMAIL_FROM|发信邮箱（Resend 已验证发件人，如 noreply@htsjustin.com）"
  "TURNSTILE_SITE_KEY|Cloudflare Turnstile Site Key"
  "TURNSTILE_SECRET_KEY|Cloudflare Turnstile Secret Key"
  "RESEND_API_KEY|Resend 邮件 API Key"
  "PAGEWISE_ADMIN_EMAILS|管理员邮箱（多个用逗号分隔）"
  "hts01|默认站点 AI 模型 API Key（或留空跳过，用 OPENAI_API_KEY）"
  "OPENAI_API_KEY|OpenAI / 兼容中转 API Key（若已填 hts01 可跳过）"
  "GOOGLE_CLIENT_ID|Google OAuth Client ID"
  "GOOGLE_CLIENT_SECRET|Google OAuth Client Secret"
  "GITHUB_CLIENT_ID|GitHub OAuth Client ID"
  "GITHUB_CLIENT_SECRET|GitHub OAuth Client Secret"
  "MICROSOFT_CLIENT_ID|Microsoft Entra ID Application (client) ID（可选）"
  "MICROSOFT_CLIENT_SECRET|Microsoft Entra ID Client Secret 值（可选）"
  "LINUXDO_CLIENT_ID|Linux.do Connect Client ID（可选）"
  "LINUXDO_CLIENT_SECRET|Linux.do Connect Client Secret（可选）"
  "X_CLIENT_ID|X (Twitter) OAuth Client ID（可选）"
  "X_CLIENT_SECRET|X (Twitter) OAuth Client Secret（可选）"
)

for entry in "${SECRETS[@]}"; do
  key="${entry%%|*}"
  desc="${entry#*|}"
  read -r -s -p "[$key] $desc (留空跳过): " val
  echo ""
  if [ -n "$val" ]; then
    printf '%s' "$val" | "$WRANGLER" secret put "$key" >/dev/null
    echo "  ✓ 已写入 $key"
  else
    echo "  - 跳过 $key"
  fi
done

echo ""
echo "全部完成！可运行 ./node_modules/.bin/wrangler secret list 查看已配置的密钥名称。"
