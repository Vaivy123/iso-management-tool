const {check,valid,checkOutcome,visibleRecords,attachments} = require('./permissions')
const {mutate,revision} = require('./workflow')
const packBuilder = require('./audit-pack')

async function workspaceRoutes({path,req,user,db,input,participants,administration,send,setHeader,acufore}){
  if(path==='/api/admin'){
    check(user.admin)
    check(['GET','POST'].includes(req.method),405)
    return send(200,await administration(input))
  }
  if(path==='/api/authorize-outcome'){
    check(req.method==='POST',405)
    checkOutcome(req,user)
    return send(200,{name:user.name})
  }
  const snapshot = ({version,records})=>({version,records:visibleRecords(records,user)})
  let match
  if(req.method==='GET'){
    const view = snapshot(await db.load())
    if(path==='/api/catalog'){
      check(user.manager || user.admin || user.owner)
      return send(200,acufore.catalog(user,view.records))
    }
    if((match=/^\/api\/catalog\/(\d{3})\/source$/.exec(path))){
      check(acufore.source,404,'Original unavailable.')
      const entry = acufore.catalog(user,view.records).items.find(e=>e.id===match[1])
      check(entry && (user.manager || user.admin || entry.kind==='reference'),404,'Source unavailable.')
      const {name,bytes} = acufore.source(entry)
      setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(name))
      return send(200,bytes,'application/octet-stream')
    }
    if(path==='/session.js'){
      if(user.login && user.manager) user.participants = participants().filter(p=>p.review || p.owner)
      const js = 'const workspaceUser = '+JSON.stringify(user)+'\nconst initialWorkspace = JSON.parse('+JSON.stringify(JSON.stringify(view))+')\n'
      return send(200,js,'text/javascript; charset=utf-8')
    }
    if(path==='/api/workspace') return send(200,view)
    if((match=/^\/api\/(evidence|revisions|files)\/([\w-]+)$/.exec(path))){
      const [,kind,id] = match
      if(kind==='files'){
        check(attachments(view.records).has(id),404,'File unavailable.')
        const bytes = await db.download(id)
        check(bytes,404,'File unavailable.')
        setHeader('Content-Disposition','attachment')
        return send(200,bytes,'application/octet-stream')
      }
      const item = kind==='evidence'?view.records.evidence.find(e=>e.id===id):revision(view.records,id).rev
      check(item,404,'Record unavailable.')
      return send(200,item)
    }
    return send(404,{error:'Not found.'})
  }
  check(req.method==='POST',405)
  const previous = await db.load()
  const fresh = ()=>check(input.version===previous.version,409,'The workspace changed. Refresh before saving.')
  if((match=/^\/api\/audits\/([\w-]+)\/pack$/.exec(path))){
    check(user.manager)
    fresh()
    const data = previous.records
    const audit = data.audits.find(item=>item.id===match[1])
    valid(audit && Array.isArray(input.keys) && (!input.transition || data.transition))
    return send(200,packBuilder(data,user).exportPack(audit,!!input.transition,new Set(input.keys)))
  }
  const result = mutate(req,user,previous,path,input,new Date().toISOString(),participants,acufore)
  fresh()
  const saved = await db.save(previous,result.records,input.uploads)
  return send(200,{...snapshot(saved),recordId:result.recordId})
}

module.exports = workspaceRoutes
