const {randomUUID,createHash} = require('node:crypto')
const {isDeepStrictEqual} = require('node:util')
const {check,valid} = require('./permissions')
const {scopes} = require('./catalog-policy')
const access = require('./access')
const frm17 = require('./frm17')

const find = (rows,id)=>{
  const record = rows.find(r=>r.id===id)
  check(record,404,'Record unavailable.')
  return record
}
function text(value){
  valid(typeof value==='string' && value.length<=50000)
  return value.trim()
}
function requireValue(value,message){
  check(value,400,message)
}
function actor(user,at){
  return {by:user.name,login:user.login,submittedRole:user.role,at}
}
function projectScope(values,existing=[]){
  valid(Array.isArray(values) && values.every(s=>Object.hasOwn(scopes,s)))
  const selected = new Set(['core',...existing,...values])
  if(selected.has('maintenance')) selected.add('deployment')
  if(selected.has('deployment') || selected.has('web')) selected.add('software')
  return [...selected]
}
function project(user,data,input,at,participants){
  check(user.manager)
  const number = text(input.number)
  const customer = text(input.customer)
  const assignee = user.login?participants().find(p=>p.login===input.assigneeLogin && (p.owner || p.manager)):user
  requireValue(number && customer && assignee,'Enter the project number, customer and an active assignee.')
  check(!data.projects.some(p=>p.number.toLowerCase()===number.toLowerCase()),409,'Project number already in use.')
  const id = randomUUID()
  data.projects.push({id,number,customer,scopes:projectScope(input.scopes),assignee:assignee.name,assigneeLogin:assignee.login,
    assignedBy:user.name,assignedAt:at,references:[]})
  return id
}

// Capture source bytes atomically with the existing controlled document and evidence link.
// The approval belongs to the issued original. Importing it is not a new approval.
function reference(user,data,input,at,p,entry,source){
  check(user.manager && entry.kind==='reference')
  const evidence = find(data.evidence,input.evidenceId)
  if(evidence.formResponseId){
    const related = find(data.formResponses,evidence.formResponseId)
    check(!related.projectId || related.projectId===p.id)
  }
  let doc = data.controlledDocuments.find(d=>d.catalogId===entry.id)
  let rev = doc?.revisions.find(r=>r.digest===entry.digest)
  if(!rev){
    const {name,bytes} = source(entry)
    if(!doc){
      doc = {id:randomUUID(),catalogId:entry.id,title:entry.code+' · '+entry.title,owner:entry.owner,
        type:entry.code.includes('-STD-')?'Technical standard':'Procedure',revisions:[]}
      data.controlledDocuments.push(doc)
    }
    const previous = doc.revisions.at(-1)
    check(!previous || previous.publishedAt && previous.effective<=entry.effective,409,'Resolve the existing revision before linking.')
    const file = {id:randomUUID(),name}
    input.uploads = [{id:file.id,content:bytes.toString('base64')}]
    rev = {id:randomUUID(),file,digest:entry.digest,number:entry.revision,effective:entry.effective,
      createdBy:user.name,createdAt:at,approvedBy:entry.approvedBy,publishedAt:entry.effective,
      notes:'Controlled original · '+entry.code+' · Rev '+entry.revision+' · Review due '+entry.reviewDue}
    doc.revisions.push(rev)
  }
  evidence.revisionIds ||= []
  if(!evidence.revisionIds.includes(rev.id)) evidence.revisionIds.push(rev.id)
  check(!p.references.some(r=>r.revisionId===rev.id && r.evidenceId===evidence.id),409,'Already linked.')
  p.references.push({catalogId:entry.id,revisionId:rev.id,evidenceId:evidence.id,...actor(user,at)})
  return rev.id
}

