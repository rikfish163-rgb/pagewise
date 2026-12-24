import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { applyMigrations } from './sqlite-migrations.mjs';

function setup() {
  const sql = new DatabaseSync(':memory:');
  applyMigrations(sql);
  const db = {
    prepare(query) {
      const statement = sql.prepare(query);
      return {
        bind: (...args) => ({
          first: async () => statement.get(...args) ?? null,
          all: async () => ({ results: statement.all(...args) }),
          run: async () => ({ meta: statement.run(...args) }),
        }),
      };
    },
  };
  return { sql, db, owner: 'alice', origin: 'https://pw.test' };
}
function request(path, body, method = body ? 'POST' : 'GET') {
  return new Request('https://pw.test/api/study/' + path, { method, body: JSON.stringify(body) });
}
function seed() {
  const ctx = setup();
  ctx.sql.exec(`
    INSERT INTO documents VALUES ('d1','alice','A.pdf','pdf','DSP','a',1),('d2','alice','B.pdf','pdf','DSP','b',1);
    INSERT INTO study_notes(id,owner,number,title,body,write_token,created_at,updated_at) VALUES
      ('n1','alice',1,'Sampling','Band limit','a',1,1),('n2','alice',2,'Aliasing','Spectrum replicas overlap','b',1,1);
    INSERT INTO study_note_sources(note_id,source_key,owner,project,doc_id,page) VALUES
      ('n1','a','alice','DSP','d1',3),('n2','b','alice','DSP','d2',7);
    INSERT INTO memory_topic_state(owner,course,topic_key,weakness_score,summary,updated_at) VALUES('alice','DSP','Aliasing',96,'Frequency folding',1);
  `);
  return ctx;
}

