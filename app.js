const main = document.querySelector('main')
const workspaceRequest = workspaceUser.browserOnly ? window.browserWorkspaceRequest : (...args)=>fetch(...args)
const key = 'quality-workspace.v1'
const previousEdition = 'ISO 9001:2015'
const targetEdition = 'ISO 9001:2026'
// Existing certificates predate the edition field and always refer to 2015.
let stored = initialWorkspace.version
let records = initialWorkspace.records
const currentEdition = ()=>records.certificate?.edition || previousEdition
const date = (iso, options = {dateStyle:'long'}) =>
  new Date(iso+'T12:00:00').toLocaleDateString('en-GB',options)
const action = (view,label,primary=false) =>
  `<button type="button" data-view="${view}" class="${primary?'primary':''}">${label}</button>`

function dashboard(){
  const {certificate:c, transition:t} = records
  const edition = currentEdition()
  const registered = edition===targetEdition
  const summary = gapSummary()
  const count = summary.open.length
  const allVerified = summary.total>0 && !count
  const next = nextAudit()
  const outstanding = records.correctiveActions.filter(item=>item.reviewId?reviewStatus(item)!=='Verified':isOverdue(item)).sort(dueOrder)
  const attention = outstanding.map(correctiveRow).join('') + summary.open.map(attentionRow).join('')
  const status = registered || latestOutcome()?transitionStatus():allVerified?'All gaps verified':'In progress'
  return `<div class="cards">
    <section class="cert"><h2>Current certification</h2>
    ${c ? `<span class="badge active">Active</span>
      <h3>${edition}</h3>
      ${next?`<div class="calendar">${date(next.date,{month:'short'})}<strong>${Number(next.date.slice(-2))}</strong>${date(next.date,{year:'numeric'})}</div>
      <small>Next ${next.type.toLowerCase()} audit</small><b>${date(next.date)}</b>`:'<b>No audit scheduled</b>'}` :
      `<h3>${edition}</h3><p>Register your active certificate and schedule your next audit.</p>`}
    ${c?action('certificate','View certificate and audits'):manager?action('certificate','Register Certificate',true):''}</section>
    <section class="plan"><h2>2026 transition</h2>
    ${t ? `<span class="badge ${(allVerified&&!latestOutcome())||registered?'active':''}">${status}</span>
      <h3>${summary.total?`${count} open gap${count===1?'':'s'}`:targetEdition}</h3>
      <div class="plan-stats"><div><small>Target transition audit</small><b>${date(t.target)}</b></div>${gapProgress(summary)}</div>` :
      registered?'<span class="badge active">Certificate registered</span><h3>ISO 9001:2026</h3>':
      `<h3>${targetEdition}</h3><p>${c?'Set a target audit date when you’re ready to transition.':'Register your certificate first. You can start a transition later.'}</p>`}
    ${t?action('transition','Open transition plan',true):registered?action('certificate','View certificate'):c && manager?action('transition','Start Transition',true):'<span class="badge">Optional</span>'}</section>
  </div>
  <section class="attention"><h2>Needs attention</h2>
    ${attention}
    ${next?`<div class="row next-audit"><div><b>${textHTML(auditName(next))}</b>
      ${next.type==='External'?edition:'Internal'} · ${date(next.date)}</div>
      <span class="badge active">Scheduled</span>${action('audit/'+next.id,'View audit')}</div>`:
      !attention?`<div class="row"><div>No upcoming audits.</div>${manager?action('schedule-audit','Schedule audit'):''}</div>`:''}
  </section>`
}

