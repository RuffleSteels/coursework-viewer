# Coursework viewer

Use Node 24 and npm. Run `npm ci` and `npm run dev`, then open
[the viewer](http://localhost:3000/coursework). Encrypted uploads use the same homepage and slide viewer as existing coursework.

Set NEXT_PUBLIC_BASE_PATH=/coursework, NEXTAUTH_URL=http://localhost:3000/coursework/api/auth,
NEXTAUTH_SECRET and ADMIN_PASSWORD in a private environment file. Use separate
development credentials. Sign in as admin. Keep secrets and data out of Git.
A local standalone build may contain .env. Build production images with the supplied
Dockerfile and .dockerignore.

Run `npm run lint`, `npm run build`, then `npm test`. The test launches the
standalone server on loopback port 39156 and uses temporary data inside the build.

## Upload lifecycle

Sign in before selecting a file. The browser checks the session before encryption, and the vault checks it again when accepting a new file. View links and published presentations still work without a sign-in.

New files and initial font data are staged under the uploading account until the library save. If the save fails, keep the tab open and retry within an hour. At startup and every five minutes, the Node server removes staging directories and temporary transfer files older than an hour. Cleanup skips existing permanent files, including older guest uploads, because some are still accessible by shared links.

## Shared presentations

Signed-in viewers can reopen their last 100 distinct shared presentations from **Shared with you**. The server stores the original view link in a separate encrypted account library after the file opens. Protected links still require the password on each new visit. Owner links and unsuccessful opens are excluded.

Owners can use **Share** to replace a link, set or change a password, or stop sharing. Changing access removes any public listing. Send the new link to readers. Earlier links stop authorising requests, including requests for edits. Already downloaded files and content loaded in an open tab cannot be recalled.

Back up the whole vault, including each `changes-<id>/access` file. The absence of that file denotes original, unrestricted link access for compatibility. The library write queue assumes one Node server process per data directory.

## Oracle rollout

1. Back up the private environment, presentation files and Nginx config outside the web root.
   Pause writes. Restrict access to /coursework during migration.
2. In /opt/docker/proxy/conf.d/default.conf replace the location block that aliases
   /coursework/slides/ with the following rule. Remove any other alias to that directory
   and the slide bind mount from the proxy service. Keep /coursework/ proxied to
   coursework:3000, including /coursework/media/. Remove the coursework analytics sub_filter. Forward PUT and DELETE along with GET and POST, including Authorization and If-Match. Check nginx -t and reload.

       location ^~ /coursework/slides/ { return 404; }

3. Before starting the new container, move public/slides to data/slides in the app
   checkout. Check the destination is absent before moving. Ensure container UID 1001 can write data, data/vault and data/slides. Verify all 131 pages, both JSON files and 11 videos.
4. Rebuild with docker compose up -d --build. Keep one app instance because storage
   and sign-in throttling are local. Use a trusted proxy rate limit on login and share
   verification. Set request size limits appropriate to the 100 MiB encrypted upload limit plus overhead (151m in Nginx).
5. Sign in, disable sharing and re-share with a fresh unique password. The previous
   metadata could be cached. Purge any shared caches of old slides and API responses.
   Previous downloads cannot be revoked. Legacy shares otherwise migrate to scrypt
   on first successful password entry.
6. Before restoring access, verify old slide paths return 404, signed-out media requests
   return 401, and authorized slides, videos, admin changes and sign-out work.
   For rollback keep the public route closed while restoring the backup.

## Native previews on macOS

Install PowerPoint, Rust and Poppler (pdfinfo and pdftoppm). From the repository run
`rustc --edition 2021 -O native/render.rs -o native/render` then `npm run studio`.
Visit http://127.0.0.1:3000/coursework. Use trusted local decks only.
PowerPoint opens a temporary copy for PDF export. It may come to the foreground.
Rendered originals are encrypted with the upload. Browser-only mode uses the single-slide renderer.
The local endpoint is disabled in production. See SCHOOL.md for the link roles and privacy limits.
