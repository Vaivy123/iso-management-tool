// Each gap belongs to the specific assessment, not to every use of the evidence.
function gapFor(link){
  return records.gaps.find(g=>g.requirementId===link.requirementId && g.evidenceId===link.evidenceId)
}

function canCreateGap(req,link){
  return access.createGap(workspaceUser,records,req,link)
}

// Derive state from the latest submission so returns and previous decisions remain auditable.
function reviewStatus(record){
  const last = record.submissions.at(-1)
  if(!last) return 'Open'
  return last.review?.decision ?? 'Awaiting verification'
}

function gapBadge(gap,prefix=''){
  const status = reviewStatus(gap)
  return `<span class="badge ${status==='Verified'?'active':''}">${prefix}${status}</span>`
}

function requirementFor(gap){
  return records.requirements.find(req=>req.id===gap.requirementId)
}

function gapSummary(){
  const total = records.gaps.length
  const open = records.gaps.filter(g=>reviewStatus(g)!=='Verified').sort((a,b)=>a.due.localeCompare(b.due))
  const waiting = open.filter(g=>reviewStatus(g)==='Awaiting verification').length
  const closed = total-open.length
  return {total,open,waiting,closed}
}

function gapProgress(summary){
  const {total,closed,waiting} = summary
  if(!total) return ''
  return `<div class="gap-progress">
    <progress value="${closed}" max="${total}" aria-label="Verified gaps"></progress>
    <small>${closed} of ${total} verified${waiting?`<br>${waiting} awaiting verification`:''}</small>
  </div>`
}

function gapAction(gap){
  const status = reviewStatus(gap)
  if(status==='Awaiting verification' && mayReview(gap.submissions.at(-1))) return 'Review gap'
  return ['Open','Returned'].includes(status) && (manager || access.work(workspaceUser,gap))?'Open gap':'View gap'
}

function attentionRow(gap){
  return `<div class="row attention-gap">
    <div><b>${textHTML(requirementFor(gap).description)}</b>
    Transition gap · ${textHTML(gap.owner)} · Due ${date(gap.due)}</div>
    ${gapBadge(gap)}${action('gap/'+gap.id,gapAction(gap))}
  </div>`
}

function timestamp(value){
  return new Date(value).toLocaleString('en-GB',{dateStyle:'long',timeStyle:'short'})
}

function gapRow(gap){
  const req = requirementFor(gap)
  const verified = reviewStatus(gap)==='Verified' && gap.submissions.at(-1).review
  const view = 'gap/'+gap.id
  return `<div class="gap-row">
    <div class="gap-title"><button data-view="${view}">${textHTML(req.description)}</button>
      ${textHTML(gap.description)}</div>
    <div><small>Owner</small>${textHTML(gap.owner)}</div>
    <div><small>Due date</small>${date(gap.due,{day:'numeric',month:'short',year:'numeric'})}</div>
    <div>${gapBadge(gap)}</div>
    ${verified?action('certificate','View certificate'):action(view,gapAction(gap),true)}
    ${verified?`<div class="verification">${textHTML(verified.by)} verified the follow-up evidence on ${timestamp(verified.at)}.
      <button data-view="${view}">View gap</button></div>`:''}
  </div>`
}

function transitionPlan(){
  const summary = gapSummary()
  const eligible = records.links.filter(link=>canCreateGap(requirementFor(link),link))
  const gaps = [...summary.open,...records.gaps.filter(g=>reviewStatus(g)==='Verified')]
  return `<section class="plan-sheet">
    <div class="plan-heading">
      <div class="row"><h2>Transition gaps</h2>${currentEdition()===targetEdition?action('certificate','Certificate history'):manager?action('edit-transition','Edit transition'):''}</div>
      <div class="plan-metadata">
        <div><small>Current certificate</small><b>${currentEdition()}</b></div>
        <div><small>Target edition</small><b>${targetEdition}</b></div>
        <div><small>Target audit</small><b>${date(records.transition.target)}</b></div>
        ${gapProgress(summary)}
      </div>
    </div>
    ${gaps.length?`<div class="gap-head"><span>Gap</span><span>Owner</span><span>Due date</span><span>Status</span></div>
      ${gaps.map(gapRow).join('')}`:
      `<div class="row empty"><div>${currentEdition()===targetEdition?'No transition gaps.':'Create a gap from a 2026 assessment marked Needs follow-up.'}</div>${action('target-requirements','Review requirements')}</div>`}
  </section>
  ${eligible.length?`<section class="eligible"><h2>Needs follow-up</h2>
    ${eligible.map(link=>{
      const item = records.evidence.find(e=>e.id===link.evidenceId)
      return `<div class="row"><div><b>${requirementLabel(requirementFor(link))}</b>${evidenceTitle(item)}</div>
        ${action('create-gap/'+link.requirementId+'/'+item.id,'Create gap')}</div>`
    }).join('')}</section>`:''}`
}

