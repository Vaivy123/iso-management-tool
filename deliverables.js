// Render the stored version, including its own criteria, choices and field IDs.
// All writes use the same checklist and evidence endpoints as audit checklists.
function formSource(version){
  return `${textHTML(version.documentCode)} · Rev ${textHTML(version.documentRevision)} · ${date(version.documentDate,{day:'numeric',month:'short',year:'numeric'})}`
}

function deliverableIdentity(answers){
  const {projectNumber,deliverableNumber,deliverableRevision,deliverableTitle} = answers
  return [projectNumber,deliverableNumber,deliverableRevision && 'Rev '+deliverableRevision,deliverableTitle]
    .filter(Boolean).map(textHTML).join(' · ')
}

function deliverableReference({response,version,fields,evidenceId}){
  // A correction can change both revision and proof. Label each link from its own snapshot.
  const references = response.submissions.map((s,i)=>{
    const answers = s.review?.answers || s.answers
    const used = fields.filter(f=>answers[f.id]===evidenceId || s.answers[f.id]===evidenceId)
    return {answers,used,id:s.id,label:i?'Re-check '+i:'Initial check'}
  })
  if(!references.length || response.submissions.at(-1).review?.decision==='Returned'){
    references.push({answers:response.answers,used:fields.filter(f=>response.answers[f.id]===evidenceId),label:'Draft'})
  }
  return references.filter(ref=>ref.used.length).map(ref=>{
    const rows = ref.used.map(f=>f.row).filter(Boolean)
    const detail = rows.length?` · ${rows.length===1?'Row':'Rows'} ${rows.join(', ')}`:''
    return `<a class="deliverable-reference" href="#checklist/${response.id}${ref.id?'/'+ref.id:''}">
      ${deliverableIdentity(ref.answers) || textHTML(version.title)} · Form v${version.number}${detail} · ${ref.label}
    </a>`
  }).join('')
}

function deliverableCard(template,responses){
  const version = latestVersion(template)
  return `<section class="deliverable-card">
    <div class="row">
      <div><small>${formSource(version)}</small>
        <h2>${textHTML(version.title)} <span class="version-tag">v${version.number}</span></h2>
        ${version.criteria.length} checks · Each result needs an evidence reference.
      </div>
      ${action('checklist-preview/'+template.id+'/'+version.id,'Preview form')}
      ${manager?'<button type="button" class="primary" id="new-deliverable">New check</button>':''}
    </div>
    <details class="deliverable-versions"><summary>Form versions</summary>
      ${[...template.versions].reverse().map(v=>`<div class="row publication">
        <div>Form v${v.number} · ${formSource(v)}${v.by?`<small>Published by ${textHTML(v.by)} · ${timestamp(v.at)}</small>`:''}</div>
        ${action('checklist-preview/'+template.id+'/'+v.id,'View form v'+v.number)}
      </div>`).join('')}
      ${manager?action('checklist-builder/'+template.id,template.draft?'Edit form draft':'Create form v'+(version.number+1)):''}
    </details>
    ${responses.length?`<div class="deliverable-list">${responseRows(responses,true)}</div>`:''}
  </section>`
}

function startDeliverable(template){
  const version = latestVersion(template)
  const dialog = document.createElement('dialog')
  main.append(dialog)
  dialog.innerHTML = `<form><h2>New deliverable check</h2>
    <div class="context">${formSource(version)} · Form v${version.number}</div>
    ${workspaceUser.login?`<label>Assigned to<select name="assignee" required>
      ${workspaceUser.participants.filter(p=>p.owner || p.manager).sort((a,b)=>Number(b.owner)-Number(a.owner))
        .map(p=>`<option value="${textHTML(p.name)}">${textHTML(p.name)} · ${textHTML(p.role)}</option>`).join('')}
    </select></label>`:'<p>Local mode supports drafts. Separate accounts are required for submission, checking and release.</p>'}
    <label>Related audit (optional)<select name="auditId"><option value="">No audit</option>
      ${records.audits.map(a=>`<option value="${a.id}">${textHTML(auditName(a))} · ${date(a.date)} · ${textHTML(a.scope)}</option>`).join('')}
    </select></label>
    <div role="alert"></div><div class="actions">
      <button class="primary">Start check</button><button type="button">Cancel</button>
    </div></form>`
  const form = dialog.querySelector('form')
  form.querySelector('[type=button]').onclick = ()=>dialog.close()
  dialog.onclose = ()=>dialog.remove()
  handleSubmit(form,async data=>{
    const result = await postRecord(form,'/api/checklists',{...data,templateId:template.id,versionId:version.id})
    if(!result) return
    dialog.close()
    navigate(data.assignee && data.assignee!==workspaceUser.name?'forms':'checklist/'+result.recordId)
  })
  dialog.showModal()
}

