const assert = require('node:assert/strict')

// One assertion per source. "ref" and "signed" use Controlled Documents and FRM/17 respectively.
// Other entries specify the count of standalone fields, then each table width in source order.
const inventory = [
  [27,5],'ref',[23,4,5,5],'signed',[26],'ref',[24,5,4],[18,5,4],'ref',[11,3],'ref',
  [42,4,4,3,2,6,2,2,4,4],[4,10],[0,10],[6,...Array(20).fill(5),3],[0,3,3],[4,3,3,3,3],
  [19],[6,2,2,2],[0,9],[10,3],[0,7],[61,2],[0,16,14,15,9],[44,3,4,4,3],[55,5,5],
  'ref','ref','ref','ref',[0,17],[0,11]
]
module.exports = async function verifyCatalog(request,browserAs){
  const {items,scopes,issue} = await request('manager','catalog',200)
  assert.equal(issue,'',issue)
  assert.equal(items.length,32)
  const state = ()=>request('manager','workspace',200)
  const deliverable = (await state()).records.templates.find(t=>t.id==='acf-qms-frm-17')
  for(const [i,entry] of items.entries()){
    const {id,kind,layout,code} = entry
    assert.equal(id,String(i+1).padStart(3,'0'))
    assert.equal(entry.revision,'2.0')
    assert.equal(entry.effective,'2026-09-18')
    assert.equal(entry.digest.length,64)
    assert.ok(!entry.source && !entry.blocks && !entry.sheets)
    if(inventory[i]==='ref') assert.equal(kind,'reference')
    else if(inventory[i]==='signed'){
      assert.equal(deliverable.versions[0].documentCode.replaceAll('/','-'),code)
      assert.equal(deliverable.versions[0].criteria.length,7)
    } else {
      const fields = layout.filter(x=>x.kind==='field')
      const tables = layout.filter(x=>x.kind==='table')
      assert.deepEqual([fields.length,...tables.map(t=>t.columns.length)],inventory[i],id)
      assert.equal(new Set([...fields,...tables].map(x=>x.key)).size,fields.length+tables.length)
      assert.ok(fields.every(f=>f.label && !('value' in f)))
      assert.ok(tables.every(t=>t.columns.every(Boolean)))
    }
    console.log('Verified',id,code,entry.held?'publication blocked':kind)
  }
  assert.deepEqual(['form','worksheet','reference'].map(k=>items.filter(e=>e.kind===k).length),[15,9,8])
  assert.equal(items.flatMap(e=>e.layout||[]).filter(p=>p.kind==='sheet').length,14)
  assert.deepEqual(items.filter(e=>e.held).map(e=>e.id),['015','016'])
  assert.equal(items[14].code,items[15].code)
  assert.deepEqual(items.filter(e=>e.example).map(e=>e.id),['012','018','019','024'])
  assert.equal(items[14].layout.find(x=>x.key==='task2').fixed.length,97)
  for(const part of items[23].layout.filter(x=>x.kind==='table')) assert.equal(part.fixed,null)
  const post = (login,data,status=200)=>request(login,'catalog',status,data)
  const create = {task:'project',number:'AC-02',customer:'North',assigneeLogin:'owner',scopes:Object.keys(scopes)}
  await post('admin',create,403)
  await post('owner',create,403)
  const projectId = (await post('manager',create)).recordId
  const start = catalogId=>({task:'start',projectId,catalogId})
  const before = await state()
  await post('manager',start('015'),403)
  await post('manager',start('016'),403)
  await post('other',start('022'),403)
  await post('owner',start('004'),403)
  await post('manager',start('006'),403)
  assert.deepEqual(await state(),before)
  assert.equal((await request('other','catalog',200)).items.length,0)
  await request('owner','catalog/012/source',404)
  await request('other','catalog/006/source',404)
  const launch = async catalogId=>{
    const result = await post('manager',start(catalogId))
    const response = result.records.formResponses.at(-1)
    const key = {projectId,responseId:response.id,versionId:response.versionId}
    const task = (task,data={},role='owner',status=200)=>post(role,{task,...key,...data},status)
    const current = async()=> (await state()).records.formResponses.find(r=>r.id===response.id)
    return {key,task,current,response}
  }
  const plan = await launch('003')
  const answers = {f3_0:'AC-02',f3_1:'North',f3_4:'Dev Patel',f5_0:'Release control',f5_1:'Drawing',
    f5_3:'Signed review',f13_0:'Alex Kim, Manager',f19_0:'Dev Patel',f19_1:'Forged',t11:[['1','Drawing','QA','Independent check','Release']]}
  await plan.task('draft',{answers})
  assert.equal((await plan.current()).answers.f19_1,'')
  await plan.task('submit',{answers})
  const first = (await plan.current()).submissions[0]
  const approval = {submissionId:first.id,decision:'Approved',confirmed:true}
  for(const role of ['admin','owner','other']) await plan.task('review',approval,role,403)
  await request('manager','checklists/'+plan.response.id+'/review',403,{decision:'Accepted'})
  await request('manager','templates',403,{templateId:plan.response.templateId,task:'publish',fields:[]})
  await plan.task('review',{...approval,decision:'Returned',comments:'Add the deputy'},'manager')
  await plan.task('submit',{answers:{...answers,f13_1:'Maya Rao'}})
  await plan.task('review',approval,'manager',400)
  const submission = (await plan.current()).submissions.at(-1)
  await plan.task('review',{...approval,submissionId:submission.id},'manager')
  const signed = await plan.current()
  assert.equal(signed.state,'Approved')
  assert.equal(signed.submissions[0].review.comments,'Add the deputy')
  assert.match(signed.answers.f19_1,/Maya Rao/)
  const evidenceId = signed.evidenceIds[0]
  const link = {task:'reference',catalogId:'006',projectId,evidenceId}
  await post('owner',link,403)
  const revisionId = (await post('manager',link)).recordId
  const revision = await request('owner','revisions/'+revisionId,200)
  assert.equal(revision.digest,items[5].digest)
  assert.equal(revision.number,'2.0')
  assert.ok((await request('owner','files/'+revision.file.id,200)).startsWith('PK'))
  await request('other','files/'+revision.file.id,404)
  await request('other','evidence/'+evidenceId,404)
  assert.deepEqual((await request('owner','evidence/'+evidenceId,200)).revisionIds,[revisionId])
  const errors = []
  const page = await browserAs('owner','checklist/'+signed.id+'/'+submission.id)
  page.on('pageerror',e=>errors.push(e.message))
  await page.reload()
  assert.match(await page.locator('main').innerText(),/Maya Rao/)
  const adminPage = await browserAs('admin','evidence/'+evidenceId)
  await adminPage.reload()
  const row = adminPage.locator('#record-'+evidenceId)
  assert.match(await row.innerText(),/ACF-QMS-PRO-08/)
  await row.locator('a[href^="#revision/"]').first().click()
  await adminPage.reload()
  assert.match(await adminPage.locator('main').innerText(),/Rev 2\.0/)
  const reg = await launch('022')
  const row1 = ['K-01','Checklist guidelines','Standard','Example library','Dev Patel','2026-12-18','First entry']
  await reg.task('submit',{answers:{s0:[row1]}})
  const original = await reg.current()
  await reg.task('update',{},'other',403)
  await reg.task('update')
  const row2 = ['K-02','Lessons from testing','Lessons','Example library','Dev Patel','2026-12-18','Follow-up']
  const updated = {s0:[row1,row2]}
  await reg.task('draft',{answers:updated})
  await reg.task('submit',{answers:updated})
  const register = await reg.current()
  assert.deepEqual(register.submissions[0],original.submissions[0])
  assert.equal(register.submissions[1].versionId,original.versionId)
  assert.equal(register.evidenceIds.length,2)
  await page.evaluate(id=>history.replaceState(null,'','#checklist/'+id),register.id)
  await page.reload()
  assert.equal(await page.locator('table[data-key=s0] tbody tr').count(),2)
  assert.match(await page.locator('main').innerText(),/Lessons from testing/)
  await page.evaluate(path=>history.replaceState(null,'','#'+path),'checklist/'+register.id+'/'+original.submissions[0].id)
  await page.reload()
  assert.equal(await page.locator('table[data-key=s0] tbody tr').count(),1)
  const monthly = await launch('024')
  const invalid = {s2:[['P-1','2026-12-18','','Example','','','','','','Not applicable']]}
  await monthly.task('submit',{answers:invalid},'owner',400)
  await monthly.task('submit',{answers:{s4:[['2026-12','2','0','1','4','1','0','None','Review']]}})
  assert.equal((await monthly.current()).state,'Awaiting review')
  const narrow = (await post('manager',{...create,number:'Other-01',assigneeLogin:'other',scopes:[]})).recordId
  await post('other',{...start('024'),projectId:narrow},403)
  await post('other',{task:'extend',projectId:narrow,scopes:['software']},403)
  await post('manager',{task:'extend',projectId:narrow,scopes:['software']})
  assert.deepEqual((await request('other','workspace',200)).records.projects.map(p=>p.id),[narrow])
  await verifyOtherSources(items,launch,post)
  await verifyBrowserChecklist(browserAs,request,narrow)
  assert.deepEqual(errors,[])
  console.log('Project plan returned, resubmitted and approved. Controlled original, two register versions and submission history verified after refresh.')
  return projectId
}

