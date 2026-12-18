# Private Netlify workspace

The public landing page is a sign-in screen. The workspace, record APIs, and attachment downloads require a verified Netlify Identity account with workspace access. The local `npm start` workflow is unchanged.

## First sign-in

1. In the Netlify project's **Identity** area, invite the first workspace administrator. After they accept, give that Identity account the `workspace-admin` role. The administrator may need to sign out and back in after a role change.
2. The administrator signs in and opens **Administration** to set the workspace name and grant access. Invite each member through Identity and use the same email address when granting their **Manager** or **Project Owner** access. Creating a workspace membership does not send an invitation. The Administrator role is separate from membership and is managed through Identity.
3. Use a Manager account for certificate, audit, document and other operational workflows. To revoke a member's access, disable the membership in **Administration**. Reassign any open work separately.

The Netlify deployment applies the migrations in `netlify/database/migrations`. It starts with an empty workspace; it does not copy local SQLite data, browser records, or local accounts. Do not add private files or SQLite databases to the repository. Attachments are limited to 3 MB combined per save on the hosted workspace.

The Acufore source catalog requires originals held outside this repository and a local Python reader. Those originals were not supplied to Netlify, so source-backed catalog operations are unavailable in the hosted workspace. This does not prevent sign-in or use of the ordinary dashboard, records or already configured built-in templates.
