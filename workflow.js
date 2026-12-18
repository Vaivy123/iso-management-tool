const {randomUUID} = require('node:crypto')
const {isDeepStrictEqual:equal} = require('node:util')
const access = require('./access')
const frm17 = require('./frm17')
const projectRecords = require('./project-records')
const {check,valid,checkOutcome,visibleRecords,attachments,empty} = require('./permissions')

function required(value){
  valid(typeof value==='string' && value.trim())
  return value.trim()
}
function url(value){
  const address = required(value)
  valid(URL.canParse(address) && ['https:','http:'].includes(new URL(address).protocol))
  return address
}
function byId(list,id){
  const row = list.find(r=>r.id===id)
  check(row,404,'Record unavailable.')
  return row
}
function revision(data,id){
  const doc = data.controlledDocuments.find(d=>d.revisions.some(r=>r.id===id))
  check(doc,404,'Revision unavailable.')
  return {doc,rev:byId(doc.revisions,id)}
}
function appended(previous,rows){
  valid(Array.isArray(rows) && rows.length>=previous.length && equal(rows.slice(0,previous.length),previous))
  return rows.slice(previous.length)
}

// Legacy manager editors still submit collections. Reviewable records can only
// be appended in their initial state here. Dedicated commands own all decisions.
function editWorkspace(req,user,data,changes,at){
  check(user.manager)
  const allowed = ['certificate','certificateHistory','outcomes','transition','requirements','links','evidence',
    'gaps','audits','correctiveActions','managementReviews']
  for(const [key,value] of Object.entries(changes)){
    check(allowed.includes(key))
    valid(value && typeof value==='object' && Array.isArray(value)===Array.isArray(data[key]))
  }
  if(changes.requirements) appended(data.requirements,changes.requirements)
  if(changes.certificateHistory) appended(data.certificateHistory,changes.certificateHistory)
  if(changes.audits){
    for(const old of data.audits) valid(changes.audits.some(a=>a.id===old.id))
    for(const audit of changes.audits){
      const old = data.audits.find(a=>a.id===audit.id)
      valid(equal(audit.findings,old?.findings||[]))
    }
  }
  for(const key of ['gaps','correctiveActions']){
    if(!changes[key]) continue
    const added = appended(data[key],changes[key])
    for(const entry of added){
      valid(equal(entry.submissions,[]) && !entry.updates && !entry.assignedBy && !entry.assignedAt)
      if(key==='gaps'){
        const req = byId(data.requirements,entry.requirementId)
        const matches = item=>item.requirementId===entry.requirementId && item.evidenceId===entry.evidenceId
        valid(access.createGap(user,data,req,data.links.find(matches)) && added.filter(matches).length===1)
      }
    }
  }
  if(changes.evidence){
    const added = appended(data.evidence,changes.evidence)
    changes.evidence = [...data.evidence,...added.map(entry=>({
      id:entry.id,title:required(entry.title),url:url(entry.url),notes:String(entry.notes||''),
      ...(user.login?submitted(user,at):{})
    }))]
  }
  if(changes.links){
    for(const link of appended(data.links,changes.links)){
      valid(equal(link,{requirementId:link.requirementId,evidenceId:link.evidenceId,decision:'Pending',reviewerNotes:''}))
      byId(changes.requirements || data.requirements,link.requirementId)
      byId(changes.evidence || data.evidence,link.evidenceId)
      valid(changes.links.filter(l=>l.requirementId===link.requirementId && l.evidenceId===link.evidenceId).length===1)
    }
  }
  if(changes.outcomes){
    checkOutcome(req,user)
    const additions = appended(data.outcomes,changes.outcomes)
    valid(additions.length===1 && data.transition && data.certificate)
    additions[0].recordedBy = user.name
    additions[0].recordedAt = at
    additions[0].recordedLogin = user.login
  }
  if(changes.certificate && data.transition && changes.certificate.edition!==data.certificate.edition){
    const grant = (changes.outcomes||data.outcomes).at(-1)
    check(grant?.decision==='Granted' && changes.certificate.outcomeId===grant.id &&
      changes.certificate.number===grant.certificate.number && changes.certificate.edition===grant.certificate.edition)
  }
  if(changes.managementReviews){
    for(const old of data.managementReviews) valid(changes.managementReviews.some(r=>r.id===old.id))
    for(const entry of changes.managementReviews){
      const old = data.managementReviews.find(r=>r.id===entry.id)
      if(old?.snapshot) valid(equal(old,entry))
      else if(entry.snapshot) Object.assign(entry,{finalizedBy:user.name,finalizedLogin:user.login,finalizedAt:at})
    }
  }
  Object.assign(data,changes)
}

