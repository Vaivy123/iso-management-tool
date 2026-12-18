const assert = require('node:assert/strict')
const {randomUUID} = require('node:crypto')

async function verifyPermissions(browser,url){
  const users = {
    manager:{name:'Maya Rao',role:'Quality manager'},
    independent:{name:'Lena Roy',role:'Manager'},
    authority:{name:'Alex Kim',role:'Manager'},
    admin:{name:'Ash Park',role:'Admin'},
    auditor:{name:'Drew Lee',role:'Auditor'},
    owner:{name:'Dev Patel',role:'Project Owner'},
    reviewer:{name:'Sam Roy',role:'Reviewer'},
    other:{name:'Sunil Rao',role:'Process owner'},
    delegated:{name:'Ann Lee',role:'Auditor',reviewer:true},
    unknown:{name:'No access',role:'Unknown'}
  }
  for(const user of Object.values(users)) user.password = randomUUID()
  process.env.ISO_WORKSPACE_USERS = JSON.stringify(users)
  let version = 0
  const pages = []
  async function request(login,path,status,input){
    const headers = {}
    if(login) headers.Authorization = 'Basic '+Buffer.from(login+':'+users[login].password).toString('base64')
    const options = {headers}
    if(input){
      headers['Content-Type'] = 'application/json'
      options.method = 'POST'
      options.body = JSON.stringify({version,...input})
    }
    const res = await fetch(url+'/api/'+path,options)
    assert.equal(res.status,status,login+' '+path+' got '+res.status+' instead of '+status)
    if(status!==200) return
    if(path.startsWith('files/')) return res.text()
    const result = await res.json()
    if(result.version!==undefined) version = result.version
    return result
  }
  async function browserAs(login,route){
    const page = await browser.newPage({httpCredentials:{username:login,password:users[login].password}})
    pages.push(page)
    page.setDefaultTimeout(5000)
    await page.goto(url+'/#'+route)
    return page
  }
  try {
    await request(null,'workspace',401)
    await request('unknown','workspace',403)
    const original = {id:'original',title:'Original ticket',url:'https://example.com/ticket',notes:''}
    const privateRecord = {id:'private',title:'Other audit evidence',url:'https://example.com/other',notes:''}
    const action = {id:'assigned',auditId:'audit',findingId:'finding',description:'Capture release approval',
      owner:'Dev Patel',due:'2027-01-01',submissions:[]}
    const other = {...action,id:'other',owner:'Sunil Rao',description:'Other task',
      findingId:'other-finding'}
    const audit = {id:'audit',scope:'Release control',purpose:'Internal review',type:'Internal',
      owner:'Maya Rao',date:'2027-01-02',status:'In progress',findings:[
        {id:'finding',description:'Missing approval',reviewer:'Sam Roy',at:new Date().toISOString()},
        {id:'other-finding',description:'Different finding',reviewer:'Sam Roy',at:new Date().toISOString()}
      ]}
    const gap = {id:'gap',owner:'Dev Patel',requirementId:'req',evidenceId:'original',description:'Missing release date',
      correctiveAction:'Add the date',due:action.due,submissions:[]}
    const changes = {audits:[audit],correctiveActions:[action,other],gaps:[gap],evidence:[original,privateRecord],
      requirements:[{id:'req',edition:'ISO 9001:2026',clause:'8.6',description:'Release',owner:'Dev Patel'}],
      links:[{requirementId:'req',evidenceId:'original',decision:'Needs follow-up',reviewerNotes:'Missing date'},
        {requirementId:'req',evidenceId:'private',decision:'Pending',reviewerNotes:''}],
      templates:[{id:'template',versions:[{id:'version',number:1,title:'Audit checks',fields:[{id:'note',label:'Inspection note',type:'text'},{id:'proof',type:'evidence',label:'Photo'}]}]}]}
    // Historical decisions may be loaded only in the empty local migration workspace.
    await request('manager','import',403,{records:changes})
    delete process.env.ISO_WORKSPACE_USERS
    await request(null,'import',200,{records:changes})
    process.env.ISO_WORKSPACE_USERS = JSON.stringify(users)
    await request('manager','workspace',403,{changes:{templates:[]}})
    await request('manager','workspace',400,{changes:{audits:[{...audit,findings:[]}]}})
    const firstFile = {id:randomUUID(),name:'v1.txt'}
    const fileData = file=>[{id:file.id,content:Buffer.from(file.name).toString('base64')}]
    const first = await request('manager','documents',200,{type:'Procedure',title:'Release SOP',owner:'Maya Rao',
      file:firstFile,uploads:fileData(firstFile)})
    const v1 = first.records.controlledDocuments[0].revisions[0].id
    const beforeDraftChange = await request('manager','workspace',200)
    await request('independent','documents',403,{docId:first.recordId,revisionId:v1,assignee:'Lena Roy',url:original.url})
    await request('independent','revisions/'+v1+'/submit',403,{})
    await request('owner','revisions/'+v1+'/assign',403,{assignee:'Dev Patel'})
    assert.deepEqual(await request('manager','workspace',200),beforeDraftChange)
    const otherManager = await browserAs('independent','document/'+first.recordId)
    assert.equal(await otherManager.getByRole('button',{name:'Edit draft'}).count(),0)
    assert.equal(await otherManager.getByRole('button',{name:'Submit for approval'}).count(),0)
    await otherManager.getByRole('button',{name:'Save assignment'}).waitFor()
    await request('manager','revisions/'+v1+'/submit',200,{})
    await request('auditor','revisions/'+v1,404)
    await request('owner','revisions/'+v1+'/approve',403,{})
    await request('auditor','revisions/'+v1+'/approve',403,{})
    for(const who of ['reviewer','admin','manager']) await request(who,'revisions/'+v1+'/approve',403,{})
    await request('independent','revisions/'+v1+'/approve',200,{approvedBy:'Someone else'})
    await request('admin','revisions/'+v1+'/publish',403,{effective:'2026-01-01'})
    await request('manager','revisions/'+v1+'/publish',200,{effective:'2026-01-01'})
    await request('manager','revisions/'+v1+'/link',200,{evidenceId:'original'})
    const secondFile = {id:randomUUID(),name:'v2.txt'}
    const second = await request('manager','documents',200,{docId:first.recordId,file:secondFile,uploads:fileData(secondFile)})
    const v2 = second.records.controlledDocuments[0].revisions[1].id
    await request('manager','revisions/'+v2+'/submit',200,{})
    await request('independent','revisions/'+v2+'/approve',200,{})
    await request('manager','revisions/'+v2+'/publish',200,{effective:'2026-02-01'})
    await request('manager','revisions/'+v2+'/link',200,{evidenceId:'private'})
    assert.equal((await request('owner','revisions/'+v1,200)).approvedBy,'Lena Roy')
    assert.equal(await request('owner','files/'+firstFile.id,200),'v1.txt')
    await request('owner','files/'+secondFile.id,404)
    await request('owner','revisions/'+v2,404)
    await request('other','files/'+firstFile.id,404)
    await request('owner','evidence/private',404)
    await request('owner','evidence/original',200)
    await request('manager','gaps/gap/assign',200,{owner:'Sunil Rao'})
    await request('owner','files/'+firstFile.id,404)
    await request('owner','revisions/'+v1,404)
    await request('owner','evidence/original',404)
    await request('owner','gaps/gap/evidence',403,{title:'No longer assigned',url:original.url})
    assert.equal(await request('other','files/'+firstFile.id,200),'v1.txt')
    await request('manager','gaps/gap/assign',200,{owner:'Dev Patel'})
    const scoped = await request('owner','workspace',200)
    assert.deepEqual(scoped.records.correctiveActions,[action])
    assert.deepEqual(scoped.records.audits[0].findings,[audit.findings[0]])
    assert.doesNotMatch(JSON.stringify(scoped),/Other audit evidence|v2.txt|Other task/)
    await request('auditor','evidence/private',200)
    await request('auditor','revisions/'+v2,200)
    await request('auditor','files/'+secondFile.id,200)
    for(const user of ['owner','auditor','reviewer','admin']){
      await request(user,'audits/audit/pack',403,{keys:['evidence-private']})
      await request(user,'workspace',403,{changes:{correctiveActions:[]}})
      await request(user,'import',403,{records:changes})
    }
    await request('manager','audits/audit/pack',200,{keys:['findings-finding']})
    await request('owner','actions/other/evidence',403,{title:'Wrong owner',url:original.url})
    await request('other','actions/assigned/evidence',403,{owner:'Dev Patel',evidenceId:'original'})
    await request('owner','actions/assigned/evidence',403,{evidenceId:'private'})
    await request('owner','evidence/original/review',403,{requirementId:'req',decision:'Accepted'})
    await request('auditor','evidence/original/review',403,{requirementId:'req',decision:'Accepted'})
    await request('reviewer','evidence/original/review',403,{requirementId:'req',decision:'Accepted'})
    await request('reviewer','evidence/private/review',200,{requirementId:'req',decision:'Accepted'})
    await request('owner','checklists',403,{templateId:'template',auditId:'audit'})
    const response = await request('auditor','checklists',200,{templateId:'template',auditId:'audit'})
    await request('auditor','checklists/'+response.recordId+'/submit',200,{answers:{}})
    for(const user of ['owner','auditor']){
      await request(user,'checklists/'+response.recordId+'/review',403,{decision:'Accepted'})
    }
    await request('reviewer','checklists/'+response.recordId+'/review',200,{decision:'Accepted'})
    await request('owner','gaps/gap/evidence',200,{title:'Corrected ticket',url:'https://example.com/new'})
    await request('owner','gaps/gap/review',403,{decision:'Verified'})
    await request('delegated','gaps/gap/review',200,{decision:'Verified'})

    // Real account sessions and direct HTTP decisions use the same persisted record.
    const owner = await browserAs('owner','home')
    assert.equal(await owner.locator('h1').innerText(),'My actions')
    assert.deepEqual(await owner.locator('nav button').allTextContents(),['My actions'])
    await owner.goto(url+'/#audit-pack/audit')
    await owner.reload()
    assert.equal(await owner.locator('h1').innerText(),'My actions')
    assert.doesNotMatch(await owner.locator('main').innerText(),/Other task|Other audit evidence/)
    await owner.getByRole('button',{name:'Submit evidence'}).click()
    await owner.getByLabel('Progress update').fill('Evidence collected')
    await owner.getByRole('button',{name:'Save update'}).click()
    await owner.getByText('Evidence collected').waitFor()
    await owner.locator('[name=title]').fill('Signed release ticket')
    await owner.locator('[name=url]').fill('https://example.com/signed')
    await owner.getByRole('button',{name:'Submit for review'}).click()
    await owner.getByText('Awaiting verification',{exact:true}).waitFor()
    const pending = await request('manager','workspace',200)
    const submission = pending.records.correctiveActions[0].submissions[0]
    assert.equal(submission.by,'Dev Patel')
    assert.equal(submission.review,undefined)
    await request('owner','actions/assigned/review',403,{decision:'Verified',reviewer:'Sam Roy',role:'Reviewer'})
    await request('auditor','actions/assigned/review',403,{decision:'Verified'})
    await request('admin','admin',200,{task:'update',login:'owner',role:'Manager',disabled:false})
    await request('owner','actions/assigned/review',403,{decision:'Verified',by:'Sam Roy',login:'reviewer'})
    await request('owner','actions/assigned/review',403,{decision:'Returned',comments:'Self-return'})
    await owner.goto(url+'/#action/assigned')
    await owner.reload()
    assert.match(await owner.locator('footer').innerText(),/Manager/)
    assert.equal(await owner.locator('#follow-up form').count(),0)
    await request('admin','admin',200,{task:'update',login:'owner',role:'Project Owner',disabled:false})
    await request('owner','audits/audit/pack',403,{keys:[]})
    await owner.goto(url)
    assert.deepEqual(await request('manager','workspace',200),pending)
    await owner.reload()
    await owner.getByText('Awaiting verification',{exact:true}).waitFor()
    await owner.getByRole('button',{name:'View action'}).click()
    assert.equal(await owner.getByRole('button',{name:'Verify and close action'}).count(),0)
    const reviewer = await browserAs('reviewer','action/assigned')
    assert.equal(await reviewer.locator('[name=reviewer]').inputValue(),'Sam Roy')
    await reviewer.locator('[name=comments]').fill('Checked the signature')
    await reviewer.getByRole('button',{name:'Verify and close action'}).click()
    await reviewer.waitForURL(url+'/#audit/audit')
    const verified = await request('manager','workspace',200)
    const decision = verified.records.correctiveActions[0].submissions[0].review
    assert.equal(decision.decision,'Verified')
    assert.equal(decision.by,'Sam Roy')
    assert.equal(decision.login,'reviewer')
    assert.equal(decision.comments,'Checked the signature')
    assert.equal(verified.version,pending.version+1)
    await owner.reload()
    await owner.getByText('Verified and closed by Sam Roy',{exact:false}).waitFor()
    await request('reviewer','actions/assigned/review',400,{decision:'Returned',comments:'Late change'})
    await request('manager','workspace',400,{changes:{correctiveActions:[action,other]}})
    assert.deepEqual(await request('manager','workspace',200),verified)
    console.log('Assigned evidence submitted. Owner and auditor direct approvals denied (403), version and status unchanged. Reviewer verified and owner saw closure after reload.')
    const adminPage = await browserAs('admin','audit/audit')
    assert.equal(await adminPage.getByRole('button',{name:'Audit Pack'}).count(),0)
    assert.equal(await adminPage.getByRole('button',{name:'Edit audit'}).count(),0)
    assert.equal(await adminPage.getByRole('button',{name:'Record finding'}).count(),0)
    assert.equal(await adminPage.getByRole('button',{name:'Start checklist'}).count(),0)
    await request('admin','audits/audit/findings',403,{description:'Unapproved finding'})
    await request('admin','workspace',403,{changes:{managementReviews:[{id:'bad',snapshot:{}}]}})
    assert.ok((await adminPage.locator('main').innerText()).includes('Capture release approval'))
    await request('admin','evidence/private',200)
    await request('admin','files/'+secondFile.id,200)
    await request('admin','actions/assigned/review',403,{decision:'Verified'})
    await request('admin','evidence/original/review',403,{decision:'Accepted',requirementId:'req'})
    await request('admin','workspace',403,{changes:{templates:[]}})
    for(const who of ['manager','owner','auditor','reviewer']){
      await request(who,'admin',403)
      await request(who,'admin',403,{task:'settings',workspace:'Unauthorised',company:'Elsewhere'})
    }
    const directory = await request('admin','admin',200)
    assert.equal(directory.accounts.find(a=>a.login==='manager').role,'Manager')
    assert.equal(directory.accounts.find(a=>a.login==='other').role,'Project Owner')
    assert.ok(directory.accounts.find(a=>a.login==='reviewer').legacy)
    assert.doesNotMatch(JSON.stringify(directory),/password|hash|salt/)
    await request('admin','admin',409,{task:'update',login:'reviewer',role:'Manager',disabled:false})
    await request('admin','admin',403,{task:'update',login:'admin',role:'Manager',disabled:false})
    await adminPage.getByRole('button',{name:'Administration'}).click()
    const create = adminPage.locator('.admin-create')
    await create.locator('[name=login]').fill('staff')
    await create.locator('[name=name]').fill('New user')
    const secret = randomUUID()
    await create.locator('[name=password]').fill(secret)
    await create.getByRole('button',{name:'Create account'}).click()
    await adminPage.locator('.account-row').filter({hasText:'New user'}).waitFor()
    users.staff = {password:secret}
    assert.equal((await request('staff','workspace',200)).records.audits.length,0)
    await request('admin','admin',200,{task:'update',login:'staff',role:'Manager',disabled:false})
    assert.equal((await request('staff','workspace',200)).records.audits.length,1)
    await request('admin','admin',200,{task:'update',login:'staff',role:'Manager',disabled:true})
    await request('staff','workspace',401)
    await adminPage.locator('[name=company]').fill('Northline Quality')
    await adminPage.getByRole('button',{name:'Save settings'}).click()
    await adminPage.getByText('Workspace settings saved.').waitFor()
    await adminPage.reload()
    assert.equal(await adminPage.locator('#workspace-company').innerText(),'Northline Quality')
    assert.deepEqual(await request('manager','workspace',200),verified)
    console.log('Admin account creation, role changes, deactivation, settings and company reads passed. Admin operational writes, publishing, reviews and exports denied. Legacy roles preserved.')

    // A Manager must be assigned and cannot decide on their own submission.
    await request('manager','actions/other/evidence',403,{evidenceId:original.id})
    await request('owner','actions/other/progress',403,{note:'Not assigned'})
    await request('owner','actions/other/assign',403,{owner:'Dev Patel'})
    await request('manager','actions/other/assign',200,{owner:'Maya Rao'})
    await request('manager','actions/other/evidence',200,{evidenceId:original.id,by:'Another person'})
    await request('manager','actions/other/assign',400,{owner:'Lena Roy'})
    const managerPending = await request('manager','workspace',200)
    for(const who of ['admin','manager','reviewer','delegated','owner']){
      await request(who,'actions/other/review',403,{decision:'Verified'})
    }
    assert.deepEqual(await request('manager','workspace',200),managerPending)
    const accepted = await request('independent','actions/other/review',200,{decision:'Verified'})
    assert.equal(accepted.records.correctiveActions[1].submissions[0].review.by,'Lena Roy')
    const assignedGap = {...gap,id:'next-gap'}
    await request('manager','workspace',400,{changes:{gaps:[...accepted.records.gaps,assignedGap]}})
    const managerChecklist = await request('manager','checklists',200,{templateId:'template',auditId:'audit',assignee:'Maya Rao'})
    const base = 'checklists/'+managerChecklist.recordId
    await request('manager',base+'/submit',200,{answers:{}})
    await request('manager',base+'/review',403,{decision:'Accepted'})
    await request('reviewer',base+'/review',403,{decision:'Accepted'})
    await request('independent',base+'/review',200,{decision:'Accepted'})
    console.log('Unassigned Manager submission denied. Only a different Manager could verify Manager work and accept the Manager checklist.')

    // Use the actual assignment and completion interfaces for a versioned template.
    const managerPage = await browserAs('manager','audit/audit')
    await managerPage.getByLabel('Assigned to').fill('Dev Patel')
    await managerPage.getByRole('button',{name:'Start checklist'}).click()
    await managerPage.waitForFunction(()=>pendingWrites===0)
    const assigned = (await request('manager','workspace',200)).records.formResponses.at(-1)
    assert.equal(assigned.assignee,'Dev Patel')
    assert.equal(assigned.versionId,'version')
    const checklistURL = 'checklists/'+assigned.id
    await request('other',checklistURL+'/submit',403,{answers:{}})
    await request('manager',checklistURL+'/submit',403,{answers:{}})
    await request('other',checklistURL+'/evidence',403,{title:'Other evidence',url:original.url})
    await owner.reload()
    await owner.getByRole('button',{name:'My actions'}).first().click()
    await owner.getByRole('button',{name:'Resume checklist'}).click()
    await owner.getByLabel('Inspection note').fill('Packaging reviewed')
    await owner.getByRole('button',{name:'Add evidence'}).click()
    await owner.getByLabel('Title').fill('Package photo')
    await owner.getByLabel('URL').fill('https://example.com/package')
    await owner.getByRole('button',{name:'Save evidence'}).click()
    await owner.getByRole('dialog').waitFor({state:'hidden'})
    await owner.getByRole('button',{name:'Save draft'}).click()
    await owner.waitForURL(url+'/')
    await owner.reload()
    await owner.getByRole('button',{name:'Resume checklist'}).click()
    assert.equal(await owner.getByLabel('Inspection note').inputValue(),'Packaging reviewed')
    await owner.getByRole('button',{name:'Submit for review'}).click()
    await owner.waitForURL(url+'/')
    const completed = (await request('owner','workspace',200)).records
    assert.equal(completed.formResponses.length,1)
    assert.equal(completed.formResponses[0].submissions[0].by,'Dev Patel')
    assert.ok(completed.evidence.some(e=>e.title==='Package photo'))
    assert.equal((await request('other','workspace',200)).records.formResponses.length,0)
    await request('manager',checklistURL+'/review',200,{decision:'Accepted'})
    console.log('Project Owner progress updates, checklist assignment, scoped evidence, draft, submission and Manager acceptance passed.')
    const publication = {task:'publish',title:'Checks',by:'Impersonated',number:999,fields:changes.templates[0].versions[0].fields}
    for(const who of ['admin','owner','auditor','reviewer']) await request(who,'templates',403,publication)
    const issued = await request('manager','templates',200,publication)
    const published = issued.records.templates.at(-1).versions[0]
    assert.equal(published.by,'Maya Rao')
    assert.equal(published.login,'manager')
    assert.equal(published.number,1)
    const next = await request('independent','templates',200,{...publication,templateId:issued.recordId,title:'Updated checks'})
    assert.deepEqual(next.records.templates.at(-1).versions[0],published)
    assert.equal(next.records.templates.at(-1).versions[1].number,2)
    const req = {...changes.requirements[0],id:'current',edition:'ISO 9001:2015'}
    const entry = {...original,id:'registered',by:'Lena Roy',login:'independent',submittedRole:'Project Owner'}
    const link = {requirementId:req.id,evidenceId:entry.id,decision:'Pending',reviewerNotes:''}
    const added = await request('manager','workspace',200,{changes:{
      evidence:[...next.records.evidence,entry],requirements:[...next.records.requirements,req],links:[...next.records.links,link]
    }})
    assert.equal(added.records.evidence.at(-1).by,'Maya Rao')
    assert.equal(added.records.evidence.at(-1).login,'manager')
    const approve = {requirementId:req.id,decision:'Accepted',reviewedBy:'Someone else',reviewerLogin:'manager'}
    for(const who of ['manager','admin','reviewer','owner']) await request(who,'evidence/registered/review',403,approve)
    assert.deepEqual(await request('manager','workspace',200),added)
    const control = '[data-task="review"][data-item="registered"]'
    for(const page of [managerPage,adminPage,otherManager]){
      await page.goto(url+'/#evidence')
      await page.reload()
      await page.locator('#record-current').waitFor()
      assert.equal(await page.locator(control).count(),page===otherManager?1:0)
    }
    const checked = await request('independent','evidence/registered/review',200,approve)
    assert.equal(checked.records.links.at(-1).reviewedBy,'Lena Roy')
    assert.equal(checked.records.links.at(-1).reviewerLogin,'independent')
    await managerPage.reload()
    await managerPage.getByText('Reviewed by Lena Roy',{exact:false}).waitFor()
    const finalized = await request('manager','workspace',200,{changes:{managementReviews:[{
      id:'meeting',finalizedBy:'Impersonated',finalizedLogin:'independent',snapshot:{date:'2027-01-01',decisions:'Follow up at next meeting'}
    }]}})
    assert.equal(finalized.records.managementReviews[0].finalizedBy,'Maya Rao')
    assert.equal(finalized.records.managementReviews[0].finalizedLogin,'manager')
    await request('independent','workspace',400,{changes:{managementReviews:[]}})
    assert.deepEqual(await request('manager','workspace',200),finalized)
    console.log('Independent register reviews, server-recorded identity, template publication history and file revocation after reassignment passed.')
    const projectId = await require('./test-acufore')(request,browserAs)
    await verifyDeliverable(request,browserAs,projectId)
    console.log('Authenticated access, scoped evidence, revision and file reads, document approval, exports, checklist, gap and evidence decisions passed.')
  } finally {
    for(const page of pages) await page.close()
    delete process.env.ISO_WORKSPACE_USERS
  }
}

