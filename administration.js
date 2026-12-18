function showWorkspaceName(settings){
  document.querySelector('aside strong').textContent = settings.workspace
  document.querySelector('#workspace-company').textContent = settings.company
  document.querySelector('#company-heading').textContent = settings.company+'  /  Quality management'
  document.querySelector('#session-kind').textContent = workspaceUser.hosted?'Shared workspace · no sign-in':workspaceUser.browserOnly?'Saved in this browser only':workspaceUser.login?'Signed in':'Local operator'
  document.title = 'ISO 9001 · '+settings.workspace
}

async function renderAdministration(message=''){
  renderWorkPage('Administration','Manage sign-ins, access and workspace settings.','<div role="status">Loading accounts…</div>')
  const response = await workspaceRequest('/api/admin')
  if(main.dataset.page!=='administration') return
  if(!response.ok){
    main.querySelector('[role=status]').textContent='Unable to load accounts. Refresh and sign in again.'
    return
  }
  const {accounts,settings,roles,hosted} = await response.json()
  const options = (selected,list=roles)=>list.map(role=>`<option ${role===selected?'selected':''}>${textHTML(role)}</option>`).join('')
  const rows = accounts.map(account=>`<form class="account-row" data-task="update">
    <div><b>${textHTML(account.name)}${account.self?' (you)':''}</b>
      <small>${textHTML(account.login)} · ${account.disabled?'Disabled':'Active'}</small>
      <input type="hidden" name="login" value="${textHTML(account.login)}">
    </div>
    <label>Role<select name="role" ${account.self?'disabled':''}>
      ${account.legacy?options(account.role,[account.role,...roles]):options(account.role)}
    </select></label>
    ${account.self?'':`<label class="account-check"><input type="checkbox" name="disabled" ${account.disabled?'checked':''}>Disabled</label>
      <button>Save account</button>`}
    ${account.legacy?`<label class="account-check legacy-notice">
      <input type="checkbox" name="confirmMapping">${textHTML(account.role)}${account.reviewer?' with reviewer permission':''} has no exact equivalent. I have reviewed the change and confirm the new role.</label>`:''}
    <div role="alert"></div>
  </form>`).join('')
  renderWorkPage('Administration','Account names match existing assignments. Changing a role keeps ownership and history intact.',`
    <div role="status">${textHTML(message)}</div>
    <section><h2>User accounts</h2>
      ${rows||(hosted?'No workspace members yet. Invite people through Netlify Identity, then grant access to the same email addresses here.':'Create your Admin sign-in first. Creating it enables sign-in for this workspace.')}
    </section>
    <form class="admin-create" data-task="create">
      <h2>${hosted?'Grant workspace access':'Add account'}</h2>
      <div class="fields">
        ${hosted?'<label>Invited email<input name="login" type="email" required autocomplete="off" maxlength="254"></label>':'<label>Login<input name="login" required autocomplete="off" pattern="[a-zA-Z0-9._\\-]+"></label>'}
        <label>Full name<input name="name" required></label>
        <label>Role<select name="role">${hosted || accounts.length?options('Project Owner'):options('Admin',['Admin'])}</select></label>
        ${hosted?'':'<label>Password (12 or more characters)<input type="password" name="password" required minlength="12" autocomplete="new-password"></label>'}
      </div>
      <button class="primary">${hosted?'Grant access':'Create account'}</button><div role="alert"></div>
    </form>
    <form class="admin-settings" data-task="settings"><h2>Workspace settings</h2>
      <div class="fields">
        <label>Workspace name<input name="workspace" value="${textHTML(settings.workspace)}" maxlength="100" required></label>
        <label>Company name<input name="company" value="${textHTML(settings.company)}" maxlength="100" required></label>
      </div>
      <button class="primary">Save settings</button><div role="alert"></div>
    </form>`)
  for(const form of main.querySelectorAll('form')){
    form.onsubmit = async event=>{
      event.preventDefault()
      const input = Object.fromEntries(new FormData(form))
      input.task = form.dataset.task
      input.disabled = !!input.disabled
      input.confirmMapping = !!input.confirmMapping
      const saved = await postRecord(form,'/api/admin',input)
      if(!saved) return
      if(!hosted && !accounts.length && input.task==='create') return location.reload()
      showWorkspaceName(saved.settings)
      if(form.isConnected) renderAdministration(input.task==='settings'?'Workspace settings saved.':'Account saved.')
    }
  }
}
