# Acufore Forms & Registers

Open [Forms & Registers](http://127.0.0.1:5173/#catalog). In the pilot, sign in as a Manager, create a project and select its owner and scope. Open a source from the project checklist to start work. The Manager can choose a related audit at start. A Project Owner can start applicable records except FRM/17, which the Manager assigns.

All 32 sources reconciled to revision 2.0 effective 18 September 2026. The first tab of entry 015 also carries an older version stamp. There are 15 Word layouts, nine workbooks with 14 sheets, and eight controlled references. Fourteen Word forms and eight workbooks accept records. The two held layouts are available for unsaved Manager practice only. The table identifies six usable entries where a document owner still needs to confirm the mapping. Flags do not constitute controlled approval.

## Entry checks

| ID | Controlled code | Availability | Use and decision |
| --- | --- | --- | --- |
| 001 | ACF-QMS-FRM-08 | Form | Nonconformity. Process owner records cause and action. Management Representative confirms effectiveness for closure. |
| 002 | ACF-QMS-PRO-04 | Reference | Nonconformity and corrective action, including rollback events. |
| 003 | ACF-QMS-FRM-16 | Form | Project plan before work. Head of Operations approval. Enter the release Manager and optional deputy by exact account name, followed by a comma and role. |
| 004 | ACF-QMS-FRM-17 | Signed form | Per deliverable revision. Independent competent checker, seven checks and FRM/16 authority. |
| 005 | ACF-QMS-FRM-18 | Form | Team change. Outgoing and incoming confirmations, then Project Manager. |
| 006 | ACF-QMS-PRO-08 | Reference | Project realisation, checking, handover and release. |
| 007 | ACF-QMS-FRM-19 | Form | Property receipt after NDA and terms. Six checks, notification of problems and Project Manager sign-off. |
| 008 | ACF-QMS-FRM-20 | Form | Property disposition. Five clearance locations. Management Representative verifies before REG/11 closure. |
| 009 | ACF-QMS-PRO-09 | Reference | Customer property and data. |
| 010 | ACF-QMS-FRM-21 | Form | Feedback or complaint. Seven rating rows plus comments and BD Head sign-off. |
| 011 | ACF-QMS-PRO-10 | Reference | Customer monitoring and satisfaction. |
| 012 | ACF-SW-FRM-01 | Form · confirm | Project plan and methodology, Software Department Manager approval. Validate the blank sections inferred from the completed plan. Referenced sprint plan FRM/02 was absent. |
| 013 | ACF-SW-FRM-03 | Worksheet | Test / QA records execution, expected and actual results in ten columns. |
| 014 | ACF-SW-FRM-04 | Register | Ten columns. Development and QC results are independent. QA reviews the record. |
| 015 | ACF-SW-FRM-05 | Held | BAUMALIGHT process workbook. Confirm code and reconcile the Task 1 Ver.1 stamp dated 23 January 2025 with Task 2. |
| 016 | ACF-SW-FRM-05 | Held | Pull and commit checklist. Confirm separate controlled codes and which document satisfies the release checklist in PRO/01 and PRO/02. |
| 017 | ACF-SW-FRM-06 | Form · confirm | Personal data. Nineteen security and privacy checks. Confirm authority for the proposed security review. |
| 018 | ACF-SW-FRM-07 | Form · confirm | Blank feature and bug-fix record derived from a completed example. Confirm what additional customer release documentation is required. |
| 019 | ACF-SW-FRM-08 | Form · confirm | Project closure and open items. Project Manager approval. Validate the inferred blank format. |
| 020 | ACF-SW-FRM-09 | Register | Tool owner maintains nine validation and periodic review columns. |
| 021 | ACF-SW-FRM-10 | Worksheet · confirm | One release baseline, nine fixed configuration items. Confirm Jira wording against the Zoho Sprints procedure. |
| 022 | ACF-SW-FRM-11 | Register | Department knowledge index. Seven columns track owner, location and review details. |
| 023 | ACF-SW-FRM-12 | Form | Software Department Manager decision before delivery. Approved terms are locked. Project Manager reviews closure. |
| 024 | ACF-SW-FRM-13 | Register | Read-only control sheet, maintenance log, patches, deployments and monthly review. The four grids have 16, 14, 15 and 9 columns. The department Manager reviews monthly changes. |
| 025 | ACF-SW-FRM-14 | Form | Deployment plan. Thirteen prechecks, rollback, technical and QA confirmation and Software Department Manager authorisation. Record applicable Director and customer sign-offs. |
| 026 | ACF-SW-FRM-15 | Form | Execution against the approved plan and exact version. QA verification or rollback with NCR, then Project Manager closure. |
| 027 | ACF-SW-PRO-01 | Reference | Software lifecycle, QA, release, tool validation and knowledge. |
| 028 | ACF-SW-PRO-02 | Reference | Project execution and Zoho Sprints. |
| 029 | ACF-SW-PRO-03 | Reference | Maintenance, enhancement and deployment. |
| 030 | ACF-SW-STD-01 | Reference | Web and application technical standard. |
| 031 | ACF-QMS-REG-11 | Register | Seventeen customer property columns. Record NDA and verified closure certificate before final disposition. |
| 032 | ACF-QMS-REG-12 | Register · confirm | Eleven customer-specific requirement columns. Confirm custodian and contract-review handoff. QMS PRO/07 is outside the supplied set. |

## How records work

- All projects include project planning, delivery, customer requirements and feedback. A Manager adds applicable scopes at creation or uses **Extend scope** when new work arises. Maintenance includes deployment, and deployment and web work include software development. Handover, nonconformity, property and personal data are explicit selections. These selections indicate applicability. Actual contract terms and external authorisations must still be checked by the responsible people.
- A project has one assigned account. The existing three workspace roles remain in force. For duties such as QA, Operations, BD Head and Management Representative an independent Manager confirms their authority and the required supporting sign-offs. These confirmations are human attestations. The app does not verify external signatures, customer contracts, professional competence or job titles. Enter customer or Director authorisation details in the source fields. REG/10 competence is confirmed by the assigning Manager.
- A returned submission retains its exact source and digital version, answers, reviewer, timestamp and comments. Recorded entries and approved final submissions create evidence automatically. Opening that evidence displays that submission even after register updates. For FRM/17 the releasing Manager must be independent of the author and submitter, conforming results must match all seven checks and the submitted revision, and a catalog project requires an approved FRM/16. Standalone deliveries outside registered projects retain the existing authority confirmation.
- To link a reference, open it from the project and select existing evidence. On first link, the issued bytes and SHA-256 digest are pinned as a private revision in Controlled Documents. The original's stated approver is displayed separately from the importing Manager. Issued references are read-only. Linking never invents an approval timestamp.
- The three completed Word examples and the three example rows in the maintenance workbook are excluded from blank records. A Manager or Admin may download the private original from its detail page. No example becomes evidence automatically.

## Installation and verification

Use Node.js 24 and Python 3.9 or newer with the standard library. The default private directory is the current user's Downloads/acufore-iso-forms. Set `ISO_ACUFORE_ROOT` for a different private location and `ISO_PYTHON` for a different Python executable. Start with `npm start`. The catalog reader checks the expected identifiers, code and type, original hashes, Word content and headers, workbook tabs, populated cells, merges and validations at startup. Restart after controlled source changes. Review the policy and layout mappings for revised structures before use.

No source directory is served statically. The original files and catalog stay outside the repository. The app stores pinned layouts and linked reference bytes in the existing private SQLite database. Protect both the private folder and the workspace database. If the folder is unavailable, existing records remain in the database. New catalog work needs the private reader and verified originals.

Run `npm test` with the source directory available. The sample workspaces exercise each usable layout, both publication blocks, independent review, register updates, a controlled document download and assigned-user access. The browser checks include reloads and the exact-revision FRM/17 correction and release scenario. The production workspace is not seeded.