import { handleExternalSync } from '../server/external-sync-service.ts';
import {
  parseObsidianMarkdownUpdate,
  noteToNotionBlocks,
  notionBlocksToMarkdown,
} from '../lib/external-sync-mcp.ts';
async function sync(ctx, provider, body) {
  const res = await handleExternalSync(
    request('sync/' + provider + '?course=DSP', body && { course: 'DSP', ...body }),
    ['sync', provider],
    ctx,
  );
  return { status: res.status, ...(await res.json()) };
}
test('Obsidian preserves source formatting, links, edits and rejects stale overwrites', async () => {
  const ctx = seed();
  ctx.sql.exec(
    "INSERT INTO study_note_edges VALUES('e','alice','n1','n2','prerequisite','base',NULL,90,'manual',1,1)",
  );
  const { files } = await sync(ctx, 'obsidian');
  const { markdown } = files[0];
  assert.match(markdown, /\[回跳原页 P3\]\(https:\/\/pw.test\/\?document=d1&page=3#reader\)/);
  assert.ok(markdown.includes('[[' + files[1].filename.slice(0, -3)));
  assert.match(markdown, /Frequency folding/);
  const edited =
    markdown.replace('Band limit', '**Band limit**') + '\n## Annotations\n> [!tip]\n> [[Book]] #review';
  const update = parseObsidianMarkdownUpdate(edited);
  assert.equal(update.body, '**Band limit**\n\n## Annotations\n> [!tip]\n> [[Book]] #review');
  assert.equal((await sync(ctx, 'obsidian', { markdown: edited })).updated, 1);
  assert.equal((await sync(ctx, 'obsidian', { markdown: edited })).updated, 0);
  assert.equal((await sync(ctx, 'obsidian', { markdown: edited + '!' })).status, 409);
  assert.equal(ctx.sql.prepare("SELECT body FROM study_notes WHERE id='n1'").get().body, update.body);
  assert.equal((await sync({ ...ctx, owner: 'bob' }, 'obsidian', { markdown: edited })).status, 404);
  assert.match((await sync(ctx, 'obsidian')).files[0].markdown, /pagewise_revision: 2/);
});
test('Notion round trip through real payloads, annotation pull and incremental push', async () => {
  const ctx = seed();
  const body = 'First\n\n- bullet\n```js\nlet x = 1;\n```\n$$x^2$$';
  const blocks = noteToNotionBlocks({ body, page: 3, deepLink: 'https://pw.test/link' });
  assert.equal(notionBlocksToMarkdown(blocks), body);
  assert.deepEqual(
    blocks.map((b) => b.type),
    ['callout', 'paragraph', 'paragraph', 'bulleted_list_item', 'code', 'equation'],
  );
  let remote,
    writes = 0,
    remoteTitle = 'Sampling';
  ctx.fetchImpl = async (url, init) => {
    assert.equal(init.headers.Authorization, 'Bearer secret');
    assert.equal(init.headers['Notion-Version'], '2022-06-28');
    const data = init.body && JSON.parse(init.body);
    if (url.endsWith('/pages/page'))
      return Response.json({ properties: { title: { title: [{ plain_text: remoteTitle }] } } });
    if (init.method === 'POST') {
      assert.equal(url, 'https://api.notion.com/v1/pages');
      assert.equal(data.parent.page_id, 'parent');
      assert.match(data.children[0].callout.rich_text[0].text.link.url, /document=d1&page=3/);
      remote = data.children.map((b, i) => ({ ...b, id: 'block' + i }));
      writes++;
      return Response.json({ id: 'page' });
    }
    if (init.method === 'PATCH') {
      assert.equal(url, 'https://api.notion.com/v1/blocks/block1');
      assert.equal(data.paragraph.rich_text[0].text.content, 'Edited locally');
      Object.assign(remote[1], data);
      writes++;
      return Response.json(remote[1]);
    }
    assert.match(url, /blocks\/page\/children/);
    return Response.json({ results: remote, has_more: false });
  };
  const run = (action) => sync(ctx, 'notion', { action, token: 'secret', targetRef: 'parent', noteId: 'n1' });
  assert.equal((await run('push')).pushed, 1);
  assert.equal((await run('push')).pushed, 0);
  ctx.sql.exec("UPDATE study_notes SET body='Edited locally',revision=2 WHERE id='n1'");
  assert.equal((await run('push')).pushed, 1);
  remote.push({ id: 'extra', type: 'paragraph', paragraph: { rich_text: [{ plain_text: 'Annotation' }] } });
  assert.equal((await run('pull')).pulled, 1);
  assert.equal(
    ctx.sql.prepare("SELECT body FROM study_notes WHERE id='n1'").get().body,
    'Edited locally\nAnnotation',
  );
  assert.equal((await run('pull')).pulled, 0);
  remoteTitle = 'Renamed in Notion';
  assert.equal((await run('pull')).pulled, 1);
  assert.equal(ctx.sql.prepare("SELECT title FROM study_notes WHERE id='n1'").get().title, remoteTitle);
  remote.shift();
  assert.equal((await run('pull')).status, 409);
  assert.equal(writes, 2);
  assert.doesNotMatch(JSON.stringify(ctx.sql.prepare('SELECT * FROM external_sync_links').get()), /secret/);
});
test('Obsidian handles blank titles and preserves custom frontmatter during Vault refresh', async () => {
  const ctx = seed();
  ctx.sql.exec("UPDATE study_notes SET title='' WHERE id='n1'");
  const { files } = await sync(ctx, 'obsidian');
  const original = files[0].markdown.replace('pagewise_note_id:', 'tags:\n  - review\npagewise_note_id:');
  const { refreshObsidianMarkdown } = await import('../lib/external-sync-mcp.ts');
  assert.equal(parseObsidianMarkdownUpdate(original).title, '');
  assert.match(refreshObsidianMarkdown(original, files[0].markdown), /tags:\n  - review/);
  assert.equal((await sync(ctx, 'obsidian', { files: [{ markdown: original }] })).updated, 0);
});
test('only one concurrent Notion destination can receive the initial push', async () => {
  const ctx = seed();
  const parents = [];
  ctx.fetchImpl = async (_, init) => {
    const parent = JSON.parse(init.body).parent.page_id;
    parents.push(parent);
    return Response.json({ id: 'child-' + parent });
  };
  const results = await Promise.all(
    ['a', 'b'].map((targetRef) =>
      sync(ctx, 'notion', { token: 'token', targetRef, noteId: 'n1', action: 'push' }),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal(parents.length, 1);
  const link = ctx.sql.prepare('SELECT * FROM external_sync_links').get();
  assert.equal(JSON.parse(link.note_mappings_json).n1.pageId, 'child-' + link.target_ref);
});
test('unchanged CRLF originals keep their revision and edits update legacy notebook too', async () => {
  const ctx = seed();
  ctx.db.batch = async (statements) => Promise.all(statements.map((statement) => statement.run()));
  ctx.sql.exec(
    "INSERT INTO notebooks VALUES('alice','old',1); INSERT INTO study_notes(id,owner,number,title,body,write_token,created_at,updated_at) VALUES ('legacy-notebook:alice','alice',9,'A   B','one'||char(13)||char(10)||'two','tok',1,1); INSERT INTO study_note_sources(note_id,source_key,owner,project,doc_id,page) VALUES ('legacy-notebook:alice','src','alice','DSP','d1',5)",
  );
  const { markdown } = (await sync(ctx, 'obsidian')).files.at(-1);
  assert.equal((await sync(ctx, 'obsidian', { markdown })).updated, 0);
  assert.equal((await sync(ctx, 'obsidian', { markdown: markdown + 'extra' })).updated, 1);
  const legacy = ctx.sql.prepare('SELECT * FROM notebooks').get();
  assert.equal(legacy.revision, 2);
  assert.match(legacy.body, /extra$/);
});

test('Notion pull checks credentials even without mappings, without reserving a destination', async () => {
  const ctx=seed(), pull=token=>sync(ctx,'notion',{action:'pull',targetRef:'parent',token});
  const calls=[];
  ctx.fetchImpl=async (url,init)=>{
    calls.push([url,init.method,init.headers.Authorization,init.redirect]);
    return new Response('private upstream detail',{status:401});
  };
  assert.deepEqual(await pull('   '),{status:400,error:'请输入有效的 Notion Integration Token。'});
  assert.equal(calls.length,0);
  const denied=await pull('bad');
  assert.equal(denied.status,401);
  assert.doesNotMatch(denied.error,/private|bad/);
  assert.deepEqual(calls,[['https://api.notion.com/v1/users/me','GET','Bearer bad','error']]);
  ctx.fetchImpl=async()=>Response.json({id:'bot'});
  assert.deepEqual(await pull('valid'),{status:200,pulled:0,pushed:0});
  assert.equal(ctx.sql.prepare('SELECT COUNT(*) n FROM external_sync_links').get().n,0);
});

test('Notion OAuth start/callback and saved connection support tokenless page listing & sync', async () => {
  const ctx = {
    ...seed(),
    env: { NOTION_OAUTH_CLIENT_ID: 'cid-1', NOTION_OAUTH_CLIENT_SECRET: 'csec-1' },
    vaultSecrets: ['test-vault-secret-32-bytes-long!'],
  };
  const startRes = await handleExternalSync(
    new Request('https://pw.test/api/study/sync/notion/oauth/start?returnTo=/#reader'),
    ['sync', 'notion', 'oauth', 'start'],
    ctx,
  );
  assert.equal(startRes.status, 302);
  const authLoc = new URL(startRes.headers.get('location'));
  assert.equal(authLoc.origin, 'https://api.notion.com');
  assert.equal(authLoc.searchParams.get('client_id'), 'cid-1');
  const state = authLoc.searchParams.get('state');
  assert.ok(state);

  ctx.fetchImpl = async (url, init) => {
    if (url === 'https://api.notion.com/v1/oauth/token') {
      return Response.json({
        access_token: 'oauth-tok-xyz',
        workspace_name: 'My Study HQ',
        duplicated_template_id: 'page-root-1',
      });
    }
    if (url === 'https://api.notion.com/v1/search') {
      assert.equal(init.headers.Authorization, 'Bearer oauth-tok-xyz');
      return Response.json({
        results: [
          { id: 'page-root-1', properties: { title: { type: 'title', title: [{ plain_text: '课程总览' }] } } },
        ],
      });
    }
    return Response.json({ id: 'child-1' });
  };

  const cbRes = await handleExternalSync(
    new Request(`https://pw.test/api/study/sync/notion/oauth/callback?code=abc&state=${state}`),
    ['sync', 'notion', 'oauth', 'callback'],
    ctx,
  );
  assert.equal(cbRes.status, 302);
  assert.match(cbRes.headers.get('location'), /sync=notion_connected/);

  const statusRes = await handleExternalSync(
    new Request('https://pw.test/api/study/sync/notion/status'),
    ['sync', 'notion', 'status'],
    ctx,
  );
  const statusData = await statusRes.json();
  assert.equal(statusData.connected, true);
  assert.equal(statusData.workspaceName, 'My Study HQ');

  const pagesRes = await handleExternalSync(
    new Request('https://pw.test/api/study/sync/notion/pages'),
    ['sync', 'notion', 'pages'],
    ctx,
  );
  const pagesData = await pagesRes.json();
  assert.equal(pagesData.pages[0].title, '课程总览');

  // Tokenless push uses encrypted saved OAuth token automatically
  const pushRes = await sync(ctx, 'notion', { action: 'push', targetRef: 'page-root-1', noteId: 'n1' });
  assert.equal(pushRes.status, 200);
  assert.equal(pushRes.pushed, 1);
});

test('standalone notes have a separate scope and round-trip with no invented page', async () => {
  const ctx=seed();
  ctx.sql.exec("INSERT INTO study_notes(id,owner,number,title,body,write_token,created_at,updated_at) VALUES ('solo','alice',3,'Solo','','a',1,1)");
  const {files}=await sync(ctx,'obsidian',{action:'export',course:''});
  assert.equal(files.length,1);
  assert.doesNotMatch(files[0].markdown,/P0|document=/);
  assert.equal(parseObsidianMarkdownUpdate(files[0].markdown).noteId,'solo');
  assert.equal((await sync(ctx,'obsidian',{course:'',markdown:files[0].markdown+'hello'})).updated,1);
  assert.equal((await sync(ctx,'obsidian')).files.length,2);
});

test('late oversized Markdown fails before the first write',async()=>{
  const ctx=seed();
  const {files}=await sync(ctx,'obsidian');
  const result=await sync(ctx,'obsidian',{files:[{markdown:files[0].markdown+'edit'},{markdown:files[1].markdown+'x'.repeat(250001)}]});
  assert.equal(result.status,400);
  assert.equal(ctx.sql.prepare('SELECT max(revision) r FROM study_notes').get().r,1);
});

test('Notion resumes a partially created remote page even after a lost append response',async()=>{
  const ctx=seed();
  ctx.sql.prepare("UPDATE study_notes SET body=? WHERE id='n1'").run(Array.from({length:205},(_,i)=>String(i)).join('\n'));
  let creates=0,remote=[],failed=false;
  ctx.fetchImpl=async(url,init)=>{
    if(init.method==='POST'){ creates++; remote=JSON.parse(init.body).children; return Response.json({id:'partial'}); }
    if(init.method==='PATCH'){
      remote.push(...JSON.parse(init.body).children);
      if(!failed){ failed=true; return new Response(null,{status:502}); }
      return Response.json({});
    }
    if(url.endsWith('/pages/partial'))return Response.json({properties:{title:{title:[{plain_text:'Sampling'}]}}});
    const offset=Number(new URL(url).searchParams.get('start_cursor'));
    return Response.json({results:remote.slice(offset,offset+100),has_more:offset+100<remote.length,next_cursor:String(offset+100)});
  };
  const run=()=>sync(ctx,'notion',{token:'secret',action:'push',targetRef:'parent',noteId:'n1'});
  assert.equal((await run()).status,502);
  assert.equal((await run()).pushed,1);
  assert.equal(creates,1);
  assert.equal(remote.length,206);
  assert.equal((await run()).pushed,0);
});

test('Notion credential corruption and failed deletes cannot appear disconnected',async()=>{
  const ctx=seed();
  ctx.sql.exec("INSERT INTO external_sync_connections(owner,provider,workspace_name,token_enc,updated_at) VALUES('alice','notion','HQ','broken',1)");
  const call=action=>handleExternalSync(request('sync/notion/'+action,action==='disconnect'?{}:undefined),['sync','notion',action],ctx);
  const res=await call('status');
  assert.equal(res.status,500);
  assert.match((await res.json()).error,/解密/);
  ctx.sql.exec("CREATE TRIGGER stop_delete BEFORE DELETE ON external_sync_connections BEGIN SELECT RAISE(ABORT,'delete failed'); END");
  await assert.rejects(call('disconnect'), /delete failed/);
});

test('OAuth writes the notice to search before the reader hash',async()=>{
  const ctx={...seed(),env:{NOTION_OAUTH_CLIENT_ID:'id',NOTION_OAUTH_CLIENT_SECRET:'secret'},vaultSecrets:['test-vault-secret-32-bytes-long!'],fetchImpl:async()=>Response.json({access_token:'tok'})};
  const oauth=(action,params)=>handleExternalSync(request('sync/notion/oauth/'+action+'?'+new URLSearchParams(params)),['sync','notion','oauth',action],ctx);
  const start=await oauth('start',{returnTo:'/?document=d1&page=3#reader'});
  const state=new URL(start.headers.get('location')).searchParams.get('state');
  const cb=await oauth('callback',{state,code:'x'});
  assert.equal(cb.headers.get('location'),'https://pw.test/?document=d1&page=3&sync=notion_connected#reader');
});
