'use client';

import { useState } from 'react';
import { FolderOpen, History, MoreHorizontal, Pin } from 'lucide-react';
import { useLocale } from './LocaleProvider';
import { prefetchDocumentBytes } from '../lib/document-cache';
import type { StudyDoc } from '../lib/workspace-model';

type Change = {course?: string; pinned?: boolean; visit?: boolean};
type Props = {
  docs: StudyDoc[];
  current: string;
  open: (doc: StudyDoc) => void;
  organize: (doc: StudyDoc, change: Change) => void;
  remove: (doc: StudyDoc) => void;
  move: (doc: StudyDoc) => void;
  drop: (file: File, course?: string) => void;
};

export default function Shelf({docs, current, open, organize, remove, move, drop}: Props) {
  const { t } = useLocale();
  const [view, setView] = useState('recent');
  const [menu, setMenu] = useState('');
  const sorted = [...docs].sort((a,b) => (b.visited || 0) - (a.visited || 0));
  const groups: {name: string; docs: StudyDoc[]; kind: 'pinned' | 'recent' | 'project'}[] = [];
  const pinned = sorted.filter(doc => doc.pinned);
  if (pinned.length) groups.push({name: t('已置顶'), docs: pinned, kind: 'pinned'});
  if (view === 'recent') {
    const recent = sorted.filter(doc => !doc.pinned);
    if (recent.length) groups.push({name: t('最近访问'), docs: recent, kind: 'recent'});
  } else {
    for (const course of new Set(sorted.map(doc => doc.course))) {
      groups.push({name: course, docs: sorted.filter(doc => doc.course === course), kind: 'project'});
    }
  }

  function receive(event: React.DragEvent, course?: string) {
    event.preventDefault();
    event.stopPropagation();
    const file = event.dataTransfer.files[0];
    if (file) { drop(file, course); return; }
    const doc = docs.find(item => item.id === event.dataTransfer.getData('text/x-pagewise'));
    if (doc && course) organize(doc, {course});
  }

  return <div className="shelf-content" onDragOver={event => event.preventDefault()} onDrop={event => receive(event)}>
    <div className="shelf-views">
      {['recent', 'projects'].map(id => <button type="button" key={id} aria-pressed={id === view}
        onClick={() => { setView(id); setMenu(''); }}>{id === 'recent' ? t('最近') : t('项目')}</button>)}
    </div>
    {groups.map(group => {
      const Icon = group.kind === 'recent' ? History : group.kind === 'pinned' ? Pin : FolderOpen;
      return <section className="shelf-group" key={group.kind + group.name}
        onDrop={event => receive(event, group.kind === 'project' ? group.name : undefined)}>
        <h2><Icon size={16} aria-hidden="true"/><span>{group.name}</span></h2>
        {group.docs.map(doc => {
          const selected = doc.id === current;
          const rowKey = group.kind + ':' + doc.id;
          return <div key={doc.id}>
            <div className={'shelf-row' + (selected ? ' current' : '')} draggable={doc.id !== 'sample'}
              onDragStart={event => event.dataTransfer.setData('text/x-pagewise', doc.id)}>
              <button
                type="button"
                onMouseEnter={() => { if (!selected && doc.id !== 'sample') prefetchDocumentBytes(`/api/study/docs/${doc.id}/file`); }}
                onFocus={() => { if (!selected && doc.id !== 'sample') prefetchDocumentBytes(`/api/study/docs/${doc.id}/file`); }}
                onClick={() => open(doc)}
                aria-current={selected ? 'page' : undefined}
                title={doc.name}
              >
                <span>{doc.name}</span>
              </button>
              {doc.id !== 'sample' && <button type="button" aria-label={t('整理 {0}', {0: doc.name})}
                aria-expanded={menu === rowKey} onClick={() => setMenu(menu === rowKey ? '' : rowKey)}>
                <MoreHorizontal aria-hidden="true" size={16}/>
              </button>}
            </div>
            {menu === rowKey && <div className="shelf-menu">
              <button type="button" onClick={() => { organize(doc, {pinned: !doc.pinned}); setMenu(''); }}>{doc.pinned ? t('取消置顶') : t('置顶资料')}</button>
              <button type="button" onClick={() => { move(doc); setMenu(''); }}>{t('移动到项目')}</button>
              <button type="button" onClick={() => { remove(doc); setMenu(''); }}>{t('删除')}</button>
            </div>}
          </div>;
        })}
      </section>;
    })}
  </div>;
}
