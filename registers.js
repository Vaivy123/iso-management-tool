// Catalog entries describe current sources. A started record always uses its pinned version.
const catalogTitle = 'Forms &amp; Registers'
const catalogText = value=>textHTML(String(value??''))
const catalogOptions = rows=>rows.map(([value,label])=>
  `<option value="${catalogText(value)}">${catalogText(label)}</option>`).join('')
const catalogKind = e=>e.register?'Register':({worksheet:'Worksheet',form:'Form',reference:'Reference'})[e.kind]
const catalogDone = status=>['Recorded','Approved','Released','Linked'].includes(status)
const catalogBadge = status=>`<span class="badge ${catalogDone(status)?'active':['Ready','Reference','Draft','Not started'].includes(status)?'scheduled':''}">${catalogText(status)}</span>`
const projectTitle = p=>p.number+' · '+p.customer
const catalogRecords = (p,e)=>records.formResponses.filter(r=>r.projectId===p.id && r.catalogId===e.id).reverse()
const catalogState = r=>r.state || checklistStatus(r)
const catalogFilters = new Map()

function scopeChoices(scopes){
  return `<div class="fields">${scopes.map(([key,label])=>
    `<label class="required-toggle"><input type="checkbox" name="scopes" value="${catalogText(key)}" ${key==='core'?'checked disabled':''}>${catalogText(label)}</label>`).join('')}</div>
    <p>Maintenance includes live deployment. Live deployment and web projects include software development.</p>`
}

