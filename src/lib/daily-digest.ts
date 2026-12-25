import { buildStudyDeepLink, type DailyDigestItem, type DailyDigestPayload } from './v3-contract.ts';
import { focusForDay, logicalDay, type FocusRow } from './focus-telemetry.ts';
import { normalizeLoginEmail } from './password-form.ts';

export type DigestTransport = 'auto' | 'gmail_api' | 'resend' | 'local_eml';
export type DigestSettings = {
  enabled: boolean; recipientEmail: string; sendHour: number; timezone: string;
  gmailTransport: DigestTransport; hasGmailToken: boolean; lastSentDate?: string;
};
export type DigestDelivery = {
  id: string; digestDate: string; recipientEmail: string; transport: Exclude<DigestTransport,'auto'>;
  statusLabel?: string;
  status: 'sent' | 'failed' | 'queued'; providerMessageId: string | null; sentAt: number;
  subject: string; htmlBody: string; deepLinkCount: number; errorMessage?: string; rawMime?: string;
};
export type StudyDigestItem = DailyDigestItem & { documentName?: string };
export type StudyDigest = Omit<DailyDigestPayload, 'conqueredWeakSpots' | 'newTraceableNotes' | 'tomorrowDueQueue'> & {
  weakSpots: StudyDigestItem[];
  focusByCourse: {course:string;activeSeconds:number}[];
  conqueredWeakSpots: StudyDigestItem[];
  newTraceableNotes: StudyDigestItem[];
  tomorrowDueQueue: StudyDigestItem[];
  reviewedFlashcardsCount: number;
};
type Source = {
  id:string; title:string; detail:string; course:string; documentName?:string;
  docId:string; page:number; threadId?:string; highlightId?:string;
};

export function stripSourceLinks(text: string) {
  return text
    .replace(/^#{1,6}[ \t]*(?:来源锚点|本轮引用|参考来源)[ \t]*\r?$/gm, ' ')
    .replace(/!?\[[^\[\]\n]*\]\((?:[^()\n]|\([^()\n]*\))*\)/g, ' ')
    .replace(/https?:\/\/[^\s<>"，。；！？、）]+/gi, ' ')
    .replace(/(?:^|\n)[ \t]*>+[ \t]*/g, ' ')
    .replace(/[^\n]*[·•][ \t]*第[ \t]*\d+[ \t]*页/g, ' ')
    .replace(/^[ \t]*[-*][ \t]*\r?$/gm, ' ')
    .replace(/\s+/g, ' ').trim();
}

function truncateMathSafe(text: string, limit = 140): string {
  if (text.length <= limit) return text;
  let inDisplay = false;
  let inInline = false;
  let openIdx = -1;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\\') {
      i += 1;
      continue;
    }
    if (text[i] === '$' && text[i + 1] === '$' && !inInline) {
      if (inDisplay) {
        inDisplay = false;
        if (i + 2 >= limit) return text.slice(0, i + 2 <= limit + 48 ? i + 2 : openIdx).trimEnd();
        openIdx = -1;
      } else {
        inDisplay = true;
        openIdx = i;
      }
      i += 1;
      continue;
    }
    if (text[i] === '$' && !inDisplay) {
      if (inInline) {
        inInline = false;
        if (i + 1 >= limit) return text.slice(0, i + 1 <= limit + 48 ? i + 1 : openIdx).trimEnd();
        openIdx = -1;
      } else {
        inInline = true;
        openIdx = i;
      }
      continue;
    }
    if (i >= limit && !inInline && !inDisplay) {
      return text.slice(0, limit).trimEnd();
    }
  }
  if ((inInline || inDisplay) && openIdx >= 0) {
    return text.slice(0, openIdx).trimEnd();
  }
  return text.slice(0, limit).trimEnd();
}

function formatLatexExpressionReadable(expr: string): string {
  let out = expr.trim();
  // Convert simple nested-free \frac{a}{b} -> (a)/(b)
  for (let pass = 0; pass < 3; pass += 1) {
    const next = out.replace(/\\(?:d|t)?frac\{([^{}]+)\}\{([^{}]+)\}/g, (_m, num: string, den: string) => {
      const cleanNum = num.trim();
      const cleanDen = den.trim();
      const n = /[+\-\s]/.test(cleanNum) ? `(${cleanNum})` : cleanNum;
      const d = /[+\-\s]/.test(cleanDen) ? `(${cleanDen})` : cleanDen;
      return `${n}/${d}`;
    });
    if (next === out) break;
    out = next;
  }
  out = out.replace(/\\sqrt\{([^{}]+)\}/g, '√($1)');
  out = out
    .replace(/\\(?:ge|geq)\b/g, '≥')
    .replace(/\\(?:le|leq)\b/g, '≤')
    .replace(/\\neq\b/g, '≠')
    .replace(/\\approx\b/g, '≈')
    .replace(/\\equiv\b/g, '≡')
    .replace(/\\times\b/g, '×')
    .replace(/\\cdot\b/g, '·')
    .replace(/\\pm\b/g, '±')
    .replace(/\\partial\b/g, '∂')
    .replace(/\\nabla\b/g, '∇')
    .replace(/\\infty\b/g, '∞')
    .replace(/\\sum\b/g, '∑')
    .replace(/\\int\b/g, '∫')
    .replace(/\\prod\b/g, '∏')
    .replace(/\\to\b|\\rightarrow\b/g, '→')
    .replace(/\\implies\b/g, '⇒')
    .replace(/\\iff\b/g, '⇔')
    .replace(/\\alpha\b/g, 'α')
    .replace(/\\beta\b/g, 'β')
    .replace(/\\gamma\b/g, 'γ')
    .replace(/\\delta\b/g, 'δ')
    .replace(/\\Delta\b/g, 'Δ')
    .replace(/\\theta\b/g, 'θ')
    .replace(/\\lambda\b/g, 'λ')
    .replace(/\\mu\b/g, 'μ')
    .replace(/\\pi\b/g, 'π')
    .replace(/\\sigma\b/g, 'σ')
    .replace(/\\tau\b/g, 'τ')
    .replace(/\\phi\b/g, 'φ')
    .replace(/\\psi\b/g, 'ψ')
    .replace(/\\omega\b/g, 'ω')
    .replace(/\\Omega\b/g, 'Ω')
    .replace(/\\(?:left|right|displaystyle|limits)\b/g, '')
    .replace(/\\(?:text|mathrm|mathbf|mathcal|mathbb)\{([^{}]*)\}/g, '$1')
    .replace(/\\(max|min|log|ln|exp|sin|cos|tan|lim|arg)\b/g, '$1')
    .replace(/\\[A-Za-z]+/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return out;
}

export function formatFormulaForEmail(text: string): string {
  if (!text.includes('$') && !text.includes('\\(') && !text.includes('\\[')) return text;
  return text
    .replace(/\$\$([\s\S]*?)\$\$/g, (_m, inner: string) => formatLatexExpressionReadable(inner))
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner: string) => formatLatexExpressionReadable(inner))
    .replace(/\\\(([^)]*?)\\\)/g, (_m, inner: string) => formatLatexExpressionReadable(inner))
    .replace(/\$(?!\s)([^$\n]{1,220}?)(?<!\s)\$/g, (_m, inner: string) => formatLatexExpressionReadable(inner))
    .replace(/\s+/g, ' ')
    .trim();
}