function submitted(user,at){
  return {by:user.name,login:user.login,submittedRole:user.role,at}
}

function newEvidence(user,data,input,at){
  const id = randomUUID()
  data.evidence.push({id,title:required(input.title),url:url(input.url),notes:String(input.notes||''),...submitted(user,at)})
  return id
}

function followUp(user,rows,id,task,input,data,at){
  if(task==='review') check(user.review)
  const item = byId(rows,id)
  const last = item.submissions.at(-1)
  if(task==='assign'){
    check(user.manager)
    valid(!last || last.review?.decision==='Returned')
    item.owner = required(input.owner)
    item.assignedBy = user.name
    item.assignedAt = at
    return
  }
  if(task==='review'){
    check(access.review(user,last))
    valid(last && !last.review && ['Verified','Returned'].includes(input.decision))
    const comments = String(input.comments||'').trim()
    valid(input.decision!=='Returned' || comments)
    last.review = {decision:input.decision,comments,by:user.name,login:user.login,at}
  } else {
    check(access.work(user,item))
    valid(!last || last.review?.decision==='Returned')
    if(task==='progress'){
      item.updates ||= []
      item.updates.push({by:user.name,login:user.login,at,note:required(input.note)})
      return
    }
    let evidenceId = input.evidenceId
    if(evidenceId){
      check(visibleRecords(data,user).evidence.some(e=>e.id===evidenceId) && evidenceId!==item.evidenceId)
    } else {
      evidenceId = newEvidence(user,data,input,at)
    }
    item.submissions.push({evidenceId,...submitted(user,at)})
  }
}

function editTemplate(user,data,input,at){
  check(user.manager)
  const publishing = input.task==='publish'
  valid((publishing || input.task==='save') && Array.isArray(input.fields))
  const fields = input.fields.map(field=>{
    const {id,type} = field
    valid(typeof id==='string' && /^[\w-]+$/.test(id) && !Object.hasOwn(Object.prototype,id))
    valid(['text','date','choice','evidence'].includes(type))
    const label = publishing?required(field.label):String(field.label||'').trim()
    const result = {id,type,label,required:field.required===true}
    if(type==='choice'){
      valid(Array.isArray(field.choices))
      const choices = field.choices.map(required)
      if(publishing) valid(choices.length>=2 && new Set(choices).size===choices.length)
      result.choices = choices
    }
    return result
  })
  const template = input.templateId?byId(data.templates,input.templateId):{id:randomUUID(),versions:[]}
  check(!template.catalogId)
  if(!input.templateId) data.templates.push(template)
  if(template.id===frm17.templateId){
    // Managers can add local fields, while the source requirements are fixed.
    const {title,documentCode,documentRevision,documentDate,criteria,fields:original} = template.versions.at(-1)
    template.draft = {title,documentCode,documentRevision,documentDate,criteria,
      fields:[...original.filter(f=>f.source),...fields]}
  } else template.draft = {title:required(input.title),fields}
  const all = template.draft.fields
  valid((!publishing || all.length) && new Set(all.map(f=>f.id)).size===all.length)
  if(publishing){
    template.versions.push({...template.draft,id:randomUUID(),number:template.versions.length+1,at,by:user.name,login:user.login})
    template.draft = null
  }
  return template.id
}

