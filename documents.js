const documentViews = ['documents','register-document','document','draft-revision','edit-revision','revision']
const controlledById = id=>records.controlledDocuments.find(doc=>doc.id===id)
const canWriteDocuments = workspaceUser.documents

// Publications are ordered by revision number. A scheduled publication must
// never displace a still-effective revision before its local effective day.
function effectiveRevision(doc){
  return doc.revisions.findLast(rev=>rev.publishedAt && rev.effective<=today())
}

function revisionState(doc,rev){
  if(rev.digest) return rev.effective>today()?'Scheduled':processOwner?'Published':effectiveRevision(doc)===rev?'Current':'Superseded'
  if(!rev.submittedAt) return 'Draft'
  if(!rev.approvedAt) return 'Awaiting approval'
  if(!rev.publishedAt) return 'Approved'
  if(rev.effective>today()) return 'Scheduled'
  if(processOwner) return 'Published'
  return effectiveRevision(doc)===rev?'Current':'Superseded'
}

function revisionBadge(doc,rev){
  const status = revisionState(doc,rev)
  const style = {Current:'active',Approved:'active',Scheduled:'scheduled',Superseded:'superseded',Draft:'scheduled'}
  return `<span class="badge ${style[status]||''}">${status}</span>`
}

function revisionSource(rev){
  if(rev.file) return documentButton(rev.file)
  const href = webURL(rev.url)
  return href?`<a class="revision-url" href="${textHTML(href)}" target="_blank" rel="noopener noreferrer">Open v${rev.number} ↗</a>`:'Unavailable'
}

function revisionLabel(doc,rev){
  return `${textHTML(doc.title)} · v${rev.number}`
}

function documentRegister(){
  const rows = records.controlledDocuments.map(doc=>{
    const current = effectiveRevision(doc)
    const latest = doc.revisions.at(-1)
    return `<article class="document-row">
      <div><b>${textHTML(doc.title)}</b>${textHTML(doc.type)} · ${textHTML(doc.owner)}</div>
      <div><small>Current revision</small>${current?`<b>v${current.number} · ${date(current.effective)}</b>`:'None effective yet'}</div>
      <div>${revisionBadge(doc,latest)} v${latest.number}
        ${latest.effective && latest!==current?`<small>Effective ${date(latest.effective)}</small>`:''}
      </div>
      ${action('document/'+doc.id,'View document')}
    </article>`
  }).join('')
  renderWorkPage('Controlled Documents','Manage revisions, approvals and the documents in effect today.',`
    <section class="document-register">
      <div class="row doc-heading"><h2>Document register</h2>
        ${manager || admin?'<button id="catalog-references">View controlled references</button>':''}
        ${canWriteDocuments?action('register-document','Register document',true):''}
      </div>
      ${rows||'No controlled documents registered yet.'}
    </section>`)
  const references = main.querySelector('#catalog-references')
  if(references) references.onclick = ()=>{
    catalogFilters.set(undefined,['','Reference',''])
    navigate('catalog')
  }
}