function versionFor(data,entry,at){
  if(entry.id==='004') return find(data.templates,frm17.templateId)
  let template = data.templates.find(t=>t.catalogId===entry.id)
  if(!template){
    template = {id:'acf-source-'+entry.id,catalogId:entry.id,versions:[]}
    data.templates.push(template)
  }
  const fingerprint = createHash('sha256').update(JSON.stringify(entry)).digest('hex')
  if(template.versions.at(-1)?.fingerprint!==fingerprint){
    template.versions.push({id:randomUUID(),number:template.versions.length+1,title:entry.title,
      catalog:entry,fields:[],fingerprint,at})
  }
  return template
}
function start(user,data,input,at,p,entry,participants){
  check(!entry.held && entry.kind!=='reference',403,'This source is not available for publication or data entry.')
  check(user.manager || user.owner && entry.id!=='004')
  if(input.auditId){
    check(user.manager)
    find(data.audits,input.auditId)
  }
  if(entry.register) check(!data.formResponses.some(r=>r.projectId===p.id && r.catalogId===entry.id),
    409,'Open this project register to add another row.')
  const template = versionFor(data,entry,at)
  const r = {id:randomUUID(),catalogId:entry.id,projectId:p.id,auditId:input.auditId||null,templateId:template.id,
    versionId:template.versions.at(-1).id,startedAt:at,author:p.assignee,assignee:p.assignee,assigneeLogin:p.assigneeLogin,
    assignedBy:p.assignedBy,answers:{},submissions:[],evidenceIds:[]}
  if(entry.id==='004'){
    frm17.start(r,user,participants)
    Object.assign(r.answers,{projectNumber:p.number,customer:p.customer})
  } else {
    r.state = 'Draft'
    for(const item of entry.layout){
      if(item.kind!=='field') continue
      if(/^Project no\.$/i.test(item.label)) r.answers[item.key] = p.number
      if(item.label==='Customer') r.answers[item.key] = p.customer
    }
  }
  data.formResponses.push(r)
  return r.id
}