function renderWorkPage(title, subtitle, content){
  main.innerHTML = `<h1 tabindex="-1">${title}</h1><div class="subtitle">${subtitle}</div>${content}`
  main.querySelector('h1').focus()
}

function createGap(requirementId, evidenceId){
  const req = records.requirements.find(r=>r.id===requirementId)
  const item = records.evidence.find(e=>e.id===evidenceId)
  const link = records.links.find(l=>l.requirementId===requirementId && l.evidenceId===evidenceId)
  if(!req || !item || !link || !canCreateGap(req,link)) return navigate('transition',true)

  renderWorkPage('Create gap','Assign a corrective action for the 2026 transition.',`
    <form class="gap-form">
      <h2>${requirementLabel(req)}</h2>
      <small>Original evidence</small><b>${evidenceTitle(item)}</b>
      ${link.reviewerNotes?`<p class="notes">${textHTML(link.reviewerNotes)}</p>`:''}
      <label>Gap description<textarea name="description" rows="2" required></textarea></label>
      <div class="fields"><label>Owner<input name="owner" value="${textHTML(req.owner)}" required></label>
        <label>Due date<input type="date" name="due" required></label></div>
      <label>Corrective action<textarea name="correctiveAction" rows="3" required></textarea></label>
      <div role="alert"></div><div class="actions">
        <button class="primary">Create gap</button>
        <button type="button" data-view="transition">Cancel</button>
      </div>
    </form>`)
  const form = main.querySelector('form')
  handleSubmit(form,async data=>{
    const gap = {id:crypto.randomUUID(),requirementId,evidenceId,...data,submissions:[]}
    if(await saveRecords(form,{gaps:[...records.gaps,gap]})) navigate('transition',true)
  })
}

function submissionDetails(submission){
  const item = records.evidence.find(e=>e.id===submission.evidenceId)
  const review = submission.review
  return `<div class="submission">
    <b>Submitted evidence</b>${evidenceTitle(item)}
    ${item.notes?`<div class="notes">${textHTML(item.notes)}</div>`:''}
    <small>Submitted by ${textHTML(submission.by)} · ${timestamp(submission.at)}</small>
    ${review?`<b>${review.decision==='Verified'?'Verified and closed':'Returned'} by ${textHTML(review.by)} · ${timestamp(review.at)}</b>
      <div class="notes">${textHTML(review.comments)}</div>`:''}
  </div>`
}

function submissionForm(record,kind,back){
  const available = records.evidence.filter(item=>item.id!==record.evidenceId)
  return `<h2>Follow-up evidence</h2>
    ${available.length ? `<label>Evidence record<select name="record">
      <option value="">Create new evidence</option>
      ${available.map(item=>`<option value="${item.id}">${textHTML(item.title)} · ${textHTML(item.url)}</option>`).join('')}
    </select></label>`:''}
    <fieldset>
      <div class="fields">
        <label>Title<input name="title" required></label>
        <label>URL<input name="url" type="url" placeholder="https://…" required></label>
      </div>
      <label>Notes<textarea name="notes" rows="2"></textarea></label>
    </fieldset>
    <small>Submitting as ${textHTML(workspaceUser.name)} · Assigned to ${textHTML(record.owner)}</small>
    <div class="actions"><button class="primary">Submit for review</button>${back}</div>`
}

function verificationForm(kind,back){
  return `<div class="fields">
      <label>Reviewer<input name="reviewer" readonly required value="${textHTML(workspaceUser.name)}"></label>
      <label>Verification note<textarea name="comments" placeholder="Comments required when returning" rows="2"></textarea></label>
    </div>
    <div class="actions">
      <button class="primary" value="verify">Verify and close ${kind}</button>
      <button value="return">Return with comments</button>
      ${back}
    </div>`
}