function revisionEditor(doc,rev){
  const latest = doc?.revisions.at(-1)
  if(!canWriteDocuments || doc?.catalogId || (rev && (rev!==latest || rev.submittedAt || !access.revision(workspaceUser,doc,rev))) || (doc && !rev && !latest.publishedAt)){
    return navigate('documents',true)
  }
  const number = rev?.number || (doc?.revisions.length||0)+1
  renderWorkPage(!doc?'Register document':rev?'Edit draft':'Draft revision',
    doc?`${textHTML(doc.title)} · v${number}`:'Start with a draft of the first revision.',`
    <form class="revision-editor">
      ${!doc?`<h2>Document details</h2>
        <div class="fields">
          <label>Title<input name="title" required></label>
          <label>Type<input name="type" list="document-types" required placeholder="e.g. Procedure"></label>
          <datalist id="document-types"><option>Procedure</option><option>Policy</option><option>Work instruction</option><option>Manual</option><option>Form</option></datalist>
          <label>Owner<input name="owner" required></label>
        </div>`:''}
      <h2>Revision v${number}</h2>
      <div class="source-help">Choose a file or enter a version-specific URL. Files are stored on the workspace server.</div>
      ${rev?.file?`<p>Current file · ${textHTML(rev.file.name)}. Leave both fields empty to keep it.</p>`:''}
      <div class="fields">
        ${manager?`<label>Revision assigned to<input name="assignee" required value="${textHTML(rev?.assignee || workspaceUser.name)}"></label>`:''}
        <label>File<input type="file" name="file"></label>
        <label>URL<input type="url" name="url" placeholder="https://…" value="${textHTML(rev?.url||'')}"></label>
      </div>
      <label>Revision notes<textarea name="notes" rows="3">${textHTML(rev?.notes||'')}</textarea></label>
      ${controls(doc?'Save draft':'Register document',doc?'document/'+doc.id:'documents')}
    </form>`)
  const form = main.querySelector('form')
  const error = form.querySelector('[role=alert]')
  handleSubmit(form,async data=>{
    if(form.ariaBusy==='true') return
    const file = form.elements.file.files[0]
    if((file && data.url) || (!file && !data.url && !rev?.file)){
      error.textContent='Provide either a file or a URL.'
      return
    }
    if(data.url && !validateURL(form,data.url)) return
    const attachment = file?{id:crypto.randomUUID(),name:file.name}:null
    const files = file?new Map([[attachment.id,file]]):new Map()
    form.ariaBusy='true'
    form.querySelector('.primary').disabled=true
    const saved = await postRecord(form,'/api/documents',{...data,file:attachment,docId:doc?.id,revisionId:rev?.id},files)
    form.ariaBusy='false'
    form.querySelector('.primary').disabled=false
    if(saved && form.isConnected) navigate('document/'+saved.recordId,true)
  })
}

function revisionWorkflow(doc,rev){
  const state = revisionState(doc,rev)
  if(state==='Draft' && canWriteDocuments && !access.revision(workspaceUser,doc,rev)){
    const assigned = rev.assignee || doc.owner
    return manager?`<div class="actions">
      <label>Revision assigned to<input name="assignee" required value="${textHTML(assigned)}"></label>
      <button value="assign">Save assignment</button></div>`:`<p>Assigned to ${textHTML(assigned)} for submission.</p>`
  }
  if(state==='Draft' && canWriteDocuments){
    return `<div class="actions"><button value="submit" class="primary">Submit for approval</button>
      ${action('edit-revision/'+doc.id+'/'+rev.id,'Edit draft')}</div>`
  }
  if(state==='Awaiting approval' && rev.submittedRole==='Manager' && !access.approveRevision(workspaceUser,rev)){
    return '<p>A different Manager must review this revision.</p>'
  }
  if(state==='Awaiting approval' && access.approveRevision(workspaceUser,rev)){
    return `<div class="actions"><button value="approve" class="primary">Approve revision</button>
      <button value="return">Return to draft</button></div>`
  }
  if(state==='Approved' && access.publishRevision(workspaceUser,rev)){
    const earliest = doc.revisions.at(-2)?.effective || ''
    return `<div class="actions publish-controls">
      <label>Effective date<input type="date" name="effective" required min="${earliest}" value="${earliest>today()?earliest:today()}"></label>
      <button value="publish" class="primary">Publish revision</button>
    </div>`
  }
  return ''
}

function bindWorkflow(doc,rev){
  const form = main.querySelector('.revision-workflow')
  if(!form) return
  handleSubmit(form,async (data,button)=>{
    if(!button) return
    if(await postRecord(form,'/api/revisions/'+rev.id+'/'+button.value,data)) render('document/'+doc.id)
  })
}

