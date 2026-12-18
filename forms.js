const formViews = ['forms','checklist-builder','checklist-preview','checklist']
const {manager,complete:canComplete} = workspaceUser
const {owner:processOwner,admin} = workspaceUser
const mayReview = submission=>access.review(workspaceUser,submission)
const fieldTypes = {text:'Text',date:'Date',choice:'Choice',evidence:'Evidence link'}
const templateById = id=>records.templates.find(template=>template.id===id)
const latestVersion = template=>template.versions.at(-1)

// Only starting a checklist uses the latest publication. All subsequent reads
// and writes resolve the exact published snapshot selected at that point.
function responseVersion(response){
  return templateById(response.templateId).versions.find(v=>v.id===response.versionId)
}

function checklistStatus(response){
  if(response.catalogId && response.state) return response.state
  const submission = response.submissions.at(-1)
  if(!submission) return 'Draft'
  if(response.templateId==='acf-qms-frm-17') return deliverableStatus(response)
  return submission.review?.decision || 'Awaiting review'
}

function responseRows(responses,includeAudit){
  return responses.map(response=>{
    const version = responseVersion(response)
    const audit = auditById(response.auditId)
    const status = checklistStatus(response)
    const delivery = version.documentCode && deliverableIdentity(response.answers)
    const label = version.documentCode?deliverableAction(response,status):status==='Awaiting review' && mayReview(response.submissions.at(-1))?'Review submission':
      ['Returned','Draft'].includes(status) && access.checklist(workspaceUser,response)?'Resume checklist':'View submission'
    return `<div class="row checklist-entry">
      <div><b>${delivery || textHTML(version.title)} <span class="version-tag">v${version.number}</span></b>
        ${version.documentCode?`<small>${formSource(version)}</small>`:''}
        ${includeAudit && audit?`${textHTML(auditName(audit))} · ${date(audit.date)} · `:''}
        ${textHTML(response.author)} · ${timestamp(response.startedAt)}
      </div>
      <span class="badge ${['Accepted','Released'].includes(status)?'active':status==='Draft'?'scheduled':''}">${status}</span>
      ${action('checklist/'+response.id,label)}
    </div>`
  }).join('')
}

function formsPage(){
  const templates = records.templates.filter(t=>!t.catalogId && (manager || admin || latestVersion(t)))
  const delivery = templates.find(t=>latestVersion(t)?.documentCode)
  const rows = templates.filter(t=>t!==delivery).map(template=>{
    const published = latestVersion(template)
    const draft = (manager || admin) && template.draft
    const title = (published || draft).title
    return `<article class="template-entry">
      <div class="row">
        <div><b>${textHTML(title)}</b>
          ${published?`<span class="badge active">Published v${published.number}</span>`:''}
          ${draft?`<span class="badge scheduled">Draft v${template.versions.length+1}</span> ${draft.title!==title?textHTML(draft.title):''}`:''}
        </div>
        ${published?action('checklist-preview/'+template.id+'/'+published.id,'Preview v'+published.number):''}
        ${manager?action('checklist-builder/'+template.id,draft?'Edit draft':'Create v'+(published.number+1)):''}
      </div>
      ${published?`<details><summary>Version history</summary>
        ${[...template.versions].reverse().map(v=>`<div class="row publication">
          <div>${textHTML(v.title)} · v${v.number}<small>Published by ${textHTML(v.by)} · ${timestamp(v.at)}</small></div>
          ${action('checklist-preview/'+template.id+'/'+v.id,'View v'+v.number)}</div>`).join('')}
      </details>`:''}
    </article>`
  }).join('')
  const responses = [...records.formResponses].reverse().filter(r=>checklistStatus(r)!=='Draft' || canComplete || admin)
  const checks = responses.filter(r=>r.templateId===delivery?.id)
  const other = responses.filter(r=>r.templateId!==delivery?.id && !r.catalogId)
  renderWorkPage('Forms','Check deliverables, manage checklist versions and review submissions.',`
    ${manager || admin?`<section class="row checklist-heading"><div><b>Forms &amp; Registers</b>Acufore templates and project checklists</div>${action('catalog','Open catalog')}</section>`:''}
    ${delivery?deliverableCard(delivery,checks):''}
    <section><div class="row checklist-heading"><h2>Checklists</h2>
      ${manager?action('checklist-builder','Create checklist',true):''}</div>
      ${rows || (manager?'Create a draft, preview the fields and publish your first version.':'No published checklists yet.')}
    </section>
    <section><div class="row checklist-heading"><h2>Audit submissions</h2>${action('audits','Open audits')}</div>
      ${responseRows(other,true)||'Start a published checklist from an audit record.'}
    </section>`)
  const start = main.querySelector('#new-deliverable')
  if(start) start.onclick = ()=>startDeliverable(delivery)
}

