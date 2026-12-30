export const REAL_STUDY_AFK_MS = 90_000;

export function localStudyDateKey(now: number = Date.now()): string {
  const d = new Date(now);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function studyTimeStorageKey(accountKey: string, dateKey: string): string {
  return `pagewise:real-study-seconds:${accountKey || 'anon'}:${dateKey}`;
}

export function readStoredStudySeconds(accountKey: string, dateKey: string): number {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(studyTimeStorageKey(accountKey, dateKey));
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

export function writeStoredStudySeconds(accountKey: string, dateKey: string, seconds: number): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  try {
    window.localStorage.setItem(
      studyTimeStorageKey(accountKey, dateKey),
      String(Math.max(0, Math.floor(seconds))),
    );
  } catch {
    /* Optional persistence. */
  }
}

export function mergeTodayStudySeconds(serverFocusSeconds: number, localTrackedSeconds: number): number {
  const server = Number.isFinite(serverFocusSeconds) && serverFocusSeconds > 0 ? Math.floor(serverFocusSeconds) : 0;
  const local = Number.isFinite(localTrackedSeconds) && localTrackedSeconds > 0 ? Math.floor(localTrackedSeconds) : 0;
  return Math.max(server, local);
}

export function shouldAccrueStudySecond(params: {
  inStudyView: boolean;
  tabVisible: boolean;
  msSinceActivity: number;
  afkThresholdMs?: number;
}): boolean {
  const threshold = params.afkThresholdMs ?? REAL_STUDY_AFK_MS;
  return params.inStudyView && params.tabVisible && params.msSinceActivity >= 0 && params.msSinceActivity < threshold;
}

export function formatRealStudyDuration(seconds: number, locale: 'zh-CN' | 'en' = 'zh-CN'): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  if (safe === 0) return locale === 'en' ? '0 min' : '0 分钟';
  if (safe < 60) return locale === 'en' ? `${safe}s` : `${safe} 秒`;
  const totalMinutes = Math.floor(safe / 60);
  if (totalMinutes < 60) return locale === 'en' ? `${totalMinutes} min` : `${totalMinutes} 分钟`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (locale === 'en') return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return mins > 0 ? `${hours} 小时 ${mins} 分` : `${hours} 小时`;
}
