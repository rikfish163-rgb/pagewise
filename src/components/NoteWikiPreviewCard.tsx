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
    <aside className="nb-wiki-preview" role="tooltip" id={id} style={style}>
      <strong><span>{noteNumber(note.number)}</span> {note.title || t('未命名笔记')}</strong>
      {excerpt && <p>{excerpt}</p>}
    </aside>
  );
}
