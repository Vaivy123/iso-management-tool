import { getUser } from '@netlify/identity';
import { check } from '../../permissions.js';

export type WorkspaceIdentityContext = {
  cookies: { get(name: string): string | undefined };
  site: { url: string };
};

export async function getWorkspaceIdentity(context: WorkspaceIdentityContext) {
  const identity = await getUser();
  if (identity?.email && identity.confirmedAt) return identity;

  const session = context.cookies.get('nf_jwt');
  if (!session) return null;

  const profileUrl = new URL('/.netlify/identity/user', context.site.url);
  profileUrl.protocol = 'https:';
  const response = await fetch(profileUrl, {
    headers: { Authorization: `Bearer ${session}` },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (response.status === 401 || response.status === 403) return null;
  check(response.ok, 503, 'Could not verify the workspace session.');

  const profile = await response.json();
  if (typeof profile?.email !== 'string' || !profile.email.trim() ||
      typeof profile.confirmed_at !== 'string' || !profile.confirmed_at) return null;
  const roles: unknown = profile.app_metadata?.roles;
  return { email: profile.email, roles: Array.isArray(roles) ? roles.filter((role) => typeof role === 'string') : [] };
}
