// The UI and HTTP handlers evaluate these predicates independently. Only the
// server supplies the actor and looks up the stored record for a mutation.
const access = {
  review(user,submission){
    if(!user.review || !submission) return false
    if(submission.login && submission.login===user.login) return false
    if((submission.by || submission.submittedBy)===user.name) return false
    return !['Manager','Quality manager'].includes(submission.submittedRole) || user.manager
  },
  reviewEvidence(user,item,link,gaps){
    return access.review(user,item) && !gaps.some(g=>g.requirementId===link.requirementId && g.evidenceId===link.evidenceId)
  },
  createGap(user,data,req,link){
    return user.manager && !!data.transition && data.certificate?.edition!=='ISO 9001:2026' &&
      req?.edition==='ISO 9001:2026' && link?.decision==='Needs follow-up' &&
      !data.gaps.some(g=>g.requirementId===link.requirementId && g.evidenceId===link.evidenceId)
  },
  work(user,item){
    return (user.manager || user.owner) && item.owner===user.name
  },
  checklist(user,item){
    return (user.complete || user.owner) && (item.assignee || item.author)===user.name &&
      (!item.assigneeLogin || item.assigneeLogin===user.login)
  },
  project(user,project){
    return user.manager || user.admin || (user.owner && access.checklist(user,project))
  },
  applies(project,entry){
    return project.scopes.includes(entry.scope) || entry.also?.some(scope=>project.scopes.includes(scope))
  },
  independent(user,attempt){
    return !!(user.login && attempt?.authorLogin && attempt.login && access.review(user,attempt) &&
      user.login!==attempt.authorLogin && user.name!==attempt.answers.deliverableAuthor)
  },
  checkDelivery(user,attempt){
    const assignment = attempt?.assignments?.at(-1)
    return access.independent(user,attempt) && !attempt.review && !!assignment?.competenceConfirmed &&
      assignment.login===user.login && assignment.name===user.name && assignment.role===user.role
  },
  releasePlan(data,response){
    const project = response.projectId || data.projects?.find(p=>p.number.toLowerCase()===response.answers.projectNumber?.toLowerCase())?.id
    if(!project) return null
    return data.formResponses.filter(r=>r.projectId===project && r.catalogId==='003' && r.state==='Approved')
      .sort((a,b)=>b.submissions.at(-1).review.at.localeCompare(a.submissions.at(-1).review.at))[0] || false
  },
  releaseDelivery(user,response,data){
    const attempt = response.submissions.at(-1)
    const plan = access.releasePlan(data,response)
    if(plan!==null && !plan?.authorities?.some(u=>u.login===user.login && u.name===user.name)) return false
    return user.manager && !response.release && access.independent(user,attempt) &&
      attempt.review?.result==='Conforms' && attempt.review.decision==='Accepted'
  },
  revision(user,doc,rev){
    return user.documents && (rev.assignee || (user.manager?doc.owner:rev.createdBy))===user.name
  },
  approveRevision(user,rev){
    return user.documents && access.review(user,rev)
  },
  publishRevision(user,rev){
    return user.documents && user.review && !!rev.approvedAt && !rev.publishedAt
  },
  recordFinding(user){
    return user.complete || user.review
  }
}

if(typeof module!=='undefined') module.exports = access
