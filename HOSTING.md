# Netlify workspaces

The site opens directly into the shared company workspace at `/`. There is no sign-in: anyone who can reach the site URL can view, edit and download every record and attachment, and everyone works as a single shared Manager named "Workspace user". Records therefore do not show which person made a change, and workflows that need separate named people (such as assigning a deliverable to a checker) are not available. `/workspace` and `/sign-in` redirect to `/`. The local `npm start` workflow is unchanged.

The Netlify deployment applies the migrations in `netlify/database/migrations`. It starts with an empty workspace; it does not copy local SQLite data, browser records, or local accounts. Do not add private files or SQLite databases to the repository. Attachments are limited to 3 MB combined per save on the hosted workspace.

The Acufore source catalog requires originals held outside this repository and a local Python reader. Those originals were not supplied to Netlify, so source-backed catalog operations are unavailable in the hosted workspace. This does not prevent use of the ordinary dashboard, records or already configured built-in templates.

Run `node scripts/prepare-site.cjs` to build the public assets.
