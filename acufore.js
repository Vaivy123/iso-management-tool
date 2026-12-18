// Local private source reader. Catalog paths never go to the client.
const fs = require('node:fs')
const path = require('node:path')
const {homedir} = require('node:os')
const {createHash} = require('node:crypto')
const {execFileSync} = require('node:child_process')
const {check} = require('./permissions')
const {createCatalog} = require('./catalog-policy')

const root = path.resolve(process.env.ISO_ACUFORE_ROOT || path.join(homedir(),'Downloads','acufore-iso-forms'))
const paths = new Map()
try {
  const raw = JSON.parse(fs.readFileSync(path.join(root,'catalog.json'),'utf8').replace(/^\uFEFF/,''))
  const compiled = JSON.parse(execFileSync(process.env.ISO_PYTHON || 'python',
    ['-X','utf8',path.join(__dirname,'acufore_schema.py'),root],{encoding:'utf8',windowsHide:true,timeout:30000}))
  for(const [index,{id,digest}] of compiled.entries()){
    if(raw.documents[index].sha256!==digest) throw Error('Unexpected catalog entry '+id)
    const file = fs.realpathSync(path.resolve(root,raw.documents[index].source))
    if(!file.startsWith(fs.realpathSync(root)+path.sep)) throw Error('Invalid original location')
    paths.set(id,file)
  }
  module.exports = createCatalog(compiled,source)
} catch(error){
  const issue = 'Private catalog unavailable. Check ISO_ACUFORE_ROOT, Python and the original files, then restart the server.'
  console.warn(issue,error.message.split('\n').at(-1))
  module.exports = createCatalog([],null,issue)
}
function source(entry){
  const file = paths.get(entry.id)
  check(file && fs.existsSync(file),404,'Original unavailable.')
  const bytes = fs.readFileSync(file)
  check(createHash('sha256').update(bytes).digest('hex')===entry.digest,409,'Source changed. Reconcile before using it.')
  return {bytes,name:path.basename(file)}
}
