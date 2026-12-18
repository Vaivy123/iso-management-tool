const managementViews = ['reviews','new-review','review','edit-review']
const reviewById = id=>records.managementReviews.find(r=>r.id===id)
const meeting = review=>review.snapshot || review
const periodLabel = review=>date(review.from)+' – '+date(review.to)
const meetingStatus = item=>reviewStatus(item)==='Verified'?'Closed':reviewStatus(item)

function reviewList(){
  const items = [...records.managementReviews].reverse().sort((a,b)=>meeting(b).date.localeCompare(meeting(a).date))
  const rows = items.map(review=>{
    const info = meeting(review)
    const outstanding = records.correctiveActions.filter(a=>a.reviewId===review.id && reviewStatus(a)!=='Verified').length
    return `<div class="row meeting-row">
      <div><b>Management review · ${date(info.date)}</b>${periodLabel(info)}</div>
      <span>${outstanding} open follow-up${outstanding===1?'':'s'}</span>
      <span class="badge ${review.snapshot?'active':'scheduled'}">${review.snapshot?'Finalized':'Draft'}</span>
      ${action('review/'+review.id,'View review')}
    </div>`
  }).join('')
  renderWorkPage('Management Reviews','Review performance, record decisions and track follow-up actions.',`
    <section>
      <div class="row meeting-heading"><h2>Reviews</h2>${manager?action('new-review','Create review',true):''}</div>
      ${rows||'No management reviews recorded yet.'}
    </section>`)
}

function reviewEditor(review){
  if(!manager || review?.snapshot) return navigate('reviews',true)
  const now = today()
  const original = review || {date:now,from:now.slice(0,4)+'-01-01',to:now,attendees:''}
  renderWorkPage(review?'Edit review':'Create review','Set the meeting date and the reporting period to review.',`
    <form>
      <h2>Meeting details</h2>
      <div class="fields">
        <label>Review date<input type="date" name="date" required value="${original.date}"></label>
        <label>Reporting period start<input type="date" name="from" required value="${original.from}"></label>
        <label>Reporting period end<input type="date" name="to" required value="${original.to}"></label>
      </div>
      <label>Attendees<textarea name="attendees" rows="3" required placeholder="Names and roles">${textHTML(original.attendees)}</textarea></label>
      ${controls(review?'Save changes':'Create review',review?'review/'+review.id:'reviews')}
    </form>`)
  const form = main.querySelector('form')
  form.elements.from.oninput = ()=>form.elements.to.setCustomValidity('')
  handleSubmit(form,async data=>{
    if(data.to<data.from){
      form.elements.to.setCustomValidity('Choose an end date on or after the start date.')
      form.reportValidity()
      return
    }
    const entry = {...(review || {id:crypto.randomUUID(),decisions:''}),...data}
    if(await saveMeeting(form,entry)) navigate('review/'+entry.id,true)
  })
}

function saveMeeting(form,entry,correctiveActions=records.correctiveActions){
  const existing = reviewById(entry.id)
  if(!manager || existing?.snapshot) return false
  const managementReviews = existing?records.managementReviews.map(r=>r===existing?entry:r):[...records.managementReviews,entry]
  return saveRecords(form,{managementReviews,correctiveActions})
}

// Build a self-contained meeting record. Only IDs are used to resolve the
// separate live-status column. Never rebuild these details for a finalized review.
function meetingSnapshot(review,actions){
  const inPeriod = day=>day>=review.from && day<=review.to
  const localDay = at=>new Date(at).toLocaleDateString('sv-SE')
  const relevant = item=>reviewStatus(item)!=='Verified' || inPeriod(localDay(item.submissions.at(-1).review.at))
  const capture = item=>({
    id:item.id,description:item.description,owner:item.owner,due:item.due,status:meetingStatus(item)
  })
  const own = actions.filter(item=>item.reviewId===review.id)
  const included = actions.filter(item=>item.reviewId!==review.id && relevant(item))
  const audits = []
  for(const audit of records.audits){
    const within = inPeriod(audit.date)
    const findings = audit.findings.filter(f=>within || inPeriod(localDay(f.at)) || included.some(item=>item.findingId===f.id))
    if(!within && !findings.length) continue
    audits.push({id:audit.id,type:audit.type,title:auditName(audit),date:audit.date,owner:audit.owner,
      scope:audit.scope,status:audit.status,findings:findings.map(f=>({...f}))})
  }
  const corrective = included.sort(dueOrder).map(item=>({...capture(item),source:actionSource(item)}))
  const gaps = records.transition ? records.gaps.filter(relevant).sort(dueOrder).map(gap=>({
    ...capture(gap),source:requirementFor(gap).description,correctiveAction:gap.correctiveAction
  })) : null
  return {...review,audits,corrective,gaps,followUps:own.sort(dueOrder).map(capture)}
}

function reviewAudits(info){
  const findingCount = info.audits.reduce((total,a)=>total+a.findings.length,0)
  return `<section class="meeting-audits"><h2>Audits (${info.audits.length}) and findings (${findingCount})</h2>
    ${info.audits.map(a=>`<article class="meeting-audit">
      <div class="row">
        <div><b>${textHTML(a.title)} · ${date(a.date)}</b>${a.type} · ${textHTML(a.scope)} · ${textHTML(a.owner||'Unassigned')}</div>
        ${auditBadge(a.status)}${action('audit/'+a.id,'View audit')}
      </div>
      ${a.findings.map(f=>`<div class="meeting-finding">
        <small>Finding · ${textHTML(f.reviewer)} · ${timestamp(f.at)}</small>
        <div class="notes">${textHTML(f.description)}</div>
      </div>`).join('')}
    </article>`).join('')||'No relevant audits or findings for this period.'}
  </section>`
}