async function renderCatalog(id,itemId){
  main.innerHTML = '<section role="status">Loading forms and registers…</section>'
  const loading = main.firstElementChild
  let data
  try {
    const response = await workspaceRequest('/api/catalog')
    data = await response.json()
    if(!response.ok) throw Error(data.error)
  } catch {
    data = {issue:'Could not load forms and registers. Check the workspace server.'}
  }
  if(!loading.isConnected) return
  const {items,scopes,issue} = data
  const project = records.projects.find(p=>p.id===id)
  const applicable = items?.filter(e=>!project || access.applies(project,e))
  const entry = applicable?.find(e=>e.id===itemId)
  if(issue || (id && !project && !(id==='new' && manager) && id!=='preview') || (itemId && !entry)){
    return renderWorkPage(catalogTitle,catalogText(issue || 'Project or source unavailable.'),action('catalog',issue?'Retry':'Back to catalog'))
  }
  if(id==='new') return newCatalogProject(scopes)
  if(entry) return catalogDetail(entry,project,items,scopes)

  function status(e){
    if(e.held) return 'On hold'
    if(!project) return e.flag?'Flagged':e.kind==='reference'?'Reference':'Ready'
    if(e.kind==='reference') return project.references.some(r=>r.catalogId===e.id)?'Linked':'Reference'
    const [recent] = catalogRecords(project,e)
    return recent?catalogState(recent):'Not started'
  }
  const work = applicable.filter(e=>!e.held && e.kind!=='reference')
  const done = work.filter(e=>catalogDone(status(e))).length
  const projects = records.projects.map(p=>[p.id,projectTitle(p)])
  const extra = manager && project?Object.entries(scopes).filter(([key])=>!project.scopes.includes(key)):[]
  renderWorkPage(catalogTitle,project?'Project checklist · Assigned to '+catalogText(project.assignee):
    'Browse controlled sources or choose a project to see its checklist.',`
    <section class="registry">
      <div class="registry-bar">
        <label>Project<select name="projectId"><option value="">All sources</option>${catalogOptions(projects)}</select></label>
        ${project?`<strong>${done} of ${work.length} complete<progress aria-label="Latest records completed" max="${work.length}" value="${done}"></progress></strong>`:''}
        ${extra.length?'<button aria-controls="extend-scope" aria-expanded="false">Extend scope</button>':''}
        ${manager?action('catalog/new','New project',true):''}
      </div>
      ${project?`<p>${project.scopes.map(s=>catalogText(scopes[s])).join(' · ')}</p>`:''}
      ${extra.length?`<form id="extend-scope" hidden>
        <h2>Additional project scope</h2>${scopeChoices(extra)}
        <div role="alert"></div><div class="actions">
          <button class="primary">Add to project</button><button type="button">Cancel</button>
        </div></form>`:''}
      <div class="registry-bar registry-filters">
        <label>Search<input type="search" placeholder="Code, title or responsibility"></label>
        <label>Type<select name="type"><option value="">All types</option><option>Form</option><option>Worksheet</option><option>Register</option><option>Reference</option></select></label>
        <label>Flags<select name="flag"><option value="">All</option><option>Flagged</option><option>On hold</option></select></label>
      </div>
      <div class="registry-line registry-head"><span>Source code</span><div><span>Title · </span><output aria-live="polite"></output></div><span>Status</span></div>
      <div id="catalog-list"></div>
    </section>`)
  const select = main.querySelector('[name=projectId]')
  select.value = project?.id || ''
  select.onchange = ()=>navigate(select.value?'catalog/'+select.value:'catalog')
  if(extra.length){
    const form = main.querySelector('#extend-scope')
    const toggle = main.querySelector('[aria-controls=extend-scope]')
    toggle.onclick = ()=>{
      form.hidden = !form.hidden
      toggle.setAttribute('aria-expanded',String(!form.hidden))
      if(form.hidden) toggle.focus()
      else form.querySelector('input').focus()
    }
    form.querySelector('[type=button]').onclick = ()=>toggle.click()
    handleSubmit(form,async ()=>{
      const selected = new FormData(form).getAll('scopes')
      if(!selected.length){
        form.querySelector('[role=alert]').textContent = 'Choose at least one additional scope.'
        return
      }
      const saved = await postRecord(form,'/api/catalog',{task:'extend',projectId:project.id,scopes:selected})
      if(saved && form.isConnected) openPage()
    })
  }
  const filters = main.querySelector('.registry-filters')
  const search = filters.querySelector('input')
  const [type,flag] = filters.querySelectorAll('select')
  const previous = catalogFilters.get(project?.id)
  if(previous) [search.value,type.value,flag.value] = previous
  function filter(){
    catalogFilters.set(project?.id,[search.value,type.value,flag.value])
    const query = search.value.trim().toLowerCase()
    const matches = applicable.filter(e=>(!type.value || catalogKind(e)===type.value) &&
      (!flag.value || (flag.value==='Flagged'?e.flag:e.held)) &&
      [e.id,e.title,e.code,e.code.replaceAll('-','/'),e.role,e.output,e.flag].join(' ').toLowerCase().includes(query))
    main.querySelector('output').textContent = `${matches.length} of ${applicable.length} sources`
    main.querySelector('#catalog-list').innerHTML = matches.map(e=>`
      <article class="registry-line">
        <div><strong>${catalogText(e.code)}</strong><small>${catalogText(e.id)} · Rev ${catalogText(e.revision)}</small></div>
        <div><b>${catalogText(e.title)}</b><small>${catalogKind(e)} · ${catalogText(e.role)}${project && e.flag?' · Flagged':''}</small></div>
        ${catalogBadge(status(e))}
        ${action('catalog/'+catalogText(project?.id || 'preview')+'/'+catalogText(e.id),project?'Open':'Preview')}
      </article>`).join('') || `<p>${applicable.length?'No matching sources. Try a different search or filter.':'No forms available for your projects yet.'}</p>`
  }
  filters.oninput = filter
  filter()
}

function newCatalogProject(scopes){
  const people = workspaceUser.login?workspaceUser.participants.filter(p=>p.manager || p.owner):[workspaceUser]
  renderWorkPage('New project','Choose the work that applies to this project.',`
    <form class="registry">
      <div class="fields"><label>Project number<input name="number" required></label>
        <label>Customer<input name="customer" required></label>
        <label>Assigned to<select name="assigneeLogin">${catalogOptions(people.map(p=>[p.login,p.name+' · '+p.role]))}</select></label>
      </div>
      <h2>Project scope</h2>
      ${scopeChoices(Object.entries(scopes))}
      ${controls('Create project','catalog')}
    </form>`)
  const form = main.querySelector('form')
  handleSubmit(form,async values=>{
    const scopes = new FormData(form).getAll('scopes')
    const saved = await postRecord(form,'/api/catalog',{task:'project',...values,scopes})
    if(saved && form.isConnected) navigate('catalog/'+saved.recordId,true)
  })
}