function traceable(rows: Source[], origin: string): StudyDigestItem[] {
  const items = new Map<string, StudyDigestItem>();
  for (const row of rows) {
    if (items.has(row.id) || !row.docId || row.page < 1) continue;
    items.set(row.id, {
      ...row,
      title: stripSourceLinks(row.title) || '原页',
      detail: truncateMathSafe(stripSourceLinks(row.detail), 140),
      ...(row.documentName ? { documentName: row.documentName } : {}),
      deepLink: buildStudyDeepLink(row, origin),
    });
  }
  return [...items.values()];
}

export async function generateDailyDigest(db:D1Database, owner:string, origin:string, now:number, timezone = 'Asia/Shanghai'): Promise<StudyDigest> {
  const { start, end, digestDate } = logicalDay(now, timezone);
  const tomorrowEnd = logicalDay(end,timezone).end;
  const day = (sql:string) => db.prepare(sql).bind(owner,start,end);
  const [sessions, reading, topics, notes, logs, due, mastery, weak] = await Promise.all([
    db.prepare('SELECT * FROM study_focus_sessions WHERE owner=? AND started_at<? AND (ended_at IS NULL OR ended_at>=?)')
      .bind(owner,end,start).all<FocusRow>(),
    day(`SELECT doc_id,page FROM threads WHERE owner=?1 AND created>=?2 AND created<?3
      UNION SELECT doc_id,page FROM study_highlights WHERE owner=?1 AND created_at>=?2 AND created_at<?3`)
      .all<{ doc_id:string; page:number }>(),
    day(`SELECT m.course || ':' || m.topic_key id, COALESCE(e.topic,m.topic_key) title,
      COALESCE(m.summary,e.detail,'已掌握') detail, m.course, d.name documentName, t.doc_id docId,
      COALESCE(json_extract(t.messages,'$['||(e.turn-1)||'].page'),t.page) page,t.id threadId
      FROM memory_topic_state m JOIN memory_evidence e ON e.owner=m.owner AND e.topic_key=m.topic_key
      JOIN threads t ON t.owner=m.owner AND t.id=e.thread_id
      JOIN documents d ON d.owner=m.owner AND d.id=t.doc_id AND d.course=m.course
      WHERE m.owner=? AND e.turn>0 AND e.invalidated_at IS NULL AND m.mastery_score>=90
      AND COALESCE(m.last_reviewed_at,m.updated_at)>=? AND COALESCE(m.last_reviewed_at,m.updated_at)<?
      ORDER BY e.asked_at DESC`).all<Source>(),
    day(`SELECT n.id,n.title,COALESCE(NULLIF(n.summary,''),n.body) detail,d.course,d.name documentName,d.id docId,
      COALESCE(s.page,t.page,h.page,1) page,t.id threadId,h.id highlightId
      FROM study_notes n JOIN study_note_sources s ON n.id=s.note_id AND s.owner=n.owner
      LEFT JOIN threads t ON t.owner=n.owner AND t.id=s.thread_id AND (s.doc_id IS NULL OR s.doc_id=t.doc_id)
      JOIN documents d ON d.owner=n.owner AND d.id=COALESCE(s.doc_id,t.doc_id)
      LEFT JOIN study_highlights h ON h.owner=n.owner AND h.doc_id=d.id AND (h.note_id=n.id OR h.thread_id=t.id)
        AND h.page=COALESCE(s.page,t.page,h.page)
      WHERE n.owner=? AND n.created_at>=? AND n.created_at<? ORDER BY n.created_at DESC,h.id IS NULL,h.note_id=n.id DESC,h.updated_at DESC,s.source_key,h.id`).all<Source>(),
    day(`SELECT COUNT(*) reviewed, COALESCE(SUM(first_at>=?2),0) fresh FROM (
      SELECT card_id,MIN(reviewed_at) first_at FROM study_review_logs
      WHERE owner=?1 AND kind='flashcard' AND reviewed_at<?3 GROUP BY card_id HAVING MAX(reviewed_at)>=?2)`)
      .first<{ reviewed:number; fresh:number }>(),
    db.prepare(`SELECT s.card_id id,COALESCE(NULLIF(s.front,''),d.name) title,d.course,d.name documentName,d.id docId,
      COALESCE(s.page,t.page,src.page,h.page,1) page,t.id threadId,h.id highlightId,'间隔 ' || round(s.scheduled_days,2) || ' 天' detail
      FROM study_flashcard_schedules s
      LEFT JOIN threads t ON t.id=s.thread_id AND t.owner=s.owner AND (s.doc_id IS NULL OR t.doc_id=s.doc_id)
      LEFT JOIN study_note_sources src ON src.owner=s.owner AND src.note_id=s.note_id AND (s.doc_id IS NULL OR s.doc_id=src.doc_id)
      JOIN documents d ON d.owner=s.owner AND d.id=COALESCE(s.doc_id,t.doc_id,src.doc_id)
      LEFT JOIN study_highlights h ON h.owner=s.owner AND h.doc_id=d.id
        AND (h.note_id=s.note_id OR h.thread_id=t.id) AND h.page=COALESCE(s.page,t.page,src.page,h.page)
      WHERE s.owner=? AND s.next_review_at>=? AND s.next_review_at<? ORDER BY s.next_review_at,s.card_id,h.id IS NULL,h.note_id=s.note_id DESC,h.updated_at DESC,h.id,src.source_key`)
      .bind(owner,end,tomorrowEnd).all<Source>(),
    db.prepare("SELECT count(*) AS cols, max(name='mastered_at') AS dated FROM pragma_table_info('study_mastery')")
      .first<{cols:number;dated:number}>(),
    db.prepare(`WITH ranked AS (
      SELECT json_array(m.course,m.topic_key) id, COALESCE(e.topic,m.topic_key) title,
        COALESCE(NULLIF(m.summary,''),e.misconception,e.detail,'') detail,
        m.course, d.name documentName, d.id docId, t.id threadId,
        COALESCE(json_extract(t.messages,'$['||(e.turn-1)||'].page'),t.page) page,
        m.weakness_score, e.asked_at,
        ROW_NUMBER() OVER (PARTITION BY m.course,m.topic_key ORDER BY e.asked_at DESC,e.turn DESC,t.id) rn
      FROM memory_topic_state m JOIN memory_evidence e ON e.owner=m.owner AND e.topic_key=m.topic_key
      JOIN threads t ON t.owner=m.owner AND t.id=e.thread_id
      JOIN documents d ON d.owner=m.owner AND d.id=t.doc_id AND d.course=m.course
      WHERE m.owner=? AND m.weakness_score>0 AND m.mastery_score<90
        AND m.resolved_at IS NULL AND m.dismissed_at IS NULL
        AND e.turn>0 AND e.invalidated_at IS NULL AND e.resolved_at IS NULL
    ) SELECT id,title,detail,course,documentName,docId,threadId,page FROM ranked
      WHERE rn=1 ORDER BY weakness_score DESC,asked_at DESC,id LIMIT 3`).bind(owner).all<Source>(),
  ]);
  if (mastery?.cols) {
    // Legacy records only have their thread date until the user marks them again.
    const when = mastery.dated ? 'COALESCE(m.mastered_at,t.created)' : 't.created';
    const questions = await day(`SELECT t.id || ':' || m.question id,m.question title,'已掌握' detail,
      d.course,d.name documentName,d.id docId,t.page,t.id threadId FROM study_mastery m
      JOIN threads t ON t.owner=m.owner AND t.id=m.thread_id JOIN documents d ON d.owner=m.owner AND d.id=t.doc_id
      WHERE m.owner=? AND ${when}>=? AND ${when}<? ORDER BY ${when} DESC`).all<Source>();
    topics.results.push(...questions.results);
  }
  const { pages, activeSeconds, afkPausedSeconds, focusByDocument } = focusForDay(sessions.results,start,end,now);
  for (const {doc_id,page} of reading.results) pages.add(doc_id + ':' + page);
  const totals = new Map<string,number>();
  for (const {course,activeSeconds} of focusByDocument) totals.set(course,(totals.get(course) ?? 0)+activeSeconds);
  const focusByCourse = [...totals].map(([course,activeSeconds])=>({course, activeSeconds}));
  const weakSpots = traceable(weak.results, origin);
  const conqueredWeakSpots = traceable(topics.results, origin);
  const newTraceableNotes = traceable(notes.results, origin);
  const tomorrowDueQueue = traceable(due.results, origin);
  const digest: StudyDigest = {
    digestDate, generatedAt:now, pagesReadCount:pages.size, validFocusMinutes:Math.floor(activeSeconds/60),
    afkPausedMinutes:Math.floor(afkPausedSeconds/60), focusByCourse, weakSpots, conqueredWeakSpots, newTraceableNotes, tomorrowDueQueue,
    newFlashcardsCount:logs?.fresh ?? 0, reviewedFlashcardsCount:logs?.reviewed ?? 0,
    subject:'页边学习日报 · ' + digestDate, htmlBody:'',
    deepLinkCount:weakSpots.length + conqueredWeakSpots.length + newTraceableNotes.length + tomorrowDueQueue.length,
  };
  digest.htmlBody = renderDigestEmail(digest);
  return digest;
}

