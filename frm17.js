const {randomUUID} = require('node:crypto')
const {check,valid,visibleRecords} = require('./permissions')
const access = require('./access')

// Source: ACF-QMS-FRM-17_Deliverable_Checking_Release.docx, header and tables 1–2.
// The source revision, digital form version and deliverable revision are independent.
const templateId = 'acf-qms-frm-17'
const criteria = [
  "Customer's stated inputs",
  'Specified standards',
  'Customer template / format',
  'Customer-specific flowed requirements (REG/12)',
  'Produced on required tool version',
  'Deliverable set complete',
  'Acceptance criteria met'
]
const fields = [
  ['projectNumber','Project no.'],
  ['customer','Customer'],
  ['deliverableNumber','Deliverable no.'],
  ['deliverableTitle','Deliverable title'],
  ['deliverableRevision','Deliverable revision'],
  ['deliverableAuthor','Author'],
  ['submittedForCheck','Date submitted for checking','date']
].map(([id,label,type='text'])=>({id,label,type,required:true,source:true}))
for(const [i,criterion] of criteria.entries()){
  const row = i+1
  const prefix = `${row}. ${criterion} · `
  fields.push(
    {id:`row${row}Evidence`,row,label:prefix+'Evidence / reference',type:'evidence',required:true,source:true},
    {id:`row${row}Result`,row,label:prefix+'Result',type:'choice',choices:['Conforms','Does not conform'],required:true,source:true},
    {id:`row${row}Initials`,row,label:prefix+'Checker initials',type:'text',required:false,source:true}
  )
}

const source = {
  title:'Deliverable Checking & Release',documentCode:'ACF/QMS/FRM/17',
  documentRevision:'2.0',documentDate:'2026-09-18',criteria,fields
}

// Existing databases and browser imports gain the form without resetting the
// workspace version. The next write persists the complete template snapshot.
function ensureTemplate(data){
  if(data.templates.some(t=>t.id===templateId)) return
  data.templates.push({id:templateId,versions:[{...source,id:templateId+'-rev-2-0-v1',number:1}]})
}

function start(response,user,participants){
  check(user.manager)
  if(user.login){
    const owner = participants().find(p=>p.name===response.assignee && (p.manager || p.owner))
    check(owner,400,'Choose an active Project Owner or Manager as the assignee.')
    response.assigneeLogin = owner.login
  }
  response.answers.deliverableAuthor = response.assignee
}

function submit(response,submission,user,participants){
  check(user.login && (user.owner || user.manager),403,'Sign in to submit a deliverable for checking.')
  const author = participants().find(p=>p.name===submission.answers.deliverableAuthor)
  check(author,400,'Enter the exact full name of the active account that authored the deliverable.')
  response.assigneeLogin ||= user.login
  Object.assign(submission,{id:randomUUID(),authorLogin:author.login,versionId:response.versionId,
    deliverableRevision:submission.answers.deliverableRevision,assignments:[]})
}

function checkAttempt(response,attempt,input){
  check(attempt?.authorLogin && attempt.login && !response.release,400,'A signed submission is required.')
  check(input.submissionId===attempt.id && input.versionId===attempt.versionId &&
    attempt.versionId===response.versionId && input.deliverableRevision===attempt.deliverableRevision &&
    attempt.deliverableRevision===attempt.answers.deliverableRevision,400,
    'The submission, form version and deliverable revision must match the current check.')
}

function decide(user,data,response,version,task,input,at,participants){
  const attempt = response.submissions.at(-1)
  if(task==='check') check(access.checkDelivery(user,attempt))
  else check(user.manager && user.login)
  checkAttempt(response,attempt,input)
  if(task==='assign-checker'){
    valid(!attempt.review)
    const checker = participants().find(p=>p.login===input.checkerLogin)
    check(checker && access.independent(checker,attempt),403,'Assign an independent reviewer with an active account.')
    check(input.competenceConfirmed===true,400,'Confirm checker competence against REG/10.')
    attempt.assignments.push({login:checker.login,name:checker.name,role:checker.role,
      competenceConfirmed:true,competenceReference:String(input.competenceReference||'').trim(),
      by:user.name,assignedLogin:user.login,at})
    return
  }
  if(task==='check'){
    const answers = {...attempt.answers}
    const available = new Set(visibleRecords(data,user).evidence.map(e=>e.id))
    let conforms = true
    for(const field of version.fields.filter(f=>f.row)){
      const value = input.answers[field.id] ?? ''
      valid(typeof value==='string')
      if(field.type==='choice'){
        valid(field.choices.includes(value))
        if(value!=='Conforms') conforms = false
      }
      if(field.type==='evidence') check(available.has(value),400,'Select accessible evidence for every row.')
      answers[field.id] = value.trim()
    }
    const result = conforms?'Conforms':'Does not conform'
    check(input.result===result,400,'The overall result must agree with all seven checks.')
    const comments = String(input.findings||'').trim()
    check(conforms || comments,400,'Record the findings before returning the deliverable.')
    attempt.review = {answers,result,decision:conforms?'Accepted':'Returned',comments,
      by:user.name,login:user.login,role:user.role,at,deliverableRevision:attempt.deliverableRevision}
    response.answers = {...answers}
    return
  }

  check(access.releaseDelivery(user,response,data),403,'A conforming check and independent FRM/16 release authority are required.')
  const review = attempt.review
  const assignment = attempt.assignments.at(-1)
  valid(assignment?.competenceConfirmed && assignment.login===review.login &&
    review.login!==attempt.authorLogin && review.login!==attempt.login &&
    review.deliverableRevision===attempt.deliverableRevision &&
    review.answers.deliverableRevision===attempt.deliverableRevision &&
    response.answers.deliverableRevision===attempt.deliverableRevision)
  check(input.authorityConfirmed===true,400,'Confirm release authority under FRM/16.')
  const {projectNumber,deliverableNumber,deliverableTitle,deliverableRevision} = attempt.answers
  const id = randomUUID()
  response.release = {submissionId:attempt.id,versionId:version.id,projectNumber,deliverableNumber,deliverableRevision,
    evidenceId:id,by:user.name,login:user.login,role:user.role,at,authorityConfirmed:true,
    planId:access.releasePlan(data,response)?.id,method:String(input.method||'').trim(),
    concession:String(input.concession||'').trim()}
  check(!input.releasedUnderConcession || response.release.concession,400,'Record customer authorisation and date for the concession.')
  data.evidence.push({id,formResponseId:response.id,submissionId:attempt.id,
    title:`${projectNumber} · ${deliverableNumber} · Rev ${deliverableRevision} · ${deliverableTitle}`,
    url:'#checklist/'+response.id,by:user.name,login:user.login,submittedRole:user.role,at,
    notes:`${version.documentCode} · Rev ${version.documentRevision} · Form v${version.number}. Checked by ${review.by} on ${review.at}. Release authorized by ${user.name} on ${at}.`})
  return id
}

module.exports = {templateId,ensureTemplate,start,submit,decide}