function catalogInfo(e){
  return `<p><strong>${catalogText(e.code)}</strong> · Rev ${catalogText(e.revision)} · Effective ${date(e.effective)}</p>
    <p>${catalogText(e.role)}${e.authority?' · Approval by '+catalogText(e.authority):''}</p>
    ${e.output?`<p>${catalogText(e.output)}</p>`:''}
    ${e.flag?`<p class="registry-flag">${e.held?'On hold · ':''}${catalogText(e.flag)}</p>`:''}`
}

function catalogDetail(e,p,items,scopes){
  const reference = e.kind==='reference'
  const existing = p?catalogRecords(p,e):[]
  const links = p?.references.filter(r=>r.catalogId===e.id) || []
  const eligible = records.evidence.filter(ev=>{
    const related = ev.projectId || records.formResponses.find(r=>r.id===ev.formResponseId)?.projectId
    return (!related || related===p?.id) && !links.some(l=>l.evidenceId===ev.id)
  })
  const start = p && !e.held && !reference && (!e.register || !existing.length) &&
    (manager || processOwner && e.id!=='004')
  const template = templateById('acf-qms-frm-17')
  const back = p?'catalog/'+catalogText(p.id):'catalog'
  const projects = records.projects.filter(project=>access.applies(project,e))
  renderWorkPage(catalogText(e.title),[e.id,catalogKind(e),scopes[e.scope],p && projectTitle(p)].filter(Boolean).map(catalogText).join(' · '),`
    <section class="registry">
      ${catalogInfo(e)}
      ${e.refs.length?`<p>Governing documents · ${e.refs.map(id=>{
        const ref = items.find(row=>row.id===id)
        return ref?`<a href="#catalog/${p && access.applies(p,ref)?catalogText(p.id):'preview'}/${catalogText(id)}">${catalogText(ref.code)}</a>`:'Source '+catalogText(id)
      }).join(' · ')}</p>`:''}
      ${reference?`<p>Approved by ${catalogText(e.approvedBy)} · Review due ${catalogText(e.reviewDue)}</p>`:''}
      <div class="actions">${action(back,p?'Project checklist':'Back to catalog')}
        ${manager || admin || reference?`<a download href="/api/catalog/${catalogText(e.id)}/source">${e.example?'Download completed example':'Download original'}</a>`:''}
      </div>
      ${!p && projects.length?`<label>Open in project<select name="projectId"><option value="">Choose a project</option>${catalogOptions(projects.map(project=>[project.id,projectTitle(project)]))}</select></label>`:''}
      ${existing.map(r=>`<div class="row checklist-entry"><div>${catalogText(r.assignee)} · ${timestamp(r.startedAt)}</div>${catalogBadge(catalogState(r))}
        ${action('checklist/'+catalogText(r.id),'Open record')}</div>`).join('')}
      ${links.map(link=>{
        const ev = records.evidence.find(ev=>ev.id===link.evidenceId)
        return `<p>Linked by ${catalogText(link.by)} · ${timestamp(link.at)} · ${!ev?'Project evidence':processOwner?catalogText(ev.title):`<a href="#evidence/${catalogText(ev.id)}">${catalogText(ev.title)}</a>`}</p>`
      }).join('')}
      ${p && reference && manager?eligible.length?`<form class="registry-bar">
        <label>Existing evidence<select name="evidenceId" required><option value="">Choose evidence</option>${catalogOptions(eligible.map(ev=>[ev.id,ev.title]))}</select></label>
        <button class="primary">Link evidence</button><div role="alert"></div></form>`:'<p>No unlinked evidence available.</p>':''}
      ${start?`<form class="registry-bar">
        ${manager?`<label>Related audit (optional)<select name="auditId"><option value="">No audit</option>${catalogOptions(records.audits.map(a=>[a.id,auditName(a)+' · '+date(a.date)]))}</select></label>`:''}
        <button class="primary">Start</button><div role="alert"></div>
      </form>`:p && e.id==='004' && processOwner?'<p>A Manager starts deliverable checks.</p>':''}
    </section>
    ${reference?'':`<section class="registry"><h2>Blank preview</h2>
      ${e.held && manager?`<div class="registry-flag">
        <p>Practice only. Changes are discarded when you leave. Saving, submitting and publishing are unavailable while this source is on hold.</p>
        <button id="try-preview" type="button" aria-pressed="false">Try blank preview</button>
      </div>`:''}
      <div id="catalog-preview">${sourceLayout(e,{},false,null,true)}</div>
      ${e.id==='004' && template?`<fieldset class="source-preview" disabled>${deliverableFields(latestVersion(template),{},'preview')}</fieldset>`:''}
    </section>`}`)
  bindSource(e)
  const trial = main.querySelector('#try-preview')
  if(trial) trial.onclick = ()=>{
    const active = trial.getAttribute('aria-pressed')==='false'
    trial.setAttribute('aria-pressed',String(active))
    trial.textContent = active?'Discard practice entries':'Try blank preview'
    main.querySelector('#catalog-preview').innerHTML = sourceLayout(e,{},active,null,true)
    bindSource(e)
  }
  const chooser = main.querySelector('[name=projectId]')
  if(chooser) chooser.onchange = ()=>{if(chooser.value) navigate('catalog/'+chooser.value+'/'+e.id)}
  const form = main.querySelector('form')
  if(form) handleSubmit(form,async values=>{
    const saved = await postRecord(form,'/api/catalog',{task:reference?'reference':'start',projectId:p.id,catalogId:e.id,...values})
    if(saved && form.isConnected) reference?openPage():navigate('checklist/'+saved.recordId)
  })
}

