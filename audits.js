// The original profile stores one upcoming external audit. Give it a stable
// identity so that it can also be opened and worked on from the audit register.
function withProfileAudit(data){
  const cert = data.certificate
  if(!cert?.audit) return data
  const existing = data.audits.find(a=>a.id===cert.auditId)
  if(existing){
    if(existing.date===cert.audit && existing.purpose===cert.type) return data
    const audits = data.audits.map(a=>a===existing?{...a,date:cert.audit,purpose:cert.type}:a)
    return {...data,audits}
  }
  const id = cert.auditId || crypto.randomUUID()
  const audit = {id,type:'External',certificateId:cert.id,purpose:cert.type,date:cert.audit,
    scope:cert.scope,owner:'',status:'Scheduled',findings:[]}
  return {...data,certificate:{...cert,auditId:id},audits:[...data.audits,audit]}
}

function loadAudits(data){
  // A deterministic ID keeps legacy schedules addressable even before the next save.
  if(data.certificate){
    data.certificate.id ||= 'legacy-active'
    if(data.certificate.audit) data.certificate.auditId ||= 'legacy-schedule'
  }
  data.certificateHistory.forEach((cert,i)=>{cert.id ||= 'legacy-history-'+i})
  return withProfileAudit(data)
}

const auditStatuses = ['Scheduled','In progress','Completed','Cancelled']
const auditViews = ['audits','schedule-audit','audit','audit-pack','edit-audit','record-finding','new-action','action']
const certificates = ()=>[records.certificate,...records.certificateHistory].filter(Boolean)
const auditById = id=>records.audits.find(a=>a.id===id)
const auditName = audit=>audit.purpose || audit.type+' audit'
const auditDateOrder = (a,b)=>a.date.localeCompare(b.date)
const dueOrder = (a,b)=>a.due.localeCompare(b.due)
const isOverdue = item=>item.due<today() && reviewStatus(item)!=='Verified'

function certificateLabel(cert){
  return `${cert.edition || previousEdition} · ${textHTML(cert.number)}${cert===records.certificate?'':' · Superseded'}`
}

function nextAudit(){
  return records.audits.filter(a=>a.status==='Scheduled' && a.date>=today() &&
    (!a.certificateId || a.certificateId===records.certificate?.id)).sort(auditDateOrder)[0]
}

function auditBadge(status){
  const style = ['Completed','Verified'].includes(status)?'active':
    status==='Scheduled'?'scheduled':status==='Cancelled'?'superseded':''
  return `<span class="badge ${style}">${status}</span>`
}

function actionSource(item){
  if(item.reviewId) return `Management review · ${date(meeting(reviewById(item.reviewId)).date)}`
  const audit = auditById(item.auditId)
  return `${auditName(audit)} · ${date(audit.date)}`
}

function correctiveRow(item){
  const status = reviewStatus(item)
  let label = access.work(workspaceUser,item)?'Submit evidence':'View action'
  if(status==='Awaiting verification') label = mayReview(item.submissions.at(-1))?'Review evidence':'View action'
  if(status==='Verified') label = 'View history'
  return `<div class="row corrective-row">
    <div><b>${textHTML(item.description)}</b>
      ${textHTML(item.owner)} · Due ${date(item.due)} · ${textHTML(actionSource(item))}</div>
    ${isOverdue(item)?'<span class="badge overdue">Overdue</span>':''}
    ${auditBadge(status)}${action('action/'+item.id,label)}
  </div>`
}

function auditRegister(){
  const audits = [...records.audits].sort(auditDateOrder)
  const actions = [...records.correctiveActions].sort((a,b)=>
    Number(reviewStatus(a)==='Verified')-Number(reviewStatus(b)==='Verified') || dueOrder(a,b))
  const rows = audits.map(a=>{
    const cert = certificates().find(c=>c.id===a.certificateId)
    return `<div class="audit-row">
      <div><b>${textHTML(auditName(a))}</b>${textHTML(a.scope)}
        <small>${a.type}${cert?' · '+certificateLabel(cert):''}</small></div>
      <div><small>Date</small>${date(a.date)}</div>
      <div><small>Owner</small>${textHTML(a.owner || 'Unassigned')}</div>
      <div>${auditBadge(a.status)}<small>${a.findings.length} finding${a.findings.length===1?'':'s'}</small></div>
      ${action('audit/'+a.id,'View audit')}
    </div>`
  }).join('')
  renderWorkPage('Audits & Actions','Schedule audits, record findings and verify corrective actions.',`
    <section>
      <div class="row audit-heading"><h2>Audits</h2>${manager?action('schedule-audit','Schedule audit',true):''}</div>
      ${rows||'No audits scheduled yet.'}
    </section>
    <section><h2>Corrective actions</h2>
      ${actions.map(correctiveRow).join('')||'Assign an action from an audit finding or a management review.'}
    </section>`)
}

