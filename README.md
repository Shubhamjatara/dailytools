# Dailytools

A private Next.js application hub with n8n and Cutroom shortcuts and **Upload Studio**. Built with TypeScript, Tailwind CSS v4, shadcn/ui-style source components (Radix Slot + CVA), JWT authentication, AWS SDK v3, and Google Sheets.

## Run locally

Use Node.js 22.12+ (Node 24 recommended).

```powershell
Copy-Item .env.example .env.local
npm install
npm run dev
```

Edit `.env.local` before signing in. Visit http://localhost:3000. Set `AUTH_EMAIL`, a strong `AUTH_PASSWORD`, and a random `JWT_SECRET` of at least 32 characters. Generate a secret with:

```shell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Set `N8N_URL` and `CUTROOM_URL` to the existing apps. Their own authentication remains separate; this hub does not provide single sign-on. `APP_URL` must exactly match the origin used in the browser (scheme, host, port). Use HTTPS in production.

## AWS setup

1. Create a private S3 bucket with Block Public Access enabled and default encryption enabled.
2. Set `AWS_REGION`, `S3_BUCKET`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY`. Temporary credentials also require `AWS_SESSION_TOKEN`. On AWS you can use a task/instance role instead of static credentials.
3. Give the app identity this policy, replacing `YOUR_BUCKET`:

```json
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":["s3:PutObject","s3:GetObject","s3:DeleteObject"],"Resource":"arn:aws:s3:::YOUR_BUCKET/uploads/*"}]}
```

4. Add bucket CORS, replacing the production origin (add localhost only when developing):

```json
[{"AllowedOrigins":["http://localhost:3000","https://tools.example.com"],"AllowedMethods":["POST"],"AllowedHeaders":["*"],"ExposeHeaders":["ETag"],"MaxAgeSeconds":3600}]
```

The server returns a signed POST URL and form fields, valid for 15 minutes. The browser sends bytes directly to S3. The policy enforces exact byte length, object key, and Content-Type. Videos are limited to 5 GB; thumbnails support JPEG, PNG, WebP, GIF, AVIF, and BMP with no application-imposed size cap. S3 request limits still apply. This is a single-request upload, not a resumable multipart upload. File types are validated from declared MIME metadata, not deep content inspection. Use this private app for trusted files.

## Google Sheets setup

### Option A: your Google OAuth client ID and secret

Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env.local`. Your dashboard login is separate. Use **Connect Google** inside Upload Studio to grant Sheets access and save the connection automatically. A manual `GOOGLE_REFRESH_TOKEN` is optional.

1. Enable Google Sheets API in the project containing your Web application OAuth client. Configure the consent screen and add your Google account as a test user if the app is in Testing mode.
2. Add `http://localhost:3000/api/google/callback` to that client's **Authorized redirect URIs**. For deployment, use your actual `APP_URL` followed by `/api/google/callback` instead.
3. Restart the app, sign in, open Upload Studio, and click **Connect Google**. Choose a Google account that can edit the spreadsheet and grant Sheets permission.
4. Google redirects back to Studio. The app exchanges the authorization code and saves an encrypted refresh token automatically. **Reconnect Google** replaces an expired or revoked connection.

The callback uses signed, short-lived state bound to the initiating login session, plus PKCE. Google errors and tokens are not displayed or logged. Stored tokens are encrypted with a key derived from `JWT_SECRET` and bound to the OAuth client and dashboard account. Keep `JWT_SECRET` stable; rotating it requires reconnecting Google.

Connections are saved in `.data/google-oauth.json` (or `GOOGLE_TOKEN_DIRECTORY`). This directory is excluded from Git, Docker build context, and source archives. Docker Compose mounts a persistent named volume. Other deployments need persistent writable storage; ephemeral/serverless filesystems are not suitable for this token store. Run one application instance. Saved credentials take priority over a manual environment refresh token.

The connection card reports that credentials have been saved, not that the token or spreadsheet has been live-verified on every page load. Sheets errors appear in Recent uploads. The app still requires the sheet ID and tab name in the environment.

#### Optional manual setup with OAuth Playground