function checklist(user,data,id,task,input,at,participants){
  if(!id){
    check(user.complete)
    const template = byId(data.templates,input.templateId)
    check(!template.catalogId)
    if(input.auditId || template.id!==frm17.templateId) byId(data.audits,input.auditId)
    const version = template.versions.at(-1)
    valid(version)
    if(input.versionId) check(input.versionId===version.id,409,'A newer form is available. Refresh before starting.')
    const assignee = user.manager && input.assignee?required(input.assignee):user.name
    const response = {id:randomUUID(),auditId:input.auditId||null,templateId:template.id,versionId:version.id,
      startedAt:at,author:assignee,assignee,assignedBy:user.name,answers:{},submissions:[]}
    if(template.id===frm17.templateId) frm17.start(response,user,participants)
    data.formResponses.push(response)
    return response.id
  }
  const response = byId(data.formResponses,id)
  check(!response.catalogId || response.templateId===frm17.templateId)
  const latest = response.submissions.at(-1)
  const deliverable = response.templateId===frm17.templateId
  const version = byId(byId(data.templates,response.templateId).versions,response.versionId)
  if(['assign-checker','check','release'].includes(task)){
    check(deliverable)
    return frm17.decide(user,data,response,version,task,input,at,participants)
  }
  valid(input.versionId===undefined || input.versionId===response.versionId)
  if(task==='review'){
    check(!deliverable && access.review(user,latest))
    valid(latest && !latest.review && ['Accepted','Returned'].includes(input.decision))
    const comments = String(input.comments||'').trim()
    valid(input.decision!=='Returned' || comments)
    latest.review = {decision:input.decision,by:user.name,login:user.login,at,comments}
    return
  }
  const checking = deliverable && task==='evidence' && access.checkDelivery(user,latest)
  if(!checking){
    check(access.checklist(user,response))
    valid(!response.release && (!latest || latest.review?.decision==='Returned'))
  }
  if(task==='evidence'){
    if(checking) valid(version.fields.some(f=>f.row && f.id===input.fieldId && f.type==='evidence'))
    valid(version.fields.some(f=>f.type==='evidence' && (!input.fieldId || input.fieldId===f.id)))
    const id = newEvidence(user,data,input,at)
    response.evidenceIds ||= []
    response.evidenceIds.push(id)
    if(input.fieldId && !checking) response.answers[input.fieldId] = id
    return id
  }
  const answers = {}
  const available = new Set(visibleRecords(data,user).evidence.map(e=>e.id))
  for(const f of version.fields){
    const raw = input.answers[f.id] ?? ''
    valid(typeof raw==='string')
    const value = raw.trim()
    // The owner may suggest row evidence. Only the assigned checker records results.
    if(deliverable && f.row && f.type!=='evidence'){
      check(!value,403,'Only the assigned checker can record results and initials.')
      continue
    }
    if(task==='submit' && f.required && !(deliverable && f.row)) valid(value)
    if(value && f.type==='evidence') check(available.has(value),404,'Evidence unavailable.')
    if(value && f.type==='choice') valid(f.choices.includes(value))
    if(value && f.type==='date') valid(/^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value)
    answers[f.id] = value
  }
  if(deliverable && response.projectId){
    check(answers.projectNumber===byId(data.projects,response.projectId).number,400,'The assigned project cannot change.')
  }
  if(deliverable && latest){
    for(const key of ['projectNumber','deliverableNumber']){
      check(answers[key]===latest.answers[key],400,'Start a new check for a different project or deliverable.')
    }
  }
  response.answers = answers
  if(task==='submit'){
    const submission = {answers,...submitted(user,at)}
    if(deliverable) frm17.submit(response,submission,user,participants)
    response.submissions.push(submission)
  }
}

function draft(user,data,input,at){
  check(user.documents)
  let doc
  if(input.docId) doc = byId(data.controlledDocuments,input.docId)
  else {
    doc = {id:randomUUID(),title:required(input.title),type:required(input.type),owner:required(input.owner),revisions:[]}
    data.controlledDocuments.push(doc)
  }
  check(!doc.catalogId,403,'An issued catalog reference can only be revised from its controlled source.')
  let rev = doc.revisions.at(-1)
  if(input.revisionId){
    valid(rev && rev.id===input.revisionId && !rev.submittedAt)
    check(access.revision(user,doc,rev))
  } else {
    valid(!rev || rev.publishedAt)
    rev = {id:randomUUID(),number:doc.revisions.length+1,createdBy:user.name,createdAt:at}
    doc.revisions.push(rev)
  }
  if(input.file){
    valid(!input.url && /^[a-f0-9-]{36}$/.test(input.file.id) && !attachments(data).has(input.file.id))
    rev.file = {id:input.file.id,name:required(input.file.name)}
    rev.url = ''
  } else if(input.url){
    rev.url = url(input.url)
    rev.file = null
  } else valid(rev.file)
  if(user.manager && input.assignee) rev.assignee = required(input.assignee)
  rev.notes = String(input.notes||'')
  return doc.id
}