async function verifyDeliverable(request,browserAs,projectId){
  const state = ()=>request('authority','workspace',200)
  const find = data=>data.records.templates.find(t=>t.id==='acf-qms-frm-17')
  const template = find(await state())
  const v1 = template.versions[0]
  assert.equal(v1.documentCode,'ACF/QMS/FRM/17')
  assert.equal(v1.documentRevision,'2.0')
  assert.equal(v1.criteria.length,7)
  const start = {templateId:template.id,assignee:'Dev Patel'}
  await request('admin','checklists',403,start)
  const created = projectId ?
    await request('authority','catalog',200,{task:'start',catalogId:'004',projectId,auditId:'audit'}):
    await request('authority','checklists',200,{...start,auditId:'audit'})
  const record = data=>data.records.formResponses.find(r=>r.id===created.recordId)
  const route = 'checklist/'+created.recordId
  const path = 'checklists/'+created.recordId+'/'
  const delivery = {projectNumber:'AC-02',customer:'North',deliverableNumber:'DR-09',
    deliverableTitle:'Interface drawing',deliverableRevision:'01.0',deliverableAuthor:'Maya Rao',submittedForCheck:'2026-12-17'}
  const summary = page=>page.locator('.delivery-record .checklist-heading .badge')
  const button = (page,name)=>page.getByRole('button',{name,exact:true})
  async function save(page,name,status){
    await button(page,name).click()
    await page.waitForFunction(()=>pendingWrites===0)
    assert.equal(await summary(page).innerText(),status,await page.locator('[role=alert]').allTextContents().then(t=>t.join(' ')))
    return state()
  }
  async function denied(login,task,status,input){
    const before = await state()
    await request(login,path+task,status,input)
    assert.deepEqual(await state(),before)
  }
  const keys = attempt=>({submissionId:attempt.id,versionId:attempt.versionId,deliverableRevision:attempt.deliverableRevision})
  const assignment = {checkerLogin:'independent',competenceConfirmed:true}
  const authority = {authorityConfirmed:true}
  await denied('other','draft',403,{answers:delivery})
  await request('owner',path+'draft',200,{answers:delivery})
  const proof = await request('owner',path+'evidence',200,{title:'Tool settings',url:'https://example.com/tool',fieldId:'row5Evidence'})
  assert.equal(record(proof).answers.row5Evidence,proof.recordId)
  for(const missing of ['projectNumber','deliverableRevision']){
    await denied('owner','submit',400,{answers:{...delivery,[missing]:' '}})
  }
  await denied('owner','submit',400,{answers:{...delivery,deliverableAuthor:'No account'}})
  await denied('owner','submit',403,{answers:{...delivery,row7Result:'Conforms'}})
  await denied('owner','submit',404,{answers:{...delivery,row3Evidence:'private'}})
  const owner = await browserAs('owner',route)
  const author = await browserAs('manager',route)
  const manager = await browserAs('authority',route)
  const checker = await browserAs('independent',route)
  const errors = []
  for(const page of [owner,author,manager,checker]) page.on('pageerror',e=>errors.push(e.message))
  assert.equal(await owner.locator('[name=row5Evidence]').inputValue(),proof.recordId)
  assert.equal(await owner.locator('[name=row5Result]').count(),0)
  const pending = await save(owner,'Submit for checking','Awaiting checker')
  const original = record(pending).submissions[0]
  assert.equal(original.versionId,v1.id)
  assert.equal(original.deliverableRevision,'01.0')
  assert.equal(original.login,'owner')
  assert.equal(original.authorLogin,'manager')
  const first = keys(original)
  await denied('manager','assign-checker',403,{...first,...assignment,checkerLogin:'manager'})
  await denied('owner','assign-checker',403,{...first,...assignment})
  await denied('authority','assign-checker',400,{...first,...assignment,competenceConfirmed:false})
  await denied('authority','review',403,{decision:'Accepted'})
  await denied('authority','release',403,{...first,...authority})
  async function assign(){
    await manager.reload()
    const form = manager.locator('#assign-checker')
    assert.equal(await form.locator('option[value=manager],option[value=owner],option[value=admin]').count(),0)
    await form.locator('select').selectOption('independent')
    await form.locator('[name=competenceConfirmed]').check()
    await form.locator('[name=competenceReference]').fill('REG/10 sample · drawing checks')
    await save(manager,'Assign checker','Awaiting check')
    await checker.reload()
  }
  await assign()
  const rows = {}
  for(let i=1;i<=7;i++){
    rows['row'+i+'Evidence'] = i===5?proof.recordId:'original'
    rows['row'+i+'Result'] = i===5?'Does not conform':'Conforms'
  }
  const findings = 'Required tool version missing from drawing metadata.'
  const failed = {...first,answers:rows,result:'Does not conform',findings}
  await author.reload()
  assert.equal(await author.locator('#delivery-check').count(),0)
  await denied('manager','check',403,{...failed,login:'independent',authorLogin:'other'})
  await denied('owner','check',403,failed)
  await denied('authority','check',403,failed)
  await denied('independent','check',400,{...failed,findings:''})
  await denied('independent','check',400,{...failed,result:'Conforms'})
  for(const missing of ['row3Evidence','row6Result']){
    await denied('independent','check',400,{...failed,answers:{...rows,[missing]:''}})
  }
  await denied('independent','check',400,{...failed,answers:{...rows,row7Result:'Unknown'}})
  async function setRows(values,result){
    for(const [name,value] of Object.entries({...values,result})){
      await checker.locator('#delivery-check [name="'+name+'"]').selectOption(value)
    }
    await checker.locator('#delivery-check [name=row5Initials]').fill('LR')
  }
  await setRows(rows,'Does not conform')
  await checker.locator('[name=findings]').fill(findings)
  const returned = await save(checker,'Return with findings','Returned')
  const retained = record(returned).submissions[0]
  assert.equal(retained.review.login,'independent')
  assert.equal(retained.review.comments,findings)
  assert.equal(retained.review.answers.row5Result,'Does not conform')
  assert.equal(retained.assignments[0].assignedLogin,'authority')
  assert.ok(retained.assignments[0].competenceConfirmed)
  await denied('authority','release',403,{...first,...authority})
  assert.equal(record(await state()).release,undefined)
  assert.ok(!returned.records.evidence.some(e=>e.formResponseId===created.recordId))
  console.log('DR-09 rev 01.0 submitted by Project Owner. Manager author self-check denied (403). Failed row 5 retained with findings. Release denied (403) without changing records.')

  const updated = await request('authority','templates',200,{templateId:template.id,task:'publish',
    fields:[{id:'reference',type:'text',label:'Extra reference',required:true}]})
  const v2 = find(updated).versions[1]
  assert.deepEqual(find(updated).versions[0],v1)
  assert.deepEqual(v2.fields.slice(0,-1),v1.fields)
  await denied('owner','draft',400,{answers:{...delivery,deliverableNumber:'Other drawing'}})
  await denied('owner','submit',400,{versionId:v2.id,answers:delivery})
  await owner.reload()
  await owner.locator('#delivery-owner [name=deliverableRevision]').fill('02.0')
  await owner.locator('#delivery-owner [name=submittedForCheck]').fill('2026-12-18')
  await button(owner,'Add evidence for row 5').click()
  await owner.locator('dialog [name=title]').fill('Corrected tool settings')
  await owner.locator('dialog [name=url]').fill('https://example.com/tool-updated')
  await button(owner,'Save evidence').click()
  await owner.locator('dialog').waitFor({state:'hidden'})
  const corrected = await owner.locator('#delivery-owner [name=row5Evidence]').inputValue()
  assert.notEqual(corrected,proof.recordId)
  const submitted = await save(owner,'Submit for re-check','Awaiting checker')
  const second = keys(record(submitted).submissions[1])
  assert.equal(second.deliverableRevision,'02.0')
  assert.equal(second.versionId,v1.id)
  assert.notEqual(first.submissionId,second.submissionId)
  assert.deepEqual(record(submitted).submissions[0],retained)
  await denied('authority','release',403,{...second,...authority})
  await denied('independent','check',403,{...failed,...second})
  await assign()
  await denied('independent','check',400,failed)
  assert.equal(await checker.locator('#delivery-check [name=row5Result]').inputValue(),'')
  const conforming = {...rows,row5Result:'Conforms',row5Evidence:corrected}
  await setRows(conforming,'Conforms')
  const verified = await save(checker,'Record check','Awaiting release')
  assert.equal(record(verified).submissions[1].review.result,'Conforms')
  const pack = async()=>request('authority','audits/audit/pack',200,{keys:['checklists-'+created.recordId,'evidence-'+corrected]})
  assert.doesNotMatch((await pack()).report,/Interface drawing/)
  for(const actor of ['owner','manager','admin']) await denied(actor,'release',403,{...second,...authority})
  if(projectId) await denied('independent','release',403,{...second,...authority})
  await denied('authority','release',400,{...second,authorityConfirmed:false})
  await denied('authority','release',400,{...second,...authority,versionId:v2.id})
  await denied('authority','release',400,{...second,...authority,deliverableRevision:'01.0'})
  await denied('authority','release',400,{...first,...authority})
  await manager.reload()
  const releaseForm = manager.locator('#delivery-release')
  await releaseForm.locator('[name=deliverableRevision]').fill('02.0')
  await releaseForm.locator('[name=authorityConfirmed]').check()
  await releaseForm.locator('[name=method]').fill('Test handover')
  const released = await save(manager,'Authorize release','Released')
  const {release,submissions} = record(released)
  assert.equal(release.login,'authority')
  if(projectId) assert.ok(release.planId)
  assert.equal(release.submissionId,second.submissionId)
  assert.equal(release.deliverableRevision,'02.0')
  assert.deepEqual(submissions[0],retained)
  assert.deepEqual(submissions.map(s=>[s.versionId,s.deliverableRevision,s.review.decision]),
    [[v1.id,'01.0','Returned'],[v1.id,'02.0','Accepted']])
  assert.ok(Date.parse(release.at)>=Date.parse(submissions[1].review.at))
  await denied('authority','release',400,{...second,...authority})
  const evidence = await request('owner','evidence/'+release.evidenceId,200)
  assert.equal(evidence.submissionId,second.submissionId)
  await request('other','evidence/'+release.evidenceId,404)
  await manager.reload()
  await button(manager,'View audit evidence').click()
  await manager.reload()
  await manager.locator('#record-'+release.evidenceId+' b a').click()
  await manager.locator('.delivery-record').waitFor()
  await manager.reload()
  assert.equal(await summary(manager).innerText(),'Released')
  assert.match(await manager.locator('.delivery-record>.delivery-step').innerText(),/Rev 02.0 authorized by Alex Kim/)
  const current = manager.locator('.delivery-record>.deliverable-sheet')
  assert.match(await current.innerText(),/02.0/)
  assert.equal(await current.locator('tbody tr').nth(4).locator('a').getAttribute('href'),'https://example.com/tool-updated')
  const history = manager.locator('.delivery-history')
  await history.locator('summary').click()
  assert.ok((await history.innerText()).includes(findings))
  assert.match(await history.innerText(),/Initial check · Rev 01.0/)
  assert.match(await history.locator('tbody tr').nth(4).innerText(),/Does not conform/)
  assert.equal(await history.locator('tbody tr').nth(4).locator('a').getAttribute('href'),'https://example.com/tool')
  await button(manager,'View audit evidence').click()
  const previousLink = manager.locator('#record-'+proof.recordId+' .deliverable-reference')
  assert.match(await previousLink.innerText(),/DR-09 · Rev 01\.0/)
  assert.match(await manager.locator('#record-'+corrected+' .deliverable-reference').innerText(),/DR-09 · Rev 02\.0/)
  await previousLink.click()
  await history.waitFor()
  await manager.reload()
  assert.ok(await history.evaluate(element=>element.open))
  assert.ok((await history.innerText()).includes(findings))
  assert.deepEqual(record(await state()),record(released))
  const {report} = await pack()
  for(const text of ['ACF/QMS/FRM/17','Rev 2.0','01.0','02.0','Corrected tool settings','Produced on required tool version',
    'Checked by Lena Roy','Release authorized by Alex Kim',findings]) assert.ok(report.includes(text),'Missing '+text)
  const next = await request('authority','checklists',200,start)
  const nextDraft = next.records.formResponses.at(-1)
  assert.equal(nextDraft.auditId,null)
  assert.equal(nextDraft.versionId,v2.id)
  await request('owner','checklists/'+nextDraft.id+'/submit',400,{answers:delivery})
  assert.deepEqual(errors,[])
  console.log('DR-09 rev 02.0 re-checked on form v1 after v2 publication. Wrong revision denied. Released by Alex Kim. Evidence reopened rev 02.0 after refresh with the failed 01.0 check, both evidence links and the audit pack verified.')
}
module.exports = verifyPermissions
