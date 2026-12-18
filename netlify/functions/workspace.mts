import { readFileSync } from 'node:fs';
import { verifyRequestOrigin } from '@netlify/identity';
import { getWorkspaceIdentity, type WorkspaceIdentityContext } from '../lib/workspace-identity.mts';
import { withWorkspace } from '../../db/workspace.ts';
import { check, roleFlags, valid } from '../../permissions.js';
import workspaceRoutes from '../../workspace-routes.js';

const roles = ['Manager', 'Project Owner'];
const maxRequest = 4 * 1024 * 1024 + 128 * 1024;

async function readInput(request: Request) {
  check(request.headers.get('content-type')?.split(';')[0] === 'application/json', 415, 'Expected JSON.');
  check(Number(request.headers.get('content-length')) <= maxRequest, 413, 'The combined attachment limit is 3 MB per save.');
  const reader = request.body?.getReader();
  valid(reader);
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxRequest) {
      await reader.cancel();
      check(false, 413, 'The combined attachment limit is 3 MB per save.');
    }
    chunks.push(value);
  }
  const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  valid(input && typeof input === 'object' && !Array.isArray(input));
  return input;
}

export default async (request: Request, context: WorkspaceIdentityContext) => {
  const { pathname } = new URL(request.url);
  const page = pathname === '/workspace' || pathname === '/workspace/';
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
  });
  function send(status: number, data: unknown, type = 'application/json') {
    headers.set('Content-Type', type);
    const body = type === 'application/json' ? JSON.stringify(data) : data as BodyInit;
    return new Response(body, { status, headers });
  }
  function signIn(reason: string) {
    headers.set('Location', '/sign-in?status=' + reason);
    return new Response(null, { status: 303, headers });
  }
  try {
    check(['GET', 'POST'].includes(request.method) && (!page || request.method === 'GET'), 405, 'Method not allowed.');
    if (['/api/session', '/session.js', '/audit-pack.js'].includes(pathname)) {
      check(request.method === 'GET', 405, 'Method not allowed.');
    }
    const fetchSite = request.headers.get('sec-fetch-site');
    check(page || !fetchSite || ['same-origin', 'none'].includes(fetchSite));
    if (request.method === 'POST') verifyRequestOrigin(request);

    const identity = await getWorkspaceIdentity(context);
    if (!identity?.email) {
      return page ? signIn('sign-in') : send(401, { error: 'Sign in to this workspace.' });
    }
    const email = identity.email.trim().toLowerCase();
    const isAdmin = identity.roles?.includes('workspace-admin');
    const write = request.method === 'POST' && pathname !== '/api/authorize-outcome';
    const input = write ? await readInput(request) : null;
    return await withWorkspace(write, async (db) => {
      const members = await db.members();
      const membership = members.find((member) => member.email === email);
      if (membership?.disabled || (!isAdmin && (!membership || !roles.includes(membership.role)))) {
        return page ? signIn('access') : send(403, { error: 'Your account does not have workspace access.' });
      }
      const role = isAdmin ? 'Admin' : membership!.role;
      const flags = roleFlags(role === 'Admin' ? { role } : membership);
      const user = {
        ...flags,
        name: role === 'Admin' ? email : membership!.name,
        login: email,
        admin: role === 'Admin',
        complete: flags.manager,
        documents: flags.manager,
        canRecordOutcome: flags.manager,
        requiresKey: Boolean(process.env.ISO_OUTCOME_KEY),
        settings: db.settings,
        hosted: true,
      };
      if (pathname === '/api/session') return send(200, { signedIn: true });
      if (pathname === '/audit-pack.js') {
        check(user.manager);
        return send(200, readFileSync('audit-pack.js', 'utf8'), 'text/javascript; charset=utf-8');
      }
      if (pathname === '/workspace/') {
        headers.set('Location', '/workspace');
        return new Response(null, { status: 303, headers });
      }
      const req = { method: request.method, headers: Object.fromEntries(request.headers.entries()) };
      const response = await workspaceRoutes({
        path: page ? '/session.js' : pathname, req, user, db, input, send,
        setHeader: headers.set.bind(headers),
        participants: () => members.filter((member) => !member.disabled).map((member) => ({
          ...roleFlags(member), login: member.email, name: member.name,
        })),
        async administration(input) {
          let settings = db.settings;
          if (input?.task === 'settings') {
            const { company, workspace } = input;
            valid([company, workspace].every((value) => typeof value === 'string' && value.trim() && value.trim().length <= 100));
            settings = { company: company.trim(), workspace: workspace.trim() };
            await db.saveSettings(settings);
          } else if (input) {
            const login = typeof input.login === 'string' ? input.login.trim().toLowerCase() : '';
            check(login !== email, 403, 'You cannot edit your own workspace access.');
            valid(login.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(login) && roles.includes(input.role));
            if (input.task === 'create') {
              const name = typeof input.name === 'string' ? input.name.trim() : '';
              valid(name && name.length <= 100);
              await db.addMember({ email: login, name, role: input.role });
            } else {
              valid(input.task === 'update' && typeof input.disabled === 'boolean');
              await db.updateMember(login, input.role, input.disabled);
            }
          }
          const accounts = (input ? await db.members() : members).map(({ email: login, name, role, disabled }) => ({
            login, name, role, disabled: Boolean(disabled), self: login === email,
          }));
          return { accounts, roles, settings, hosted: true };
        },
      });
      if (!page) return response;
      const bootstrap = (await response.text()).replaceAll('<', '\\u003c');
      let html = readFileSync('index.html', 'utf8');
      if (!user.manager) html = html.replace('<script src="audit-pack.js"></script>', '');
      html = html.replace('<script src="session.js"></script>', () => `<script>${bootstrap}</script>`)
        .replace('</html>', '<script type="module" src="/workspace-auth.js"></script>\n</html>');
      return send(200, html, 'text/html; charset=utf-8');
    });
  } catch (error) {
    const status = Number(error?.status) || (error instanceof SyntaxError ? 400 : 500);
    if (status >= 500) console.error('Hosted workspace request failed.', { name: error?.name, code: error?.code });
    if (page && status >= 500) return signIn('unavailable');
    return send(status, { error: status >= 500 ? 'The workspace is temporarily unavailable.' :
      error instanceof SyntaxError ? 'Invalid request.' : status === 403 ? 'You do not have permission for this operation.' : error.message });
  }
};

export const config = { path: ['/workspace', '/workspace/', '/session.js', '/audit-pack.js', '/api/*'] };