function revisionDecision(user,data,id,task,input,at){
  check(user.documents)
  const {doc,rev} = revision(data,id)
  if(task==='link'){
    const item = byId(data.evidence,input.evidenceId)
    valid(rev.publishedAt && !item.revisionIds?.includes(id))
    item.revisionIds = [...(item.revisionIds||[]),id]
    return
  }
  valid(rev===doc.revisions.at(-1) && !rev.publishedAt)
  if(task==='assign'){
    check(user.manager)
    valid(!rev.submittedAt)
    rev.assignee = required(input.assignee)
    return
  }
  if(task==='submit'){
    check(access.revision(user,doc,rev))
    valid(!rev.submittedAt)
    Object.assign(rev,{submittedAt:at,submittedBy:user.name,submittedRole:user.role,login:user.login})
    return
  }
  check(user.review)
  valid(rev.submittedAt)
  if(task==='publish'){
    check(access.publishRevision(user,rev))
    const effective = required(input.effective)
    valid(rev.approvedAt && /^\d{4}-\d{2}-\d{2}$/.test(effective) && Number.isFinite(Date.parse(effective)) &&
      effective>=(doc.revisions.at(-2)?.effective||''))
    Object.assign(rev,{publishedAt:at,publishedBy:user.name,publishedLogin:user.login,effective})
  } else {
    check(access.approveRevision(user,rev))
    valid(!rev.approvedAt)
    if(task==='approve') Object.assign(rev,{approvedAt:at,approvedBy:user.name,approvedLogin:user.login})
    else {
      rev.returns ||= []
      rev.returns.push({by:user.name,login:user.login,at,submittedBy:rev.submittedBy,submittedAt:rev.submittedAt,submittedLogin:rev.login})
      Object.assign(rev,{submittedAt:null,submittedBy:null,submittedRole:null,login:null})
    }
  }
}

function validateRecords(data){
  // Identifiers are used as route segments and HTML attributes by the client.
  const visit = record=>{
    for(const [key,value] of Object.entries(record)){
      if(value && typeof value==='object') visit(value)
      else if((key==='id' || key.endsWith('Id')) && value!=null) valid(typeof value==='string' && /^[\w-]+$/.test(value))
    }
  }
  visit(data)
  for(const key of Object.keys(empty())){
    const rows = data[key]
    valid(Array.isArray(rows))
    if(key!=='links') valid(rows.every(r=>r.id) && new Set(rows.map(r=>r.id)).size===rows.length)
  }
}

function mutate(req,user,previous,path,input,at,participants,acufore){
  const data = structuredClone(previous.records)
  let match,recordId
  if(path==='/api/import'){
    check(user.manager && !user.login && !previous.version)
    check(!input.records.projects?.length &&
      !['templates','formResponses','controlledDocuments','evidence'].some(k=>input.records[k]?.some(r=>r.catalogId)))
    if(input.records.outcomes?.length) checkOutcome(req,user)
    Object.assign(data,input.records)
    frm17.ensureTemplate(data)
  } else if(path==='/api/workspace'){
    editWorkspace(req,user,data,input.changes,at)
  } else if((match=/^\/api\/(actions|gaps)\/([\w-]+)\/(evidence|review|progress|assign)$/.exec(path))){
    followUp(user,match[1]==='actions'?data.correctiveActions:data.gaps,match[2],match[3],input,data,at)
  } else if(path==='/api/catalog'){
    recordId = projectRecords(user,data,input,at,participants,acufore)
  } else if(path==='/api/templates'){
    recordId = editTemplate(user,data,input,at)
  } else if(path==='/api/checklists' || (match=/^\/api\/checklists\/([\w-]+)\/(draft|submit|review|evidence|assign-checker|check|release)$/.exec(path))){
    recordId = checklist(user,data,match?.[1],match?.[2],input,at,participants)
  } else if(path==='/api/documents'){
    recordId = draft(user,data,input,at)
  } else if((match=/^\/api\/revisions\/([\w-]+)\/(submit|return|approve|publish|link|assign)$/.exec(path))){
    revisionDecision(user,data,match[1],match[2],input,at)
  } else if((match=/^\/api\/evidence\/([\w-]+)\/review$/.exec(path))){
    check(user.review)
    const evidence = byId(data.evidence,match[1])
    const link = data.links.find(l=>l.evidenceId===match[1] && l.requirementId===input.requirementId)
    valid(link && ['Pending','Accepted','Needs follow-up'].includes(input.decision))
    check(access.reviewEvidence(user,evidence,link,data.gaps))
    Object.assign(link,{decision:input.decision,reviewerNotes:String(input.reviewerNotes||''),reviewedBy:user.name,reviewerLogin:user.login,reviewedAt:at})
  } else if((match=/^\/api\/audits\/([\w-]+)\/findings$/.exec(path))){
    check(access.recordFinding(user))
    const audit = byId(data.audits,match[1])
    audit.findings.push({id:randomUUID(),description:required(input.description),reviewer:user.name,reviewerLogin:user.login,at})
  } else check(false,404,'Unknown operation.')
  validateRecords(data)
  return {records:data,recordId}
}
module.exports = {mutate,revision}
