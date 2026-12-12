import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNoteSourceLink, discussionNoteBlocks, roundSourceLines } from '../lib/workspace-notes.ts';
import { buildFigureCardNoteContent } from '../lib/multimodal-presets.ts';

const doc='doc-a';
const link=page=>page?`[第 ${page} 页](https://pagewise.test/?document=${doc}&page=${page}#reader)`:'[来源讲义](https://pagewise.test/?document='+doc+'#reader)';
const discussion={
  id:'t',docId:doc,page:1,text:'卷积核',messages:[
    {role:'user',content:'感受野和池化的关系？',createdAt:1,page:2},
    {role:'assistant',content:'池化扩大感受野。',createdAt:2,sources:[
      {docId:doc,page:2,text:'感受野定义',kind:'page'},
      {docId:doc,page:5,text:'池化层图示',kind:'page'},
    ]},
    {role:'user',content:'1/q',createdAt:3,page:5},
    {role:'assistant',content:'第二段讲解。',createdAt:4,sources:[
      {docId:doc,page:7,text:'跨页结论',kind:'page'},
    ]},
  ],
};

test('each answered round keeps its own pages, original text and page links',()=>{
  const blocks=discussionNoteBlocks(discussion,doc,{heading:'讲义',link});
  const body=blocks.join('\n\n');
  for(const text of ['感受野定义','池化层图示','跨页结论','第 2 页','第 5 页','第 7 页'])assert.ok(body.includes(text),text);
  assert.match(body,/主题：感受野和池化的关系/);
  assert.equal((body.match(/### 回答/g)||[]).length,2);
  assert.equal((body.match(/#### 本轮引用/g)||[]).length,2);
});

test('legacy rounds without stored evidence point back to their own question page, not the discussion start',()=>{
  const legacy={...discussion,page:1,messages:[
    {role:'user',content:'问题',createdAt:1,page:6},
    {role:'assistant',content:'旧回答',createdAt:2},
  ]};
  const lines=roundSourceLines(legacy.messages[1],doc,legacy.messages[0].page,link).join('\n');
  assert.match(lines,/第 6 页/);
  assert.match(lines,/本轮起点/);
  assert.doesNotMatch(lines,/第 1 页/);
});

test('a note never embeds raw image data',()=>{
  const withImage={...discussion,messages:[
    {role:'user',content:'看图',createdAt:1,page:2},
    {role:'assistant',content:'答',createdAt:2,sources:[{docId:doc,page:2,text:'截图',kind:'attachment'}]},
  ]};
  assert.doesNotMatch(discussionNoteBlocks(withImage,doc,{heading:'讲义',link}).join('\n'),/data:image/);
});

test('buildNoteSourceLink emits clean relative deep links without leaking localhost origin',()=>{
  const pageLink=buildNoteSourceLink({docId:'doc-a',page:3,threadId:'thread-1',highlightId:'hl-9'});
  assert.equal(pageLink,'[查看第 3 页原文](/?document=doc-a&page=3&thread=thread-1&highlight=hl-9#reader)');
  assert.doesNotMatch(pageLink,/127\.0\.0\.1|localhost|https?:/);

  const draftLink=buildNoteSourceLink({docId:'doc-a',page:2,threadId:'draft-abc'});
  assert.equal(draftLink,'[查看第 2 页原文](/?document=doc-a&page=2#reader)');
  assert.doesNotMatch(draftLink,/draft-abc/);
});

test('figure card preset preserves trusted same-origin thread image and omits raw coordinates',()=>{
  const uuid='123e4567-e89b-12d3-a456-426614174000';
  const imageUrl=`/api/study/threads/${uuid}/image`;
  const card=buildFigureCardNoteContent({
    docTitle:'采样与混叠',
    page:5,
    sourceLink:buildNoteSourceLink({docId:'doc-1',page:5}),
    imageUrl,
    rect:[0.14,0.4,0.58,0.25],
    locale:'zh-CN',
  });
  assert.match(card.text,new RegExp(`!\\[第 5 页图卡\\]\\(${imageUrl.replace(/\//g,'\\/')}\\)`));
  assert.doesNotMatch(card.text,/14%, 40%|58%×25%/);
  assert.doesNotMatch(card.text,/127\.0\.0\.1|localhost/);

  // Untrusted external URLs are rejected
  const blocked=buildFigureCardNoteContent({
    docTitle:'采样与混叠',
    page:5,
    sourceLink:buildNoteSourceLink({docId:'doc-1',page:5}),
    imageUrl:'https://evil.example/tracker.png',
    locale:'zh-CN',
  });
  assert.doesNotMatch(blocked.text,/evil\.example/);
});
