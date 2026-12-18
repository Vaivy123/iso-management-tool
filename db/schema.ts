import { bytea, integer, jsonb, pgTable, text } from 'drizzle-orm/pg-core';

export const workspace = pgTable('iso_workspace', {
  id: integer('id').primaryKey(),
  version: integer('version').notNull().default(0),
  records: jsonb('records'),
  settings: jsonb('settings').$type<{ company: string; workspace: string }>(),
});

export const members = pgTable('iso_members', {
  email: text('email').primaryKey(),
  name: text('name').notNull().unique(),
  role: text('role').notNull(),
  disabled: integer('disabled').notNull().default(0),
});

export const files = pgTable('iso_files', {
  id: text('id').primaryKey(),
  content: bytea('content').notNull(),
});
