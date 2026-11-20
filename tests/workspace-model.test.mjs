import test from 'node:test';
import assert from 'node:assert/strict';
import { updateThread, documentThreads, selectionLabel } from '../lib/workspace-model.ts';
test('concurrent reply changes only its own discussion', () => {
 const threads = [{id:'a',docId:'d',page:1,messages:[]},{id:'b',docId:'d',page:2,messages:[]}];
 const next=updateThread(threads,'a',t=>({...t,messages:[{role:'assistant',content:'answer'}]}));
 assert.equal(next[0].messages.length,1); assert.equal(next[1],threads[1]);
});
test('document discussion list cannot leak other documents',()=> {
 assert.deepEqual(documentThreads([{id:'a',docId:'x'},{id:'b',docId:'y'}],'x').map(t=>t.id),['a']);
});
test('image-only selection receives a readable label',()=>assert.equal(selectionLabel({page:3,image:'data:image/png;base64,x'}),'第 3 页 · 框选区域'));
