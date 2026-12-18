const access = require('./access')
const {timingSafeEqual,createHash} = require('node:crypto')

function check(condition,status=403,message='You do not have permission for this operation.'){
  if(!condition) throw Object.assign(new Error(message),{status})
}
const valid = condition=>check(condition,400,'Invalid record or workflow state.')
const sameSecret = (a,b)=>{
  const hash = value=>createHash('sha256').update(value).digest()
  return typeof a==='string' && typeof b==='string' && !!b && timingSafeEqual(hash(a),hash(b))
}

const {randomBytes,scryptSync} = require('node:crypto')
const roles = ['Admin','Manager','Project Owner']
const legacy = ['Auditor','Reviewer','Viewer']
const normalize = role=>role==='Quality manager'?'Manager':role==='Process owner'?'Project Owner':role

function directory(db){
  const users = new Map(Object.entries(JSON.parse(process.env.ISO_WORKSPACE_USERS ?? '{}')))
  for(const [login,entry] of db.accounts()){
    if(entry.local) users.set(login,entry)
    else if(users.get(login)?.name===entry.name) users.set(login,{...users.get(login),...entry})
  }
  return users
}

function roleFlags(account){
  const role = normalize(account.role)
  const manager = role==='Manager'
  const review = manager || role==='Reviewer' || (role==='Auditor' && account.reviewer===true)
  return {role,manager,review,owner:role==='Project Owner'}
}

// Use the same directory as sign-in. Only Managers receive the assignment list.
function participants(db){
  const users = [...directory(db)]
  return users.filter(([login,u])=>login && !u.disabled && u.name?.trim() &&
    users.filter(([,other])=>other.name?.trim()===u.name.trim()).length===1 &&
    [...roles,...legacy].includes(normalize(u.role)))
    .map(([login,u])=>({login,name:u.name.trim(),...roleFlags(u)}))
}

function identity(req,db){
  const users = directory(db)
  let account,login
  if(process.env.ISO_WORKSPACE_USERS!==undefined || users.size){
    const basic = /^Basic (.+)$/i.exec(req.headers.authorization||'')
    const raw = basic?Buffer.from(basic[1],'base64').toString():''
    const colon = raw.indexOf(':')
    login = raw.slice(0,colon)
    account = colon>0 && users.get(login)
    const secret = raw.slice(colon+1)
    const authenticated = account && (account.local?
      sameSecret(scryptSync(secret,account.salt,32).toString('hex'),account.hash):sameSecret(secret,account.password))
    check(authenticated && !account.disabled,401,'Sign in to this workspace.')
    check([...users.values()].filter(u=>u.name?.trim()===account.name?.trim()).length===1)
  } else {
    account = {name:process.env.ISO_WORKSPACE_USER ?? 'Maya Rao',role:process.env.ISO_WORKSPACE_ROLE ?? 'Manager'}
  }
  const {role,manager,owner,review} = roleFlags(account)
  const name = account.name?.trim()
  check(name && (roles.includes(role) || legacy.includes(role)))
  const admin = role==='Admin'
  return {name,role,login,admin,manager,owner,review,complete:manager || role==='Auditor',documents:manager || role==='Reviewer',
    canRecordOutcome:manager,requiresKey:Boolean(process.env.ISO_OUTCOME_KEY),settings:db.settings()}
}

function administration(db,user,input){
  check(user.admin)
  const users = directory(db)
  if(input){
    const {task,login,role} = input
    if(task==='settings'){
      const {company,workspace} = input
      valid([company,workspace].every(v=>typeof v==='string' && v.trim() && v.length<=100))
      db.saveSettings({company:company.trim(),workspace:workspace.trim()})
    } else if(task==='create'){
      valid(typeof login==='string' && /^[a-zA-Z0-9._-]{1,80}$/.test(login) && roles.includes(role))
      check(users.size || role==='Admin',400,'Create the first Admin sign-in before adding other accounts.')
      const name = input.name?.trim()
      valid(name && typeof input.password==='string' && input.password.length>=12)
      check(!users.has(login) && ![...users.values()].some(u=>u.name.trim()===name),409,'This login or name is already in use.')
      const salt = randomBytes(16).toString('hex')
      db.saveAccount(login,{local:true,name,role,salt,hash:scryptSync(input.password,salt,32).toString('hex')})
    } else {
      valid(task==='update' && users.has(login) && typeof input.disabled==='boolean')
      check(login!==user.login,403,'Another Admin must change your account.')
      const current = users.get(login)
      valid(roles.includes(role) || role===normalize(current.role))
      check(role===normalize(current.role) || roles.includes(normalize(current.role)) || input.confirmMapping===true,
        409,'Review this legacy role and confirm its replacement first.')
      const entry = current.local?current:{name:current.name}
      db.saveAccount(login,{...entry,role,disabled:input.disabled})
    }
  }
  const accounts = [...directory(db)].map(([login,a])=>({login,name:a.name,role:normalize(a.role),
    legacy:!roles.includes(normalize(a.role)),reviewer:a.role==='Auditor' && !!a.reviewer,disabled:!!a.disabled,self:login===user.login}))
  return {accounts,settings:db.settings(),roles}
}

