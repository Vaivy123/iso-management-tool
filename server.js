const http = require('node:http')
const fs = require('node:fs')
const files = {
  '/':['index.html','text/html; charset=utf-8'],
  '/app.js':['app.js','text/javascript'],
  '/access.js':['access.js','text/javascript'],
  '/administration.js':['administration.js','text/javascript'],
  '/transition.js':['transition.js','text/javascript'],
  '/audits.js':['audits.js','text/javascript'],
  '/audit-pack.js':['audit-pack.js','text/javascript'],
  '/forms.js':['forms.js','text/javascript'],
  '/registers.js':['registers.js','text/javascript'],
  '/deliverables.js':['deliverables.js','text/javascript'],
  '/reviews.js':['reviews.js','text/javascript'],
  '/documents.js':['documents.js','text/javascript'],
  '/certification.js':['certification.js','text/javascript'],
  '/style.css':['style.css','text/css'],
  '/inter.woff2':['node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2','font/woff2']
}

const {check,valid,identity,participants,administration,checkOutcome,visibleRecords,attachments} = require('./permissions')
const {mutate,revision} = require('./workflow')
const openWorkspace = require('./storage')
const packBuilder = require('./audit-pack')
const acufore = require('./acufore')

async function readBody(req){
  check(req.headers['content-type']?.split(';')[0]==='application/json',415,'Expected JSON.')
  const chunks = []
  let size = 0
  for await(const chunk of req){
    size += chunk.length
    check(size<=64*1024*1024,413,'Upload too large.')
    chunks.push(chunk)
  }
  const body = JSON.parse(Buffer.concat(chunks).toString())
  valid(body && typeof body==='object' && !Array.isArray(body))
  return body
}

function createServer(filename=':memory:'){
  const db = openWorkspace(filename)
  let directoryVersion = 0
  const server = http.createServer(async (req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    const send = (status,data,type='application/json')=>res.writeHead(status,{'Content-Type':type})
      .end(type==='application/json'?JSON.stringify(data):data)
    try {
      const path = req.url
      check(/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host||''))
      check(!req.headers.origin || req.headers.origin==='http://'+req.headers.host)
      const landing = req.method==='GET' && path==='/' && req.headers['sec-fetch-mode']==='navigate'
      check(landing || !req.headers['sec-fetch-site'] || ['same-origin','none'].includes(req.headers['sec-fetch-site']))
      const started = directoryVersion
      let user = identity(req,db)
      const input = req.method==='POST' && path!=='/api/authorize-outcome'?await readBody(req):null
      // An Admin may have changed or disabled this account during the upload.
      if(started!==directoryVersion) user = identity(req,db)
      if(path==='/api/admin'){
        check(user.admin)
        check(['GET','POST'].includes(req.method),405)
        const result = administration(db,user,input)
        if(input) directoryVersion++
        return send(200,result)
      }
      if(req.method==='GET' && Object.hasOwn(files,path)){
        const [file,type] = files[path]
        if(path==='/audit-pack.js') check(user.manager)
        if(path==='/' && !user.manager){
          return send(200,fs.readFileSync(file,'utf8').replace('<script src="audit-pack.js"></script>',''),type)
        }
        return send(200,fs.readFileSync(file),type)
      }
      if(path==='/api/authorize-outcome'){
        check(req.method==='POST',405)
        checkOutcome(req,user)
        return send(200,{name:user.name})
      }
      const snapshot = ({version,records})=>({version,records:visibleRecords(records,user)})
      let match
      if(req.method==='GET'){
        const view = snapshot(db.load())
        if(path==='/api/catalog'){
          check(user.manager || user.admin || user.owner)
          return send(200,acufore.catalog(user,view.records))
        }
        if((match=/^\/api\/catalog\/(\d{3})\/source$/.exec(path))){
          const entry = acufore.catalog(user,view.records).items.find(e=>e.id===match[1])
          check(entry && (user.manager || user.admin || entry.kind==='reference'),404,'Source unavailable.')
          const {name,bytes} = acufore.source(entry)
          res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(name))
          return send(200,bytes,'application/octet-stream')
        }
        if(path==='/session.js'){
          if(user.login && user.manager) user.participants = participants(db).filter(p=>p.review || p.owner)
          const js = 'const workspaceUser = '+JSON.stringify(user)+'\nconst initialWorkspace = JSON.parse('+JSON.stringify(JSON.stringify(view))+')\n'
          return send(200,js,'text/javascript; charset=utf-8')
        }
        if(path==='/api/workspace') return send(200,view)
        if((match=/^\/api\/(evidence|revisions|files)\/([\w-]+)$/.exec(path))){
          const [,kind,id] = match
          if(kind==='files'){
            check(attachments(view.records).has(id),404,'File unavailable.')
            res.setHeader('Content-Disposition','attachment')
            return send(200,db.download(id),'application/octet-stream')
          }
          const item = kind==='evidence'?view.records.evidence.find(e=>e.id===id):revision(view.records,id).rev
          check(item,404,'Record unavailable.')
          return send(200,item)
        }
        return send(404,{error:'Not found.'})
      }
      check(req.method==='POST',405)
      const previous = db.load()
      const fresh = ()=>check(input.version===previous.version,409,'The workspace changed. Refresh before saving.')
      if((match=/^\/api\/audits\/([\w-]+)\/pack$/.exec(path))){
        check(user.manager)
        fresh()
        const data = previous.records
        const audit = data.audits.find(a=>a.id===match[1])
        valid(audit && Array.isArray(input.keys) && (!input.transition || data.transition))
        return send(200,packBuilder(data,user).exportPack(audit,!!input.transition,new Set(input.keys)))
      }
      const result = mutate(req,user,previous,path,input,new Date().toISOString(),()=>participants(db))
      fresh()
      const saved = db.save(previous,result.records,input.uploads)
      return send(200,{...snapshot(saved),recordId:result.recordId})
    } catch(error){
      if(error.status===401) res.setHeader('WWW-Authenticate','Basic realm="Quality Workspace", charset="UTF-8"')
      if(error.status) return send(error.status,{error:error.message})
      if(error instanceof SyntaxError || error instanceof TypeError) return send(400,{error:'Invalid request.'})
      console.error(error.message)
      send(500,{error:'The workspace operation failed.'})
    }
  })
  server.once('close',()=>db.close())
  return server
}

if(require.main===module){
  fs.mkdirSync('.workspace',{recursive:true})
  createServer('.workspace/iso.sqlite').listen(5173,'127.0.0.1',()=>console.log('http://127.0.0.1:5173'))
}
module.exports = createServer
