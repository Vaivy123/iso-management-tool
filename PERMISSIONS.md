# Workspace access

One local installation serves one company. Company name and workspace name are display settings. Changing either leaves the records and assignments in the same database.

## Who can do what

| Activity | Admin | Manager | Project Owner |
| --- | --- | --- | --- |
| Create accounts, assign roles, disable access, edit workspace settings | Yes | No | No |
| Read company records, audit evidence and files | All | All | Assigned work and its related records only |
| Register certificates, record outcomes and manage transitions | No | Yes | No |
| Manage audits, findings and assignments | No | Yes | No |
| Add progress updates to actions and gaps | No | When assigned | When assigned |
| Complete checklists, save drafts and submit evidence | No | When assigned | When assigned |
| Browse Forms & Registers | All entries | All entries | Sources applicable to assigned projects |
| Download private templates and completed examples | Yes | Yes | No |
| Open a controlled reference | Yes | Yes | Assigned project references only |
| Create projects, choose assignee, extend scope, attach a record to an audit | No | Yes | No |
| Save, submit and update a project register | No | When assigned | When assigned |
| Decide a source review and confirm functional authority | No | Independent Manager only | No |
| Link the controlled original to project evidence | No | Yes | No |
| Assign an FRM/17 checker and confirm competence against REG/10 | No | Yes | No |
| Record the seven results, conformity or findings | No | When assigned as an independent checker | No |
| Authorize release of the checked revision | No | With FRM/16 authority, excluding author and submitter | No |
| Review evidence, accept checklists, verify closure or return work | No | Another person's submission | No |
| Publish form templates | No | Yes | No |
| Draft, approve and publish controlled documents | Read only | Yes, with independent approval | Read linked published revisions only |
| Finalize management reviews | No | Yes | No |
| Preview, print and export audit packs | No | Yes | No |

**Independent review** applies to actions, transition gaps, checklists, controlled revision submissions and evidence registered with a signed-in account. A Manager can submit assigned work. A different Manager must accept, verify, return or approve that submission. A role change does not erase the recorded submitter. The server checks the submitting account and the name recorded on the submission. It checks permissions again on every write and export. Managers can publish a revision after independent approval.

**Assignments** use the person's exact full name, including capitalization. Existing names, ownership and submission histories are retained. A Manager assigns a checklist on the audit page. The assigned person works on the version selected at creation. Project Owners use **My actions** to record progress, submit or resubmit evidence, and complete checklists. Managers can change the owner of an open or returned action or gap. Progress updates leave the verification status unchanged.

For controlled documents, **Revision assigned to** selects the person responsible for submitting that draft. Only the assigned document editor can change draft content or submit it. A Manager can change the assignment before submission without changing the document owner or any published revision.

## Deliverable Checking & Release

In **Forms**, choose **New check** under **Deliverable Checking & Release**. The supplied source is **ACF/QMS/FRM/17, Rev 2.0**, dated 18 September 2026. A Manager can assign a check with or without an audit. Project Owners open assigned checks in **My actions**. The deliverable author is recorded separately from the signed-in person submitting the check.

**FRM/17 requires separate accounts from submission through release.** Local single-user mode supports previews and drafts. Earlier submissions without a verified author remain available for reference and cannot be used to authorize release.

1. The assigned Project Owner or Manager enters the deliverable details and the author’s exact account name. The server resolves that name to an active login and records the submitter separately. Row evidence is optional at this step.
2. A Manager selects an independent reviewer and confirms competence against REG/10 for this check. A register reference can be added. Both the author and submitter are excluded from checking, including after role changes. A Manager’s submission requires a different Manager as checker.
3. The assigned checker records a result and evidence for all seven rows. Select existing evidence or use **+** to add it. The same record may support several rows. Initials are optional. Any failed row requires **Does not conform** and findings. The server records the signed-in checker, role and timestamp.
4. After a return, the assignee can submit a correction with a new revision. The project and deliverable number stay fixed. Each re-check has a new assignment and competence confirmation. **Previous checks** preserves earlier results, evidence, findings and names. Publishing additional fields under **Form versions** leaves the original version in use throughout a re-check.
5. After all seven checks conform, a Manager other than the author or submitter confirms FRM/16 authority and enters the exact checked revision. The checker may also authorize release if they have that authority. The server verifies the submission, form version and revision and records the authorizer and time. Release creates a linked record under **Requirements & Evidence** and makes a linked audit’s completed checklist available for its audit pack.

The app records the manager’s confirmations. REG/10 and FRM/16 are maintained outside this app. Release records authorization only and sends no files to the customer.

## Local single-user mode and separate-account mode

| Behavior | Local single-user mode | Separate-account mode |
| --- | --- | --- |
| Identity | One configured operator for every request. The header shows **Local operator**. | Each request requires a valid, enabled account. The header shows **Signed in**. |
| Permissions | The operator's configured role and exact assignment name apply. | The server resolves the role and assignment for the signed-in user on each request. |
| Reviewer identity | The server records the configured operator name. Anyone using the same server shares it. | The server records the signed-in name, login and time. It ignores reviewer names and roles in submitted forms. |
| Formal submissions | The operator cannot review work submitted under the same name. One shared operator cannot establish independent review. | A submitter cannot verify, accept, approve or return their own work. Manager submissions require a different Manager. |
| Evidence register | The local Manager can add and assess a library entry in one session. | The server records who registered each new entry. Another eligible reviewer must assess it, including when the entry is reused for a different requirement. |

