declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    LATEX_COMPILER?: DurableObjectNamespace;
    LATEX_COMPILER_URL?: string;
    LATEX_COMPILER_SECRET?: string;
    OPENAI_API_KEY?: string;
    OPENAI_BASE_URL?: string;
    SITE_DEFAULT_MODEL?: string;
    PROVIDER_VAULT_KEY?: string;
    PROVIDER_VAULT_KEY_PREV?: string;
    hts01?: string;
    PAGEWISE_ADMIN_EMAILS?: string;
    GOOGLE_CLIENT_ID?: string;
    GOOGLE_CLIENT_SECRET?: string;
    GITHUB_CLIENT_ID?: string;
    GITHUB_CLIENT_SECRET?: string;
    X_CLIENT_ID?: string;
    X_CLIENT_SECRET?: string;
    MICROSOFT_CLIENT_ID?: string;
    MICROSOFT_CLIENT_SECRET?: string;
    LINUXDO_CLIENT_ID?: string;
    LINUXDO_CLIENT_SECRET?: string;
    GMAIL_ACCESS_TOKEN?: string;
    GMAIL_OAUTH_ACCESS_TOKEN?: string;
    GMAIL_FROM?: string;
    RESEND_API_KEY?: string;
    AUTH_EMAIL_FROM?: string;
    SITE_AUTH_ORIGIN?: string;
    TURNSTILE_SITE_KEY?: string;
    TURNSTILE_SECRET_KEY?: string;
  }
}