function fieldEditor(field){
  return `<div class="builder-field" data-id="${field.id}">
    <div class="field-position"><b></b>
      <button type="button" data-edit="up">Move up</button>
      <button type="button" data-edit="down">Move down</button>
      <button type="button" data-edit="remove">Remove</button>
    </div>
    <div class="field-settings">
      <label>Field label<input name="label" value="${textHTML(field.label)}" required></label>
      <label>Field type<select name="type">${Object.entries(fieldTypes).map(([value,label])=>
        `<option value="${value}"${value===field.type?' selected':''}>${label}</option>`).join('')}</select></label>
      <label class="required-toggle"><input type="checkbox" name="required" ${field.required?'checked':''}>Required</label>
    </div>
    <label class="choice-options" ${field.type==='choice'?'':'hidden'}>Choices (one per line)
      <textarea name="choices" rows="3">${textHTML((field.choices||[]).join('\n'))}</textarea></label>
  </div>`
}

function checklistBuilder(template){
  if(!manager) return navigate('forms',true)
  const source = template?.draft || (template && latestVersion(template)) || {title:'',fields:[]}
  const number = (template?.versions.length||0)+1
  const delivery = !!source.documentCode
  renderWorkPage('Checklist builder',`Draft v${number} · Publishing creates a fixed version for new checklists.`,`
    <form class="checklist-builder">
      ${delivery?`<p class="source-notice">${formSource(source)} · The deliverable details and all seven checks stay fixed. Add any extra fields below.</p>`:''}
      <label>Checklist name<input name="title" ${delivery?'readonly':''} required value="${textHTML(source.title)}" placeholder="e.g. Release inspection"></label>
      <div class="row checklist-heading"><h2>Fields</h2><button type="button" data-edit="add">Add field</button></div>
      <div class="builder-fields">${source.fields.filter(f=>!f.source).map(fieldEditor).join('')}</div>
      <div role="alert"></div>
      <div class="actions">
        <button type="button" data-edit="save">Save draft</button>
        <button type="button" data-edit="preview">Preview</button>
        <button type="button" class="primary" data-edit="publish">Publish v${number}</button>
        <button type="button" data-view="forms">Cancel</button>
      </div>
    </form><dialog class="checklist-preview" aria-labelledby="preview-heading"></dialog>`)
  const form = main.querySelector('form')
  const list = form.querySelector('.builder-fields')
  const error = form.querySelector('[role=alert]')
  const input = (row,name)=>row.querySelector(`[name="${name}"]`)
  function renumber(){
    Array.from(list.children).forEach((row,i)=>{
      row.querySelector('b').textContent = 'Field '+(i+1)
      row.querySelector('[data-edit=up]').disabled = i===0
      row.querySelector('[data-edit=down]').disabled = i===list.children.length-1
    })
  }
  renumber()
  form.onsubmit = event=>event.preventDefault()
  form.oninput = event=>event.target.setCustomValidity('')
  form.onchange = event=>{
    if(event.target.name==='type'){
      const row = event.target.closest('.builder-field')
      row.querySelector('.choice-options').hidden = event.target.value!=='choice'
      input(row,'choices').setCustomValidity('')
    }
  }
  form.onclick = event=>{
    const task = event.target.dataset.edit
    if(!task) return
    error.textContent = ''
    const row = event.target.closest('.builder-field')
    if(task==='add'){
      list.insertAdjacentHTML('beforeend',fieldEditor({id:crypto.randomUUID(),type:'text',label:''}))
      input(list.lastElementChild,'label').focus()
    } else if(task==='up') list.insertBefore(row,row.previousElementSibling)
    else if(task==='down') list.insertBefore(row.nextElementSibling,row)
    else if(task==='remove') row.remove()
    else return persist(task)
    renumber()
  }

  async function persist(task){
    const title = form.elements.title.value.trim()
    if(!title){
      form.elements.title.setCustomValidity('Enter a checklist name.')
      return form.elements.title.reportValidity()
    }
    const fields = []
    for(const row of list.children){
      const label = input(row,'label')
      const field = {id:row.dataset.id,type:input(row,'type').value,label:label.value.trim(),required:input(row,'required').checked}
      if(!field.label && task!=='save'){
        label.setCustomValidity('Enter a field label.')
        return label.reportValidity()
      }
      if(field.type==='choice'){
        const choices = input(row,'choices')
        field.choices = choices.value.split('\n').map(s=>s.trim()).filter(Boolean)
        if(task!=='save' && (field.choices.length<2 || new Set(field.choices).size!==field.choices.length)){
          choices.setCustomValidity('Enter at least two choices, with no duplicates.')
          return choices.reportValidity()
        }
      }
      fields.push(field)
    }
    if(!delivery && task!=='save' && !fields.length){
      error.textContent = 'Add a field before previewing or publishing.'
      return
    }
    const draft = {title,fields}
    if(task==='preview'){
      const dialog = main.querySelector('dialog')
      dialog.classList.toggle('delivery-preview',delivery)
      const preview = delivery?deliverableFields({...source,fields:[...source.fields.filter(f=>f.source),...fields]}, {},'preview'):checklistInputs(fields,{})
      dialog.innerHTML = `<div class="preview-body"><small>Preview · Draft v${number}</small>
        <h2 id="preview-heading">${textHTML(title)}</h2>${preview}
        <button type="button">Close preview</button></div>`
      dialog.querySelector('button').onclick = ()=>dialog.close()
      return dialog.showModal()
    }
    if(await postRecord(form,'/api/templates',{templateId:template?.id,task,...draft})) navigate('forms',true)
  }
}

