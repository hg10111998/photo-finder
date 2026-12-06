# Moments on Cloudflare

This is a separate Cloudflare version. It uses a Worker to serve the website and API, R2 for original photos and face thumbnails, D1 for the face index, with no sign-in. The browser runs face-api.js (SSD MobileNet and face recognition models). All visitors use the same shared library. The existing Python app and its data are not migrated automatically.

## Before deploying

1. Revoke the R2 credential previously exposed in the build log. This app uses an R2 binding, not an API key. Remove old R2 keys from Worker variables and repository files; never commit secrets.
2. In Cloudflare create an R2 bucket called `photo-finder` and a D1 database called `photo-finder-db`. If you use different names, edit `wrangler.jsonc`. Obtain the D1 ID with `npx wrangler d1 list` and replace `REPLACE_WITH_D1_DATABASE_ID`.
3. Install Node.js, then in this directory run:

```sh
npm install
npx wrangler login
npx wrangler d1 execute photo-finder-db --remote --file=schema.sql
npm test
npx wrangler deploy
```

Cloudflare's Git integration: push this directory into your GitHub repo. In the existing Worker build settings set root directory to `cloudflare-app` (or the correct path in the repo), build command `npm ci`, and deploy command `npx wrangler deploy`. Set up the D1 ID and R2 bucket before deployment. This uses Workers static assets rather than a separate Pages project so the frontend and API share an origin. The Workers assets are distributed over Cloudflare's network.

## Operation and limits

Choose files or a directory on a mounted pen drive. The browser loads face-api.js and model weights from jsDelivr, detects faces locally, uploads each original (JPEG/PNG/WEBP, max 10 MB) and face descriptors, and assigns each detected face to an shared group. R2 stores original objects under `photos/` and face thumbnails and photo copies under `groups/<id>/`. R2 uses prefixes, not actual folders. Search compares the selfie with stored group descriptors. Downloads use original bytes. ZIP downloads are generated in browser memory.

This is a public shared library: anyone can search and download photos, including by supplying someone else’s photo. Do not upload private photos or biometric data unless everyone involved has consented to public access. This is an initial implementation, not a validated production system. Face comparisons can merge different people or miss photos. Embeddings and crop metadata are provided by the browser and can be manipulated; a face match is not identity verification. Concurrent uploads to the same account can create duplicate groups, and D1 and R2 operations cannot be atomic; failed uploads can leave orphaned objects. There is no deletion, quota/rate limiting, or automatic recovery from partially failed writes. Models and JS are fetched from a third-party CDN; protect your supply chain by self-hosting verified model and JS files for production. Obtain consent and establish biometric-data retention and deletion procedures before use. Large libraries, slow devices, large ZIPs and request limits require further engineering. R2 copies for group photos count toward storage usage. Cloudflare free-tier limits and charges may apply.

The D1 database contains biometric descriptors and is essential for searches; R2 alone is insufficient for recovery. Back up D1 and R2 separately. Existing R2 photos or local Python SQLite data are not automatically indexed. There is no liveness check or individual access control. Anyone with the URL can upload, search, and download all photos.

## Exact duplicate replacement

When you upload a byte-for-byte identical image again, the new upload replaces all previously indexed copies and their group links. SHA-256 selects candidates and the server verifies the full bytes before replacing them. Files with different bytes, including recompressed or edited versions, are kept separately. Older unindexed uploads are checked too; this can be slow because their originals must be read from R2. The new record is committed before old R2 objects are removed; the page reports a warning if cleanup fails. Re-uploads that fail face detection do not replace the old entry. Avoid simultaneous uploads of the same file; concurrent requests are not serialized and may still create duplicates.

For an existing deployment, apply the schema update before deploying the new Worker: `npx wrangler d1 execute photo-finder-db --remote --file=schema.sql`. This adds the `photo_hashes` table without deleting existing data.
