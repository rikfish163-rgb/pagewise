export function turnstileErrorMessage(code: unknown): string {
  const value = String(code ?? "");
  if (value === "110200") {
    return "当前域名未获准进行安全验证，请通过正式站点登录。";
  }
  if (["110100", "110110", "400020", "400021", "400070"].includes(value)) {
    return "安全验证配置异常，请联系网站管理员。";
  }
  if (value === "200100") {
    return "请检查设备时间，刷新页面后重新验证。";
  }
  if (["110600", "110620"].includes(value)) {
    return "安全验证已超时，请重新加载后再试。";
  }
  if (value === "200500") {
    return "安全验证连接失败，请检查网络后重新加载。";
  }
  return "Cloudflare 未能通过本次安全验证，请重新加载后重试。";
}
