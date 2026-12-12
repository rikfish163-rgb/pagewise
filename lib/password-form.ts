export type PasswordFormMode = "login" | "register" | "reset";
export type PasswordFormField = "email" | "password" | "name" | "code" | "human";
export type PasswordFormError = { field: PasswordFormField; message: string };

const emailFormat = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i;
const passwordMinLength = 8;
const passwordMaxLength = 128;

export function normalizeLoginEmail(input: string | null): string | undefined {
  const email = input?.trim().toLowerCase();
  if (email && email.length <= 254 && emailFormat.test(email)) return email;
}

export function validateAccountPassword(
  mode: PasswordFormMode,
  values: { email?: string | null; password?: string | null; name?: string | null; code?: string | null },
): PasswordFormError | null {
  if (!normalizeLoginEmail(values.email ?? null)) {
    return { field: "email", message: "请输入有效的邮箱地址。" };
  }
  if (mode === "register") {
    const name = values.name?.trim() ?? "";
    if (Array.from(name).length < 2 || Array.from(name).length > 30 || /[\p{Cc}\p{Cf}]/u.test(name)) {
      return { field: "name", message: "账号名称须为 2–30 个字符。" };
    }
  }
  const length = Array.from(values.password ?? "").length;
  if (length < passwordMinLength || length > passwordMaxLength) {
    return { field: "password", message: "密码须为 8–128 个字符。" };
  }
  return null;
}

export function validatePasswordForm(
  mode: PasswordFormMode,
  values: Parameters<typeof validateAccountPassword>[1],
): PasswordFormError | null {
  const error = validateAccountPassword(mode,values);
  if (error) return error;
  if (mode !== "login" && !/^\d{6}$/.test(values.code ?? "")) {
    return { field: "code", message: "请输入 6 位邮箱验证码。" };
  }
  return null;
}