function certificate(renew=false){
  const edition = renew?targetEdition:currentEdition()
  const canRenew = !renew && !records.transition && records.certificate && edition===previousEdition
  const profile = !renew && records.certificate
  const scheduled = profile && records.certificate.audit
  const earliestAudit = scheduled && scheduled<today()?scheduled:today()
  return `${profile?profileOverview():''}<form><h2>Certificate details</h2>
    <div class="fields">
      <label>Edition${records.certificate?`<input name="edition" readonly value="${edition}">`:
        `<select name="edition"><option>${previousEdition}</option><option>${targetEdition}</option></select>`}</label>
      <label>Certificate number<input name="number" required></label>
      <label>Certification body<input name="body" required></label>
      <label>Scope<input name="scope" required></label>
      <label>Site<input name="site" required></label>
      <label>Effective date<input type="date" name="effective" required max="${today()}"></label>
      <label>Expiry date<input type="date" name="expiry" required min="${today()}"></label>
    </div>
    <h2>Upcoming audit</h2><div class="fields">
      <label>Audit type<select name="type"><option>Surveillance audit</option><option>Recertification audit</option></select></label>
      <label>Next audit date<input type="date" name="audit" ${profile && !scheduled?'':'required'} min="${earliestAudit}"></label>
    </div>
    ${renew?'<div class="renewal-note">Saving makes the new certificate active and retains the previous certificate in history.</div>':''}
    ${controls(renew?'Save new certificate':'Save certificate',renew?'certificate':'home')}
    </form>
    ${canRenew?`<section class="history row"><div><b>ISO 9001:2026</b>Register the new certificate after certification is granted.</div>
      ${action('renew','Record new certificate')}</section>`:''}
    ${profile?outcomeHistory()+certificateHistory():''}`
}

function transition(){
  if (!records.certificate) return `<section>Register your current certificate before starting a transition.<p>${action('certificate','Register Certificate',true)}</p></section>`
  return `<form><h2>Transition details</h2><div class="fields">
    <label>Current edition<input readonly value="${currentEdition()}"></label>
    <label>Target edition<input readonly value="${targetEdition}"></label>
    <label>Target transition audit<input type="date" name="target" min="${today()}" required></label>
    <label>Transition owner (optional)<input name="owner"></label>
  </div>${controls('Save transition',records.transition?'transition':'home')}</form>`
}

function today(){
  const now = new Date()
  return new Date(+now-now.getTimezoneOffset()*60000).toISOString().slice(0,10)
}
function controls(label,cancelView='home'){
  return `<div class="actions"><button class="primary">${label}</button>
    <button type="button" data-view="${cancelView}">Cancel</button></div><div role="alert"></div>`
}

// The server owns the workspace version and returns only this operator's view.
let pendingWrites = 0
async function postRecord(form,path,input,files=new Map(),accessKey=''){
  let alert = form.querySelector('[role=alert]')
  if(!alert){
    alert = document.createElement('div')
    alert.setAttribute('role','alert')
    form.prepend(alert)
  }
  alert.textContent = ''
  const version = stored
  pendingWrites++
  try {
    if(workspaceUser.hosted && [...files.values()].reduce((total,file)=>total+file.size,0)>3*1024*1024){
      alert.textContent = 'The combined attachment limit is 3 MB per save.'
      return
    }
    const uploads = []
    for(const [id,file] of files){
      const content = await new Promise((resolve,reject)=>{
        const reader = new FileReader()
        reader.onload = ()=>resolve(reader.result.split(',')[1])
        reader.onerror = reject
        reader.readAsDataURL(file)
      })
      uploads.push({id,content})
    }
    const headers = {'Content-Type':'application/json'}
    if(accessKey) headers['X-Outcome-Key'] = accessKey
    const response = await workspaceRequest(path,{method:'POST',headers,body:JSON.stringify({...input,version,uploads})})
    if(response.status===413){
      alert.textContent = 'This save is too large. Use smaller attachments and try again.'
      return
    }
    const result = await response.json()
    if(!response.ok){
      alert.textContent = result.error
      return
    }
    if(result.records){
      records = result.records
      stored = result.version
      scheduleActivation()
    }
    return result
  } catch {
    alert.textContent = 'Could not save or load this record. Check the workspace server and refresh.'
  } finally {
    pendingWrites--
  }
}

function saveRecords(form,changes,files,accessKey){
  const next = withProfileAudit(applyEffectiveOutcome({...records,...changes}))
  const changed = Object.fromEntries(Object.entries(next).filter(([key,value])=>records[key]!==value))
  return postRecord(form,'/api/workspace',{changes:changed},files,accessKey)
}

function handleSubmit(form, submit){
  form.oninput = event=>event.target.setCustomValidity('')
  form.onsubmit = event=>{
    event.preventDefault()
    for(const input of form.querySelectorAll('input:not([type=file]),textarea')) input.value = input.value.trim()
    if(form.reportValidity()) submit(Object.fromEntries(new FormData(form)),event.submitter)
  }
}