1. Enable Google Sheets API in the project containing your OAuth client. Configure the OAuth consent screen; add your Google account as a test user if the app is in Testing mode.
2. Open your **Web application** OAuth client and add this authorized redirect URI: `https://developers.google.com/oauthplayground`.
3. Open https://developers.google.com/oauthplayground. In settings, select **Use your own OAuth credentials**, enter your client ID and secret, and choose **Server-side** flow and **Offline** access.
4. In Step 1, enter `https://www.googleapis.com/auth/spreadsheets`, click **Authorize APIs**, and sign in with an account that can edit the spreadsheet.
5. In Step 2, click **Exchange authorization code for tokens**. Copy the **refresh token** (not the access token).
6. Put these values in `.env.local` and restart the app:

```env
GOOGLE_CLIENT_ID=replace-with-your-client-id
GOOGLE_CLIENT_SECRET=replace-with-your-client-secret
GOOGLE_REFRESH_TOKEN=replace-with-your-refresh-token
GOOGLE_SHEET_ID=replace-with-your-spreadsheet-id
GOOGLE_SHEET_TAB=Uploads
```

Use the same OAuth client credentials when generating and using the refresh token. Keep all credentials server-side. The library refreshes access tokens automatically. Refresh tokens can expire or be revoked; reauthorize if needed. External consent apps in Testing mode typically issue refresh tokens that expire after seven days for the Sheets scope. See https://developers.google.com/identity/protocols/oauth2 for Google's expiration rules.

Both authentication options use the ten-column layout below.

### Option B: service account

Leave all three OAuth values empty to use this option.

1. Enable the Google Sheets API in your Google Cloud project.
2. Create a service account and JSON key. Put `client_email` into `GOOGLE_SERVICE_ACCOUNT_EMAIL` and `private_key` into `GOOGLE_PRIVATE_KEY`. Keep the PEM value in double quotes with literal `\n` for line breaks.
3. Create a spreadsheet and a blank tab named `Uploads` (or set `GOOGLE_SHEET_TAB`). Share the spreadsheet with the service-account email as **Editor**.
4. Copy the spreadsheet ID from `/spreadsheets/d/ID/edit` into `GOOGLE_SHEET_ID`.

The sheet uses exactly these ten columns, in order:

| Column | Field | Meaning |
|---|---|---|
| A | video_key | S3 video object key |
| B | title | Video title |
| C | description | Video description |
| D | thumb_key | S3 thumbnail key |
| E | is_video_uploaded | YouTube upload flag, initially FALSE |
| F | status | UPLOADING, UPLOAD_FAILED, READY; later managed by n8n |
| G | is_s3 | TRUE only after both files are verified in S3 |
| H | created_at | UTC ISO timestamp when the row is created |
| I | instagram | Upload to Instagram selection; TRUE by default, FALSE when unchecked |
| J | uploaded_on_instagram | Instagram publishing status; FALSE until the publishing workflow marks it TRUE |

Existing seven- or eight-column sheets are extended only when the new columns are empty. Newly added Instagram columns receive real FALSE booleans for existing records; existing Instagram values are preserved. Existing rows retain blank dates. Conflicting headers or data in H:J are not overwritten. RAW writes preserve formula-like text as text and write real booleans. Keep A:J in order. No internal tracking columns are added. Legacy 13-column sheets need separate migration.

## Workflow

Select or drop multiple videos. Each needs its own title and thumbnail; descriptions are optional. Review all details before clicking Upload. Files upload sequentially to keep bandwidth predictable, with progress and cancel controls. Details are locked after the first attempt to make retries consistent. To change a locked item, remove it from the local queue and add it again as a new upload.

The server creates a row before transfer with is_video_uploaded=FALSE, status=UPLOADING, is_s3=FALSE, and created_at. Completion verifies the session, signed receipt, and both S3 objects, then updates only status=READY and is_s3=TRUE. Failure sets status=UPLOAD_FAILED and is_s3=FALSE. The publishing flag and creation timestamp are preserved. Retry identity is encoded in S3 keys and the receipt, so no extra tracking columns are needed. Duplicate video keys are rejected. Removing an item from the page does not delete its files or row.

Keep the tab open. Closing it can leave UPLOADING rows and partial objects. Local File objects and retry receipts are not persisted across refreshes. After a refresh, re-add the files as a new upload and use Delete in the uploads table to remove abandoned rows and their files after checking them. Consider an S3 lifecycle policy for abandoned files according to your retention requirements; do not blindly expire files that your publishing workflow still needs.

### Delete saved uploads

