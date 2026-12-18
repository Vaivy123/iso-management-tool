import { getDatabase } from '@netlify/database';
import { eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/netlify-db';
import { attachments, check, empty, valid } from '../permissions.js';
import { ensureTemplate } from '../frm17.js';
import { files, members, workspace } from './schema.ts';

const workspaceId = 1;
let database: ReturnType<typeof drizzle> | undefined;

export async function withWorkspace<Result>(write: boolean, run: (store: Awaited<ReturnType<typeof openWorkspace>>) => Promise<Result>) {
  if (!database) {
    const client = getDatabase();
    client.pool.on('error', () => console.warn('An idle workspace database connection closed unexpectedly.'));
    database = drizzle({ client });
  }
  if (!write) return run(await openWorkspace(database));
  return database.transaction(async (transaction) => run(await openWorkspace(transaction, true)));
}

type Transaction = Parameters<Parameters<ReturnType<typeof drizzle>['transaction']>[0]>[0];

async function openWorkspace(connection: ReturnType<typeof drizzle> | Transaction, lock = false) {
  if (lock) await connection.insert(workspace).values({ id: workspaceId }).onConflictDoNothing();
  const query = connection.select().from(workspace).where(eq(workspace.id, workspaceId));
  const [row] = lock ? await query.for('update') : await query;
  const settings = row?.settings ?? { company: 'Northline Engineering', workspace: 'Quality Workspace' };
  return {
    settings,
    members: () => connection.select().from(members),
    async saveSettings(value: typeof settings) {
      await connection.update(workspace).set({ settings: value }).where(eq(workspace.id, workspaceId));
    },
    async addMember(member: typeof members.$inferInsert) {
      const rows = await connection.insert(members).values(member).onConflictDoNothing().returning({ email: members.email });
      check(rows.length, 409, 'This email or full name is already in use.');
    },
    async updateMember(email: string, role: string, disabled: boolean) {
      const rows = await connection.update(members).set({ role, disabled: Number(disabled) })
        .where(eq(members.email, email)).returning({ email: members.email });
      check(rows.length, 404, 'Account not found.');
    },
    load() {
      const records = (row?.records ?? empty()) as ReturnType<typeof empty>;
      records.projects ||= [];
      ensureTemplate(records);
      return { version: row?.version ?? 0, records };
    },
    async download(id: string) {
      const [file] = await connection.select().from(files).where(eq(files.id, id));
      return file?.content;
    },
    async save(previous: { version: number; records: ReturnType<typeof empty> }, next: ReturnType<typeof empty>, uploads: { id: string; content: string }[] = []) {
      const oldFiles = attachments(previous.records);
      const newFiles = attachments(next);
      const added = new Map<string, Buffer>();
      let bytes = 0;
      for (const { id, content } of uploads) {
        valid(typeof id === 'string' && newFiles.has(id) && !oldFiles.has(id) && !added.has(id) && typeof content === 'string');
        const file = Buffer.from(content, 'base64');
        bytes += file.length;
        check(bytes <= 3 * 1024 * 1024, 413, 'The combined attachment limit is 3 MB per save.');
        added.set(id, file);
      }
      for (const id of newFiles.keys()) valid(oldFiles.has(id) || added.has(id));
      const version = previous.version + 1;
      await connection.update(workspace).set({ records: next, version }).where(eq(workspace.id, workspaceId));
      if (added.size) await connection.insert(files).values(Array.from(added, ([id, content]) => ({ id, content })));
      const removed = [...oldFiles.keys()].filter((id) => !newFiles.has(id));
      if (removed.length) await connection.delete(files).where(inArray(files.id, removed));
      return { version, records: next };
    },
  };
}