function reviewItems(title,items,finalized,kind){
  const isGap = kind==='gaps'
  const tracker = isGap?records.gaps:records.correctiveActions
  return `<section class="meeting-items ${kind}"><h2>${title} (${items.length})</h2>
    ${items.map(item=>{
      const live = tracker.find(a=>a.id===item.id)
      return `<div class="meeting-item">
        <div>${item.source?`<small>${textHTML(item.source)}</small>`:''}
          <b>${textHTML(item.description)}</b>
          ${isGap?`<div class="gap-measure">${textHTML(item.correctiveAction)}</div>`:''}
          ${textHTML(item.owner)} · Due ${date(item.due)}
        </div>
        ${finalized?`<div class="at-meeting"><small>At the meeting</small>${meetingBadge(item.status)}</div>`:''}
        <div class="live-status"><small>Live status</small>${live?meetingBadge(meetingStatus(live)):'Unavailable'}</div>
        ${live?action((isGap?'gap/':'action/')+item.id,isGap?'View gap':'View action'):''}
      </div>`
    }).join('')||'No items to review.'}
  </section>`
}

function meetingBadge(status){
  return `<span class="badge ${status==='Closed'?'active':''}">${status}</span>`
}

function decisionEditor(info){
  return `<form class="meeting-decisions">
    <h2>Decisions and follow-up</h2>
    <label>Decisions<textarea name="decisions" rows="4" placeholder="Record what the team decided">${textHTML(info.decisions)}</textarea></label>
    <div class="pending-followups"></div>
    <button type="button" class="add-followup">Add follow-up action</button>
    <p>Saving assigns new actions in the tracker. Finalizing locks the meeting record and keeps action status updates visible.</p>
    <div role="alert"></div>
    <div class="actions">
      <button value="draft">Save draft</button>
      <button value="finalize" class="primary">Finalize review</button>
    </div>
  </form>`
}

function bindDecisions(review){
  const form = main.querySelector('.meeting-decisions')
  const pending = form.querySelector('.pending-followups')
  form.querySelector('.add-followup').onclick = ()=>{
    const row = document.createElement('div')
    row.className = 'fields followup-editor'
    row.innerHTML = `<label>Follow-up action<input name="description" required></label>
      <label>Owner<input name="owner" required></label>
      <label>Due date<input type="date" name="due" required></label>
      <button type="button">Remove</button>`
    pending.append(row)
    row.querySelector('button').onclick = ()=>row.remove()
    row.querySelector('input').focus()
  }
  handleSubmit(form,async ({decisions},button)=>{
    if(!button) return
    const finalize = button.value==='finalize'
    if(finalize && !decisions){
      form.querySelector('[role=alert]').textContent = 'Record the decisions made before finalizing the review.'
      form.elements.decisions.focus()
      return
    }
    const assigned = Array.from(pending.children,row=>({
      id:crypto.randomUUID(),reviewId:review.id,description:row.querySelector('[name=description]').value,
      owner:row.querySelector('[name=owner]').value,due:row.querySelector('[name=due]').value,submissions:[]
    }))
    const actions = [...records.correctiveActions,...assigned]
    const draft = {...review,decisions}
    const entry = finalize?{id:review.id,finalizedBy:workspaceUser.name,finalizedAt:new Date().toISOString(),
      snapshot:meetingSnapshot(draft,actions)}:draft
    if(await saveMeeting(form,entry,actions)) render('review/'+review.id)
  })
}

function showMeeting(review){
  const finalized = !!review.snapshot
  const info = review.snapshot || meetingSnapshot(review,records.correctiveActions)
  const editing = manager && !finalized
  renderWorkPage('Management review',`Reporting period · ${periodLabel(info)}`,`
    <section>
      <div class="row meeting-heading">
        <h2>${date(info.date)}</h2>
        <span class="badge ${finalized?'active':'scheduled'}">${finalized?'Finalized':'Draft'}</span>
        ${editing?action('edit-review/'+review.id,'Edit details'):''}${action('reviews','All reviews')}
      </div>
      <small>Attendees</small><div class="notes">${textHTML(info.attendees)}</div>
      ${finalized?`<div class="meeting-notice">Finalized by ${textHTML(review.finalizedBy)} · ${timestamp(review.finalizedAt)}.
        The meeting record is fixed. Live status comes from the tracker.</div>`:
        `<div class="meeting-notice">Includes audits and findings in the period, unresolved actions and items closed in the period, with their related audits.</div>`}
      ${!editing?`<h2 class="decisions-heading">Decisions</h2><div class="notes decisions-made">${textHTML(info.decisions)||'No decisions recorded.'}</div>`:''}
    </section>
    ${reviewAudits(info)}
    ${reviewItems('Corrective actions',info.corrective,finalized,'corrective')}
    ${info.gaps?reviewItems('Transition gaps',info.gaps,finalized,'gaps'):''}
    ${info.followUps.length?reviewItems('Review follow-ups',info.followUps,finalized,'followups'):''}
    ${editing?decisionEditor(info):''}`)
  if(editing) bindDecisions(review)
}

function renderManagement(view,id){
  if(view==='reviews') return reviewList()
  if(view==='new-review') return reviewEditor()
  const review = reviewById(id)
  if(!review) return navigate('reviews',true)
  if(view==='edit-review') return reviewEditor(review)
  showMeeting(review)
}

