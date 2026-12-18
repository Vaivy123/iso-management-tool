// Use the same data traversal for the screen preview and the server export.
function packBuilder(records,workspaceUser){
  const previousEdition = 'ISO 9001:2015', targetEdition = 'ISO 9001:2026'
  const currentEdition = ()=>records.certificate?.edition || previousEdition
  const certificates = ()=>[records.certificate,...records.certificateHistory].filter(Boolean)
  const auditName = a=>a.purpose || a.type+' audit'
  const date = value=>new Date(value+'T12:00:00').toLocaleDateString('en-GB',{dateStyle:'long'})
  const timestamp = value=>new Date(value).toLocaleString('en-GB',{dateStyle:'long',timeStyle:'short'})
  const textHTML = value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
  const webURL = value=>URL.canParse(value) && ['http:','https:'].includes(new URL(value).protocol)?new URL(value).href:null
  const requirementFor = g=>records.requirements.find(r=>r.id===g.requirementId)
  const requirementLabel = req=>[req.edition,req.clause,req.description].map(textHTML).join(' · ')
  const gapFor = l=>records.gaps.find(g=>g.requirementId===l.requirementId && g.evidenceId===l.evidenceId)
  const reviewStatus = item=>item.submissions.at(-1)?.review?.decision || (item.submissions.length?'Awaiting verification':'Open')
  const checklistStatus = r=>r.submissions.at(-1)?.review?.decision
  const responseVersion = r=>records.templates.find(t=>t.id===r.templateId).versions.find(v=>v.id===r.versionId)
  const publishedRevisions = ()=>records.controlledDocuments.flatMap(doc=>doc.revisions.filter(rev=>rev.publishedAt).map(rev=>({doc,rev})))
  // Each export follows the audit's own records. Resolve evidence through submitted
  // answers and review histories, then follow the exact published revision IDs.
  const packLabels = {
    certificate:'Certificate',findings:'Findings',actions:'Corrective actions',
    checklists:'Accepted checklists',gaps:'Transition gaps',evidence:'Evidence',revisions:'Document revisions'
  }

  function packReference(prefix,id){
    const key = id.length===36?id.slice(0,8):id
    return prefix+'-'+key.toUpperCase()
  }

  function packCertificate(audit){
    if(audit.certificateId) return certificates().find(c=>c.id===audit.certificateId)
    return certificates().find(c=>c.effective<=audit.date && audit.date<=c.expiry &&
      (!c.supersededOn || audit.date<c.supersededOn))
  }

  // Scope is free text. Only explicit clause references expand the evidence set.
  function packClauses(scope){
    return [...scope.matchAll(/\b(?:clauses?\s+(\d{1,2}(?:\.\d+)*)|(\d{1,2}(?:\.\d+)+))\b/gi)]
      .map(match=>match[1]||match[2])
  }

  function packSource(url){
    const href = webURL(url)
    return href?`<a href="${textHTML(href)}" target="_blank" rel="noopener noreferrer">${textHTML(url)}</a>`:textHTML(url)
  }

  function packRecords(audit,transition){
    const groups = new Map()
    const evidence = new Map()
    const clauses = packClauses(audit.scope)
    const inScope = req=>{
      const clause = req.clause.replace(/^clause\s+/i,'')
      return clauses.some(c=>clause===c || clause.startsWith(c+'.'))
    }
    const add = (group,ref,record,title,meta,details='',extra={})=>{
      if(!groups.has(group)) groups.set(group,[])
      const row = {key:group+'-'+record.id,ref,id:record.id,title,meta,details,...extra}
      groups.get(group).push(row)
      return row
    }
    function cite(id,parent,context){
      if(!id) return
      if(!evidence.has(id)) evidence.set(id,{parents:[],scope:[]})
      const entry = evidence.get(id)
      if(parent) entry.parents.push({key:parent.key,ref:parent.ref,context})
      else entry.scope.push(context)
    }
    const cert = packCertificate(audit)
    if(cert){
      add('certificate',packReference('CERT',cert.id),cert,
        `${cert.edition || previousEdition} · ${cert.number}`,
        `${cert.body} · ${date(cert.effective)} – ${date(cert.expiry)}`,
        textHTML(cert.scope)+' · '+textHTML(cert.site))
    }
    for(const finding of audit.findings){
      add('findings',packReference('F',finding.id),finding,finding.description,
        `Recorded by ${finding.reviewer} · ${timestamp(finding.at)}`)
    }
    function addFollowUp(group,item,extra={}){
      const gap = group==='gaps'
      const last = item.submissions.at(-1)
      const review = last?.review
      const status = reviewStatus(item)
      const meta = `${status} · ${item.owner} · Due ${date(item.due)}`
      const details = []
      if(gap){
        const req = requirementFor(item)
        details.push(requirementLabel(req),`Corrective action · ${textHTML(item.correctiveAction)}`)
      }
      if(review) details.push(`${review.decision} by ${textHTML(review.by)} · ${timestamp(review.at)}`,textHTML(review.comments))
      else if(last) details.push(`Submitted by ${textHTML(last.by)} · ${timestamp(last.at)}`)
      const row = add(group,packReference(gap?'GAP':'CA',item.id),item,item.description,meta,
        details.filter(Boolean).join('<br>'),extra)
      row.hint = [row.hint,status].filter(Boolean).join(' · ')
      if(gap) cite(item.evidenceId,row,'Original evidence')
      for(const submission of item.submissions){
        cite(submission.evidenceId,row,`Follow-up · ${submission.review?.decision || 'Awaiting verification'}`)
      }
    }
    for(const item of records.correctiveActions.filter(item=>item.auditId===audit.id)){
      const finding = groups.get('findings')?.find(row=>row.id===item.findingId)
      addFollowUp('actions',item,{parents:finding?[finding]:[]})
    }
    for(const response of records.formResponses){
      if(response.auditId===audit.id && response.state && response.catalogId){
        const version = responseVersion(response)
        const completed = response.submissions.filter(s=>s.evidenceId)
        if(!completed.length) continue
        const row = add('checklists',packReference('CHK',response.id),response,
          `${version.catalog.code} · ${version.title} · Rev ${version.catalog.revision} · v${version.number}`,
          `${completed.length} completed · ${response.assignee}`)
        for(const s of completed) cite(s.evidenceId,row,'Completed project record')
        continue
      }
      if(response.auditId!==audit.id || checklistStatus(response)!=='Accepted') continue
      const version = responseVersion(response)
      const last = response.submissions.at(-1)
      if(last.authorLogin && !response.release) continue
      const {review,by} = last
      const answers = review.answers || last.answers
      const source = version.documentCode?` · ${version.documentCode} · Rev ${version.documentRevision}`:''
      const checklist = add('checklists',packReference('CHK',response.id),response,
        `${version.title} · v${version.number}${source}`,`Submitted by ${by} · Accepted by ${review.by} · ${timestamp(review.at)}`)
      checklist.details = version.fields.map(field=>{
        const value = answers[field.id]
        if(field.type==='evidence'){
          cite(value,checklist,field.label)
          return ''
        }
        const label = textHTML(field.label)
        return `<div>${label} · ${!value?'—':field.type==='date'?date(value):textHTML(value)}</div>`
      }).join('')
      if(response.release){
        const released = response.release
        cite(released.evidenceId,checklist,'Release record')
        for(const attempt of response.submissions){
          const check = attempt.review
          if(!check?.result) continue
          const assigned = attempt.assignments.at(-1)
          checklist.details += `<div>Rev ${textHTML(attempt.deliverableRevision)} · ${textHTML(check.result)} · Checked by ${textHTML(check.by)} (${textHTML(check.role)}) · ${timestamp(check.at)}
            · REG/10 confirmed by ${textHTML(assigned.by)}${check.comments?' · '+textHTML(check.comments):''}</div>`
        }
        checklist.details += `<div>Rev ${textHTML(released.deliverableRevision)} · Release authorized by ${textHTML(released.by)} · ${timestamp(released.at)} · FRM/16 confirmed</div>`
      }
    }
    if(transition){
      groups.set('gaps',[])
      for(const gap of records.gaps){
        const req = requirementFor(gap)
        if(req?.edition!==targetEdition) continue
        addFollowUp('gaps',gap,{suggested:!clauses.length || inScope(req),hint:'Clause '+req.clause})
      }
    }

    const edition = transition?targetEdition:cert?.edition || (cert?previousEdition:currentEdition())
    for(const req of records.requirements.filter(req=>req.edition===edition && inScope(req))){
      for(const link of records.links.filter(link=>link.requirementId===req.id)){
        // A gap's original evidence follows the selection of that gap.
        if(transition && gapFor(link)) continue
        cite(link.evidenceId,null,`${req.edition} · Clause ${req.clause} · ${link.decision}`)
      }
    }
    const revisions = new Map()
    for(const item of records.evidence){
      const use = evidence.get(item.id)
      if(!use) continue
      const row = add('evidence',packReference('EV',item.id),item,item.title,use.scope.join(' · '),
        [item.formResponseId?packReference('CHK',item.formResponseId):packSource(item.url),textHTML(item.notes||'')].filter(Boolean).join('<br>'),
        {parents:use.parents,dependent:!use.scope.length})
      for(const id of item.revisionIds||[]){
        if(!revisions.has(id)) revisions.set(id,[])
        revisions.get(id).push(row)
      }
    }
    for(const {doc,rev} of publishedRevisions()){
      if(!revisions.has(rev.id)) continue
      add('revisions',packReference('REV',rev.id),rev,`${doc.title} · v${rev.number}`,
        `Effective ${date(rev.effective)} · Approved by ${rev.approvedBy} · ${rev.digest?'As issued':timestamp(rev.approvedAt)}`,
        rev.file?textHTML(rev.file.name):packSource(rev.url),
        {parents:revisions.get(rev.id),dependent:true})
    }
    return groups
  }

  // The screen, standalone HTML download and print dialog share one summary.
  const packStyle = `
  .pack-sheet{box-sizing:border-box;background:white;color:#252c46;font:14px/1.52 Inter,Arial,sans-serif;overflow-wrap:anywhere;padding:32px;max-width:900px;margin:auto}
  .pack-sheet *{box-sizing:border-box}
  .pack-sheet .pack-kicker{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:11px;color:#585e78;letter-spacing:.055em;text-transform:uppercase;font-weight:600}
  .pack-sheet h2{font-size:25px;line-height:1.25;letter-spacing:-.02em;margin:18px 0 6px;color:#1f2545}
  .pack-sheet h3{font-size:16px;margin:24px 0 0;padding-bottom:6px;border-bottom:1px solid #d7dbed;color:#1f2545;break-after:avoid}
  .pack-sheet .pack-intro{border-top:3px solid #47468c;padding-top:14px;break-inside:avoid}
  .pack-sheet .pack-scope{margin-top:14px;background:#f3f5fb;border-left:3px solid #bf7022;padding:10px 14px;white-space:pre-wrap}
  .pack-sheet .pack-record{padding:12px 0;break-inside:avoid}
  .pack-record+.pack-record{border-top:1px solid #eef0f6}
  .pack-sheet h4{font-size:14px;font-weight:600;margin:0 0 3px;white-space:pre-wrap}
  .pack-ref{font-size:11px;letter-spacing:.02em;font-weight:600;color:#47468c;white-space:nowrap;margin-right:10px}
  .pack-sheet .pack-content{white-space:pre-wrap;font-size:13px;margin-top:4px}
  .pack-sheet .pack-meta,.pack-sheet .pack-related,.pack-sheet .pack-credit{color:#545d7c;font-size:13px}
  .pack-sheet .pack-related{margin-top:5px;font-size:12px}
  .pack-sheet a{color:#40369b;text-underline-offset:2px}
  .pack-sheet .pack-credit{margin-top:26px;padding-top:14px;border-top:1px solid #d7dbed;font-size:12px}
  @media(max-width:600px){.pack-sheet{padding:18px}.pack-sheet h2{font-size:21px}}
  @media print{
    @page{margin:16mm}
    body{margin:0;background:white}
    .pack-sheet{max-width:none;padding:0;border:0;font-size:10pt}
    .pack-sheet a{color:inherit}
  }
  `

  function packSummary(audit,transition,rows){
    const reference = packReference('AUD',audit.id)
    function record(row){
      const related = (row.parents||[]).filter(parent=>rows.has(parent.key))
        .map(parent=>`<a href="#${parent.key}">${parent.ref}</a>${parent.context?' · '+textHTML(parent.context):''}`)
      return `<div class="pack-record" id="${row.key}">
        <h4><span class="pack-ref" title="${textHTML(row.id)}">${row.ref}</span> ${textHTML(row.title)}</h4>
        ${row.meta?`<div class="pack-meta">${textHTML(row.meta)}</div>`:''}
        ${row.details?`<div class="pack-content">${row.details}</div>`:''}
        ${related.map(link=>`<div class="pack-related">Linked to ${link}</div>`).join('')}
      </div>`
    }
    const sections = Object.entries(packLabels).map(([key,label])=>{
      const included = [...rows.values()].filter(row=>row.key.startsWith(key+'-'))
      return included.length?`<h3>${label}</h3>${included.map(record).join('')}`:''
    }).join('')
    return `<article class="pack-sheet" aria-label="Audit pack summary">
      <div class="pack-intro">
        <div class="pack-kicker"><span>${textHTML(workspaceUser.settings.company)} · Audit pack</span><span title="${audit.id}">${reference}</span></div>
        <h2>${textHTML(auditName(audit))}</h2>
        <div>${transition?'ISO 9001:2026 transition':'Certification maintenance'} · ${audit.type} audit · ${date(audit.date)}</div>
        <div class="pack-meta">${audit.status} · Owner · ${textHTML(audit.owner || 'Unassigned')}</div>
        <div class="pack-scope"><strong>Scope</strong> · ${textHTML(audit.scope)}</div>
      </div>
      ${sections}
      <div class="pack-credit">Prepared by ${textHTML(workspaceUser.name)} · ${timestamp(new Date())} · ${rows.size} selected record${rows.size===1?'':'s'}</div>
    </article>`
  }

  function exportPack(audit,transition,keys){
    const rows = new Map()
    for(const group of packRecords(audit,transition).values()){
      for(const row of group){
        if(keys.has(row.key) && (!row.dependent || row.parents.some(parent=>rows.has(parent.key)))) rows.set(row.key,row)
      }
    }
    const html = packSummary(audit,transition,rows)
    const report = `<!doctype html>
  <html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Audit Pack · ${textHTML(auditName(audit))} · ${audit.date}</title>
  <style>${packStyle}</style></head><body>${html}</body></html>`
    return {html,report}
  }
  return {packLabels,packRecords,packSummary,packStyle,exportPack}
}
if(typeof module!=='undefined'){
  module.exports = packBuilder
  module.exports.auditPack = auditPack
}