function auditEditor(audit){
  const profileAudit = audit && audit.id===records.certificate?.auditId
  const certificateOptions = certificates().map(c=>`<option value="${c.id}">${certificateLabel(c)}</option>`).join('')
  const options = values=>values.map(value=>`<option>${value}</option>`).join('')
  renderWorkPage(audit?'Edit audit':'Schedule audit','External audits stay linked to the selected certificate.',`
    <form>
      <h2>Audit details</h2>
      <div class="fields">
        <label>Audit type<select name="type">${options(['Internal','External'])}</select></label>
        <label>Date<input type="date" name="date" required></label>
        <label>Status<select name="status">${options(auditStatuses)}</select></label>
        <label>Owner<input name="owner" required></label>
        <label>Purpose (optional)<input name="purpose" placeholder="e.g. Process audit"></label>
        <label id="audit-certificate">Certificate<select name="certificateId" required>
          ${certificateOptions||'<option value="">Register a certificate first</option>'}
        </select></label>
      </div>
      <label>Scope<textarea name="scope" rows="3" required></textarea></label>
      <div class="audit-help"></div>
      ${controls('Save audit',audit?'audit/'+audit.id:'audits')}
    </form>`)
  const form = main.querySelector('form')
  const fields = form.elements
  if(audit){
    for(const name of ['type','purpose','date','status','scope','owner','certificateId']){
      if(audit[name]) fields[name].value = audit[name]
    }
    // Once work has started, keep the findings with their original certificate.
    fields.type.disabled = fields.certificateId.disabled = profileAudit || audit.findings.length>0
    fields.purpose.readOnly = !!profileAudit
  }
  function displayCertificate(){
    const external = fields.type.value==='External'
    fields.certificateId.parentElement.hidden = !external
    fields.certificateId.required = external
    form.querySelector('.audit-help').innerHTML = external && !certificateOptions?
      'Register a certificate in Certification Profile before scheduling an external audit.':''
  }
  fields.type.onchange = displayCertificate
  displayCertificate()
  handleSubmit(form,async data=>{
    const type = fields.type.value
    const certificateId = type==='External'?fields.certificateId.value:null
    if(type==='External' && !certificates().some(c=>c.id===certificateId)) return
    const record = {...(audit || {id:crypto.randomUUID(),findings:[]}),...data,type,certificateId}
    const audits = audit?records.audits.map(a=>a===audit?record:a):[...records.audits,record]
    const changes = {audits}
    if(profileAudit){
      const cert = records.certificate
      const scheduled = record.status==='Scheduled'
      changes.certificate = {...cert,audit:scheduled?record.date:'',auditId:scheduled?record.id:null}
      if(cert.audit!==record.date){
        changes.certificate.auditHistory = [...(cert.auditHistory||[]),{type:cert.type,audit:cert.audit}]
      }
    }
    if(await saveRecords(form,changes)) navigate('audit/'+record.id,true)
  })
}

function auditDetails(audit){
  const cert = certificates().find(c=>c.id===audit.certificateId)
  const findings = audit.findings.map(finding=>{
    const actions = records.correctiveActions.filter(item=>item.findingId===finding.id)
    return `<article class="finding">
      <div class="row">
        <div><b class="notes">${textHTML(finding.description)}</b>
          Recorded by ${textHTML(finding.reviewer)} · ${timestamp(finding.at)}</div>
        ${manager?action('new-action/'+audit.id+'/'+finding.id,'Create corrective action'):''}
      </div>
      ${actions.map(correctiveRow).join('')}
    </article>`
  }).join('')
  renderWorkPage('Audit details',`${audit.type} audit · ${date(audit.date)}`,`
    <section>
      <div class="row audit-heading"><h2>${textHTML(auditName(audit))}</h2>${auditBadge(audit.status)}</div>
      <div class="fields">
        <div><small>Scope</small><b class="notes">${textHTML(audit.scope)}</b></div>
        <div><small>Owner</small><b>${textHTML(audit.owner || 'Unassigned')}</b></div>
        ${cert?`<div><small>Certificate</small><b>${certificateLabel(cert)}</b></div>`:''}
      </div>
      <div class="actions">
        ${manager?action('audit-pack/'+audit.id,'Audit Pack',true):''}
        ${manager?action('edit-audit/'+audit.id,'Edit audit'):''}${action('audits','Back to audits')}
      </div>
    </section>
    ${auditChecklists(audit)}
    <section>
      <div class="row audit-heading"><h2>Findings</h2>${access.recordFinding(workspaceUser)?action('record-finding/'+audit.id,'Record finding',true):''}</div>
      ${findings||'No findings recorded yet.'}
    </section>`)
  bindAuditChecklists(audit)
}