Every saved row has a Delete button, with confirmation. The app resolves the selected row against its current data, deletes its video and thumbnail from the configured S3 bucket, then removes the actual Google Sheets row. Failed or partially successful file deletions retain the row so cleanup can be retried. Missing S3 objects can be deleted again safely. If Sheets removal fails after file deletion, refresh and retry the remaining row. References shared by another row and keys outside uploads/ are rejected to protect unrelated files.

The app identity needs s3:DeleteObject (included in the policy above). Versioned S3 buckets retain older object versions according to bucket retention settings; this action creates delete markers rather than purging versions. Already published YouTube or Instagram posts are not removed.

Stop uploads and external publishing workflows using the selected files before deleting. Delete is disabled while this page is uploading. Signed upload URLs already issued to other tabs remain valid until they expire and can recreate files. The app serializes its own writes and checks for moved/changed rows, but Sheets cannot atomically coordinate external editors or n8n; avoid simultaneous external row edits during deletion.

Each new video has an Upload to Instagram checkbox, checked by default. Before starting the upload, uncheck it to save instagram=FALSE; checked saves TRUE. The selection is locked once uploading starts to keep retries consistent. uploaded_on_instagram starts at FALSE regardless of selection; your publishing workflow can set it to TRUE after publishing. Existing Upload_on_instagram or upload_on_instagram headers are renamed automatically without changing stored values. This app does not publish to Instagram itself.

### n8n / YouTube

This application **does not publish directly to YouTube**. Have n8n poll rows with status=READY, is_s3=TRUE, and is_video_uploaded=FALSE. Retrieve video_key and thumb_key from S3 and use title/description. After successful video upload, n8n sets is_video_uploaded=TRUE and status=PUBLISHED. Use video_key for deduplication and keep the YouTube ID in n8n storage if needed, without extra sheet columns.

## Authentication and deployment

- Login and Next.js static assets are public. Every other application route passes JWT verification, and protected API handlers independently verify the cookie again. S3 requests use the signed S3 policy instead of the application JWT.
- Sessions last eight hours, use HttpOnly / SameSite=Strict cookies, and use Secure cookies on HTTPS. Mutating APIs require the configured Origin. JWTs are scoped by issuer and audience; upload receipts cannot be used as login sessions.
- Logout removes the browser cookie. Stateless tokens cannot be individually revoked; rotating `JWT_SECRET` invalidates all sessions. Changing the password alone does not revoke issued sessions.
- Login is limited to ten failed valid-format attempts per 15 minutes per running process. Add reverse-proxy rate limiting for production. Do not expose secrets via NEXT_PUBLIC variables.
- Run **one application instance**. In-process serialization prevents duplicate retry rows within that instance. Google Sheets is not a transactional database; multiple replicas, restarts during writes, and external edits can create races. Use a database/shared lock before scaling.

```shell
npm run typecheck
npm run lint
npm test
npm run build
npm start
```

Or `docker compose up -d --build`, then put your HTTPS reverse proxy in front of localhost:3000 and set `APP_URL` to that public origin. Secrets are injected at runtime and excluded from the Docker build context. The container runs as the non-root node user. Once dependencies install, commit the generated package-lock.json and switch production installs to `npm ci` for reproducibility.

## Verification status

Automated checks cover schema migration, boolean flags, row identity, deletion ordering, stale selections, shared objects, partial S3 failures, and existing authentication/upload behavior. Live S3 and Google Sheets deletion must be verified with disposable files in the configured deployment.

If login reports missing configuration, replace the template AUTH_PASSWORD and JWT_SECRET values in your local environment and restart the app. The source archive intentionally excludes .env.local and all actual credentials.

## CORS troubleshooting

This app uploads directly from the browser to S3 using POST. In AWS Console, open the configured bucket > Permissions > Cross-origin resource sharing (CORS) > Edit. Use config/s3-cors.json for http://localhost:3000. If rules already exist, append this rule to the existing array and preserve the other rules. If empty, paste the whole file.

The allowed origin must match the browser scheme, host, and port. localhost, 127.0.0.1, and a LAN address are different origins. Keep APP_URL aligned with the browser URL; restart after changing it. Use your actual HTTPS origin in production. Do not add OPTIONS to AllowedMethods; S3 handles preflight. Keep the bucket private.

If the error persists, check AWS_REGION against the bucket region and inspect the failing hostname/status. Permissions, expired signatures, and region redirects can also surface as CORS failures. Request origin rejected is the app's APP_URL check. Sheets calls happen on the server. Bucket settings could not be inspected or changed from this restricted environment.