async function verifyOtherSources(items,launch,post){
  for(const entry of items.filter(e=>!e.held && e.layout && !['003','004','022','024'].includes(e.id))){
    const {task,current} = await launch(entry.id)
    const answers = {}
    for(const f of entry.layout){
      if(f.kind==='field' && !f.signoff && !f.key.startsWith('f36_')){
        answers[f.key] = f.choices?.[0] || (f.label==='Project no.'?'AC-02':'Sample '+f.key)
      }
      if(f.kind==='table'){
        answers[f.key] = (f.fixed||[[]]).map((row,i)=>f.columns.map((label,j)=>
          row[j] || f.choices[j]?.[0] || 'Sample '+(i+1)))
      }
    }
    if(entry.id==='007'){
      answers.f5_0='No'
      await task('submit',{answers},'owner',400)
      answers.f5_0='Yes 2026-12-17'
    }
    if(entry.id==='023'){
      Object.assign(answers,{f22_2:'Yes per contract',f34_2:'Yes'})
      await task('draft',{answers:{...answers,f36_0:'Premature delivery'}},'owner',400)
    }
    if(entry.id==='025'){
      Object.assign(answers,{f20_0:'DEP-01',f20_3:'Release 1',f37_7:'No'})
      answers.t28[7][2]='No'
      await task('submit',{answers},'owner',400)
      answers.t28[7][2]='Yes'
    }
    if(entry.id==='026'){
      Object.assign(answers,{f20_0:'DEP-01',f20_1:'DEP-01 · v1',f20_3:'Wrong version'})
      await task('submit',{answers},'owner',400)
      answers.f20_3='Release 1'
    }
    if(entry.id==='031') answers.s0[0][2]='AC-02'
    await task('draft',{answers})
    await task('submit',{answers})
    const approve = async()=>{
      const record = await current()
      const submissionId = record.submissions.at(-1).id
      await task('review',{submissionId,decision:'Approved',confirmed:true},'manager')
    }
    if(entry.authority) await approve()
    if(entry.id==='023'){
      const proceed = await current()
      assert.equal(proceed.state,'Approved to proceed')
      assert.equal(proceed.evidenceIds.length,0)
      const closure = Object.fromEntries(Array.from({length:13},(_,i)=>['f36_'+i,'Yes sample reference']))
      await task('submit',{answers:{...closure,f20_0:'Tamper with approved request'}})
      assert.equal((await current()).answers.f20_0,answers.f20_0)
      await approve()
    }
    assert.equal((await current()).evidenceIds.length,1,entry.id)
  }
  const managerProject = (await post('manager',{task:'project',number:'Self-01',customer:'Sample',
    assigneeLogin:'manager',scopes:[]})).recordId
  const started = await post('manager',{task:'start',catalogId:'010',projectId:managerProject})
  const r = started.records.formResponses.at(-1)
  const key = {projectId:managerProject,responseId:r.id,versionId:r.versionId}
  const saved = await post('manager',{...key,task:'submit',answers:{f3_0:'FB-1',f3_1:'2026-12-18',
    f3_2:'complaint',f3_3:'Sample',f8_0:'Maya Rao',f6_0:'Sample complaint'}})
  const approval = {...key,task:'review',submissionId:saved.records.formResponses.at(-1).submissions[0].id,
    decision:'Approved',confirmed:true}
  await post('manager',approval,403)
  await post('authority',approval)
  console.log('Additional source submissions, FRM/12 approval before delivery, deployment checks, exact baseline, NDA and self-review controls passed.')
}

