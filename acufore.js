// Server-only policy and private source reader. Catalog paths never go to the client.
const fs = require('node:fs')
const path = require('node:path')
const {homedir} = require('node:os')
const {createHash} = require('node:crypto')
const {execFileSync} = require('node:child_process')
const {check} = require('./permissions')
const access = require('./access')

const scopes = {
  core:'All projects',software:'Software development',privacy:'Personal data',web:'Web or application development',
  maintenance:'Maintenance and patches',deployment:'Live deployment',property:'Customer property or data',
  handover:'Staff handover',nc:'Nonconformity'
}

// catalog ordinal -> controlled suffix, applicability, responsible function, decision authority,
// governing documents, use and retained output. An empty authority means a recorded entry.
const policy = [
  ['QMS-FRM-08','nc','Process owner','Management Representative','002','Raise on discovery. Record correction, cause, corrective action and effectiveness before closure. Report to REG/08.'],
  ['QMS-PRO-04','core'],
  ['QMS-FRM-16','core','Project Manager','Head of Operations','006','Before work starts, agree controls and name the release authority and deputy. Retain the approved plan.'],
  ['QMS-FRM-17','core','Deliverable author','Independent checker and release authority','006','Each deliverable revision. Confirm REG/10 competence, check against REG/12 and release under FRM/16.'],
  ['QMS-FRM-18','handover','Outgoing and incoming staff','Project Manager','006','Before a team member leaves, obtain both confirmations and record the transfer of access.'],
  ['QMS-PRO-08','core'],
  ['QMS-FRM-19','property','Project Manager and BD Head','Project Manager','009','Confirm data terms and NDA first. Verify on receipt, log in REG/11 and report loss or unsuitability.'],
  ['QMS-FRM-20','property','Project Manager','Management Representative','009','At closure, evidence disposition, access revocation and customer confirmation before closing REG/11.'],
  ['QMS-PRO-09','property'],
  ['QMS-FRM-21','core','Project Manager / Business Development','BD Head','011','At closure, annual key client review or receipt of feedback or a complaint. Retain feedback and escalate nonconformities.'],
  ['QMS-PRO-10','core'],
  ['SW-FRM-01','software','Project Manager','Software Department Manager','027 028','Approve the plan and methodology before execution. Retain plan and responsibility matrix.'],
  ['SW-FRM-03','software','Test / QA','','027 029','Record execution and regression results, then reference defects in FRM/04.'],
  ['SW-FRM-04','software','Project Manager / Developer','Test / QA','027 028 029','Track each defect and work item. A fix is verified only on QA pass.'],
  ['SW-FRM-05','software','Project team','Release authority','027 028','Process and regression checks for release.'],
  ['SW-FRM-05','software','Developer','Peer reviewer','027 028','Pull request and commit checks before merge.'],
  ['SW-FRM-06','privacy','Project Manager','Security / privacy reviewer','027 030','Record privacy and security checks and their evidence where personal data is handled.'],
  ['SW-FRM-07','software','Developer / Project Manager','','027 028 029','Document the feature or fix. Confirm customer release documentation separately.'],
  ['SW-FRM-08','software','Project team','Project Manager','027','Confirm delivery, handover, open items and satisfaction at closure.'],
  ['SW-FRM-09','software','Tool owner','','027','Confirm relied-on outputs before use, after changes and at the recorded interval.'],
  ['SW-FRM-10','software','Project Manager / DevOps','Release authority','027 028 029','One tagged baseline per release. Department Manager approval for high risk. Keep rollback and deployment references.'],
  ['SW-FRM-11','software','Software department','','027','Index reusable knowledge and locations. Update for new lessons and decisions.'],
  ['SW-FRM-12','maintenance','Project Manager and Developer','Software Department Manager','029','One per request. Approve classification, priority and work before delivery. Close after testing, deployment and stabilisation.'],
  ['SW-FRM-13','maintenance','Project Manager / Software Department Manager','Software Department Manager','029','Index each request, patch and deployment. Review monthly and report to REG/06 and management review.'],
  ['SW-FRM-14','deployment','Project Manager, Developer and QA','Software Department Manager','029','Before each live window, confirm all checks, rollback and applicable customer and Director authorisations.'],
  ['SW-FRM-15','deployment','Deployment operator and QA','Project Manager','029 002','Record actual execution against the authorised plan. Verification or rollback, NCR and retest evidence precede closure.'],
  ['SW-PRO-01','software'],['SW-PRO-02','software'],['SW-PRO-03','maintenance'],['SW-STD-01','web'],
  ['QMS-REG-11','property','Management Representative','','009','Record receipt under NDA. Close on verified FRM/20 disposition with customer confirmation.'],
  ['QMS-REG-12','core','Contract review team','','006','At contract review, record flowed customer requirements from contract clauses and verify at delivery.']
]
const duplicate = 'Controlled code ACF-SW-FRM-05 is duplicated. Confirm both codes with the document owner before publication.'
const flags = {
  '012':'Blank layout inferred from a completed plan. Confirm sections and the missing FRM/02 sprint plan.',
  '015':duplicate+' Task 1 also states Ver.1, 23 January 2025.',
  '016':duplicate,
  '017':'Confirm the responsible security reviewer. The checklist identifies a review date without naming the approval authority.',
  '018':'Blank layout inferred from feature documentation. Confirm the scope of FRM/07 as release documentation.',
  '019':'Blank layout inferred from a completed closure report. Confirm the blank format.',
  '021':'The baseline names Jira while PRO/02 uses Zoho Sprints. Confirm the system of record.',
  '032':'Confirm the matrix custodian and contract review process. QMS PRO/07 is outside this set.'
}
const root = path.resolve(process.env.ISO_ACUFORE_ROOT || path.join(homedir(),'Downloads','acufore-iso-forms'))
const paths = new Map()
let entries = [], issue = ''
try {
  const raw = JSON.parse(fs.readFileSync(path.join(root,'catalog.json'),'utf8').replace(/^\uFEFF/,''))
  const compiled = JSON.parse(execFileSync(process.env.ISO_PYTHON || 'python',
    ['-X','utf8',path.join(__dirname,'acufore_schema.py'),root],{encoding:'utf8',windowsHide:true,timeout:30000}))
  if(compiled.length!==policy.length) throw Error('Expected 32 documents')
  entries = compiled.map((entry,index)=>{
    const {id,kind,code} = entry
    const [suffix,scope,role,authority,refs,output] = policy[index]
    const expected = !role?'reference':[13,14,15,20,21,22,24,31,32].includes(index+1)?'worksheet':'form'
    if(id!==String(index+1).padStart(3,'0') || code!=='ACF-'+suffix || kind!==expected ||
      raw.documents[index].sha256!==entry.digest) throw Error('Unexpected catalog entry '+id)
    const file = fs.realpathSync(path.resolve(root,raw.documents[index].source))
    if(!file.startsWith(fs.realpathSync(root)+path.sep)) throw Error('Invalid original location')
    paths.set(id,file)
    const also = {'027':['privacy'],'029':['deployment'],'030':['privacy']}[id]
    return {...entry,scope,also,role:role||entry.owner,authority,refs:refs?.split(' ')||[],output,
      register:['014','020','022','024','031','032'].includes(id),
      example:['012','018','019','024'].includes(id),held:['015','016'].includes(id),flag:flags[id]}
  })
} catch(error){
  issue = 'Private catalog unavailable. Check ISO_ACUFORE_ROOT, Python and the original files, then restart the server.'
  console.warn(issue,error.message.split('\n').at(-1))
}
function source(entry){
  const file = paths.get(entry.id)
  check(file && fs.existsSync(file),404,'Original unavailable.')
  const bytes = fs.readFileSync(file)
  check(createHash('sha256').update(bytes).digest('hex')===entry.digest,409,'Source changed. Reconcile before using it.')
  return {bytes,name:path.basename(file)}
}
function catalog(user,data){
  const allowed = user.manager || user.admin
  const items = allowed?entries:entries.filter(e=>user.owner && data.projects.some(p=>access.project(user,p) && access.applies(p,e)))
  return {items,scopes,issue}
}
module.exports = {catalog,entries,scopes,source}