function render(route){
  const [view,id,itemId] = route.split('/')
  const tab = documentViews.includes(view)?'documents':managementViews.includes(view)?'reviews':formViews.includes(view)?'forms':auditViews.includes(view)?'audits':['create-gap','gap','edit-transition'].includes(view)?'transition':
    ['renew','outcome'].includes(view)?'certificate':view==='target-requirements'?'evidence':view
  document.querySelectorAll('nav button').forEach(button=>button.classList.toggle('selected',button.dataset.view===tab))
  main.dataset.page = tab
  if(view==='administration') return admin?renderAdministration():navigate('home',true)
  if(view==='catalog' && (manager || admin || processOwner)) return renderCatalog(id,itemId)
  if(processOwner && !['action','gap','revision','checklist'].includes(view)) return ownerDashboard()
  if(workspaceUser.role==='Viewer' && !['home','certificate'].includes(view)) return navigate('certificate',true)
  if(!manager && ['schedule-audit','edit-audit','new-action','edit-transition','create-gap','renew'].includes(view)) return navigate('home',true)
  if(!manager && view==='certificate') return renderWorkPage('Certification Profile','Certificate overview',records.certificate?profileOverview()+outcomeHistory()+certificateHistory():'No certificate registered.')
  if(!manager && view==='transition' && !records.transition) return renderWorkPage('Transition Plan','No transition in progress.','')
  if(tab==='documents') return renderDocuments(view,id,itemId)
  if(tab==='reviews' && !manager && !admin) return navigate('home',true)
  if(tab==='reviews') return renderManagement(view,id)
  if(tab==='forms') return renderForms(view,id,itemId)
  if(tab==='audits') return renderAudits(view,id,itemId)
  if(tab==='evidence'){
    const focus = records.evidence.some(e=>e.id===id)?'record-'+id:null
    renderEvidence(view==='target-requirements' && records.transition?targetEdition:currentEdition(),focus)
    if(!focus) main.querySelector('h1').focus()
    return
  }
  if(view==='create-gap') return createGap(id,itemId)
  if(view==='gap') return showGap(id)
  if(view==='renew' && (records.transition || !records.certificate || currentEdition()===targetEdition)) return navigate('certificate',true)
  if(view==='outcome' && !canRecordOutcome()) return navigate('certificate',true)
  if(view==='edit-transition' && currentEdition()===targetEdition) return navigate('transition',true)
  if(tab==='transition' && !records.transition && currentEdition()===targetEdition){
    return renderWorkPage('Transition Plan','ISO 9001:2026 is already active.',action('certificate','View certificate'))
  }
  const pages = {
    home:['Dashboard','See your current certification and transition work in one place.',dashboard],
    certificate:[records.certificate?'Certification Profile':'Register Certificate','Manage your active certificate and upcoming audit.',certificate],
    outcome:['Record Transition Outcome','Record the certification body’s decision for ISO 9001:2026.',outcomeForm],
    renew:['Record new certificate','Register the new ISO 9001:2026 certificate and its upcoming audit.',()=>certificate(true)],
    transition:records.transition?['Transition Plan',currentEdition()===targetEdition?'Completed · ISO 9001:2026 is active.':'Assign, review, and verify gaps for ISO 9001:2026.',transitionPlan]:
      ['Start Transition','Plan your transition to ISO 9001:2026 while keeping your current certificate active.',transition],
    'edit-transition':['Edit transition','Manage the target audit and transition owner.',transition]
  }
  const [title,subtitle,content] = Object.hasOwn(pages,view)?pages[view]:pages.home
  main.innerHTML = `<h1 tabindex="-1">${title}</h1><div class="subtitle">${subtitle}</div>${content()}`
  main.querySelector('h1').focus()
  const form = main.querySelector('form')
  if(!form) return
  if(view==='outcome') return setupOutcome(form)
  const existing = records[tab] || {}
  for(const [name,value] of Object.entries(existing)){
    if(view==='renew' && !['scope','site','body'].includes(name)) continue
    const field = form.elements.namedItem(name)
    if(field) field.value = value
  }
  handleSubmit(form, async data=>{
    const changes = tab==='certificate' ? certificateChanges(data,view==='renew') :
      {transition:{...existing,...data,status:'Open'}}
    if(await saveRecords(form,changes)) navigate(view==='edit-transition'?'transition':'home',true)
  })
}
// Requirements own their edition. Evidence is shared, and only a link owns a decision.
const decisions = ['Pending', 'Accepted', 'Needs follow-up']
function textHTML(value){
  return value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
}