function deliverableFields(version,answers,mode,returned=false,project=false){
  const owner = mode==='owner'
  const editing = owner || mode==='check'
  const viewing = mode==='view'
  const details = version.fields.filter(f=>f.source && !f.row)
  const extra = version.fields.filter(f=>!f.source)
  function detail(field){
    const value = answers[field.id] || ''
    if(viewing || mode==='check') return `<div><small>${textHTML(field.label)}</small><b>${answerValue(field,value)}</b></div>`
    const locked = (project && field.id==='projectNumber') || (returned && ['projectNumber','deliverableNumber'].includes(field.id))
    return `<label>${textHTML(field.label)} <span aria-hidden="true">*</span>
      <input type="${field.type}" name="${field.id}" required value="${textHTML(value)}" ${locked?'readonly':''}>
    </label>`
  }
  function cell(field){
    const value = answers[field.id] || ''
    const evidence = field.type==='evidence'
    const label = evidence?'Evidence / reference':field.type==='choice'?'Result':'Checker initials'
    if(owner && !evidence) return `<td data-label="${label}" class="checker-only">—</td>`
    const attrs = `name="${field.id}" aria-label="${textHTML(field.label)}" ${field.required && !owner?'required':''}`
    let content
    if(viewing && field.type==='choice' && value==='Does not conform'){
      content = `<strong class="nonconforming">${textHTML(value)}</strong>`
    } else if(viewing) content = answerValue(field,value)
    else if(field.type==='text') content = `<input ${attrs} value="${textHTML(value)}">`
    else {
      const select = choiceControl(field,value,attrs)
      content = evidence?`<div class="row-evidence">${select}
          ${editing?`<button type="button" data-add-proof="${field.id}" aria-label="Add evidence for row ${field.row}" title="Add evidence for row ${field.row}">+</button>`:''}
        </div>`:select
    }
    return `<td data-label="${label}">${content}</td>`
  }
  return `<div class="deliverable-sheet">
    <h3>1. Deliverable</h3>
    ${returned?'<p>Correct the deliverable and update the revision if it changed. The previous check stays in the history.</p>':''}
    <div class="deliverable-meta">${details.map(detail).join('')}</div>
    <div class="checking-title"><h3>2. Checking</h3>${editing?'<output aria-live="polite"></output>':''}</div>
    ${owner?'<p>You can attach evidence now. The assigned checker records the results and initials.</p>':
      editing?'<p>Review all seven rows. Select evidence or use + to add a record. Initials are optional.</p>':''}
    <table aria-label="Deliverable checking">
      <thead><tr><th scope="col">#</th><th scope="col">Checked against</th>
        <th scope="col">Evidence / reference</th><th scope="col">Result</th><th scope="col">Checker initials</th></tr></thead>
      <tbody>${version.criteria.map((label,i)=>`<tr>
        <td>${i+1}</td><th scope="row">${textHTML(label)}</th>
        ${version.fields.filter(f=>f.row===i+1).map(cell).join('')}
      </tr>`).join('')}</tbody>
    </table>
    ${extra.length?`<h3>Additional fields</h3>${viewing || mode==='check'?answerList({fields:extra},answers):checklistInputs(extra,answers)}`:''}
  </div>`
}

function bindDeliverable(response,version,form){
  const rows = [...form.querySelectorAll('tbody tr')]
  function count(){
    const complete = rows.filter(row=>[...row.querySelectorAll('select')].every(select=>select.value))
    form.querySelector('output').textContent = `${complete.length} of ${rows.length} ${form.id==='delivery-owner'?'with evidence':'complete'}`
  }
  form.addEventListener('change',count)
  count()
  for(const button of form.querySelectorAll('[data-add-proof]')){
    button.onclick = ()=>addChecklistEvidence(response,version,form,button.dataset.addProof)
  }
}

function deliverableStatus(response){
  const attempt = response.submissions.at(-1)
  if(response.release) return 'Released'
  if(!attempt.authorLogin) return attempt.review?.decision || 'Previous submission'
  if(attempt.review) return attempt.review.decision==='Returned'?'Returned':'Awaiting release'
  return attempt.assignments.length?'Awaiting check':'Awaiting checker'
}

function deliverableAction(response,status){
  const attempt = response.submissions.at(-1)
  if(access.checklist(workspaceUser,response)){
    if(status==='Draft') return 'Resume check'
    if(status==='Returned') return 'Submit for re-check'
  }
  if(status==='Awaiting checker' && manager && workspaceUser.login) return 'Assign checker'
  if(access.checkDelivery(workspaceUser,attempt)) return response.submissions.length>1?'Re-check deliverable':'Check deliverable'
  if(access.releaseDelivery(workspaceUser,response,records)) return 'Authorize release'
  return 'View record'
}