function choiceControl(field,value,attrs){
  const evidence = field.type==='evidence'
  const options = evidence?records.evidence.map(item=>[item.id,item.title+' · '+item.url]):field.choices.map(choice=>[choice,choice])
  return `<select ${attrs}><option value="">${evidence?'Select evidence':field.row?'Select result':'Select a choice'}</option>
    ${options.map(([id,label])=>`<option value="${textHTML(id)}" ${value===id?'selected':''}>${textHTML(label)}</option>`).join('')}
  </select>`
}

function checklistInputs(fields,answers){
  return fields.map(field=>{
    const value = answers[field.id] || ''
    const attrs = `name="${field.id}" ${field.required?'required':''}`
    let control
    if(field.type==='text') control = `<textarea ${attrs} rows="2">${textHTML(value)}</textarea>`
    else if(field.type==='date') control = `<input ${attrs} type="date" value="${textHTML(value)}">`
    else {
      control = choiceControl(field,value,attrs)
      if(field.type==='evidence' && !records.evidence.length) control += '<small>Add an evidence record to make a selection.</small>'
    }
    return `<label class="checklist-question">${textHTML(field.label)}${field.required?' <span aria-hidden="true">*</span>':''}${control}</label>`
  }).join('')
}

function auditChecklists(audit){
  const versions = records.templates.map(t=>[t,latestVersion(t)]).filter(([,v])=>v && !v.catalog && (manager || !v.documentCode))
    .sort(([,a],[,b])=>Number(!!a.documentCode)-Number(!!b.documentCode))
  const responses = records.formResponses.filter(r=>r.auditId===audit.id && (canComplete || admin || checklistStatus(r)!=='Draft')).reverse()
  return `<section class="audit-checklists"><h2>Checklists</h2>
    ${versions.length && canComplete?`<form class="start-checklist">
      <label>Published checklist<select name="template">${versions.map(([t,v])=>
        `<option value="${t.id}">${textHTML(v.title)} · v${v.number}${v.documentCode?' · '+formSource(v):''}</option>`).join('')}</select></label>
      ${manager?`<label>Assigned to<input name="assignee" required value="${textHTML(audit.owner||workspaceUser.name)}"></label>`:''}
      <button class="primary">Start checklist</button><div role="alert"></div>
    </form>`:!versions.length?`<div class="row"><div>No published checklists yet.</div>${action('forms','Open forms')}</div>`:
    !responses.length?'No submissions for this audit.':''}
    ${responseRows(responses,false)}
  </section>`
}