function webURL(value){
  try {
    const url = new URL(value)
    if(['http:', 'https:'].includes(url.protocol)) return url.href
  } catch { /* An invalid URL has no clickable destination. */ }
}

function validateURL(form,url){
  if(webURL(url)) return true
  form.elements.url.setCustomValidity('Enter a valid HTTP or HTTPS URL.')
  form.reportValidity()
  return false
}

function evidenceTitle(item){
  const href = webURL(item.url)
  const title = textHTML(item.title)
  if(item.catalogId && records.formResponses.some(r=>r.id===item.formResponseId &&
      r.submissions.some(s=>s.id===item.submissionId && s.evidenceId===item.id))){
    return `<a href="#checklist/${item.formResponseId}/${item.submissionId}">${title}</a>`+pinnedDocuments(item)
  }
  if(item.formResponseId && records.formResponses.some(r=>r.id===item.formResponseId && r.release?.evidenceId===item.id)){
    return `<a href="#checklist/${item.formResponseId}">${title}</a>`+pinnedDocuments(item)
  }
  const original = href ? `<a href="${textHTML(href)}" target="_blank" rel="noopener noreferrer">${title}<span aria-hidden="true">&nbsp;↗</span></a>` : title
  return original + pinnedDocuments(item)
}

function editionOptions(selected){
  const hasPriorWork = records.certificateHistory.length || records.requirements.some(r=>r.edition!==currentEdition())
  const editions = records.transition || hasPriorWork ? [previousEdition,targetEdition] : [currentEdition()]
  return editions.map(edition=>`<option${edition===selected?' selected':''}>${edition}</option>`).join('')
}

function requirementLabel(req){
  return `${req.edition} · ${textHTML(req.clause)} · ${textHTML(req.description)}`
}

function reviewPanel(req,link,other,item){
  const canReview = access.reviewEvidence(workspaceUser,item,link,records.gaps)
  const current = req.edition===currentEdition()
  const gap = gapFor(link)
  const followUp = link.decision==='Needs follow-up'
  const status = link.decision==='Accepted'?'active':followUp?'':'pending'
  return `<div class="assessment">
    <div class="assessment-heading">
      <div><small>${current?'Current certification':req.edition===targetEdition?'Transition assessment':'Previous certification'}</small>
      <b>${req.edition}</b></div>
      ${other?`<span>${textHTML(req.clause)} · ${textHTML(req.description)}</span>`:''}
    </div>
    <div class="row">
      <span class="badge ${status}">${link.decision}</span>
      ${gap?`<div class="gap-link">${gapBadge(gap,'Gap · ')}${action('gap/'+gap.id,reviewStatus(gap)==='Verified'?'View gap':'Open gap')}</div>`:
        canReview?`<button data-task="review" data-req="${req.id}" data-item="${link.evidenceId}">${link.decision==='Pending'?'Review':'Edit review'}</button>`:
        manager && link.decision==='Pending'?'<small>A different Manager must review this evidence.</small>':''}
      ${canCreateGap(req,link)?action('create-gap/'+req.id+'/'+link.evidenceId,'Create gap'):''}
    </div>
    ${link.reviewedBy?`<small>Reviewed by ${textHTML(link.reviewedBy)} · ${timestamp(link.reviewedAt)}</small>`:''}
    ${link.reviewerNotes?`<div class="notes">${textHTML(link.reviewerNotes)}</div>`:''}
  </div>`
}

function linkedEvidence(req, link, item, related){
  const panel = reviewPanel(req,link,false,item)
  // Compare only the same evidence across editions. A second requirement in
  // this edition has its own card and must never inherit this review.
  const opposite = req.edition===previousEdition ? targetEdition : previousEdition
  const peers = related.filter(pair=>pair.req.edition===opposite)
  const comparison = peers.length
    ? peers.map(pair=>reviewPanel(pair.req,pair.link,true,item)).join('')
    : `<div class="assessment">
        <small>${opposite===currentEdition()?'Current certification':opposite===targetEdition?'Transition assessment':'Previous certification'}</small>
        <b>${opposite}</b>
        <div class="row">${!manager?'':records.requirements.some(r=>r.edition===opposite)
          ? `<button data-task="link-other" data-item="${item.id}">Link requirement</button>`
          : 'No requirements in this edition yet.'}</div>
      </div>`
  const other = peers.length>1 ? `<div class="review-list">${comparison}</div>` : comparison
  const panels = req.edition===currentEdition() ? panel+other : other+panel
  return `<div class="linked">
    <small>Evidence record</small>
    <b>${evidenceTitle(item)}</b>
    <div class="assessments">${records.transition || peers.length?panels:panel}</div>
  </div>`
}