function checkOutcome(req,user){
  const key = req.headers['x-outcome-key'] || /^Bearer (.+)$/.exec(req.headers.authorization||'')?.[1]
  check(user.manager && (!user.requiresKey || sameSecret(key,process.env.ISO_OUTCOME_KEY)))
}

const empty = ()=>({requirements:[],evidence:[],links:[],gaps:[],audits:[],correctiveActions:[],
  certificateHistory:[],outcomes:[],templates:[],formResponses:[],managementReviews:[],controlledDocuments:[],projects:[]})

function visibleRecords(data,user){
  if(user.manager || user.admin) return data
  const view = empty()
  if(user.owner){
    view.projects = data.projects.filter(p=>access.project(user,p))
    const assigned = record=>access.work(user,record)
    const actions = view.correctiveActions = data.correctiveActions.filter(assigned)
    const gaps = view.gaps = data.gaps.filter(assigned)
    const responses = view.formResponses = data.formResponses.filter(r=>access.checklist(user,r))
    view.templates = data.templates.map(t=>({id:t.id,versions:t.versions.filter(v=>
      responses.some(r=>r.templateId===t.id && r.versionId===v.id) ||
      (view.projects.length && t.id==='acf-qms-frm-17' && v===t.versions.at(-1)))})).filter(t=>t.versions.length)
    view.audits = data.audits.filter(a=>actions.some(x=>x.auditId===a.id) || responses.some(r=>r.auditId===a.id)).map(a=>({
      ...a,findings:a.findings.filter(f=>actions.some(x=>x.findingId===f.id))
    }))
    view.managementReviews = data.managementReviews.filter(r=>actions.some(a=>a.reviewId===r.id))
      .map(r=>({id:r.id,date:(r.snapshot||r).date,decisions:''}))
    view.requirements = data.requirements.filter(r=>gaps.some(g=>g.requirementId===r.id))
    const evidence = new Set(gaps.map(g=>g.evidenceId))
    for(const item of [...gaps,...actions]) for(const s of item.submissions) evidence.add(s.evidenceId)
    for(const response of responses){
      if(response.release) evidence.add(response.release.evidenceId)
      const fields = view.templates.find(t=>t.id===response.templateId).versions.find(v=>v.id===response.versionId).fields
      for(const field of fields.filter(f=>f.type==='evidence')){
        evidence.add(response.answers[field.id])
        for(const s of response.submissions){
          evidence.add(s.answers[field.id])
          if(s.review?.answers) evidence.add(s.review.answers[field.id])
        }
      }
      for(const id of response.evidenceIds||[]) evidence.add(id)
    }
    view.evidence = data.evidence.filter(e=>evidence.has(e.id))
    const ids = new Set(view.evidence.flatMap(e=>e.revisionIds||[]))
    for(const project of view.projects) for(const ref of project.references) ids.add(ref.revisionId)
    view.controlledDocuments = data.controlledDocuments.map(d=>({...d,
      revisions:d.revisions.filter(r=>r.publishedAt && ids.has(r.id))
    })).filter(d=>d.revisions.length)
    return view
  }
  if(data.certificate){
    const {document,...publicCertificate} = data.certificate
    view.certificate = publicCertificate
  }
  if(user.role!=='Viewer'){
    for(const key of ['audits','correctiveActions','transition','gaps','requirements','links','evidence']){
      if(data[key]) view[key] = data[key]
    }
    view.certificateHistory = data.certificateHistory.map(({document,...c})=>c)
    view.managementReviews = data.managementReviews.map(r=>({id:r.id,date:(r.snapshot||r).date,decisions:''}))
    view.templates = data.templates.filter(t=>t.versions.length).map(({draft,...t})=>t)
    view.formResponses = data.formResponses.filter(r=>r.author===user.name || r.submissions.length)
      .map(r=>r.author===user.name?r:{...r,answers:r.submissions.at(-1).review?.answers || r.submissions.at(-1).answers})
  }
  if(user.documents) view.controlledDocuments = data.controlledDocuments
  else if(user.role==='Auditor'){
    view.controlledDocuments = data.controlledDocuments.map(d=>({...d,revisions:d.revisions.filter(r=>r.publishedAt)}))
      .filter(d=>d.revisions.length)
  }
  return view
}

function attachments(data){
  const files = new Map()
  const add = file=>{if(file) files.set(file.id,file.name)}
  for(const doc of data.controlledDocuments) for(const rev of doc.revisions) add(rev.file)
  for(const outcome of data.outcomes){ add(outcome.document); add(outcome.certificate?.document) }
  for(const cert of [data.certificate,...data.certificateHistory]) add(cert?.document)
  return files
}

module.exports = {administration,check,valid,identity,participants,checkOutcome,empty,visibleRecords,attachments,roleFlags}