function bindAuditChecklists(audit){
  const form = main.querySelector('.start-checklist')
  if(!form || !canComplete) return
  handleSubmit(form,async data=>{
    const result = await postRecord(form,'/api/checklists',{auditId:audit.id,templateId:data.template,assignee:data.assignee})
    if(result) navigate(data.assignee && data.assignee!==workspaceUser.name?'audit/'+audit.id:'checklist/'+result.recordId)
  })
}

function answerValue(field,value){
  if(!value) return '—'
  if(field.type==='evidence'){
    const item = records.evidence.find(e=>e.id===value)
    return item?evidenceTitle(item):'Evidence unavailable'
  }
  return field.type==='date'?date(value):textHTML(value)
}

function answerList(version,answers){
  if(version.documentCode) return deliverableFields(version,answers,'view')
  return `<dl class="answer-list">${version.fields.map(field=>{
    const answer = answerValue(field,answers[field.id])
    return `<dt>${textHTML(field.label)}</dt><dd>${answer}</dd>`
  }).join('')}</dl>`
}

function reviewNote(submission){
  const review = submission.review
  return `<small>Submitted by ${textHTML(submission.by)} · ${timestamp(submission.at)}</small>
    ${review?`<div class="review-note"><b>${review.decision} by ${textHTML(review.by)} · ${timestamp(review.at)}</b>
      <div class="notes">${textHTML(review.comments)}</div></div>`:''}`
}

function showChecklist(response,attemptId){
  const audit = auditById(response.auditId)
  const version = responseVersion(response)
  if(version.catalog) return showProjectRecord(response,version,attemptId)
  if(version.documentCode) return showDeliverable(response,version,audit,attemptId)
  const status = checklistStatus(response)
  const editable = access.checklist(workspaceUser,response) && (status==='Draft' || status==='Returned')
  const latest = response.submissions.at(-1)
  const reviewing = status==='Awaiting review' && mayReview(latest)
  const back = processOwner?action('home','My actions'):audit?action('audit/'+audit.id,'Back to audit'):action('forms','Back to forms')
  const history = editable ? response.submissions : response.submissions.slice(0,-1)
  const context = audit?`${textHTML(auditName(audit))} · ${date(audit.date)} · ${textHTML(audit.scope)}`:''
  renderWorkPage('Audit checklist',context,`
    <section class="checklist-record">
      <div class="row checklist-heading"><h2>${textHTML(version.title)} · v${version.number}</h2>
        <span class="badge ${status==='Accepted'?'active':status==='Draft'?'scheduled':''}">${status}</span>
      </div>
      ${latest?reviewNote(latest):''}
      ${status==='Awaiting review' && latest.submittedRole==='Manager' && !reviewing?'<p>A different Manager must review this submission.</p>':''}
      ${editable?`<form id="answers">
        <small>Fields marked * are required for submission.</small>
        ${checklistInputs(version.fields,response.answers)}
        ${version.fields.some(f=>f.type==='evidence' && !f.source)?'<button type="button" id="checklist-evidence">Add evidence</button>':''}
        <div role="alert"></div><div class="actions">
          <button value="draft" formnovalidate>Save draft</button>
          <button class="primary" value="submit">Submit for review</button>${back}
        </div>
      </form>`:answerList(version,latest?.answers || response.answers)}
      ${reviewing?`<form id="checklist-review">
        <small>Reviewing as ${textHTML(workspaceUser.name)}</small>
        <label>Reviewer comments<textarea rows="3" name="comments" placeholder="Required when returning"></textarea></label>
        <div role="alert"></div><div class="actions">
          <button class="primary" value="Accepted">Accept submission</button>
          <button value="Returned">Return with comments</button>${back}
        </div>
      </form>`:editable?'':back}
      ${history.length?`<details><summary>Submission history (${history.length})</summary>
        ${[...history].reverse().map(s=>reviewNote(s)+answerList(version,s.answers)).join('')}
      </details>`:''}
    </section>`)
  const form = main.querySelector('.checklist-record form')
  if(!form) return
  async function save(task,values){
    const saved = await postRecord(form,'/api/checklists/'+response.id+'/'+task,{...values,versionId:version.id})
    if(saved) navigate(processOwner?'home':audit?'audit/'+audit.id:'forms',true)
  }
  if(editable){
    const add = form.querySelector('#checklist-evidence')
    if(add) add.onclick = ()=>addChecklistEvidence(response,version,form)
    form.onsubmit = event=>{
      event.preventDefault()
      if(!event.submitter) return
      const submit = event.submitter.value==='submit'
      const answers = {}
      for(const field of version.fields){
        const input = form.elements.namedItem(field.id)
        input.value = input.value.trim()
        answers[field.id] = input.value
      }
      if(submit && !form.reportValidity()) return
      save(submit?'submit':'draft',{answers})
    }
  } else if(reviewing){
    handleSubmit(form,(data,button)=>{
      if(!button) return
      if(button.value==='Returned' && !data.comments){
        form.querySelector('[role=alert]').textContent = 'Add a comment explaining what needs to change.'
        form.elements.comments.focus()
        return
      }
      save('review',{decision:button.value,comments:data.comments})
    })
  }
}

