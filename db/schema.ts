import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core';

export const documents = sqliteTable('documents', {
  id: text('id').primaryKey(), owner: text('owner').notNull(),
  name: text('name').notNull(), kind: text('kind').notNull(), course: text('course').notNull(),
  objectKey: text('object_key').notNull(), created: integer('created').notNull(),
}, t => [index('documents_owner').on(t.owner)]);

export const threads = sqliteTable('threads', {
  id: text('id').primaryKey(), owner: text('owner').notNull(),
  docId: text('doc_id').notNull().references(() => documents.id, { onDelete:'cascade' }),
  // image is an R2 object key, never inline image data.
  page: integer('page').notNull(), selectionText: text('selection_text'), image: text('image'), rect: text('rect'),
  messages: text('messages').notNull().default('[]'), refs: text('refs').notNull().default('[]'),
  created: integer('created').notNull(),
}, t => [index('threads_owner_doc').on(t.owner,t.docId)]);
