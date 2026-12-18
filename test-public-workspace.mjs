import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {readFileSync,existsSync} from 'node:fs'
import {chromium} from 'playwright'

test('the public dashboard saves only in this browser and keeps identity callbacks separate',async t=>{
  const unexpected = []
  const server = createServer((req,res)=>{
    const url = new URL(req.url,'http://localhost')
    const file = url.pathname==='/'?'index.html':url.pathname==='/sign-in'?'sign-in.html':url.pathname.slice(1)
    if(!/^[\w.-]+\.(html|js|css|woff2)$/.test(file) || !existsSync('site-dist/'+file)){
      if(url.pathname!=='/favicon.ico') unexpected.push(url.pathname)
      return res.writeHead(404).end()
    }
    const type = {html:'text/html',js:'text/javascript',css:'text/css',woff2:'font/woff2'}[file.split('.').pop()]
    res.writeHead(200,{'content-type':type}).end(readFileSync('site-dist/'+file))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const url = 'http://127.0.0.1:'+server.address().port
  const browser = await chromium.launch(process.platform==='win32' && !process.env.CHROME_PATH && !existsSync(chromium.executablePath())?
    {channel:'msedge'}:{executablePath:process.env.CHROME_PATH})
  t.after(()=>browser.close())
  const context = await browser.newContext()
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  page.on('pageerror',err=>unexpected.push(err.message))
  const click = async name=>{
    await page.getByRole('button',{name,exact:true}).click()
    await page.waitForFunction(()=>pendingWrites===0)
  }
  const fill = async values=>{
    for(const [key,value] of Object.entries(values)) await page.locator('[name='+key+']').fill(value)
  }
  await page.goto(url)
  await page.locator('.cards').waitFor()
  assert.equal(await page.locator('input[type=password],#workspace-sign-in,.workspace-sign-out').count(),0)
  assert.match(await page.locator('#session-kind').innerText(),/this browser only/)
  const stale = await context.newPage()
  await stale.goto(url)
  await stale.locator('.cards').waitFor()
  await click('Register Certificate')
  await fill({number:'WEB-123',body:'Sample body',site:'Demo',scope:'Dispatch',effective:'2025-01-01',expiry:'2099-01-01',audit:'2098-10-10'})
  await click('Save certificate')
  await page.reload()
  await page.locator('.cert .active').waitFor()
  assert.equal(await page.evaluate(()=>records.certificate.number),'WEB-123')
  const conflict = await stale.evaluate(async()=> {
    const response=await browserWorkspaceRequest('/api/workspace',{method:'POST',body:JSON.stringify({version:0,changes:{}})})
    return response.status
  })
  assert.equal(conflict,409)
  await click('View audit')
  await click('Audit Pack')
  const [pack] = await Promise.all([page.waitForEvent('download'),click('Export audit pack')])
  assert.match(readFileSync(await pack.path(),'utf8'),/WEB-123/)
  await click('Controlled Documents')
  await click('Register document')
  await fill({title:'Sample file',type:'Procedure',owner:'Browser user'})
  await page.locator('[name=file]').setInputFiles({name:'sample.txt',mimeType:'text/plain',buffer:Buffer.from('Only in this browser')})
  await click('Register document')
  await page.reload()
  const [download] = await Promise.all([page.waitForEvent('download'),click('Download sample.txt')])
  assert.equal(readFileSync(await download.path(),'utf8'),'Only in this browser')
  const other = await browser.newPage()
  other.setDefaultTimeout(5000)
  await other.goto(url)
  await other.locator('.cards').waitFor()
  assert.equal(await other.evaluate(()=>!!records.certificate || records.controlledDocuments.length>0),false)
  assert.deepEqual(unexpected,[])
  await other.route('**/workspace-auth.js',route=>route.fulfill({contentType:'text/javascript',body:''}))
  for(const type of ['invite','recovery']){
    if(type==='invite') await other.evaluate(()=>location.hash='invite_token=example')
    else await other.goto(url+'/#'+type+'_token=example',{waitUntil:'commit'})
    await other.locator('#workspace-sign-in').waitFor()
    assert.equal(other.url(),url+'/sign-in#'+type+'_token=example')
  }
})
