'use client';

import { useEffect, useState, useSyncExternalStore, type MouseEvent } from 'react';
import { studyRequest } from './useToolRequest';
import type { ToolStatusTone } from './FormulaOcrTool';
import { triggerBlobDownload } from '../../lib/blob-download';
import type { StudyNote } from '../../lib/notebook-model';
import { exportObsidianMarkdown, refreshObsidianMarkdown, contentHash, parseObsidianMarkdownUpdate } from '../../lib/external-sync-mcp';

function closePanel(event: MouseEvent) {
  event.currentTarget.closest('dialog')?.dispatchEvent(new Event('cancel'));
}

type BundleFile = { filename: string; markdown: string; title?: string; course?: string; page?: number };

type PickerWindow = Window & {
  showDirectoryPicker?: (options: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
};
function download(files: BundleFile[]) {
  triggerBlobDownload(new Blob([JSON.stringify({ files }, null, 2)], { type: 'application/json' }),
    'Pagewise-Markdown.json', 'application/json');
}

async function localFile(dir: FileSystemDirectoryHandle, name: string) {
  try {
    const handle = await dir.getFileHandle(name);
    return (await handle.getFile()).text();
  } catch (e) {
    if (e instanceof DOMException && e.name === 'NotFoundError') return null;
    throw e;
  }
}
// Filenames are presentation only. Keep existing vault paths across local and remote renames.
export async function syncVault(dir: FileSystemDirectoryHandle, course: string, load: () => Promise<BundleFile[]>) {
  const originals = new Map<string, {name: string; text: string}>();
  const entries = dir as FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> };
  for await (const handle of entries.values()) {
    if (handle.kind !== 'file' || !/\.md$/i.test(handle.name)) continue;
    const text = await localFile(dir, handle.name);
    if (!text || !/^\uFEFF?---\r?\n/.test(text) || !/^pagewise_note_id:/m.test(text)) continue;
    const local = parseObsidianMarkdownUpdate(text);
    if (local.course !== course) continue;
    if (originals.has(local.noteId)) throw new Error('Duplicate note · ' + handle.name);
    originals.set(local.noteId, {name:handle.name, text});
  }
  const changes = [];
  const files = await load();
  const paths = new Map<string,string>();
  for (const file of files) {
    const cloud = parseObsidianMarkdownUpdate(file.markdown);
    const original = originals.get(cloud.noteId);
    paths.set(cloud.noteId, original?.name ?? file.filename);
    if (!original) {
      if (await localFile(dir, file.filename) !== null) throw new Error('File collision · ' + file.filename);
      continue;
    }
    const vault = parseObsidianMarkdownUpdate(original.text);
    if (vault.title === cloud.title && vault.body === cloud.body) continue;
    if (vault.revision !== cloud.revision && vault.baseHash === await contentHash(vault.title, vault.body)) continue;
    changes.push({ markdown: original.text });
  }
  if (changes.length) await studyRequest('sync/obsidian', { course, files: changes });
  const fresh = changes.length ? await load() : files;
  const aliases = new Map<string,string>();
  for (const file of fresh) {
    const id = parseObsidianMarkdownUpdate(file.markdown).noteId;
    const path = paths.get(id);
    if (!path) throw new Error('Notebook changed');
    aliases.set(file.filename.slice(0,-3), path.slice(0,-3));
  }
  for (const file of fresh) {
    const id = parseObsidianMarkdownUpdate(file.markdown).noteId;
    file.filename = paths.get(id)!;
    const original = originals.get(id)?.text ?? null;
    const marker = file.markdown.indexOf('<!-- pagewise:body -->');
    const header = file.markdown.slice(0, marker).replace(/^- \[\[(Pagewise-[^|\n]+)\|/gm,
      (match, name) => aliases.has(name) ? '- [[' + aliases.get(name) + '|' : match);
    const markdown = header + file.markdown.slice(marker);
    const output = original === null ? markdown : refreshObsidianMarkdown(original, markdown);
    if (output === original) continue;
    if ((await localFile(dir, file.filename)) !== original) throw new Error('File changed · ' + file.filename);
    const handle = await dir.getFileHandle(file.filename, { create: true });
    const writer = await handle.createWritable();
    await writer.write(output);
    await writer.close();
  }
  return fresh;
}

export function SyncTool({ course, en, active, initialSyncNotice }: {
  course: string; en: boolean; active: boolean; initialSyncNotice?: string;
}) {
  const [counts, setCounts] = useState<{course: number; standalone: number}>();
  const [standalone, setStandalone] = useState<boolean>();
  const independent = !course || (standalone ?? (counts?.course === 0 && counts.standalone > 0));
  const syncCourse = independent ? '' : course;
  const count = independent ? counts?.standalone : counts?.course;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(initialSyncNotice ?? '');
  const [messageTone, setMessageTone] = useState<ToolStatusTone>('info');
  const [vaultDir, setVaultDir] = useState<FileSystemDirectoryHandle>();
  const vault = vaultDir?.name;
  const [files, setFiles] = useState<BundleFile[]>([]);
  const [token, setToken] = useState('');
  const [targetRef, setTarget] = useState('');
  const [notionStatus, setNotionStatus] = useState<{
    oauthConfigured: boolean;
    connected: boolean;
    workspaceName: string;
    defaultTargetId: string;
  }>({ oauthConfigured: false, connected: false, workspaceName: '', defaultTargetId: '' });
  const [notionPages, setNotionPages] = useState<Array<{ id: string; title: string; url?: string }>>([]);
  const [notionError, setNotionError] = useState('');
  const [showManualNotion, setShowManualNotion] = useState(false);

  useEffect(() => {
    if (!active || busy) return;
    let alive = true;
    const failed = (e: Error) => {
      if (alive) {
        setMessageTone('error');
        setMessage(e.message);
      }
    };
    void studyRequest<{notes: StudyNote[]}>('notes').then(({notes}) => {
      if (alive) setCounts({
        standalone: notes.filter(n => !n.sources.length).length,
        course: notes.filter(n => n.sources.some(s => s.project === course)).length,
      });
    }).catch(failed);
    void studyRequest<typeof notionStatus>('sync/notion/status').then(async st => {
      if (!alive) return;
      setNotionError('');
      setNotionStatus(st);
      if (!st.connected) return;
      const {pages} = await studyRequest<{pages: typeof notionPages}>('sync/notion/pages');
      if (!alive) return;
      setNotionPages(pages);
      setTarget(prev => prev || st.defaultTargetId || pages[0]?.id || '');
    }).catch((error: Error) => {
      if (alive) setNotionError(error.message);
    });
    return () => { alive = false; };
  }, [active, course, busy]);
  const canPickDirectory = useSyncExternalStore(
    () => () => {},
    () => typeof (window as PickerWindow).showDirectoryPicker === 'function',
    () => false,
  );
  async function run(work: () => Promise<string | void>) {
    setBusy(true);
    setMessage('');
    setMessageTone('info');
    try {
      const notice = await work();
      setMessageTone('success');
      setMessage(notice || '');
    } catch (e) {
      const error = e instanceof Error ? e.message : '';
      if (e instanceof Error && e.name === 'AbortError') {
        setMessageTone('info');
        setMessage(en ? 'Folder selection canceled.' : '已取消选择文件夹。');
      } else {
        setMessageTone('error');
        if (/Notion/.test(error))
          setMessage(error);
        else if (/collision|changed|conflict|duplicate|preserved/i.test(error))
          setMessage(en ? 'The source changed. Reload and review before retrying.' : '来源或版本已变化，请刷新并核对内容后再试。');
        else if (e instanceof SyntaxError || /Obsidian|Markdown|metadata|note title|bundle/i.test(error))
          setMessage(en ? 'Choose a valid Pagewise Markdown file or JSON bundle.' : '请选择有效的 Pagewise Markdown 文件或 JSON 文件包，请保留页首信息和正文标记。');
        else if (/No notes|暂无笔记/.test(error)) setMessage(error);
        else setMessage(en ? 'Could not complete the request. Check your input and connection.' : '操作未完成，请检查输入内容和网络连接。');
      }
    } finally {
      setBusy(false);
    }
  }
  const loadFiles = async (): Promise<BundleFile[]> => {
    const response = await studyRequest<{ files: BundleFile[] }>('sync/obsidian?course=' + encodeURIComponent(syncCourse));
    if (!response.files.length) throw new Error(en ? 'No notes in this scope.' : '当前范围暂无笔记。');
    return response.files;
  };
  const connectVault = async (switchFolder = false) => {
    const picker = (window as PickerWindow).showDirectoryPicker;
    if (!picker) throw new Error('Directory access unavailable');
    const dir = !switchFolder && vaultDir ? vaultDir : await picker.call(window, {mode:'readwrite'});
    if (!count) {
      setVaultDir(dir);
      return en ? 'Vault selected for this session.' : '已为本次会话选择笔记库。';
    }
    const output = await syncVault(dir, syncCourse, loadFiles);
    setVaultDir(dir);
    setFiles(output);
    return (en ? 'Synced with Obsidian · ' : '已与 Obsidian 双向同步 · ') + output.length + (en ? ' notes' : ' 篇笔记');
  };
  const openObsidianUri = (file: BundleFile) =>
    'obsidian://open?' +
    new URLSearchParams({
      ...(vault ? { vault } : {}),
      file: file.filename,
    });
  return (
    <section className="pw-tool-body" aria-busy={busy}>
      {course && <label>{en ? 'Sync scope' : '同步范围'}
        <select disabled={busy} value={syncCourse} onChange={e => {setStandalone(!e.target.value); setFiles([]);}}>
          <option value={course}>{course} ({counts?.course ?? '…'})</option>
          <option value="">{en ? 'Standalone notes' : '独立笔记'} ({counts?.standalone ?? '…'})</option>
        </select>
      </label>}
      {count === 0 && <aside className="academic-empty">
        <p>{en ? 'No notes here yet. You can connect now.' : '当前范围暂无笔记，可先连接笔记库或授权 Notion。'}</p>
        <div>
          <a href="#notebook" onClick={closePanel}>{en ? 'Open notebook' : '前往笔记本'}</a>
          <button type="button" disabled={busy} onClick={event => {
            closePanel(event);
            window.dispatchEvent(new CustomEvent('pagewise:open-command-palette'));
          }}>{en ? 'Import via commands' : '在命令面板中导入资料'}</button>
          <a href="?document=sample">{en ? 'Open sample' : '打开示例讲义'}</a>
        </div>
      </aside>}
      <div className="pw-sync-grid">
        <section className="pw-sync-card" aria-label="Obsidian">
          <header className="pw-sync-card-head">
            <div className="pw-sync-brand">
              <span className="pw-sync-logo is-obsidian" aria-hidden="true">◆</span>
              <div>
                <strong>Obsidian</strong>
                <small>{vault ? (en ? `Vault: ${vault}` : `已连接笔记库：${vault}`) : (en ? 'Local Markdown vault' : '本地双向同步 · 自动保留双链与页码回跳')}</small>
              </div>
            </div>
            {vault && <span className="pw-sync-pill is-connected">{en ? 'Connected' : '已连接'}</span>}
          </header>

          <div className="pw-sync-actions">
            {canPickDirectory ? (
              <button type="button" disabled={busy}
                className="primary"
                onClick={() => run(() => connectVault())}
              >
                {vault
                  ? (en ? 'Sync Obsidian Vault Now' : '立即双向同步到 Obsidian')
                  : (en ? 'Connect Obsidian Vault' : '授权连接本地 Obsidian 笔记库')}
              </button>
            ) : (
              <button type="button" disabled={busy}
                className="primary"
                onClick={() =>
                  run(async () => {
                    const list = await loadFiles();
                    setFiles(list);
                    download(list);
                    return (en ? 'Exported · ' : '已导出笔记包 · ') + list.length;
                  })
                }
              >
                {en ? 'Export for Obsidian' : '导出 Obsidian 笔记包'}
              </button>
            )}

            {vault && (
              <a
                className="pw-sync-link-btn"
                href={`obsidian://open?${new URLSearchParams({ vault }).toString()}`}
              >
                {en ? 'Open in Obsidian' : '在 Obsidian 中打开'}
              </a>
            )}
          </div>

          <div className="pw-sync-secondary">
            {vault && canPickDirectory && (
              <button type="button" disabled={busy}
                onClick={() => run(() => connectVault(true))}
              >
                {en ? 'Switch vault' : '更换文件夹'}
              </button>
            )}
            {canPickDirectory && (
              <button type="button" disabled={busy}
                onClick={() =>
                  run(async () => {
                    const list = await loadFiles();
                    setFiles(list);
                    download(list);
                  })
                }
              >
                {en ? 'Export .json' : '导出笔记包'}
              </button>
            )}
            <label className="bundle-picker">
              {en ? 'Import .md / .json' : '导入 Markdown'}
              <input disabled={busy}
                className="sr-only"
                type="file"
                accept=".md,.json"
                multiple
                onChange={(e) => {
                  const selected = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  if (selected.length)
                    void run(async () => {
                      const items = [];
                      for (const f of selected) {
                        const text = await f.text();
                        const batch = f.name.toLowerCase().endsWith('.json') ? JSON.parse(text)?.files : [{ markdown: text }];
                        if (!Array.isArray(batch) || !batch.length || items.length + batch.length > 500)
                          throw new Error('Invalid bundle');
                        for (const item of batch) {
                          if (typeof item?.markdown !== 'string') throw new Error('Invalid Markdown');
                          parseObsidianMarkdownUpdate(item.markdown);
                          items.push({ markdown: item.markdown });
                        }
                      }
                      const response = await studyRequest<{ updated: number }>('sync/obsidian', { course: syncCourse, files: items });
                      setFiles(await loadFiles());
                      return (en ? 'Updated · ' : '已导入更新 · ') + response.updated;
                    });
                }}
              />
            </label>
          </div>

          {files.length > 0 && (
            <ul className="bundle-links">
              {files.map((file) => (
                <li key={file.filename}>
                  <span className="bundle-file-meta">
                    <strong>{file.title || file.filename}</strong>
                    {file.page ? <small> · P{file.page}</small> : null}
                  </span>
                  <a href={openObsidianUri(file)}>{en ? 'Open' : '在 Obsidian 打开'}</a>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="pw-sync-card" aria-label="Notion">
          <header className="pw-sync-card-head">
            <div className="pw-sync-brand">
              <span className="pw-sync-logo is-notion" aria-hidden="true">N</span>
              <div>
                <strong>Notion</strong>
                <small>
                  {notionStatus.connected
                    ? (en ? `Workspace: ${notionStatus.workspaceName}` : `已授权工作区：${notionStatus.workspaceName}`)
                    : (en ? 'One-click OAuth & page sync' : '授权工作区后选择目标页面即可一键同步')}
                </small>
              </div>
            </div>
            {notionStatus.connected && <span className="pw-sync-pill is-connected">{en ? 'Connected' : '已授权'}</span>}
          </header>

          {notionError && <p role="alert">{notionError}</p>}
          {notionStatus.connected ? (
            <>
              <div className="pw-sync-page-picker">
                {notionPages.length > 0 && (
                  <select disabled={busy}
                    aria-label={en ? 'Target Notion page' : '选择 Notion 目标页面'}
                    value={targetRef}
                    onChange={(e) => setTarget(e.target.value)}
                  >
                    <option value="">{en ? 'Select a Notion page…' : '选择要同步到的 Notion 页面…'}</option>
                    {notionPages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                )}
                <input disabled={busy}
                  aria-label={en ? 'Target Notion page ID' : '目标 Notion 页面 ID'}
                  placeholder={en ? 'Target Notion page ID' : '也可直接输入目标页面 ID'}
                  value={targetRef}
                  onChange={(e) => setTarget(e.target.value)}
                />
                <button type="button" disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const pRes = await fetch('/api/study/sync/notion/pages', { cache: 'no-store' });
                      if (!pRes.ok) throw new Error('Notion 页面刷新失败');
                      const pData = (await pRes.json()) as { pages?: Array<{ id: string; title: string; url?: string }> };
                      const list = pData.pages ?? [];
                      setNotionError('');
                      setNotionPages(list);
                      if (!targetRef && list[0]?.id) setTarget(list[0].id);
                      return (en ? 'Loaded pages · ' : '已刷新可访问页面 · ') + list.length;
                    })
                  }
                >
                  {en ? 'Refresh' : '刷新页面'}
                </button>
              </div>

              <div className="pw-sync-actions">
                <button
                  type="button"
                  className="primary"
                  disabled={busy || !count || !targetRef.trim()}
                  onClick={() =>
                    run(async () => {
                      const { pushed, pulled } = await studyRequest<{ pushed: number; pulled: number }>('sync/notion', {
                        course: syncCourse,
                        action: 'sync',
                        targetRef: targetRef.trim(),
                      });
                      return (en ? 'Synced (push/pull) · ' : '双向同步完成（上传/拉取）· ') + pushed + ' / ' + pulled;
                    })
                  }
                >
                  {en ? 'Two-way sync' : '一键双向同步'}
                </button>
                <button
                  type="button"
                  disabled={busy || !count || !targetRef.trim()}
                  onClick={() =>
                    run(async () => {
                      const { pushed } = await studyRequest<{ pushed: number; pulled: number }>('sync/notion', {
                        course: syncCourse,
                        action: 'push',
                        targetRef: targetRef.trim(),
                      });
                      return (en ? 'Uploaded · ' : '已上传到 Notion · ') + pushed;
                    })
                  }
                >
                  {en ? 'Push' : '上传'}
                </button>
                <button
                  type="button"
                  disabled={busy || !count || !targetRef.trim()}
                  onClick={() =>
                    run(async () => {
                      const { pulled } = await studyRequest<{ pushed: number; pulled: number }>('sync/notion', {
                        course: syncCourse,
                        action: 'pull',
                        targetRef: targetRef.trim(),
                      });
                      return (en ? 'Pulled · ' : '已从 Notion 拉取 · ') + pulled;
                    })
                  }
                >
                  {en ? 'Pull' : '拉取'}
                </button>
                <button type="button" disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await studyRequest('sync/notion/disconnect', {});
                      setNotionStatus((prev) => ({ ...prev, connected: false, workspaceName: '', defaultTargetId: '' }));
                      setNotionError('');
                      setNotionPages([]);
                      setTarget('');
                      return en ? 'Disconnected Notion.' : '已断开 Notion 授权。';
                    })
                  }
                >
                  {en ? 'Disconnect' : '断开'}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="pw-sync-actions">
                {notionStatus.oauthConfigured ? (
                  <a
                    className="pw-sync-oauth-btn"
                    href={`/api/study/sync/notion/oauth/start?returnTo=${encodeURIComponent(
                      typeof window !== 'undefined' ? window.location.pathname + window.location.search + window.location.hash : '/#reader',
                    )}`}
                  >
                    {en ? 'Authorize with Notion' : '跳转 Notion 一键授权'}
                  </a>
                ) : (
                  <button type="button" disabled={busy}
                    className="primary"
                    onClick={() => {
                      window.open('https://www.notion.so/profile/integrations', '_blank', 'noopener,noreferrer');
                      setShowManualNotion(true);
                    }}
                  >
                    {en ? 'Connect Notion Account' : '前往 Notion 授权连接'}
                  </button>
                )}
                <button type="button" disabled={busy} onClick={() => setShowManualNotion((v) => !v)}>
                  {showManualNotion ? (en ? 'Hide token input' : '收起密钥连接') : (en ? 'Use Integration Token' : '使用密钥连接')}
                </button>
              </div>

              {showManualNotion && (
                <div className="pw-sync-connect-form">
                  <input disabled={busy}
                    type="password"
                    aria-label={en ? 'Notion Integration Token' : 'Notion 授权密钥'}
                    placeholder={en ? 'Paste Notion Internal Integration Secret (ntn_...)' : '粘贴 Notion 授权密钥（仅需绑定一次，后续自动选择页面）'}
                    autoComplete="off"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                  />
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || !token.trim()}
                    onClick={() =>
                      run(async () => {
                        const res = await studyRequest<{
                          connected: boolean;
                          workspaceName: string;
                          pages: Array<{ id: string; title: string; url?: string }>;
                        }>('sync/notion/connect', { token: token.trim() });
                        setNotionStatus((prev) => ({
                          ...prev,
                          connected: true,
                          workspaceName: res.workspaceName,
                          defaultTargetId: res.pages[0]?.id ?? '',
                        }));
                        setNotionError('');
                        setNotionPages(res.pages);
                        if (res.pages[0]?.id) setTarget(res.pages[0].id);
                        setToken('');
                        setShowManualNotion(false);
                        return (en ? 'Connected to ' : '已授权连接工作区：') + res.workspaceName;
                      })
                    }
                  >
                    {en ? 'Verify & Connect' : '验证并绑定'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>
      <details>
        <summary>{en ? 'Preview export template' : '预览导出模板'}</summary>
        <pre className="pw-code-preview">{exportObsidianMarkdown({
          id: 'example', course: syncCourse, revision: 1, filename: 'Pagewise-002.md',
          title: en ? 'Example note' : '示例笔记', body: '[[#001]]', page: 0, deepLink: '/#notebook',
        }, ['Pagewise-001|#001'], [], '…')}</pre>
      </details>
      <small>{en
        ? '[[#001]] stays in the body. Matching notes in this scope get a file link above it, not a block anchor. Keep pagewise_note_id when renaming.'
        : '正文保留 [[#001]]，同范围内的目标会在正文上方映射为文件双链（非块锚点）。改名时保留 pagewise_note_id，用它识别同一篇笔记。'}</small>
      <output className="pw-tool-status" data-tone={busy ? 'info' : messageTone} aria-live="polite">{busy ? (en ? 'Working…' : '处理中…') : message}</output>
    </section>
  );
}
