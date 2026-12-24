import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStudyGuideMarkdown, buildPrintableStudyGuideHtml, availableGuideSections } from '../lib/study-export.ts';

const doc = { id: 'd&1', name: 'Signals.pdf', course: 'DSP' };
const input = {
  title: 'Notes: "signals"\n---', project: 'DSP', docs: [doc], exportedAt: 1000,
  reviewDocs: [{doc, entries: [{page: 5, threadId: 't 1', question: 'Why?'}]}],
  highlights: [{id:'h&1',docId:doc.id,page:3,quote:'sampling',color:'amber'}],
  notes: [{id:'n',number:1,title:'First',body:'Notes',tags:['a: b','review'],sources:[
    {project:'DSP',docId:doc.id,page:4,available:true},
    {project:'Other',docId:'private',page:1,available:true},
  ]}],
  sections: { notes:true, highlights:true, qa:true, weaknesses:true },
};

test('guide options respect real counts including empty QA and deduplicated highlights',()=>{
  const {stats}=buildStudyGuideMarkdown({...input,reviewDocs:[{doc,entries:[]}],
    highlights:[{...input.highlights[0],noteId:'n'}]});
  assert.deepEqual(availableGuideSections(stats),{notes:true,qa:false,highlights:false,weaknesses:false});
  assert.equal(stats.sectionCount,1);
});

test('optional YAML and scoped reader links preserve precise source identifiers',()=>{
  const {markdown}=buildStudyGuideMarkdown({...input,frontmatter:true,deepLinks:true,origin:'https://pw.test'});
  assert.match(markdown,/^---\ntitle: "Notes: /);
  assert.match(markdown,/course: "DSP"\nexported_at: "1970-01-01T00:00:01.000Z"\ntags: \["a: b","review"\]/);
  assert.ok(markdown.includes('https://pw.test/?document=d%261&page=3&highlight=h%261#reader'));
  assert.ok(markdown.includes('https://pw.test/?document=d%261&page=4#reader'));
  assert.ok(markdown.includes('https://pw.test/?document=d%261&page=5&thread=t+1#reader'));
  assert.doesNotMatch(markdown,/private/);
  assert.doesNotMatch(buildPrintableStudyGuideHtml('Guide',markdown),/exported_at/);
  assert.doesNotMatch(buildStudyGuideMarkdown(input).markdown,/exported_at|#reader/);
});
