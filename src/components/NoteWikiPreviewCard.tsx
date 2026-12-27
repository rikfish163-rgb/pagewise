'use client';

import type { CSSProperties } from 'react';
import { noteExcerpt, noteNumber, type StudyNote } from '../lib/notebook-model';
import { useLocale } from './LocaleProvider';
import './notebook.css';

export type WikiNote = Pick<StudyNote, 'id' | 'number' | 'title'> & Partial<Pick<StudyNote, 'body' | 'summary'>>;

export default function NoteWikiPreviewCard({ note, id, style }: {
  note: WikiNote;
  id?: string;
  style?: CSSProperties;
}) {
  const { t } = useLocale();
  const excerpt = note.summary?.trim() || noteExcerpt(note.body ?? '');
  return (
    <aside
      className="nb-wiki-preview"
      role="tooltip"
      id={id}
      style={{
        ...style,
        background: 'var(--glass-2-bg, var(--elevated, var(--paper)))',
        WebkitBackdropFilter: 'var(--glass-2-filter)',
        backdropFilter: 'var(--glass-2-filter)',
        boxShadow: 'inset 0 1px 0 var(--edge-highlight), 0 12px 32px -8px rgb(var(--shadow-rgb) / 0.14), 0 2px 6px -1px rgb(var(--shadow-rgb) / 0.06)',
      }}
    >
      <strong><span>{noteNumber(note.number)}</span> {note.title || t('未命名笔记')}</strong>
      {excerpt && <p>{excerpt}</p>}
    </aside>
  );
}