Use separate accounts for independent review. Historical entries without a recorded submitter remain available for review. The app cannot verify who originally created those entries.

## What the server checks

The server filters the initial page data and every workspace response. For a Project Owner, the allowed records come from assigned actions, gaps and checklists. Related information includes the relevant finding or requirement, the pinned checklist version, linked evidence and the specific published revisions linked to that evidence. Another revision of the same document requires its own link.

Direct record requests and file downloads trigger a fresh access check on the server. Inaccessible evidence, revisions and files return 404. Role and assignment failures on updates return 403 without saving changes. Reassignment affects subsequent requests immediately. Refresh an open tab to update its menus and remove previously loaded data.

The server creates checklist versions and records publication details. Published versions, findings and review decisions cannot be overwritten by saving a collection. Only a Manager can generate a pack from the stored audit and selected records.

## Sign-in and account management

The existing local operator mode uses `ISO_WORKSPACE_USER` and `ISO_WORKSPACE_ROLE`. Defaults are `Maya Rao` and `Manager`. **Without configured sign-ins, everyone who can connect to this loopback server gets that operator's access.** Use this mode only for a trusted single operator.

For separate sign-ins, keep existing `ISO_WORKSPACE_USERS` accounts and configure an Admin through that environment variable. For an installation with no accounts, start the server with `ISO_WORKSPACE_ROLE` set to `Admin`, then open **Administration** and create the first Admin login. Sign in with it and add the Managers and Project Owners. Use the existing full names for assignments. An Admin needs a second Admin to change their own role or disable their account.

The existing HTTP Basic sign-in accepts both environment accounts and accounts created in Administration. Browser profiles can retain credentials, so use separate profiles for different people. Keep the service on loopback. If exposed remotely, protect the connection with TLS. The configured `ISO_OUTCOME_KEY` is still required when saving certification decisions.

`ISO_WORKSPACE_USERS` is a JSON object keyed by login. Each value has `name`, `role` and `password`. Keep secrets in the server environment. The following example uses placeholders.

```json
{
  "ops": {"name":"Alex Kim","role":"Admin","password":"<admin secret>"},
  "quality": {"name":"Maya Rao","role":"Manager","password":"<manager secret>"},
  "review": {"name":"Sam Roy","role":"Manager","password":"<second manager secret>"},
  "project": {"name":"Dev Patel","role":"Project Owner","password":"<owner secret>"}
}
```

New accounts store salted password hashes in SQLite. For environment accounts the original credentials remain in the environment. Role changes and disabled status are saved separately. No password or password hash is returned by the accounts API.

## Legacy roles and migration

| Previous role | Handling |
| --- | --- |
| Quality manager | Recognized as Manager at sign-in. The assignment and independent review rules apply. |
| Process owner | Recognized as Project Owner at sign-in. Existing ownership stays intact. |
| Auditor, including Auditor with reviewer permission | Flagged. Retains audit, published document, finding and checklist access. Explicit reviewer permission still applies to eligible work. |
| Reviewer | Flagged. Retains review and document permissions for eligible work. Cannot decide Manager submissions. |
| Viewer | Flagged. Retains certificate overview access only. |
| Unrecognized role | Access denied pending a deliberate assignment by an Admin. |

Flagged accounts have no exact equivalent. They keep their existing role until an Admin confirms a replacement. No account automatically receives Admin access. Prior decisions and original record owners are preserved.

The app controls access to stored URLs, revision records and file downloads. External hosts govern access to their own URLs. Previously downloaded copies are outside the workspace.

## Storage and tests

See [Acufore rollout and owner decisions](ROLLOUT.md) for source checks, effective revisions, applicability, and role-specific approval gates. A signed project uses the login and name of the assignee. A local Manager can try the layouts and complete record-only work. Independent approvals require a different Manager. FRM/17 requires separate accounts. A project release also checks the active Manager against the approved FRM/16 authority or deputy.

Run `npm start` with Node.js 24. The server opens `.workspace/iso.sqlite`. This directory is excluded from source control. Protect it and the server environment with local OS permissions.

Before enabling separate accounts, open the app as the local Manager in the original browser profile. On an empty database the app can import its previous `quality-workspace.v1` data and IndexedDB attachments automatically. Use the same local URL and port as before. The import commits files and metadata together before removing the migrated browser copies. Separate-account mode rejects browser imports so an uploaded history cannot bypass independent review. Import does not merge independent browser profiles. A configured outcome key is required if legacy decisions exist. The request limit is 64 MiB including encoded attachments.

Run `npm test` for Playwright and direct HTTP tests. The suite uses isolated databases and temporary accounts. It also tests legacy import, restart persistence, stale updates and the complete certification, transition, audit, checklist, review, document and export workflows.