function revisionDetails(doc,rev){
  const linked = records.evidence.filter(item=>item.revisionIds?.includes(rev.id))
  const workflow = revisionWorkflow(doc,rev)
  return `<section class="revision-detail">
    <div class="row doc-heading">
      <h2>Revision v${rev.number}</h2>${revisionBadge(doc,rev)}
      ${revisionSource(rev)}
    </div>
    ${rev.url?`<div class="source-url">${textHTML(rev.url)}</div>`:''}
    ${rev.notes?`<div class="notes">${textHTML(rev.notes)}</div>`:''}
    <div class="revision-info">
      <div><small>${rev.digest?'Imported by':'Created by'}</small><b>${textHTML(rev.createdBy)}</b>${timestamp(rev.createdAt)}</div>
      ${rev.digest?`<div><small>Approved by</small><b>${textHTML(rev.approvedBy)}</b>As issued in the original</div>`:''}
      ${rev.submittedAt?`<div><small>Submitted by</small><b>${textHTML(rev.submittedBy)}</b>${timestamp(rev.submittedAt)}</div>`:''}
      ${rev.approvedAt?`<div><small>Approved by</small><b>${textHTML(rev.approvedBy)}</b>${timestamp(rev.approvedAt)}</div>`:''}
      ${rev.effective?`<div><small>Effective date</small><b>${date(rev.effective)}</b></div>`:''}
    </div>
    ${(rev.returns||[]).map(r=>`<small>Returned to draft by ${textHTML(r.by)} · ${timestamp(r.at)}</small>`).join('')}
    ${rev.publishedAt?`<div class="row linked-documents">
      <div><small>Linked evidence</small>${linked.map(item=>processOwner?textHTML(item.title):`<a href="#evidence/${item.id}">${textHTML(item.title)}</a>`).join('')||'None'}</div>
      ${canWriteDocuments && (!records.evidence.length || linked.length<records.evidence.length)?
          '<button type="button" class="link-document">Link to evidence</button>':''}
      </div>`:''}
    ${workflow?`<form class="revision-workflow">${workflow}<div role="alert"></div></form>`:''}
  </section>`
}

function showDocument(doc,selected){
  const latest = doc.revisions.at(-1)
  const current = effectiveRevision(doc)
  const working = !latest.publishedAt
  const primary = selected || (working?latest:current || latest)
  const history = [...doc.revisions].reverse().filter(r=>r.publishedAt)
  const scheduled = doc.revisions.filter(r=>r.publishedAt && r.effective>today())
  const title = selected?revisionLabel(doc,selected):textHTML(doc.title)
  renderWorkPage(title,`${textHTML(doc.type)} · Owned by ${textHTML(doc.owner)}`,`
    ${processOwner?action('home','My actions'):`<section class="document-summary row">
      <div><small>Current effective revision</small>
        <b>${current?`v${current.number} · ${date(current.effective)}`:'None effective yet'}</b>
        ${scheduled.map(r=>`<a href="#revision/${doc.id}/${r.id}">v${r.number} scheduled for ${date(r.effective)}</a>`).join('')}
      </div>
      ${selected?action('document/'+doc.id,'View document history'):
        !working && canWriteDocuments && !doc.catalogId?action('draft-revision/'+doc.id,'Draft revision',true):''}
      ${action('documents','All documents')}
    </section>`}
    ${revisionDetails(doc,primary)}
    ${!selected?`<section class="revision-history"><h2>Document history</h2>
      ${history.map(rev=>`<div class="document-row">
        <div><b>v${rev.number} · ${date(rev.effective)}</b>${revisionBadge(doc,rev)}</div>
        <div><small>Approved by</small>${textHTML(rev.approvedBy)}<small>${rev.digest?'As issued in the original':timestamp(rev.approvedAt)}</small></div>
        <div>${revisionSource(rev)}</div>
        ${action('revision/'+doc.id+'/'+rev.id,'View v'+rev.number)}
      </div>`).join('')||'Published revisions will appear here.'}
    </section>`:''}
    <div role="alert"></div>`)
  bindWorkflow(doc,primary)
  const link = main.querySelector('.link-document')
  if(link) link.onclick = ()=>linkRevisionDialog({doc,rev:primary})
}

// Resolve evidence against the immutable publication ID, even after it stops being current.
function publishedRevisions(){
  return records.controlledDocuments.flatMap(doc=>doc.revisions.filter(rev=>rev.publishedAt).map(rev=>({doc,rev})))
}