function findingEditor(audit){
  renderWorkPage('Record finding',`${textHTML(auditName(audit))} · ${date(audit.date)}`,`
    <form>
      <label>Finding<textarea name="description" rows="4" required></textarea></label>
      <div class="fields"><label>Reviewer<input readonly name="reviewer" value="${textHTML(workspaceUser.name)}" required></label></div>
      ${controls('Save finding','audit/'+audit.id)}
    </form>`)
  const form = main.querySelector('form')
  handleSubmit(form,async data=>{
    if(await postRecord(form,'/api/audits/'+audit.id+'/findings',data)) navigate('audit/'+audit.id,true)
  })
}

function correctiveEditor(audit,finding){
  if(!finding) return navigate('audit/'+audit.id,true)
  renderWorkPage('Create corrective action',`${textHTML(auditName(audit))} · ${date(audit.date)}`,`
    <form>
      <small>Finding</small><b class="notes">${textHTML(finding.description)}</b>
      <div class="fields">
        <label>Owner<input name="owner" value="${textHTML(audit.owner)}" required></label>
        <label>Due date<input type="date" name="due" required></label>
      </div>
      <label>Corrective action<textarea name="description" rows="3" required></textarea></label>
      ${controls('Create action','audit/'+audit.id)}
    </form>`)
  const form = main.querySelector('form')
  handleSubmit(form,async data=>{
    const item = {...data,id:crypto.randomUUID(),auditId:audit.id,findingId:finding.id,submissions:[]}
    if(await saveRecords(form,{correctiveActions:[...records.correctiveActions,item]})) navigate('action/'+item.id,true)
  })
}

function actionDetails(id){
  const item = records.correctiveActions.find(entry=>entry.id===id)
  if(!item) return navigate('audits',true)
  const review = item.reviewId && reviewById(item.reviewId)
  const finding = !review && auditById(item.auditId).findings.find(f=>f.id===item.findingId)
  const status = reviewStatus(item)
  renderWorkPage(review?'Review follow-up':'Corrective action',textHTML(actionSource(item)),`
    <section class="gap-detail">
      <div class="plan-heading">
        <h2>${textHTML(item.description)}</h2>
        <div class="plan-metadata">
          <div><small>Owner</small><b>${textHTML(item.owner)}</b></div>
          <div><small>Due date</small><b>${date(item.due)}</b></div>
          <div>${isOverdue(item)?'<span class="badge overdue">Overdue</span>':''}</div>
          ${auditBadge(status)}
        </div>
      </div>
      <div class="gap-body">
        <div class="finding-context">
          ${review?`<b>Review decisions</b><div class="notes">${textHTML(meeting(review).decisions)||'No decisions recorded yet.'}</div>`:
            `<b>Finding</b><div class="notes">${textHTML(finding.description)}</div>
              <small>Recorded by ${textHTML(finding.reviewer)} · ${timestamp(finding.at)}</small>`}
        </div>
        <div id="follow-up"></div>
      </div>
    </section>`)
  renderFollowUp(item,'action',processOwner?'home':!review?'audit/'+item.auditId:manager || admin?'review/'+review.id:'audits')
}

function renderAudits(view,id,findingId){
  if(view==='audits') return auditRegister()
  if(view==='schedule-audit') return auditEditor()
  if(view==='action') return actionDetails(id)
  const audit = auditById(id)
  if(!audit) return navigate('audits',true)
  if(view==='audit-pack') return manager?auditPack(audit):navigate('audit/'+id,true)
  if(view==='edit-audit') return auditEditor(audit)
  if(view==='record-finding' && (access.recordFinding(workspaceUser))) return findingEditor(audit)
  if(view==='new-action') return correctiveEditor(audit,audit.findings.find(f=>f.id===findingId))
  auditDetails(audit)
}