function renderEvidence(edition, focusId){
  const {requirements, evidence, links} = records
  const requirementsById = new Map(requirements.map(req=>[req.id,req]))
  const evidenceById = new Map(evidence.map(item=>[item.id,item]))
  const byRequirement = new Map(requirements.map(req=>[req.id,[]]))
  const byEvidence = new Map(evidence.map(item=>[item.id,[]]))
  for(const link of links){
    byRequirement.get(link.requirementId).push(link)
    byEvidence.get(link.evidenceId).push({link,req:requirementsById.get(link.requirementId)})
  }

  const cards = requirements.filter(req=>req.edition===edition).map(req=>{
    const attached = byRequirement.get(req.id)
    return `<section class="requirement" id="record-${req.id}" tabindex="-1">
      <div class="row record-heading">
        <div><h2>${textHTML(req.description)}</h2>Clause ${textHTML(req.clause)} &nbsp;/&nbsp; ${textHTML(req.owner)}</div>
        ${manager && (!attached.length || attached.length<evidence.length) ? `<button data-task="link-evidence" data-req="${req.id}">Link evidence</button>` : ''}
      </div>
      ${attached.map(link=>linkedEvidence(req,link,evidenceById.get(link.evidenceId),byEvidence.get(link.evidenceId))).join('')
        || '<div class="empty">No evidence linked yet.</div>'}
    </section>`
  }).join('')

  const revisions = publishedRevisions()
  const library = evidence.map(item=>{
    const count = byEvidence.get(item.id).length
    const gapCount = records.gaps.filter(g=>g.submissions.some(s=>s.evidenceId===item.id)).length
    const uses = [count?`${count} requirement${count===1?'':'s'}`:'',gapCount?`${gapCount} gap${gapCount===1?'':'s'}`:''].filter(Boolean)
    const actions = records.correctiveActions.filter(a=>a.submissions.some(s=>s.evidenceId===item.id)).length
    if(actions) uses.push(`${actions} corrective action${actions===1?'':'s'}`)
    const checklistUses = checklistEvidenceUses(item.id)
    const responses = checklistUses.length
    if(responses) uses.push(`${responses} checklist${responses===1?'':'s'}`)
    if(item.revisionIds?.length) uses.push(`${item.revisionIds.length} document revision${item.revisionIds.length===1?'':'s'}`)
    return `<div class="row library-entry" id="record-${item.id}" tabindex="-1">
      <div><b>${evidenceTitle(item)}</b>${item.catalogId?'Project record':item.formResponseId?'Released deliverable':textHTML(item.url)}
        ${item.notes?`<div class="notes">${textHTML(item.notes)}</div>`:''}
        ${checklistUses.filter(use=>use.version.documentCode).map(deliverableReference).join('')}
      </div>
      <small>${uses.join(' · ')||'Unlinked'}</small>
      ${canWriteDocuments && revisions.some(({rev})=>!item.revisionIds?.includes(rev.id))?
        `<button data-task="link-revision" data-item="${item.id}">Link revision</button>`:''}
      ${manager && count<requirements.length?`<button data-task="link-requirement" data-item="${item.id}">Link to requirement</button>`:''}
    </div>`
  }).join('')

  main.innerHTML = `<div class="workspace">
    <div class="workspace-heading">
      <div><h1 tabindex="-1">Requirements &amp; Evidence</h1>
      <div class="subtitle">Review shared evidence against each edition of the standard.</div></div>
      <div class="actions">
        <label>Edition<select id="edition">${editionOptions(edition)}</select></label>
        ${manager?`<button data-task="add-evidence">Add evidence</button>
        <button data-task="add-requirement" class="primary">Add requirement</button>`:''}
      </div>
    </div>
    ${cards || `<section class="blank"><h2>No requirements for ${edition} yet</h2>
      ${manager?'Add a requirement to start reviewing evidence for this edition.':''}</section>`}
    <section class="library">
      <div class="record-heading"><h2>Evidence library</h2>${manager?'Save evidence once and link it to multiple requirements.':''}</div>
      ${library || '<div class="empty">No evidence recorded yet.</div>'}
    </section>
  </div><dialog aria-labelledby="editor-title"></dialog>`

  main.querySelector('#edition').onchange = event=>renderEvidence(event.target.value,'edition')
  main.querySelector('.workspace').onclick = event=>{
    const {task,req,item} = event.target.dataset
    if(task==='link-revision') return linkRevisionDialog({item:evidenceById.get(item),edition})
    if(task) openEditor(task,edition,requirementsById.get(req),evidenceById.get(item))
  }
  if(focusId) document.getElementById(focusId)?.focus()
}