function cleanAnswers(entry,raw,submit,stage,previous){
  valid(raw && typeof raw==='object' && !Array.isArray(raw))
  const answers = {}
  function cell(value,options,label,required){
    const v = text(value??'')
    if(v && options) requireValue(options.includes(v),'Choose a listed value for '+label+'.')
    if(submit && required) requireValue(v,'Complete '+label+'.')
    return v
  }
  for(const part of entry.layout){
    const {key,label,choices,fixed,columns} = part
    if(!key) continue
    if(part.signoff && !(entry.id==='023' && stage && key.startsWith('f34_'))){
      answers[key] = ''
      continue
    }
    if(entry.id==='023'){
      const delivery = key.startsWith('f36_')
      if(!stage && delivery){
        requireValue(!raw[key],'Delivery starts only after approval.')
        continue
      }
      if(stage && !delivery){
        answers[key] = previous[key]
        continue
      }
      if(['f34_0','f34_1','f34_3'].includes(key)) continue
    }
    if(part.kind==='field'){
      answers[key] = cell(raw[key],choices,label,part.required)
      continue
    }
    const rows = raw[key]??(fixed?fixed.map(()=>[]):[])
    valid(Array.isArray(rows) && rows.length<=5000 && (!fixed || rows.length===fixed.length))
    answers[key] = rows.map((row,i)=>{
      valid(Array.isArray(row) && row.length<=columns.length)
      const offset = fixed?.[i].length||0
      return columns.map((name,j)=>{
        if(j<offset) return fixed[i][j]
        const required = fixed && (entry.id==='025' || choices[j] && entry.id!=='010')
        return cell(row[j],choices[j],name+' · row '+(i+1),required)
      })
    }).filter(row=>fixed || row.some(Boolean))
  }
  return answers
}
function validateSubmission(entry,a,r,data){
  const id = entry.id
  const filled = (...keys)=>keys.every(k=>a[k])
  const yes = s=>/^yes\b/i.test(s||'')
  const requireRows = (...keys)=>requireValue(keys.every(k=>a[k].some(row=>row.slice(row.length>1?1:0).some(Boolean))),
    'Complete a row in each required table.')
  if(entry.register || id==='013'){
    const tables = entry.layout.filter(x=>x.kind==='table')
    requireValue(tables.some(t=>a[t.key].length),'Add at least one row.')
    for(const table of tables) for(const row of a[table.key]){
      requireValue(row[0] && row.slice(1).some(Boolean),'Each row needs a reference and details.')
    }
  }
  if(id==='001') requireValue(a.f15_2==='Yes','Evidence of effectiveness is required. Re-analyse an ineffective action.')
  if(id==='003'){
    requireRows('t11')
    requireValue(a.f13_0,'Name the release authority.')
  }
  if(id==='007'){
    requireRows('t7')
    requireValue(yes(a.f5_0) && a.f5_0.length>3,'Confirm the NDA with its execution date before receipt.')
    if(a.t9.some(row=>row[2]==='Fail') || yes(a.f11_0))
      requireValue(yes(a.f11_0) && filled('f11_1','f11_2'),'Describe the issue and record customer notification.')
  }
  if(id==='008'){
    requireRows('t7')
    requireValue(a.t9.every(row=>row[2]!=='No' && row[3]),'Confirm clearance or documented exceptions for each location.')
    if(yes(a.f11_0)) requireValue(a.f11_1,'Record provider confirmation.')
  }
  if(id==='010') requireValue(a.t5.some(row=>row[1] || row[2]) || a.f6_0,'Record feedback or complaint details.')
  if(id==='013') requireValue(a.s0.every(row=>row[4] && row[5] && row[6]),'Enter expected, actual and execution results.')
  if(id==='014') requireValue(a.s0.every(row=>row[2] && row[6] && row[7] && (row[7]!=='Pass' || row[5])),
    'Record the defect, development and QC statuses and the QA resource for verified fixes.')
  if(id==='021') requireValue(a.f10==='Yes' && a.baseline.every(row=>row[1] && row[2]),'Confirm Done and identify each baseline item and location.')
  if(id==='023'){
    if(!r.stage){
      requireValue(a.f34_2!=='No','Record commercial agreement where required before submission.')
      if(a.f22_9==='Chargeable') requireValue(a.f34_2==='Yes' && a.f27_7,'Reference the commercial agreement for chargeable work.')
      if(a.f22_0==='Corrective') requireValue(yes(a.f22_2),'Reclassify unspecified behaviour as an enhancement.')
      if(/enhance/i.test(a.f22_0)){
        requireRows('t30')
        requireValue(yes(a.f31_0),'Record customer agreement to the acceptance criteria.')
      }
    } else requireValue(filled('f36_1','f36_2','f36_3','f36_5','f36_6','f36_7','f36_8','f36_9','f36_10','f36_11','f36_12') &&
      !['f36_8','f36_10','f36_11','f36_12'].some(k=>/^no\b/i.test(a[k])),'Complete testing, acceptance, stabilisation and closure references.')
  }
  if(id==='024'){
    const recorded = r.submissions.findLast(s=>s.evidenceId)
    for(const row of recorded?.answers.s2||[]){
      requireValue(a.s2.some(current=>current[0]===row[0]),'Keep previously assessed patches, including those marked not applicable.')
    }
    for(const row of a.s2) if(row[9]==='Not applicable') requireValue(row[10],'Record the patch assessment and reason.')
    for(const row of a.s3) if(row[11]==='Yes' || /rolled back/i.test(row[10]))
      requireValue(row[11]==='Yes' && row[12] && row[13],'Record the rollback method and NCR reference.')
    for(const row of a.s4) requireValue(row.slice(1,7).every(v=>/^\d+$/.test(v)) &&
      +row[5]<=+row[4] && +row[6]<=+row[4],'Enter monthly counts. Rollbacks and emergencies cannot exceed deployments.')
  }
  if(id==='025'){
    requireRows('t22','t31','t34')
    requireValue(a.t28.every(row=>row[2]==='Yes' && row[3]),'Every pre-deployment check needs confirmation and evidence.')
    requireValue(/^no\b/i.test(a.f37_7) || (yes(a.f37_7) && a.f37_7.length>3 && a.f44_4),
      'For irreversible changes record the compensating control and Director authorisation.')
    if(/hotfix|emergency/i.test(a.f20_5)) requireValue(filled('f41_0','f41_1','f41_2','f41_4','f41_5'),'Document the emergency route, review, risk acceptance and completion deadline.')
  }
  if(id==='026'){
    requireRows('t23','t27')
    const plans = data.formResponses.filter(x=>x.projectId===r.projectId && x.catalogId==='025' && x.state==='Approved')
    const plan = plans.find(x=>{
      const version = find(find(data.templates,x.templateId).versions,x.versionId)
      return x.answers.f20_0+' · v'+version.number===a.f20_1 && x.answers.f20_0===a.f20_0 && x.answers.f20_3===a.f20_3
    })
    requireValue(plan,'Use the authorised deployment reference and version from FRM/14.')
    r.planId = plan.id
    requireValue(a.t27.every(row=>row.slice(1).every(Boolean)) && a.t23.every(row=>row[1] && row[2] && row[3]),
      'Complete every execution and verification result.')
    if(a.f31_0==='Yes') requireValue(a.f29_0!=='Passed' && filled('f31_1','f31_3','f31_8','f31_9','f34_0','f34_4'),
      'Record failed verification, rollback verification, NCR and corrective action.')
    else requireValue(a.f29_0==='Passed' && a.t27.every(row=>row[3]==='Pass') &&
      !Object.entries(a).some(([k,v])=>k.startsWith('f28_') && v==='Fail'),'Record successful verification or a verified rollback.')
  }
  if(id==='031') for(const row of a.s0){
    requireValue(row[6] && row[16],'Record the NDA reference and status.')
    if(['Returned','Destroyed'].includes(row[16])) requireValue(row[13] && row[14] && row[15] &&
      data.formResponses.some(x=>x.projectId===r.projectId && x.catalogId==='008' && x.state==='Approved' && x.answers.f3_0===row[13]),
      'Reference a verified FRM/20, disposition date and customer confirmation before closure.')
  }
  if(id==='032') requireValue(a.s0.every(row=>row[3] && row[4] && row[9]),'Record the requirement, contract source and owner.')
}