function downloadPack(audit,report){
  const anchor = document.createElement('a')
  anchor.href = URL.createObjectURL(new Blob([report],{type:'text/html;charset=utf-8'}))
  anchor.download = `audit-pack-${audit.date}-${audit.id}.html`
  anchor.click()
  setTimeout(()=>URL.revokeObjectURL(anchor.href),60000)
}

function auditPack(audit){
  const {packLabels,packRecords,packSummary,packStyle} = packBuilder(records,workspaceUser)
  let keys
  // Older audits have no dedicated transition flag. The manager can always
  // confirm or change the pack type without changing the source audit.
  let transition = !!records.transition && (/\btransition\b/i.test(auditName(audit)+' '+audit.scope) ||
    audit.date===records.transition.target)
  renderWorkPage('Audit Pack',`${textHTML(auditName(audit))} · ${date(audit.date)}`,`
    <style>${packStyle}</style>
    <div class="pack-tools row">
      ${action('audit/'+audit.id,'Back to audit')}
      <div></div>
      <button id="pack-print">Print / Save PDF</button>
      <button id="pack-download" class="primary">Export audit pack</button>
    </div>
    <div class="pack-layout">
      <section class="pack-choices">
        <h2>Records to include</h2>
        ${records.transition?`<label>Pack type<select id="pack-type">
          <option value="maintenance">Maintenance audit</option>
          <option value="transition" ${transition?'selected':''}>2026 transition audit</option>
        </select></label>`:''}
        <p>Evidence and document revisions follow the records you select.</p>
        <div class="pack-toggle"><button id="pack-all">Select all</button><button id="pack-clear">Clear all</button></div>
        <div id="pack-options"></div>
      </section>
      <div class="pack-preview">
        <div class="row pack-preview-title"><h2>Preview</h2><span role="status"></span></div>
        <div id="pack-report"></div>
        <small>Export downloads a printable HTML summary. Files are listed by reference.</small>
      </div>
    </div>`)
  const picker = main.querySelector('#pack-options')
  const report = main.querySelector('#pack-report')
  // Hashes are app routes in the workspace and plain anchors in the download.
  report.onclick = event=>{
    const link = event.target.closest('a[href^="#"]')
    if(!link) return
    event.preventDefault()
    document.getElementById(link.hash.slice(1))?.scrollIntoView({block:'center'})
  }
  const mode = main.querySelector('#pack-type')
  const choices = new Map()
  let groups

  function preview(){
    const selected = new Map()
    // Parents precede their evidence and document revisions. Shared items stay
    // available as long as any of their selected sources still uses them.
    for(const [group,items] of groups){
      const fieldset = picker.querySelector('[data-group="'+group+'"]')
      let count = 0
      for(const row of items){
        const visible = !row.dependent || row.parents.some(parent=>selected.has(parent.key))
        row.input.parentElement.hidden = !visible
        if(!visible) continue
        count++
        if(row.input.checked) selected.set(row.key,row)
      }
      fieldset.hidden = !count && group!=='gaps'
    }
    keys = [...selected.keys()]
    report.innerHTML = packSummary(audit,transition,selected)
    main.querySelector('.pack-preview-title span').textContent = selected.size?
      `${selected.size} record${selected.size===1?'':'s'} selected`:'Audit overview only'
  }
  function options(){
    groups = packRecords(audit,transition)
    picker.innerHTML = [...groups].map(([group,items])=>`
      <fieldset data-group="${group}"><legend>${packLabels[group]}</legend>
        ${items.map(row=>`<label>
          <input type="checkbox" value="${row.key}" ${(choices.get(row.key) ?? row.suggested ?? true)?'checked':''}>
          <span>${textHTML(row.title)}<small>${row.ref}${row.hint?' · '+textHTML(row.hint):''}</small></span>
        </label>`).join('')||'No transition gaps recorded.'}
      </fieldset>`).join('') || 'This audit has no linked records yet.'
    const inputs = new Map([...picker.querySelectorAll('input')].map(input=>[input.value,input]))
    for(const items of groups.values()){
      for(const row of items) row.input = inputs.get(row.key)
    }
    preview()
  }
  picker.onchange = event=>{
    choices.set(event.target.value,event.target.checked)
    preview()
  }
  if(mode) mode.onchange = ()=>{
    transition = mode.value==='transition'
    options()
  }
  function toggleAll(checked){
    for(const input of picker.querySelectorAll('input')){
      input.checked = checked
      choices.set(input.value,checked)
    }
    preview()
  }
  main.querySelector('#pack-all').onclick = ()=>toggleAll(true)
  main.querySelector('#pack-clear').onclick = ()=>toggleAll(false)
  async function exportSelected(print){
    const exported = await postRecord(main,'/api/audits/'+audit.id+'/pack',{transition,keys})
    if(!exported || !report.isConnected) return
    report.innerHTML = exported.html
    if(print) window.print()
    else downloadPack(audit,exported.report)
  }
  main.querySelector('#pack-print').onclick = ()=>exportSelected(true)
  main.querySelector('#pack-download').onclick = ()=>exportSelected(false)
  options()
}