function pinnedDocuments(item){
  if(!item.revisionIds?.length) return ''
  return publishedRevisions().filter(({rev})=>item.revisionIds.includes(rev.id)).map(({doc,rev})=>
    `<a class="pinned-document" href="#revision/${doc.id}/${rev.id}">${revisionLabel(doc,rev)}</a>`).join('')
}

function linkRevisionDialog({doc,rev,item,edition}){
  if(!canWriteDocuments) return
  const dialog = document.createElement('dialog')
  dialog.setAttribute('aria-labelledby','link-heading')
  main.append(dialog)
  const available = item?publishedRevisions().filter(pair=>!item.revisionIds?.includes(pair.rev.id)):
    records.evidence.filter(e=>!e.revisionIds?.includes(rev.id))
  dialog.innerHTML = `<form>
    <h2 id="link-heading">${item?'Link document revision':'Link to evidence'}</h2>
    <div class="context">${item?textHTML(item.title):revisionLabel(doc,rev)}</div>
    ${available.length?`<label>${item?'Published revision':'Evidence record'}
      <select name="selection" required>
        <option value="">Choose a record</option>
        ${available.map(entry=>item?
          `<option value="${entry.rev.id}">${revisionLabel(entry.doc,entry.rev)} · ${revisionState(entry.doc,entry.rev)}</option>`:
          `<option value="${entry.id}">${textHTML(entry.title)} · ${textHTML(entry.url)}</option>`).join('')}
      </select></label>
      <p>The link will always open this revision.</p>`:
      '<p>Create an evidence record in Requirements &amp; Evidence first.</p>'}
    <div role="alert"></div>
    <div class="actions">${available.length?'<button class="primary">Save link</button>':action('evidence','Open evidence library')}
      <button type="button" class="cancel">Cancel</button></div>
  </form>`
  dialog.querySelector('.cancel').onclick = ()=>dialog.close()
  dialog.onclose = ()=>{
    dialog.remove()
    refreshDocumentDay()
  }
  const form = dialog.querySelector('form')
  handleSubmit(form,async ({selection})=>{
    const target = item || records.evidence.find(e=>e.id===selection)
    const revisionId = rev?.id || selection
    if(!target || target.revisionIds?.includes(revisionId) || !publishedRevisions().some(p=>p.rev.id===revisionId)) return
    if(!await postRecord(form,'/api/revisions/'+revisionId+'/link',{evidenceId:target.id})) return
    dialog.close()
    if(item) renderEvidence(edition,'record-'+item.id)
    else openPage()
  })
  dialog.showModal()
}

// Keep draft input and pending publication dates intact across local midnight.
let documentTimer
let documentDay
function refreshDocumentDay(){
  if(main.dataset.page!=='documents' || documentDay===today() || main.querySelector('.revision-editor,dialog[open]')) return
  const effective = main.querySelector('.publish-controls input')?.value
  openPage()
  if(effective!==undefined) main.querySelector('.publish-controls input').value=effective
}
window.addEventListener('focus',refreshDocumentDay)
document.addEventListener('visibilitychange',()=>{if(!document.hidden) refreshDocumentDay()})

function renderDocuments(view,id,revisionId){
  clearTimeout(documentTimer)
  documentDay = today()
  const midnight = new Date()
  midnight.setHours(24,0,0,0)
  documentTimer = setTimeout(refreshDocumentDay,midnight-Date.now()+50)
  if(view==='documents') return documentRegister()
  if(view==='register-document') return revisionEditor()
  const doc = controlledById(id)
  if(!doc) return navigate('documents',true)
  if(view==='document') return showDocument(doc)
  if(view==='draft-revision') return revisionEditor(doc)
  const revision = doc.revisions.find(r=>r.id===revisionId)
  if(!revision) return navigate('document/'+id,true)
  if(view==='edit-revision') return revisionEditor(doc,revision)
  if(!revision.publishedAt) return navigate('document/'+id,true)
  showDocument(doc,revision)
}