function sourceInput(value,options,attrs,editable,preview){
  if(!editable && !preview) return `<span class="registry-value">${catalogText(value || '—')}</span>`
  if(!editable) attrs += ' disabled'
  if(options) return `<select ${attrs}><option value="">Select…</option>${options.map(option=>
    `<option ${value===option?'selected':''}>${catalogText(option)}</option>`).join('')}</select>`
  return `<textarea rows="2" ${attrs}>${catalogText(value)}</textarea>`
}

function sourceRow(part,row,index,editable,preview){
  const fixed = part.fixed?.[index] || []
  return `<tr>${part.columns.map((name,j)=>
    j<fixed.length?`<th scope="row">${catalogText(fixed[j])}</th>`:
    `<td>${sourceInput(row[j],part.choices[j],`aria-label="${catalogText(name)}"`,editable,preview)}</td>`).join('')}
    ${editable && !part.fixed?'<td><button type="button" data-remove>Remove</button></td>':''}</tr>`
}

function sourceLayout(entry,answers,editable,stage,preview=false){
  const sheets = entry.layout.filter(part=>part.kind==='sheet')
  const jump = sheets.length>1?`<div class="actions">${sheets.map((part,i)=>
    `<button type="button" data-sheet="${i}">${catalogText(part.label)}</button>`).join('')}</div>`:''
  return jump+'<div class="registry-layout">'+entry.layout.map(part=>{
    const {kind,label,key,columns,fixed,hints} = part
    if(kind==='sheet') return `<h2 tabindex="-1">${catalogText(label)}</h2>`
    if(kind==='heading') return `<h3>${catalogText(label)}</h3>`
    if(kind==='ratios') return `<output class="registry-ratios"></output>`
    if(kind==='note') return `<p>${catalogText(label)}</p>`
    const writable = editable && !part.signoff && (entry.id!=='023' || key.startsWith('f36_')===!!stage)
    if(kind==='field'){
      const authority = entry.id==='003' && ['f13_0','f13_1'].includes(key)
      const hint = [part.hint,part.signoff && 'Recorded during review.',
        authority && 'Enter the Manager’s exact account name, followed by a comma and role.'].filter(Boolean).join(' ')
      return `<label>${catalogText(label)}${part.required?' *':''}
        ${sourceInput(answers[key],part.choices,`name="${catalogText(key)}"`,writable,preview)}
        ${hint?`<small>${catalogText(hint)}</small>`:''}</label>`
    }
    const rows = fixed || answers[key] || (preview?[[]]:[])
    return `<div class="registry-grid">
      <div tabindex="0"><table data-key="${catalogText(key)}">
        <thead><tr>${columns.map(col=>`<th scope="col">${catalogText(col)}</th>`).join('')}${writable && !fixed?'<th scope="col">Row</th>':''}</tr></thead>
        <tbody>${rows.map((row,i)=>sourceRow(part,answers[key]?.[i] || row,i,writable,preview)).join('')}</tbody>
      </table></div>
      ${hints.map(hint=>`<small>${catalogText(hint)}</small>`).join('')}
      ${writable && !fixed?'<button type="button" data-add>Add row</button>':''}
    </div>`
  }).join('')+'</div>'
}