export function digestSections(d: StudyDigest) {
  return [
    ['薄弱点 Top 3 · 待攻克清单', d.weakSpots],
    ['已掌握难点', d.conqueredWeakSpots],
    ['新增笔记', d.newTraceableNotes],
    ['明日待复习', d.tomorrowDueQueue],
  ] as const;
}

export type DigestReflectionKey =
  | 'conquered'
  | 'steady'
  | 'light'
  | 'quiet';

export function buildDigestReflection(d: StudyDigest): {
  kind: DigestReflectionKey;
  pages: number;
  minutes: number;
  conquered: number;
  notes: number;
  flashcards: number;
} {
  const conquered = d.conqueredWeakSpots.length;
  const notes = d.newTraceableNotes.length;
  const flashcards = d.reviewedFlashcardsCount;
  const pages = d.pagesReadCount;
  const minutes = d.validFocusMinutes;
  const kind: DigestReflectionKey = conquered > 0
    ? 'conquered'
    : (minutes >= 15 || pages >= 3 || flashcards >= 3)
      ? 'steady'
      : (minutes > 0 || pages > 0 || notes > 0 || flashcards > 0)
        ? 'light'
        : 'quiet';
  return { kind, pages, minutes, conquered, notes, flashcards };
}

export function digestMarkdown(d:StudyDigest) {
  const plain = (value:string) => value.replace(/\s+/g,' ').replace(/[\\`*_\[\]<>|]/g,'\\$&');
  const lines = [
    '# ' + d.subject,
    `阅读 ${d.pagesReadCount} 页 · 有效专注 ${d.validFocusMinutes} 分钟 · 离开 ${d.afkPausedMinutes} 分钟`,
    `复习 ${d.reviewedFlashcardsCount} 张，其中新卡 ${d.newFlashcardsCount} 张。`,
    ...d.focusByCourse.map(({course,activeSeconds})=>`- ${plain(course || '自由学习')} · ${activeSeconds} 秒`),
  ];
  for (const [heading,items] of digestSections(d)) {
    lines.push('', '## ' + heading, '');
    if (!items.length) lines.push('暂无记录');
    for (const item of items) {
      const source = [item.course,item.documentName,`第 ${item.page} 页`].filter(Boolean).join(' · ');
      lines.push(`- ${items===d.weakSpots?'[ ] ':''}${plain(item.title)} · [${plain(source)}](${item.deepLink})`);
      if (item.detail) lines.push('  ' + plain(item.detail));
    }
  }
  return lines.join('\n');
}

const escapeHtml = (text:string) => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

export function renderDigestEmail(d:StudyDigest) {
  const section = (heading:string, items:StudyDigestItem[]) => `
    <h2 style="margin:28px 0 8px;font-size:18px">${heading} · ${items.length}</h2>
    ${items.map(item => {
      const docPart = item.documentName ? `《${item.documentName}》` : '';
      const sourceLabel = docPart
        ? `${escapeHtml(item.course)} · ${escapeHtml(docPart)}第 ${item.page} 页`
        : `${escapeHtml(item.course)} · 第 ${item.page} 页`;
      return `<div style="padding:14px 0;border-top:1px solid #dedbd4;overflow-wrap:anywhere">
      <strong>${escapeHtml(formatFormulaForEmail(item.title))}</strong>
      <p style="margin:5px 0 10px;color:#57534e">${escapeHtml(formatFormulaForEmail(item.detail))}</p>
      <a style="display:inline-block;padding:9px 14px;border-radius:8px;background:#234f48;color:#fff;text-decoration:none"
        href="${escapeHtml(item.deepLink)}">${sourceLabel}&nbsp;↗</a></div>`;
    }).join('') || '<p>暂无记录</p>'}`;
  const metric = (name:string,n:number) => `<td style="width:33%;padding:12px 4px;background:#f5f5f4;text-align:center;border-radius:8px">
    <strong style="display:block;font-size:24px">${n}</strong><span style="font-size:12px">${name}</span></td>`;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(d.subject)}</title></head>
    <body style="margin:0;background:#edece8;color:#242321;font:15px/1.6 system-ui,sans-serif">
    <div style="max-width:580px;margin:auto;padding:28px 18px;background:#fff">
    <div style="color:#57534e">页边 Pagewise · ${d.digestDate}</div>
    <h1 style="font:600 28px serif">今日学习日报</h1>
    <table role="presentation" width="100%"><tr>${metric('阅读页数',d.pagesReadCount)}${metric('专注分钟',d.validFocusMinutes)}${metric('已离开（分钟）',d.afkPausedMinutes)}</tr></table>
    <p>今日复习 ${d.reviewedFlashcardsCount} 张，其中新卡 ${d.newFlashcardsCount} 张。</p>
    ${d.focusByCourse.map(item=>`<p>${escapeHtml(item.course || '自由学习')} · ${item.activeSeconds} 秒</p>`).join('')}
    ${digestSections(d).map(([name,items])=>section(name,items)).join('')}
    </div></body></html>`;
}

function base64(text:string) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i=0; i<bytes.length; i+=8192) binary += String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
}

export function buildDigestMime(d:Pick<StudyDigest,'htmlBody'|'subject'|'generatedAt'>, recipient:string, from:string, id:string) {
  if (!normalizeLoginEmail(recipient) || !normalizeLoginEmail(from) || /[\r\n]/.test(from+recipient) ||
    !/^[\w-]+$/.test(id)) throw new Error('Invalid mail header');
  const encoded = base64(d.htmlBody);
  const lines = encoded.match(/.{1,76}/g) ?? [];
  const mime = [
    'Date: ' + new Date(d.generatedAt).toUTCString().replace('GMT','+0000'),
    'From: ' + from, 'To: ' + recipient, 'Message-ID: <' + id + '@' + from.split('@')[1] + '>',
    'Subject: =?UTF-8?B?' + base64(d.subject) + '?=', 'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', ...lines, '',
  ].join('\r\n');
  const decoded = atob(mime.split('\r\n\r\n')[1]);
  if (new TextDecoder().decode(Uint8Array.from(decoded, c => c.charCodeAt(0))) !== d.htmlBody) throw new Error('Invalid MIME payload');
  return { mime, raw:base64(mime).replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '') };
}
