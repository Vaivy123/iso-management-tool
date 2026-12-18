import {
  acceptInvite, getUser, handleAuthCallback, login, logout, refreshSession, requestPasswordRecovery, updateUser,
} from '@netlify/identity';

const form = document.querySelector('#workspace-sign-in');

async function authorize() {
  const response = await fetch('/api/session', { cache: 'no-store' });
  if (response.ok) location.replace('/workspace');
  if (response.status === 403) return 'You are signed in, but do not have workspace access. Contact your workspace administrator or sign out to use a different account.';
  if (response.status === 401) return 'Your session could not be verified. Sign in again.';
  if (!response.ok) return 'The workspace is temporarily unavailable. Try again shortly.';
  return '';
}

if (form) {
  const title = form.querySelector('#sign-in-title');
  const description = form.querySelector('#sign-in-description');
  const status = form.querySelector('[role=status]');
  const submit = form.querySelector('[type=submit]');
  const toggle = form.querySelector('#sign-in-mode');
  const signOut = form.querySelector('#clear-sign-in');
  const email = form.elements.email;
  const password = form.elements.password;
  let mode = 'login';
  let inviteToken;

  function setMode(next) {
    mode = next;
    const passwords = ['invite', 'reset'].includes(mode);
    const recovering = mode === 'recover';
    title.textContent = recovering ? 'Reset your password' : passwords ? 'Set your password' : 'Sign in';
    description.textContent = recovering ? 'Enter your email address to get a reset link.' :
      passwords ? 'Choose a password with at least 12 characters.' : 'Use the email address you were invited with.';
    email.closest('label').hidden = passwords;
    email.disabled = passwords;
    password.closest('label').hidden = recovering;
    password.disabled = recovering;
    password.value = '';
    password.autocomplete = passwords ? 'new-password' : 'current-password';
    password.minLength = passwords ? 12 : 0;
    submit.textContent = recovering ? 'Send reset link' : passwords ? 'Set password' : 'Sign in';
    toggle.hidden = passwords;
    toggle.textContent = recovering ? 'Back to sign in' : 'Forgot password?';
  }

  toggle.addEventListener('click', () => {
    status.textContent = '';
    setMode(mode === 'recover' ? 'login' : 'recover');
  });
  signOut.addEventListener('click', async () => {
    try {
      await logout();
      location.replace('/');
    } catch {
      status.textContent = 'Could not sign out. Check your connection and try again.';
    }
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true;
    status.textContent = '';
    try {
      if (mode === 'recover') {
        await requestPasswordRecovery(email.value.trim());
        status.textContent = 'If that address has an account, a reset link has been sent.';
        return;
      }
      if (mode === 'invite') await acceptInvite(inviteToken, password.value);
      else if (mode === 'reset') await updateUser({ password: password.value });
      else await login(email.value.trim(), password.value);
      signOut.hidden = false;
      setMode('login');
      status.textContent = await authorize();
    } catch {
      status.textContent = mode === 'login' ? 'Could not sign in. Check your email and password, or try again shortly.' :
        'Could not complete this request. Try again or ask your administrator for a new link.';
    } finally {
      submit.disabled = false;
    }
  });

  try {
    const callback = await handleAuthCallback();
    const reason = new URLSearchParams(location.search).get('status');
    status.textContent = reason === 'unavailable' ? 'The workspace is temporarily unavailable. Try again shortly.' :
      reason === 'sign-in' ? 'Sign in to open the workspace.' : '';
    if (callback?.type === 'invite') {
      inviteToken = callback.token;
      setMode('invite');
    } else if (callback?.type === 'recovery') {
      setMode('reset');
    } else if (await getUser()) {
      signOut.hidden = false;
      if (reason !== 'unavailable') status.textContent = await authorize();
    }
  } catch {
    status.textContent = 'Could not open this sign-in link. Ask your administrator for a new invitation or try signing in.';
  } finally {
    submit.disabled = false;
    toggle.hidden = ['invite', 'reset'].includes(mode);
  }
} else {
  getUser();
  const button = document.createElement('button');
  button.textContent = 'Sign out';
  button.className = 'workspace-sign-out';
  document.querySelector('footer').append(button);
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  button.after(status);
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      await logout();
      location.replace('/');
    } catch {
      status.textContent = 'Could not sign out. Try again.';
      button.disabled = false;
    }
  });

  async function checkSession() {
    try {
      await refreshSession();
      const response = await fetch('/api/session', { cache: 'no-store' });
      if ([401, 403].includes(response.status)) location.replace('/sign-in?status=sign-in');
    } catch {
      status.textContent = 'Could not check your session. Check your connection.';
    }
  }
  window.addEventListener('pageshow', (event) => { if (event.persisted) checkSession(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkSession(); });
}
