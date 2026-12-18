// Shared by the server stores and the standalone browser store.
function check(condition,status=403,message='You do not have permission for this operation.'){
  if(!condition) throw Object.assign(new Error(message),{status})
}
const valid = condition=>check(condition,400,'Invalid record or workflow state.')

const empty = ()=>({requirements:[],evidence:[],links:[],gaps:[],audits:[],correctiveActions:[],
  certificateHistory:[],outcomes:[],templates:[],formResponses:[],managementReviews:[],controlledDocuments:[],projects:[]})

function attachments(data){
  const files = new Map()
  const add = file=>{if(file) files.set(file.id,file.name)}
  for(const doc of data.controlledDocuments) for(const rev of doc.revisions) add(rev.file)
  for(const outcome of data.outcomes){ add(outcome.document); add(outcome.certificate?.document) }
  for(const cert of [data.certificate,...data.certificateHistory]) add(cert?.document)
  return files
}

module.exports = {check,valid,empty,attachments}