function renderForms(view,id,versionId){
  if(view==='forms') return formsPage()
  if(view==='checklist'){
    const response = records.formResponses.find(r=>r.id===id)
    return response?showChecklist(response,versionId):navigate('forms',true)
  }
  const template = templateById(id)
  if(id && (!template || template.catalogId)) return navigate('forms',true)
  if(view==='checklist-builder') return checklistBuilder(template)
  const version = template?.versions.find(v=>v.id===versionId)
  if(!version) return navigate('forms',true)
  if(version.documentCode) return renderWorkPage('Form preview',formSource(version),
    `<section><h2>${textHTML(version.title)} · v${version.number}</h2>
      <fieldset class="source-preview" disabled>${deliverableFields(version,{},'preview')}</fieldset>
      ${action('forms','Back to forms')}</section>`)
  renderWorkPage('Checklist preview',`Published by ${textHTML(version.by)} · ${timestamp(version.at)}`,
    `<section><h2>${textHTML(version.title)} · v${version.number}</h2>
      ${checklistInputs(version.fields,{})}${action('forms','Back to forms')}</section>`)
}

function checklistEvidenceUses(id){
  const uses = []
  for(const response of records.formResponses){
    const version = responseVersion(response)
    const fields = version.fields.filter(field=>field.type==='evidence' &&
      (response.answers[field.id]===id || response.submissions.some(s=>s.answers[field.id]===id || s.review?.answers?.[field.id]===id)))
    if(fields.length) uses.push({response,version,fields,evidenceId:id})
  }
  return uses
}
function addChecklistEvidence(response,version,answers,fieldId){
  const dialog = document.createElement('dialog')
  main.append(dialog)
  const target = version.fields.find(f=>f.id===fieldId)
  dialog.innerHTML = `<form><h2>Add checklist evidence</h2>
    ${target?`<div class="context">${textHTML(target.label)}</div>`:''}
    <label>Title<input name="title" required></label>
    <label>URL<input type="url" name="url" required></label>
    <label>Notes<textarea name="notes"></textarea></label>
    <div role="alert"></div><div class="actions"><button class="primary">Save evidence</button>
    <button type="button">Cancel</button></div></form>`
  dialog.querySelector('[type=button]').onclick = ()=>dialog.close()
  dialog.onclose = ()=>dialog.remove()
  const form = dialog.querySelector('form')
  handleSubmit(form,async data=>{
    if(!validateURL(form,data.url)) return
    const result = await postRecord(form,'/api/checklists/'+response.id+'/evidence',{...data,fieldId,versionId:version.id})
    if(!result) return
    let assigned = false
    for(const field of version.fields.filter(f=>f.type==='evidence')){
      const select = answers.elements.namedItem(field.id)
      if(!select) continue
      select.add(new Option(data.title+' · '+data.url,result.recordId))
      if(fieldId?field.id===fieldId:!field.source && !select.value && !assigned){
        select.value=result.recordId
        select.dispatchEvent(new Event('change',{bubbles:true}))
        assigned=true
      }
      select.parentElement.querySelector('small')?.remove()
    }
    dialog.close()
  })
  dialog.showModal()
}

