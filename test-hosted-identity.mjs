import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getWorkspaceIdentity } from './netlify/lib/workspace-identity.mts';

const context = {
  site: { url: 'http://workspace.example' },
  cookies: { get: (name) => name === 'nf_jwt' ? 'test-session' : undefined },
};

test('a claims-only session verifies confirmation and roles against the site’s Identity profile', async (testContext) => {
  globalThis.netlifyIdentityContext = { user: { email: 'claims@example.com', app_metadata: { roles: ['workspace-admin'] } } };
  testContext.after(() => { delete globalThis.netlifyIdentityContext; });
  const fetchProfile = testContext.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.href, 'https://workspace.example/.netlify/identity/user');
    assert.equal(options.headers.Authorization === 'Bearer test-session', true);
    assert.equal(options.redirect, 'error');
    return Response.json({ email: 'member@example.com', confirmed_at: '2026-12-18T00:00:00Z', app_metadata: { roles: [] } });
  });

  assert.deepEqual(await getWorkspaceIdentity(context), { email: 'member@example.com', roles: [] });
  assert.equal(fetchProfile.mock.callCount(), 1);
});

test('missing, rejected, and unconfirmed sessions fail closed', async (testContext) => {
  const fetchProfile = testContext.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 401 }));
  assert.equal(await getWorkspaceIdentity({ ...context, cookies: { get: () => undefined } }), null);
  assert.equal(fetchProfile.mock.callCount(), 0);
  assert.equal(await getWorkspaceIdentity(context), null);
  fetchProfile.mock.mockImplementation(async () => Response.json({ email: 'pending@example.com' }));
  assert.equal(await getWorkspaceIdentity(context), null);
});

test('an Identity outage is not treated as a rejected session', async (testContext) => {
  testContext.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  await assert.rejects(getWorkspaceIdentity(context), { status: 503 });
});
