// Browser builds operate on one user's IndexedDB only. Keep account management,
// password handling and the private Office catalog out of the public bundle.
const {check,valid,empty,attachments} = require('../record-state')

function isDeepStrictEqual(a,b){
  if(a===b) return true
  if(!a || !b || typeof a!=='object' || typeof b!=='object' || Array.isArray(a)!==Array.isArray(b)) return false
  const keys = Object.keys(a)
  return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k) && isDeepStrictEqual(a[k],b[k]))
}

module.exports = {
  check,valid,empty,attachments,
  visibleRecords:records=>records,
  checkOutcome:(_req,user)=>check(user.manager),
  randomUUID:()=>crypto.randomUUID(),
  isDeepStrictEqual,
  catalog:()=>({items:[],scopes:{},issue:'The controlled source files are available in the local installation.'})
}