function complete(data,r,p,entry,s,at){
  const id = randomUUID()
  const review = s.review
  r.state = review?'Approved':'Recorded'
  s.evidenceId = id
  r.evidenceIds.push(id)
  data.evidence.push({id,formResponseId:r.id,submissionId:s.id,catalogId:entry.id,projectId:p.id,
    title:`${p.number} · ${entry.code} · ${entry.title} · Entry ${r.submissions.length}`,
    url:'#checklist/'+r.id+'/'+s.id,by:s.by,login:s.login,submittedRole:s.submittedRole,at,
    notes:`Rev ${entry.revision} · Effective ${entry.effective} · Submitted by ${s.by} · ${s.at}`+
      (review?` · Approved by ${review.by} as ${review.capacity} · ${review.at}`:'')})
}
function decide(user,data,r,p,entry,s,input,at,participants){
  check(user.manager && access.review(user,s))
  valid(r.state==='Awaiting review' && !s.review && s.id===input.submissionId)
  const comments = text(input.comments||'')
  const {decision} = input
  const proceed = entry.id==='023' && !r.stage
  valid(['Returned','Approved',...(proceed?['Approved with conditions','Deferred','Rejected']:[])].includes(decision))
  requireValue(decision==='Approved' || comments,'Record conditions, comments or the reason for return.')
  requireValue(decision==='Returned' || input.confirmed===true,'Confirm authority and all applicable supporting sign-offs.')
  const capacity = s.authority
  s.review = {decision:decision.startsWith('Approved')?'Accepted':'Returned',outcome:decision,capacity,comments,...actor(user,at)}
  const signature = user.name+' · '+at
  if(proceed){
    Object.assign(r.answers,{f34_0:decision,f34_1:comments,f34_3:signature})
  } else if(decision==='Approved'){
    for(const part of entry.layout.filter(f=>f.signoff && !f.key.startsWith('f34_'))){
      r.answers[part.key] = part.key==='date'?at.slice(0,10):signature
    }
  }
  s.review.answers = structuredClone(r.answers)
  if(decision==='Returned' || decision==='Deferred' || decision==='Rejected'){
    r.state = decision
    return
  }
  if(proceed){
    r.stage = 'Delivery'
    r.state = 'Approved to proceed'
    return
  }
  if(entry.id==='003'){
    const roster = participants().filter(p=>p.manager)
    r.authorities = [r.answers.f13_0,r.answers.f13_1].filter(Boolean).map(label=>{
      const person = roster.find(p=>p.name===label.split(/[,·(]| — | - /)[0].trim())
      requireValue(person,'Enter the active Manager’s full name before the role in FRM/16.')
      return {login:person.login,name:person.name}
    })
  }
  complete(data,r,p,entry,s,at)
}

module.exports = function projectRecords(user,data,input,at,participants,{entries,source}){
  const {task} = input
  if(task==='project') return project(user,data,input,at,participants)
  const p = find(data.projects,input.projectId)
  check(access.project(user,p))
  if(task==='extend'){
    check(user.manager)
    const previous = p.scopes
    p.scopes = projectScope(input.scopes,previous)
    p.extensions ||= []
    p.extensions.push({...actor(user,at),added:p.scopes.filter(scope=>!previous.includes(scope))})
    return p.id
  }
  if(task==='start' || task==='reference'){
    const entry = find(entries,input.catalogId)
    check(access.applies(p,entry))
    return task==='reference'?reference(user,data,input,at,p,entry,source):start(user,data,input,at,p,entry,participants)
  }
  const r = find(data.formResponses,input.responseId)
  check(r.projectId===p.id && r.catalogId && r.catalogId!=='004')
  const entry = find(find(data.templates,r.templateId).versions,r.versionId).catalog
  check(entry && !entry.held && entry.id===r.catalogId && input.versionId===r.versionId)
  const latest = r.submissions.at(-1)
  if(task==='review') return decide(user,data,r,p,entry,latest,input,at,participants)
  check(access.checklist(user,r))
  if(task==='update'){
    valid(entry.register && ['Recorded','Approved'].includes(r.state))
    r.state = 'Draft'
    return r.id
  }
  valid(['draft','submit'].includes(task) && ['Draft','Approved to proceed','Returned','Deferred'].includes(r.state))
  const answers = cleanAnswers(entry,input.answers,task==='submit',r.stage,r.answers)
  for(const part of entry.layout.filter(f=>f.kind==='field' && /^Project no\.$/i.test(f.label))){
    check(!answers[part.key] || answers[part.key]===p.number,400,'The assigned project cannot change.')
    answers[part.key] = p.number
  }
  if(task==='submit') validateSubmission(entry,answers,r,data)
  r.answers = answers
  if(task==='submit'){
    let authority = r.stage?'Project Manager':entry.authority
    if(entry.id==='024' && isDeepStrictEqual(answers.s4,r.submissions.findLast(s=>s.evidenceId)?.answers.s4||[])) authority = ''
    const s = {id:randomUUID(),versionId:r.versionId,stage:r.stage,answers:structuredClone(answers),authority,...actor(user,at)}
    r.submissions.push(s)
    if(authority) r.state = 'Awaiting review'
    else complete(data,r,p,entry,s,at)
  }
  return r.id
}