function assignmentForm(attempt){
  const eligible = workspaceUser.participants.filter(person=>access.independent(person,attempt))
  if(!eligible.length) return '<p>No independent reviewer is available. An Admin can set up a separate Manager account.</p>'
  return `<form id="assign-checker" class="delivery-step">
    <h3>Assign checker</h3>
    <div class="fields">
      <label>Checker<select required name="checkerLogin"><option value="">Select a checker</option>
        ${eligible.map(p=>`<option value="${textHTML(p.login)}">${textHTML(p.name)} · ${textHTML(p.role)}</option>`).join('')}
      </select></label>
      <label>REG/10 reference (optional)<input name="competenceReference"></label>
    </div>
    <label class="required-toggle"><input type="checkbox" required name="competenceConfirmed">I confirmed this checker’s competence against REG/10.</label>
    <div role="alert"></div><button class="primary">Assign checker</button>
  </form>`
}

function attemptHistory(attempt,index){
  const review = attempt.review
  return `<div class="delivery-trail">
    <b>${index?'Re-check '+index:'Initial check'} · Rev ${textHTML(attempt.deliverableRevision)}</b>
    <small>Submitted by ${textHTML(attempt.by)} · ${timestamp(attempt.at)}</small>
    ${(attempt.assignments||[]).map(a=>`<small>${textHTML(a.name)} (${textHTML(a.role)}) assigned by ${textHTML(a.by)} · ${timestamp(a.at)}
      · Competence confirmed against REG/10${a.competenceReference?' · '+textHTML(a.competenceReference):''}</small>`).join('')}
    ${review?`<b>${textHTML(review.result || review.decision)} · ${textHTML(review.by)}${review.role?' ('+textHTML(review.role)+')':''} · ${timestamp(review.at)}</b>
      ${review.decision==='Returned'?'<strong class="nonconforming">Returned for correction</strong>':''}
      ${review.comments?`<div class="notes">${textHTML(review.comments)}</div>`:''}`:''}
  </div>`
}

function deliveryOwnerForm(response,version,latest){
  const canSubmit = workspaceUser.login && (manager || processOwner)
  return `<form id="delivery-owner">
    <p>Enter the author’s full name as it appears on their account. Fields marked * are required.</p>
    ${deliverableFields(version,response.answers,'owner',!!latest,!!response.projectId)}
    ${version.fields.some(f=>f.type==='evidence' && !f.source)?'<button type="button" id="checklist-evidence">Add evidence</button>':''}
    ${canSubmit?'':'<p>Sign in with a separate account to submit for checking. You can save a draft here.</p>'}
    <div role="alert"></div>
    <div class="actions">
      <button value="draft" formnovalidate>Save draft</button>
      ${canSubmit?`<button class="primary" value="submit">${latest?'Submit for re-check':'Submit for checking'}</button>`:''}
    </div>
  </form>`
}

function deliveryCheckForm(version,latest){
  return `<form id="delivery-check">
    ${deliverableFields(version,latest.answers,'check')}
    <div class="delivery-step"><h3>3. Checker</h3>
      <p>Checking as ${textHTML(workspaceUser.name)} · ${textHTML(workspaceUser.role)}</p>
      <label>Overall result<select name="result" required>
        <option value="">Select result</option><option>Conforms</option><option>Does not conform</option>
      </select></label>
      <label>Findings<textarea name="findings" rows="3" placeholder="Required when returning for correction"></textarea></label>
      <div role="alert"></div>
      <button class="primary">Record check</button>
    </div>
  </form>`
}

function releasePanel(response){
  const release = response.release
  if(release){
    return `<div class="delivery-step">
      <h3>4. Release</h3>
      <b>Rev ${textHTML(release.deliverableRevision)} authorized by ${textHTML(release.by)} · ${timestamp(release.at)}</b>
      <small>${textHTML(release.role)} · FRM/16 authority confirmed${release.method?' · '+textHTML(release.method):''}</small>
      ${release.concession?`<small>Customer concession · ${textHTML(release.concession)}</small>`:''}
      ${processOwner?'':action('evidence/'+release.evidenceId,'View audit evidence')}
    </div>`
  }
  if(!access.releaseDelivery(workspaceUser,response,records)) return '<p>Release requires an independent Manager named on the approved FRM/16 plan.</p>'
  return `<form id="delivery-release" class="delivery-step">
    <h3>4. Release</h3><p>Authorizing as ${textHTML(workspaceUser.name)}. This records authorization only. No files are sent.</p>
    <div class="fields">
      <label>Confirm deliverable revision<input name="deliverableRevision" required autocomplete="off" placeholder="Enter the checked revision"></label>
      <label>Release method (optional)<input name="method"></label>
      <label>Released under concession?<select name="releasedUnderConcession"><option value="">No</option><option value="yes">Yes</option></select></label>
      <label>Customer authorisation for concession, name and date<input name="concession"></label>
    </div>
    <label class="required-toggle"><input type="checkbox" required name="authorityConfirmed">I have release authority under FRM/16.</label>
    <div role="alert"></div><button class="primary">Authorize release</button>
  </form>`
}