function openEditor(task, edition, req, item){
  const dialog = main.querySelector('dialog')
  const {requirements, evidence, links} = records
  const hasLink = (r,e)=>links.some(link=>link.requirementId===r.id && link.evidenceId===e.id)
  const options = list=>list.map(r=>`<option value="${r.id}">${requirementLabel(r)}</option>`).join('')

  function editor(title, fields, submitLabel, submit){
    dialog.innerHTML = `<form>
      <h2 id="editor-title">${title}</h2>
      ${fields}
      <div role="alert"></div>
      <div class="actions"><button class="primary">${submitLabel}</button>
      <button type="button" class="cancel">Cancel</button></div>
    </form>`
    const form = dialog.querySelector('form')
    form.querySelector('.cancel').onclick = ()=>dialog.close()
    handleSubmit(form,data=>submit(data,form))
    if(!dialog.open) dialog.showModal()
    form.querySelector('input,select').focus()
    return form
  }

  async function save(changes, focusId, viewEdition=edition){
    if(!await saveRecords(dialog.querySelector('form'),changes)) return
    dialog.close()
    renderEvidence(viewEdition,focusId)
  }

  function linkEvidence(requirement, record, extra={}){
    if(hasLink(requirement,record)){
      dialog.querySelector('[role=alert]').textContent = 'This evidence is already linked to that requirement.'
      return
    }
    const link = {requirementId:requirement.id, evidenceId:record.id, decision:'Pending', reviewerNotes:''}
    save({...extra,links:[...links,link]},`record-${requirement.id}`,requirement.edition)
  }

  function addEvidence(){
    editor('Add evidence',`
      ${req?`<div class="context">${requirementLabel(req)}</div>`:''}
      <label>Title<input name="title" required></label>
      <label>URL<input name="url" type="url" placeholder="https://…" required></label>
      <label>Notes<textarea name="notes" rows="3"></textarea></label>
      ${!req && requirements.length?`<label>Link to requirement (optional)
        <select name="requirementId"><option value="">Save to library only</option>${options(requirements)}</select></label>`:''}
      `,'Save evidence',({title,url,notes,requirementId},form)=>{
        if(!validateURL(form,url)) return
        const record = {id:crypto.randomUUID(),title,url,notes}
        const changes = {evidence:[...evidence,record]}
        const destination = req || requirements.find(r=>r.id===requirementId)
        if(destination) linkEvidence(destination,record,changes)
        else save(changes,`record-${record.id}`)
      })
  }

  if(task==='add-requirement'){
    editor('Add requirement',`
      <label>Edition<select name="edition">${editionOptions(edition)}</select></label>
      <label>Clause reference<input name="clause" placeholder="e.g. 8.6" required></label>
      <label>Short description<input name="description" required></label>
      <label>Owner<input name="owner" required></label>`,'Save requirement',data=>{
        const requirement = {id:crypto.randomUUID(),...data}
        save({requirements:[...requirements,requirement]},`record-${requirement.id}`,requirement.edition)
      })
  } else if(task==='add-evidence'){
    addEvidence()
  } else if(task==='link-evidence'){
    const available = evidence.filter(e=>!hasLink(req,e))
    if(!available.length) return addEvidence()
    const form = editor('Link evidence',`
      <div class="context">${requirementLabel(req)}</div>
      <label>Evidence record<select name="evidenceId" required>
        <option value="">Select evidence</option>
        ${available.map(e=>`<option value="${e.id}">${textHTML(e.title)} · ${textHTML(e.url)}</option>`).join('')}
      </select></label>
      <button type="button" class="new-evidence">Create new evidence</button>`,
      'Link evidence',data=>linkEvidence(req,available.find(e=>e.id===data.evidenceId)))
    form.querySelector('.new-evidence').onclick = addEvidence
  } else if(task==='link-requirement' || task==='link-other'){
    const available = requirements.filter(r=>!hasLink(r,item) && (task!=='link-other' || r.edition!==edition))
    editor('Link to requirement',`
      <div class="context">${evidenceTitle(item)}</div>
      <label>Requirement<select name="requirementId" required>
        <option value="">Select a requirement</option>${options(available)}
      </select></label>`,'Link evidence',data=>linkEvidence(available.find(r=>r.id===data.requirementId),item))
  } else if(task==='review'){
    const cardId = document.activeElement.closest('.requirement')?.id
    const link = links.find(l=>l.requirementId===req.id && l.evidenceId===item.id)
    editor('Review evidence',`
      <div class="context">
        <b>${requirementLabel(req)}</b>Owner · ${textHTML(req.owner)}
        <b>${evidenceTitle(item)}</b>
        <div class="notes">${textHTML(item.notes)}</div>
      </div>
      <small>Reviewing as ${textHTML(workspaceUser.name)}</small>
      <label>Review decision<select name="decision">
        ${decisions.map(d=>`<option${link.decision===d?' selected':''}>${d}</option>`).join('')}
      </select></label>
      <label>Reviewer notes<textarea name="reviewerNotes" rows="4">${textHTML(link.reviewerNotes)}</textarea></label>`,
      'Save review',async (data,form)=>{
        if(!await postRecord(form,'/api/evidence/'+item.id+'/review',{...data,requirementId:req.id})) return
        dialog.close()
        renderEvidence(edition,cardId)
      })
  }
}

