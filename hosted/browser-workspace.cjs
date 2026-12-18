const workspaceRoutes = require('../workspace-routes')
const {empty,attachments,check,valid} = require('../record-state')
const {ensureTemplate} = require('../frm17')

const user = {
  browserOnly:true, name:'Browser user', role:'Manager', manager:true, review:true,
  complete:true, documents:true, canRecordOutcome:true, admin:false, owner:false,
  settings:{company:'Local records',workspace:'Quality Workspace'}
}

function openStore(){
  return new Promise((resolve,reject)=>{
    const request = indexedDB.open('iso-browser-workspace',1)
    request.onupgradeneeded = ()=>{
      request.result.createObjectStore('workspace')
      request.result.createObjectStore('files')
    }
    request.onerror = ()=>reject(request.error)
    request.onsuccess = ()=>resolve(request.result)
  })
}

function browserStore(database){
  function read(store,key){
    return new Promise((resolve,reject)=>{
      const request = database.transaction(store).objectStore(store).get(key)
      request.onsuccess = ()=>resolve(request.result)
      request.onerror = ()=>reject(request.error)
    })
  }
  return {
    async load(){
      const state = await read('workspace','current') || {version:0,records:empty()}
      ensureTemplate(state.records)
      return state
    },
    download:id=>read('files',id),
    save(previous,records,uploads=[]){
      const oldFiles = attachments(previous.records)
      const files = attachments(records)
      const additions = new Map()
      for(const {id,content} of uploads){
        valid(files.has(id) && !oldFiles.has(id) && typeof content==='string')
        additions.set(id,Uint8Array.from(atob(content),c=>c.charCodeAt(0)))
      }
      for(const id of files.keys()) valid(oldFiles.has(id) || additions.has(id))

      // Compare inside the transaction so two tabs cannot overwrite one another.
      return new Promise((resolve,reject)=>{
        const next = {version:previous.version+1,records}
        const tx = database.transaction(['workspace','files'],'readwrite')
        const states = tx.objectStore('workspace')
        const blobs = tx.objectStore('files')
        const read = states.get('current')
        read.onsuccess = ()=>{
          if((read.result?.version ?? 0)!==previous.version){
            tx.abort()
            reject(Object.assign(new Error('Refresh before saving changes from a second tab.'),{status:409}))
            return
          }
          for(const [id,bytes] of additions) blobs.add(bytes,id)
          for(const id of oldFiles.keys()) if(!files.has(id)) blobs.delete(id)
          states.put(next,'current')
        }
        tx.oncomplete = ()=>resolve(next)
        tx.onabort = ()=>reject(tx.error || new Error('Save cancelled.'))
      })
    }
  }
}

function localRequest(db){
  return async (path,options={})=>{
    try {
      const method = options.method || 'GET'
      check(!['/api/import','/api/admin'].includes(path) && !(method==='POST' && path==='/api/catalog'))
      return await workspaceRoutes({
        path,req:{method,headers:options.headers||{}},user,db,
        input:options.body?JSON.parse(options.body):null,participants:()=>[],
        setHeader:()=>{},
        send:(status,data,type)=>type?new Response(data,{status,headers:{'Content-Type':type}}):Response.json(data,{status})
      })
    } catch(error){
      const message = error.status?error.message:'Could not save in this browser. Check available storage and try again.'
      return Response.json({error:message},{status:error.status||500})
    }
  }
}

window.workspaceUser = user
window.auditPack = require('../audit-pack').auditPack

// Netlify Identity may send invitation and password recovery links to the site root.
const callback = ['access_token','invite_token','confirmation_token','recovery_token','email_change_token']
function forwardCallback(){
  const params = new URLSearchParams(location.hash.slice(1))
  if(!callback.some(key=>params.has(key))) return false
  location.replace('/sign-in'+location.search+location.hash)
  return true
}
if(!forwardCallback()){
  window.addEventListener('hashchange',forwardCallback)
  document.addEventListener('DOMContentLoaded',async ()=>{
    const main = document.querySelector('main')
    try {
      const db = browserStore(await openStore())
      window.initialWorkspace = await db.load()
      window.browserWorkspaceRequest = localRequest(db)
      const app = document.createElement('script')
      app.src = '/app.js'
      document.body.append(app)
    } catch {
      main.textContent = 'Browser storage is unavailable. Allow site data for this site and reload to open your workspace.'
    }
  })
}
