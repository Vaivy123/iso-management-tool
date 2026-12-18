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

const {check,valid,identity,participants,administration} = require('./permissions')
const openWorkspace = require('./storage')
const workspaceRoutes = require('./workspace-routes')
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
      if(req.method==='GET' && Object.hasOwn(files,path)){
        const [file,type] = files[path]
        if(path==='/audit-pack.js') check(user.manager)
        if(path==='/' && !user.manager){
          return send(200,fs.readFileSync(file,'utf8').replace('<script src="audit-pack.js"></script>',''),type)
        }
        return send(200,fs.readFileSync(file),type)
      }
      return await workspaceRoutes({path,req,user,db,input,send,acufore,setHeader:res.setHeader.bind(res),participants:()=>participants(db),
        administration(input){
          const result = administration(db,user,input)
          if(input) directoryVersion++
          return result
        }})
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