function showGap(id){
  const gap = records.gaps.find(g=>g.id===id)
  if(!gap) return navigate('transition',true)
  const req = requirementFor(gap)
  const source = records.evidence.find(item=>item.id===gap.evidenceId)
  const waiting = reviewStatus(gap)==='Awaiting verification' && mayReview(gap.submissions.at(-1))
  renderWorkPage(waiting?'Verify corrective action':'Transition gap',
    waiting?'Review the updated process evidence and record your decision.':requirementLabel(req),`
    <section class="gap-detail">
      <div class="plan-heading">
        <h2>${textHTML(req.description)}</h2>
        <div class="plan-metadata">
          <div><small>Owner</small><b>${textHTML(gap.owner)}</b></div>
          <div><small>Due date</small><b>${date(gap.due)}</b></div>
          <div><small>Requirement</small><b>${req.edition} · ${textHTML(req.clause)}</b></div>
          ${gapBadge(gap)}
        </div>
      </div>
      <div class="gap-body">
        <div class="fields">
          <div><b>Gap</b><div class="notes">${textHTML(gap.description)}</div></div>
          <div><b>Corrective action</b><div class="notes">${textHTML(gap.correctiveAction)}</div></div>
          <div><b>Original evidence</b>${evidenceTitle(source)}</div>
        </div>
        <div id="follow-up"></div>
      </div>
    </section>`)
  renderFollowUp(gap,'gap',processOwner?'home':'transition')
}

// Both transition gaps and audit actions keep the complete submission and review trail.
function renderFollowUp(record,kind,returnView){
  const container = main.querySelector('#follow-up')
  const status = reviewStatus(record)
  const waiting = status==='Awaiting verification'
  const [latest,...previous] = [...record.submissions].reverse()
  const back = processOwner?action('home','My actions'):`<button type="button" data-view="${returnView}">Back to ${kind==='gap'?'transition plan':returnView==='audits'?'audits':record.reviewId?'review':'audit'}</button>`
  const open = !waiting && status!=='Verified'
  const canSubmit = access.work(workspaceUser,record)
  const readOnly = status==='Verified' || (waiting?!mayReview(latest):!canSubmit)
  const path = '/api/'+(kind==='gap'?'gaps':'actions')+'/'+record.id
  container.innerHTML = `
    ${(record.updates||[]).map(update=>`<div class="submission"><b>Progress update</b><div class="notes">${textHTML(update.note)}</div>
      <small>${textHTML(update.by)} · ${timestamp(update.at)}</small></div>`).join('')}
    ${open && manager?`<details class="assignment"><summary>Change assignment</summary><form class="gap-form" data-task="assign">
      <label>Assigned to<input name="owner" value="${textHTML(record.owner)}" required></label>
      <button>Save assignment</button><div role="alert"></div></form></details>`:''}
    ${open && canSubmit?`<form class="gap-form work-update" data-task="progress">
      <label>Progress update<textarea rows="2" required name="note"></textarea></label>
      <button>Save update</button><div role="alert"></div></form>`:''}
    ${waiting && !mayReview(latest) && latest.submittedRole==='Manager'?'<p>A different Manager must verify this submission.</p>':''}
    ${latest?submissionDetails(latest):''}
    ${previous.length?`<details><summary>Previous submissions (${previous.length})</summary>${previous.map(submissionDetails).join('')}</details>`:''}
    ${readOnly?back:`<form class="gap-form">
      ${waiting?verificationForm(kind,back):submissionForm(record,kind,back)}
      <div role="alert"></div>
    </form>`}`
  for(const editor of container.querySelectorAll('form[data-task]')){
    handleSubmit(editor,async data=>{
      if(await postRecord(editor,path+'/'+editor.dataset.task,data)) openPage()
    })
  }
  if(readOnly) return
  const form = container.querySelector('form:not([data-task])')
  const picker = form.elements.record
  if(picker) picker.onchange = ()=>{
    const fields = form.querySelector('fieldset')
    fields.disabled = fields.hidden = !!picker.value
  }
  handleSubmit(form,async (data,submitter)=>{
    if(waiting){
      if(!submitter) return
      const decision = submitter.value==='return'?'Returned':'Verified'
      if(decision==='Returned' && !data.comments){
        form.querySelector('[role=alert]').textContent = 'Explain what the owner needs to correct in the verification note.'
        form.elements.comments.focus()
        return
      }
      if(await postRecord(form,path+'/review',{decision,comments:data.comments})) navigate(returnView,true)
    } else {
      if(!data.record && !validateURL(form,data.url)) return
      const input = data.record?{evidenceId:data.record}:data
      if(await postRecord(form,path+'/evidence',input)) navigate(returnView,true)
    }
  })
}

function ownerDashboard(){
  renderWorkPage('My actions','Update assigned actions, complete checklists and submit evidence.',`
    <section><h2>Corrective actions</h2>
      ${records.correctiveActions.map(correctiveRow).join('')||'No assigned actions.'}
    </section>
    ${records.formResponses.length?`<section class="history"><h2>Assigned checklists</h2>${responseRows(records.formResponses,true)}</section>`:''}
    ${records.gaps.length?`<section class="history"><h2>Transition gaps</h2>
      ${records.gaps.map(attentionRow).join('')}</section>`:''}`)
}

