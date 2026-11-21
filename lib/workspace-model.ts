import type { TutorProcessing } from './tutor-models';
export type Selection = { page: number; text?: string; image?: string; rect?: number[] };
export type Message = { role: string; content: string; processing?: TutorProcessing };
export type Discussion = Selection & { id: string; docId: string; messages: Message[]; refs?: string[] };
export type StudyDoc = { id: string; name: string; kind: 'pdf' | 'pptx'; course: string; pinned?:number; visited?:number };
export function dismissSelection<T extends {id:string}>(threads:T[],id:string,pending:boolean,draft:string):T[] {
  return id.startsWith('draft-') && !pending && !draft.trim() ? threads.filter(t=>t.id!==id) : threads;
}
export function updateThread<T extends {id:string}>(threads:T[],id:string,update:(thread:T)=>T):T[] {
  return threads.map(thread=>thread.id===id?update(thread):thread);
}
export function documentThreads<T extends {docId:string}>(threads:T[],docId:string):T[] {
  return threads.filter(thread=>thread.docId===docId);
}
export function selectionLabel(selection:Selection):string {
  return selection.text?.trim() || (selection.image ? `第 ${selection.page} 页 · 框选区域` : `第 ${selection.page} 页 · 自由提问`);
}
