const storageKey = 'forge-workshop-passphrase';

/**
 * FB-040 原作者保护：作品密码只存在这台浏览器里（和配色偏好同一类站点数据），
 * 不上传服务端、也不写进存档；加密导出时用它算一个校验值放进内容包，
 * 导入时拿同一个密码去验。忘了密码就只能「只读导入」；换了密码之后旧包验不过，
 * 也是同一套规则——所以导出方最好把密码告知同一批创作的人。
 */
export function storedPassphrase(): string {
  try { return window.localStorage.getItem(storageKey) ?? ''; } catch { return ''; }
}

export function savePassphrase(value: string) {
  try {
    if (value) window.localStorage.setItem(storageKey, value);
    else window.localStorage.removeItem(storageKey);
  } catch { /* 浏览器不让写站点数据（例如隐私模式），就当这次没记住 */ }
}
