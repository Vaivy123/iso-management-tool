const {DatabaseSync} = require('node:sqlite')
const {check,valid,empty,attachments} = require('./permissions')
const {ensureTemplate} = require('./frm17')

// Metadata and file bytes are committed together. Only the server opens this DB.
function openWorkspace(filename){
  const db = new DatabaseSync(filename)
  db.exec(`CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY, version INTEGER, data TEXT);
           CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, content BLOB NOT NULL);
           CREATE TABLE IF NOT EXISTS accounts (login TEXT PRIMARY KEY, data TEXT NOT NULL);
           CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, data TEXT NOT NULL);`)
  db.prepare('INSERT OR IGNORE INTO workspace VALUES(1,0,?)').run(JSON.stringify(empty()))
  const read = db.prepare('SELECT version,data FROM workspace WHERE id=1')
  const update = db.prepare('UPDATE workspace SET data=?,version=version+1 WHERE id=1 AND version=?')
  const insert = db.prepare('INSERT INTO files VALUES(?,?)')
  const remove = db.prepare('DELETE FROM files WHERE id=?')
  const download = db.prepare('SELECT content FROM files WHERE id=?')
  function load(){
    const {data,version} = read.get()
    const records = JSON.parse(data)
    records.projects ||= []
    ensureTemplate(records)
    return {records,version}
  }
  function save(previous,next,uploads=[]){
    const oldFiles = attachments(previous.records)
    const files = attachments(next)
    const added = new Map()
    for(const {id,content} of uploads){
      valid(files.has(id) && !oldFiles.has(id) && typeof content==='string')
      added.set(id,Buffer.from(content,'base64'))
    }
    for(const id of files.keys()) valid(oldFiles.has(id) || added.has(id))
    db.exec('BEGIN IMMEDIATE')
    try {
      check(update.run(JSON.stringify(next),previous.version).changes,409,'Refresh the workspace and try again.')
      for(const [id,bytes] of added) insert.run(id,bytes)
      for(const id of oldFiles.keys()) if(!files.has(id)) remove.run(id)
      db.exec('COMMIT')
    } catch(error){
      db.exec('ROLLBACK')
      throw error
    }
    return {version:previous.version+1,records:next}
  }
  const accounts = ()=>db.prepare('SELECT login,data FROM accounts').all().map(row=>[row.login,JSON.parse(row.data)])
  const saveAccount = (login,data)=>db.prepare('INSERT OR REPLACE INTO accounts VALUES(?,?)').run(login,JSON.stringify(data))
  const settings = ()=>JSON.parse(db.prepare('SELECT data FROM settings WHERE id=1').get()?.data || 'null') ||
    {company:'Northline Engineering',workspace:'Quality Workspace'}
  const saveSettings = data=>db.prepare('INSERT OR REPLACE INTO settings VALUES(1,?)').run(JSON.stringify(data))
  return {load,save,download:id=>download.get(id)?.content,accounts,saveAccount,settings,saveSettings,close:()=>db.close()}
}
module.exports = openWorkspace