function navigate(view,replace=false){
  const hash = view==='home'?'':'#'+view
  if(location.hash!==hash) history[replace?'replaceState':'pushState'](null,'',location.pathname+location.search+hash)
  render(view)
}
document.addEventListener('click',event=>{
  const view = event.target.dataset.view
  if(view) navigate(view)
})
function openPage(){
  render(location.hash.slice(1)||'home')
}
window.addEventListener('popstate',openPage)
document.querySelector('footer').innerHTML = `<b>${textHTML(workspaceUser.name)}</b>${textHTML(workspaceUser.role)}`
showWorkspaceName(workspaceUser.settings)
if(admin) document.querySelector('nav').insertAdjacentHTML('beforeend',action('administration','Administration'))
if(processOwner) document.querySelector('[data-view=home]').textContent='My actions'
for(const button of document.querySelectorAll('nav button')){
  const tab = button.dataset.view
  if(tab==='catalog' && (manager || admin || processOwner && records.projects.length)) continue
  if(tab==='catalog') button.remove()
  if(processOwner && tab!=='home' || workspaceUser.role==='Viewer' && !['home','certificate'].includes(tab) || !manager && !admin && tab==='reviews') button.remove()
}
document.querySelector('nav').hidden = false
window.addEventListener('focus',checkActivation)
document.addEventListener('visibilitychange',()=>{if(!document.hidden) checkActivation()})
async function startWorkspace(){
  const legacy = manager && !workspaceUser.browserOnly && !workspaceUser.login && stored===0 && localStorage.getItem(key)
  if(legacy){
    try {
      const imported = loadAudits({...records,...JSON.parse(legacy)})
      const files = new Map()
      const refs = [...imported.controlledDocuments.flatMap(doc=>doc.revisions.map(rev=>rev.file)),
        ...imported.outcomes.flatMap(o=>[o.document,o.certificate?.document]),
        ...[imported.certificate,...imported.certificateHistory].map(c=>c?.document)].filter(Boolean)
      for(const file of refs){
        const blob = await documentStore('readonly',store=>store.get(file.id))
        if(!blob) throw new Error('Missing attachment')
        files.set(file.id,blob)
      }
      const accessKey = workspaceUser.requiresKey && imported.outcomes.length?prompt('Outcome access key for importing existing decisions'):''
      if(!await postRecord(main,'/api/import',{records:imported},files,accessKey)) return
      if(localStorage.getItem(key)===legacy){
        localStorage.removeItem(key)
        if(files.size) await documentStore('readwrite',store=>files.forEach((_,id)=>store.delete(id)))
      }
    } catch {
      main.textContent = 'The browser workspace could not be migrated completely. Check the original files and reload.'
      return
    }
  }
  await checkActivation()
  openPage()
}
startWorkspace()