function sourceValues(table,part){
  return Array.from(table.tBodies[0].rows,(row,i)=>[
    ...(part.fixed?.[i] || []),...Array.from(row.querySelectorAll('textarea,select,.registry-value'),
      cell=>cell.value??(cell.textContent==='—'?'':cell.textContent))
  ])
}

function maintenanceSummary(entry,table,part){
  const values = sourceValues(table,part)
  if(part.key==='s4'){
    const totals = [4,5,6].map(j=>values.reduce((sum,row)=>sum+(Number(row[j]) || 0),0))
    const ratio = n=>totals[0]?(100*n/totals[0]).toFixed(1)+'%':'—'
    const metric = entry.layout.find(p=>p.kind==='ratios')
    main.querySelector('.registry-ratios').textContent =
      metric.label+' · '+ratio(totals[1])+'     '+metric.other+' · '+ratio(totals[2])
    return
  }
  values.forEach((row,i)=>{
    const late = (due,end)=>!row[end] && row[due] && Date.parse(row[due])<Date.parse(today())
    const overdue = (part.key==='s1' && (late(9,10) || late(11,14))) ||
      (part.key==='s2' && row[9]!=='Not applicable' && late(11,13))
    const hotfix = part.key==='s3' && /hotfix|emergency/i.test(row[6])
    const tr = table.tBodies[0].rows[i]
    tr.dataset.notice = overdue?'Overdue':hotfix?'Hotfix':''
  })
}

function bindSource(entry){
  const layout = main.querySelector('.registry-layout')
  if(!layout) return
  for(const button of main.querySelectorAll('[data-sheet]')){
    button.onclick = ()=>layout.querySelectorAll('h2')[button.dataset.sheet].focus()
  }
  for(const table of layout.querySelectorAll('table')){
    const part = entry.layout.find(p=>p.key===table.dataset.key)
    const refresh = ()=>{if(entry.id==='024') maintenanceSummary(entry,table,part)}
    const add = table.closest('.registry-grid').querySelector('[data-add]')
    if(add) add.onclick = ()=>{
      const body = table.tBodies[0]
      body.insertAdjacentHTML('beforeend',sourceRow(part,[],body.rows.length,true))
      body.lastElementChild.querySelector('textarea,select').focus()
      refresh()
    }
    table.onclick = event=>{
      if(!event.target.hasAttribute('data-remove')) return
      event.target.closest('tr').remove()
      refresh()
    }
    table.oninput = refresh
    refresh()
  }
}

function projectHistory(r,s,i){
  const review = s.review
  return `<div class="delivery-trail">
    <a href="#checklist/${catalogText(r.id)}/${catalogText(s.id)}">Submission ${i+1}${s.stage?' · '+catalogText(s.stage):''}</a>
    <small>${catalogText(s.by)} · ${timestamp(s.at)}</small>
    ${review?`<b>${catalogText(review.outcome)} · ${catalogText(review.by)} · ${catalogText(review.capacity)} · ${timestamp(review.at)}</b>
      <div class="notes">${catalogText(review.comments)}</div>`:''}
    ${s.evidenceId?processOwner?'Evidence recorded':action('evidence/'+catalogText(s.evidenceId),'View evidence'):''}
  </div>`
}

function bindDeploymentPlan(form,project){
  const plans = catalogRecords(project,{id:'025'}).filter(plan=>plan.state==='Approved')
  const target = form.elements.f20_0.closest('label')
  if(!plans.length){
    target.insertAdjacentHTML('beforebegin','<p class="registry-flag">An approved FRM/14 deployment plan is required before submission.</p>')
    return
  }
  const reference = plan=>plan.answers.f20_0+' · v'+responseVersion(plan).number
  const choices = plans.map(plan=>[plan.id,reference(plan)+' · '+plan.answers.f20_3+' · '+timestamp(plan.startedAt)])
  target.insertAdjacentHTML('beforebegin',`<div class="registry-plan"><label>Approved deployment plan (FRM/14)
    <select><option value="">Choose a plan to fill the references and version</option>${catalogOptions(choices)}</select></label></div>`)
  const select = form.querySelector('.registry-plan select')
  select.onchange = ()=>{
    const plan = plans.find(p=>p.id===select.value)
    if(!plan) return
    form.elements.f20_0.value = plan.answers.f20_0
    form.elements.f20_1.value = reference(plan)
    form.elements.f20_3.value = plan.answers.f20_3
  }
}