function showDeliverable(response,version,audit,attemptId){
  const latest = response.submissions.at(-1)
  const status = checklistStatus(response)
  const canEdit = access.checklist(workspaceUser,response) && ['Draft','Returned'].includes(status)
  const checking = access.checkDelivery(workspaceUser,latest)
  const assigning = manager && workspaceUser.login && ['Awaiting checker','Awaiting check'].includes(status)
  const prior = canEdit?response.submissions:response.submissions.slice(0,-1)
  const back = response.projectId && (manager || admin || processOwner)?action('catalog/'+response.projectId,'Project checklist'):
    processOwner?action('home','My actions'):audit?action('audit/'+audit.id,'Back to audit'):action('forms','Back to forms')
  renderWorkPage(textHTML(version.title),formSource(version),`
    <section class="checklist-record delivery-record">
      <div class="row checklist-heading">
        <h2>Form · v${version.number}</h2><span class="badge ${status==='Released'?'active':status==='Draft'?'scheduled':''}">${status}</span>
      </div>
      <small>Assigned to ${textHTML(response.assignee)}${audit?' · '+textHTML(auditName(audit))+' · '+date(audit.date):''}</small>
      ${latest?attemptHistory(latest,response.submissions.length-1):''}
      ${latest && !latest.authorLogin?'<p>This earlier submission has no verified author account and cannot authorize a release.</p>':''}
      ${canEdit?deliveryOwnerForm(response,version,latest):checking?deliveryCheckForm(version,latest):
        deliverableFields(version,latest?.review?.answers || latest?.answers || response.answers,'view')}
      ${assigning?(latest.assignments.length?`<details><summary>Change checker</summary>${assignmentForm(latest)}</details>`:assignmentForm(latest)):''}
      ${['Awaiting release','Released'].includes(status)?releasePanel(response):''}
      ${prior.length?`<details class="delivery-history"><summary>Previous checks (${prior.length})</summary>
        ${prior.map((attempt,i)=>`<div id="attempt-${attempt.id}" tabindex="-1">
          ${attemptHistory(attempt,i)}${deliverableFields(version,attempt.review?.answers || attempt.answers,'view')}</div>`).reverse().join('')}
      </details>`:''}
      <div class="actions">${back}</div>
    </section>`)
  if(attemptId && prior.some(s=>s.id===attemptId)){
    main.querySelector('.delivery-history').open = true
    document.getElementById('attempt-'+attemptId).focus()
  }
  const path = '/api/checklists/'+response.id+'/'
  async function save(form,task,data){
    const result = await postRecord(form,path+task,{versionId:version.id,submissionId:latest?.id,
      deliverableRevision:latest?.deliverableRevision,...data})
    if(!result) return
    if(task==='draft') navigate(processOwner?'home':audit?'audit/'+audit.id:'forms',true)
    else openPage()
  }
  const owner = main.querySelector('#delivery-owner')
  if(owner){
    bindDeliverable(response,version,owner)
    const add = owner.querySelector('#checklist-evidence')
    if(add) add.onclick = ()=>addChecklistEvidence(response,version,owner)
    owner.onsubmit = event=>{
      event.preventDefault()
      const task = event.submitter?.value
      if(task) save(owner,task,{answers:Object.fromEntries(new FormData(owner))})
    }
  }
  const assign = main.querySelector('#assign-checker')
  if(assign) handleSubmit(assign,data=>save(assign,'assign-checker',{...data,competenceConfirmed:!!data.competenceConfirmed}))
  const check = main.querySelector('#delivery-check')
  if(check){
    bindDeliverable(response,version,check)
    check.elements.result.onchange = ()=>{
      const returning = check.elements.result.value==='Does not conform'
      check.elements.findings.required = returning
      check.querySelector('button.primary').textContent = returning?'Return with findings':'Record check'
    }
    handleSubmit(check,({result,findings,...answers})=>save(check,'check',{answers,result,findings}))
  }
  const release = main.querySelector('#delivery-release')
  if(release) handleSubmit(release,data=>save(release,'release',{...data,authorityConfirmed:!!data.authorityConfirmed}))
}