async function verifyBrowserChecklist(browserAs,request,projectId){
  const page = await browserAs('other','catalog/'+projectId)
  const errors = []
  page.on('pageerror',e=>errors.push(e.message))
  const click = async label=>{
    await page.getByRole('button',{name:label,exact:true}).click()
    await page.waitForFunction(()=>pendingWrites===0)
  }
  await page.locator('#catalog-list').waitFor()
  assert.equal(await page.getByRole('button',{name:'New project'}).count(),0)
  await page.locator('input[type=search]').fill('ACF-SW-FRM-11')
  await click('Open')
  await click('Start')
  await click('Add row')
  const table = page.locator('table[data-key=s0]')
  await table.locator('textarea').nth(0).fill('K-99')
  await table.locator('textarea').nth(1).fill('Example checklist')
  await table.locator('select').selectOption('Standard')
  await click('Save draft')
  await page.reload()
  assert.equal(await table.locator('textarea').nth(1).inputValue(),'Example checklist')
  await click('Submit')
  await click('Update register')
  await click('Add row')
  await table.locator('tbody tr').nth(1).locator('textarea').nth(0).fill('K-100')
  await table.locator('tbody tr').nth(1).locator('textarea').nth(1).fill('Example guidance')
  await click('Submit')
  await page.reload()
  assert.equal(await table.locator('tbody tr').count(),2)
  assert.match(await table.innerText(),/Example guidance/)
  await click('Project checklist')
  await page.locator('#catalog-list').waitFor()
  assert.match(await page.locator('#catalog-list').innerText(),/Recorded/)
  const manager = await browserAs('manager','catalog')
  await manager.locator('#catalog-list').waitFor()
  assert.equal(await manager.locator('#catalog-list article').count(),32)
  for(const width of [1440,390]){
    await manager.setViewportSize({width,height:900})
    assert.equal(await manager.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
    if(process.env.CATALOG_PREVIEW) await manager.screenshot({path:process.env.CATALOG_PREVIEW+'/catalog-'+width+'.png'})
  }
  await manager.setViewportSize({width:1366,height:900})
  await manager.locator('input[type=search]').fill('ACF-SW-FRM-05')
  assert.equal(await manager.locator('#catalog-list article').count(),2)
  await manager.locator('#catalog-list button').first().click()
  await manager.getByRole('button',{name:'Try blank preview'}).click()
  assert.equal(await manager.getByRole('button',{name:'Submit',exact:true}).count(),0)
  assert.equal(await manager.getByRole('button',{name:'Start',exact:true}).count(),0)
  const managerClick = async name=>{
    await manager.getByRole('button',{name,exact:true}).click()
    await manager.waitForFunction(()=>pendingWrites===0)
  }
  await managerClick('Back to catalog')
  await managerClick('New project')
  await manager.locator('[name=number]').fill('Browser-01')
  await manager.locator('[name=customer]').fill('Sample customer')
  await manager.locator('[name=assigneeLogin]').selectOption('other')
  await managerClick('Create project')
  await manager.locator('#catalog-list').waitFor()
  const project = await manager.locator('[name=projectId]').inputValue()
  assert.ok(project)
  await manager.locator('input[type=search]').fill('ACF-QMS-FRM-21')
  await managerClick('Open')
  await managerClick('Start')
  const id = manager.url().split('/').at(-1)
  const owner = await browserAs('other','checklist/'+id)
  for(const [key,value] of Object.entries({f3_0:'FB-100',f3_1:'2026-12-18',f6_0:'Sample delivery feedback',f8_0:'Sunil Rao'})){
    await owner.locator('[name='+key+']').fill(value)
  }
  await owner.locator('[name=f3_2]').selectOption('Project closure feedback')
  await owner.locator('table[data-key=t5] select').first().selectOption('Good')
  await owner.getByRole('button',{name:'Submit',exact:true}).click()
  await owner.waitForFunction(()=>pendingWrites===0)
  await manager.reload()
  await manager.locator('[name=confirmed]').check()
  await managerClick('Approve')
  await managerClick('View evidence')
  await manager.reload()
  const linked = manager.locator('a[href^="#checklist/'+id+'/"]')
  await linked.first().click()
  await manager.reload()
  assert.match(await manager.locator('main').innerText(),/Sample delivery feedback/)
  await manager.evaluate(id=>history.replaceState(null,'','#catalog/'+id+'/011'),project)
  await manager.reload()
  const proof = await manager.evaluate(id=>records.evidence.find(e=>e.formResponseId===id).id,id)
  await manager.locator('[name=evidenceId]').selectOption(proof)
  await managerClick('Link evidence')
  await manager.reload()
  await manager.locator('a[href="#evidence/'+proof+'"]').waitFor()
  assert.equal(await manager.evaluate(id=>records.evidence.find(e=>e.id===id).revisionIds.length,proof),1)
  assert.deepEqual(errors,[])
  await request('manager','workspace',200)
  console.log('Browser checklist, editable row, draft reload, second row, persisted evidence and held preview passed.')
}