function showProjectRecord(r,version,attemptId){
  const p = records.projects.find(p=>p.id===r.projectId)
  const entry = version.catalog
  const latest = r.submissions.at(-1)
  const selected = attemptId && r.submissions.find(s=>s.id===attemptId)
  if(!p || attemptId && !selected) return navigate('catalog',true)
  const answers = selected?selected.review?.answers || selected.answers:r.answers
  const assigned = !selected && access.checklist(workspaceUser,r)
  const editable = assigned && ['Draft','Returned','Deferred','Approved to proceed'].includes(r.state)
  const update = assigned && entry.register && catalogDone(r.state)
  const reviewing = !selected && manager && r.state==='Awaiting review' && mayReview(latest)
  const decisions = entry.id==='023' && !r.stage?
    '<button value="Approved with conditions">Approve with conditions</button><button value="Deferred">Defer</button><button value="Rejected">Reject</button>':''
  const history = r.submissions.map((s,i)=>projectHistory(r,s,i))
  const status = selected?selected.review?.outcome || (selected.evidenceId?'Recorded':'Submitted'):r.state
  const audit = auditById(r.auditId)
  renderWorkPage(catalogText(entry.title),catalogText(projectTitle(p))+' · '+catalogText(r.assignee)+
    (audit?' · '+catalogText(auditName(audit)):''),`
    <section class="registry">
      <div class="row checklist-heading"><h2>${selected?'Submission '+(r.submissions.indexOf(selected)+1):catalogText(r.stage || catalogKind(entry))} · v${catalogText(version.number)}</h2>
        ${catalogBadge(status)}${action(selected?'checklist/'+catalogText(r.id):'catalog/'+catalogText(p.id)+'/'+catalogText(entry.id),selected?'Current record':'Back to source')}</div>
      ${catalogInfo(entry)}
      ${selected?history[r.submissions.indexOf(selected)]:history.pop() || ''}
      ${!selected && history.length?`<details><summary>Earlier submissions (${history.length})</summary>${history.reverse().join('')}</details>`:''}
      ${!selected && !reviewing && r.state==='Awaiting review'?'<p>A different Manager must review this submission.</p>':''}
      <form>
        ${editable?'<small>Fields marked * are required for submission.</small>':''}
        ${sourceLayout(entry,answers,editable,r.stage)}
        ${reviewing?`<h3>Review as ${catalogText(latest.authority)}</h3>
          <label>Review comments<textarea name="comments" rows="3" placeholder="Include conditions or a reason for return"></textarea></label>
          <label class="required-toggle"><input type="checkbox" name="confirmed">I confirm my authority and all applicable supporting sign-offs.</label>`:''}
        <div role="alert"></div>
        <div class="actions">
          ${editable?'<button value="draft">Save draft</button><button class="primary" value="submit">Submit</button>':''}
          ${reviewing?`<button class="primary" value="Approved">Approve</button>${decisions}<button value="Returned">Return</button>`:''}
          ${update?'<button value="update" class="primary">Update register</button>':''}
          ${action('catalog/'+catalogText(p.id),'Project checklist')}
        </div>
      </form>
    </section>`)
  bindSource(entry)
  const form = main.querySelector('form')
  if(editable && entry.id==='026') bindDeploymentPlan(form,p)
  form.onsubmit = async event=>{
    event.preventDefault()
    const decision = event.submitter?.value
    if(!decision || form.ariaBusy==='true') return
    const input = {task:reviewing?'review':decision,projectId:p.id,responseId:r.id,versionId:version.id}
    if(reviewing) Object.assign(input,{submissionId:latest.id,decision,comments:form.elements.comments.value,confirmed:form.elements.confirmed.checked})
    if(editable){
      input.answers = Object.fromEntries(new FormData(form))
      for(const table of form.querySelectorAll('table')){
        const part = entry.layout.find(p=>p.key===table.dataset.key)
        input.answers[part.key] = sourceValues(table,part)
      }
    }
    form.ariaBusy = 'true'
    const saved = await postRecord(form,'/api/catalog',input)
    form.ariaBusy = 'false'
    if(saved && form.isConnected){
      openPage()
      if(decision==='draft') main.querySelector('.registry form')?.insertAdjacentHTML('afterbegin','<p role="status">Draft saved.</p>')
    }
  }
}
