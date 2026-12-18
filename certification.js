// Use the local calendar day for both initial load and an open workspace.
function latestOutcome(data=records){
  return data.outcomes.at(-1)
}

function supersede(data,certificate){
  const old = {...data.certificate,edition:previousEdition,status:'Superseded',supersededOn:certificate.effective}
  return {...data,certificate:{...certificate,id:crypto.randomUUID()},certificateHistory:[...data.certificateHistory,old]}
}

function applyEffectiveOutcome(data){
  const outcome = latestOutcome(data)
  if(!data.transition || outcome?.decision!=='Granted' || !data.certificate ||
      data.certificate.edition===targetEdition || outcome.certificate.effective>today()) return data

  const {scope,site} = data.certificate
  const certificate = {...outcome.certificate,scope,site,body:outcome.body,
    type:'Surveillance audit',audit:'',outcomeId:outcome.id}
  return supersede({...data,transition:{...data.transition,status:'Completed',
    completedOn:certificate.effective}},certificate)
}

let activationTimer
function scheduleActivation(){
  clearTimeout(activationTimer)
  const grant = latestOutcome()
  if(grant?.decision!=='Granted' || currentEdition()===targetEdition) return
  const midnight = new Date()
  midnight.setHours(24,0,0,0)
  activationTimer = setTimeout(checkActivation,Math.max(1000,midnight-Date.now()+50))
}

async function checkActivation(){
  if(!manager || pendingWrites) return
  const next = applyEffectiveOutcome(records)
  if(next!==records){
    if(!await saveRecords(main,next)) return
    render(location.hash.slice(1)||'home')
  }
  scheduleActivation()
}

function certificateChanges(data,renew){
  const old = records.certificate
  if(renew) return supersede(records,data)
  const certificate = {...old,...data,id:old?.id || crypto.randomUUID()}
  if(old?.audit && (data.audit!==old.audit || data.type!==old.type)){
    certificate.auditHistory = [...(old.auditHistory || []),{type:old.type,audit:old.audit}]
  }
  return {certificate}
}

// Only the one-time import reads attachments from the previous browser store.
async function documentStore(mode,operate){
  const db = await new Promise((resolve,reject)=>{
    const request = indexedDB.open('quality-workspace-documents',1)
    request.onupgradeneeded = ()=>request.result.createObjectStore('files')
    request.onsuccess = ()=>resolve(request.result)
    request.onerror = ()=>reject(request.error)
  })
  try {
    return await new Promise((resolve,reject)=>{
      const tx = db.transaction('files',mode)
      const result = operate(tx.objectStore('files'))
      tx.oncomplete = ()=>resolve(result?.result)
      tx.onabort = ()=>reject(tx.error)
    })
  } finally {
    db.close()
  }
}

function documentButton(doc){
  return `<button type="button" class="document" data-document="${doc.id}">Download ${textHTML(doc.name)}</button>`
}

document.addEventListener('click',async event=>{
  const button = event.target.closest('[data-document]')
  if(!button) return
  try {
    const response = await workspaceRequest('/api/files/'+button.dataset.document)
    if(!response.ok) throw new Error('File unavailable')
    const file = await response.blob()
    const anchor = document.createElement('a')
    anchor.href = URL.createObjectURL(file)
    anchor.download = button.textContent.slice('Download '.length)
    anchor.click()
    setTimeout(()=>URL.revokeObjectURL(anchor.href),60000)
  } catch {
    main.querySelector('[role=alert]').textContent = 'The document is unavailable to this user.'
  }
})

function canRecordOutcome(){
  return workspaceUser.canRecordOutcome && records.transition && records.certificate && currentEdition()===previousEdition
}

function transitionStatus(){
  if(currentEdition()===targetEdition) return 'Completed'
  const outcome = latestOutcome()
  if(!outcome) return 'Open'
  if(outcome.decision==='Granted') return `2026 takes effect ${date(outcome.certificate.effective)}`
  return outcome.decision==='Pending'?'Open · Decision pending':'Open · Not granted'
}

function profileOverview(){
  if(!records.certificate) return ''
  const active = records.certificate
  return `<section class="profile-overview">
    <div class="row">
      <div><span class="badge active">Active</span><h2>${currentEdition()} · ${textHTML(active.number)}</h2>
        ${active.document?documentButton(active.document):''}
      </div>
      ${records.transition?`<div><small>2026 transition</small><b>${transitionStatus()}</b></div>`:''}
      ${canRecordOutcome()?action('outcome','Record Transition Outcome',true):''}
    </div>
  </section>`
}

function outcomeHistory(){
  if(!records.outcomes.length) return ''
  return `<section class="history"><h2>Decision history</h2>
    ${[...records.outcomes].reverse().map(o=>{
      const cert = o.certificate
      return `<article class="history-entry">
        <div><b>${date(o.decisionDate)} · ${textHTML(o.body)}</b>
          <span class="badge ${cert?'active':''}">${o.decision}</span>
          <div>${documentButton(o.document)}</div>
        </div>
        ${cert?`<div><b>${cert.edition} · ${textHTML(cert.number)}</b>
          ${date(cert.effective)} – ${date(cert.expiry)}
          <div>${documentButton(cert.document)}</div></div>`:''}
        <small>Recorded by ${textHTML(o.recordedBy)} · ${timestamp(o.recordedAt)}</small>
      </article>`
    }).join('')}</section>`
}

function auditList(cert,includeLast){
  const audits = [...(cert.auditHistory || [])]
  const linked = records.audits.filter(a=>a.certificateId===cert.id).sort(auditDateOrder)
  if(includeLast && cert.audit && !linked.some(a=>a.id===cert.auditId)) audits.push(cert)
  if(!audits.length && !linked.length) return ''
  return `<div class="audit-list"><b>Audit history</b><ul>
    ${audits.map(a=>`<li>${textHTML(a.type)} · ${date(a.audit)}
      <small>${a===cert?'Scheduled at supersession':'Previous schedule'}</small></li>`).join('')}
    ${linked.map(a=>`<li>${action('audit/'+a.id,`${textHTML(auditName(a))} · ${date(a.date)}`)}
      <small>${includeLast && a.status==='Scheduled'?'Scheduled at supersession':a.status} · ${textHTML(a.scope)}</small></li>`).join('')}
  </ul></div>`
}

function certificateHistory(){
  const currentAudits = auditList(records.certificate,false)
  if(!currentAudits && !records.certificateHistory.length) return ''
  return `<section class="history"><h2>Certificate history</h2>
    ${currentAudits?`<article class="history-entry"><div><b>${currentEdition()} · ${textHTML(records.certificate.number)}</b>
      <span class="badge active">Active</span></div>${currentAudits}</article>`:''}
    ${[...records.certificateHistory].reverse().map(old=>`<article class="history-entry">
      <div><b>${old.edition || previousEdition} · ${textHTML(old.number)}</b>
        <span class="badge superseded">Superseded${old.supersededOn?' on '+date(old.supersededOn):''}</span>
        <div>${date(old.effective)} – ${date(old.expiry)}</div>
        <div>${textHTML(old.body)} · ${textHTML(old.site)}</div>
        <div>${textHTML(old.scope)}</div>
        ${old.document?documentButton(old.document):''}
      </div>${auditList(old,true)}
    </article>`).join('')}
  </section>`
}

function outcomeForm(){
  const old = records.certificate
  return `<form class="outcome">
    <h2>Certification body’s decision</h2>
    <div class="decision-context">${textHTML(old.body)} · ${previousEdition} → ${targetEdition}</div>
    <div class="fields">
      <label>Decision<select name="decision" required>
        <option value="">Select a decision</option>
        <option>Pending</option><option>Not granted</option><option>Granted</option>
      </select></label>
      <label>Decision date<input type="date" name="decisionDate" required max="${today()}"></label>
      <label>Supporting document<input type="file" name="support" required></label>
    </div>
    <fieldset hidden disabled>
      <legend>ISO 9001:2026 certificate</legend>
      <div class="fields">
        <label>Certificate number<input name="number" required></label>
        <label>Effective date<input name="effective" type="date" required></label>
        <label>Expiry date<input name="expiry" type="date" required></label>
        <label>Certificate document<input type="file" name="certificateFile" required></label>
      </div>
    </fieldset>
    <div class="decision-context" role="status">ISO 9001:2015 stays active while the transition is open.</div>
    ${workspaceUser.requiresKey?'<label>Outcome access key<input type="password" name="accessKey" required autocomplete="off"></label>':''}
    <small>Recording as ${textHTML(workspaceUser.name)} · Documents are stored on the workspace server.</small>
    ${controls('Save outcome','certificate')}
  </form>`
}

function setupOutcome(form){
  const fields = form.elements
  const grant = form.querySelector('fieldset')
  const message = form.querySelector('[role=status]')
  const error = form.querySelector('[role=alert]')
  function explain(){
    fields.expiry.setCustomValidity('')
    grant.hidden = grant.disabled = fields.decision.value!=='Granted'
    const effective = fields.effective.value
    message.textContent = grant.hidden ? 'ISO 9001:2015 stays active while the transition is open.'
      : !effective ? 'The 2026 certificate becomes active on its effective date.'
      : effective>today() ? `ISO 9001:2015 stays active until ${date(effective)}.`
      : 'Saving will activate ISO 9001:2026 and move the 2015 certificate and its audits to history.'
  }
  fields.decision.onchange = fields.effective.oninput = explain
  handleSubmit(form,async data=>{
    if(!canRecordOutcome() || form.ariaBusy==='true') return
    const granted = data.decision==='Granted'
    if(granted && data.expiry<=data.effective){
      fields.expiry.setCustomValidity('Expiry must be after the effective date.')
      form.reportValidity()
      return
    }
    const files = new Map()
    function attach(file){
      const id = crypto.randomUUID()
      files.set(id,file)
      return {id,name:file.name}
    }
    const outcome = {
      id:crypto.randomUUID(),decision:data.decision,decisionDate:data.decisionDate,
      body:records.certificate.body,document:attach(data.support)
    }
    if(granted) outcome.certificate = {edition:targetEdition,number:data.number,
      effective:data.effective,expiry:data.expiry,document:attach(data.certificateFile)}
    const base = stored
    form.ariaBusy = 'true'
    form.querySelector('.actions button').disabled = true
    error.textContent = ''
    try {
      const response = await workspaceRequest('/api/authorize-outcome',{method:'POST',
        headers:data.accessKey?{'X-Outcome-Key':data.accessKey}:{}})
      if(!response.ok){
        error.textContent = 'You are not authorized to record this outcome. Check your access and try again.'
        return
      }
      if(!form.isConnected || stored!==base || !canRecordOutcome()) return
      const changes = {outcomes:[...records.outcomes,outcome],transition:{...records.transition,status:'Open'}}
      if(!await saveRecords(form,changes,files,data.accessKey)) return
      navigate('certificate',true)
    } catch {
      error.textContent = 'Unable to save the decision. Check the local server and available browser storage.'
    } finally {
      form.ariaBusy = 'false'
      form.querySelector('.actions button').disabled = false
    }
  })
}

