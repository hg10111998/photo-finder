# Moments photo finder

A local Python website that indexes faces in uploaded photos, searches them using a selfie, and downloads matching images individually or as a ZIP. Group photos are indexed for every detected face.

## Run locally

Python 3.10 or 3.11 is recommended. The `face-recognition` dependency uses dlib and may require CMake, a C++ compiler, and Python development headers. On macOS, install Xcode command line tools and CMake first.

```sh
cd face-photo-finder
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python app.py
```

Open http://127.0.0.1:5000. Upload photos, then take or upload a selfie. Camera access requires localhost or HTTPS. Photos without detected faces are skipped. The app stores normalized JPEGs and facial embeddings in `data/`; the selfie is processed in memory and is not saved. The downloaded images are normalized copies, not original files.

Set `PHOTO_FINDER_DATA` to change the storage directory, and `FACE_MATCH_THRESHOLD` to adjust the face-distance threshold (default 0.45; lower is stricter). Recognition is probabilistic: lighting, face size, pose and image quality affect results, and false matches or missed photos are possible. Validate the threshold on representative, consented images before relying on it.

This is a single-user local prototype. It has no authentication, access control, encryption, deletion interface, rate limiting, or liveness verification. Anyone with access to the server can upload, search, and download photos. Do not expose it to a network or deploy it for multiple users without adding those controls, consent and retention policies, and a production server. This model uses CPU-based detection, which trades speed and some detection accuracy for easier setup. Uploads are synchronous and large libraries will need background indexing and a vector index.

## Grouped storage and pen drives

Set `PHOTO_FINDER_DATA` to an absolute path on the desired storage device before starting the server, for example `PHOTO_FINDER_DATA="/Volumes/MyDrive/Moments" python app.py`. The drive must be mounted and writable. Photos are stored in `photos/`, and `groups/` contains a folder for each detected face with a cropped `thumbnail.jpg` and matching photos. The folder uses a regular thumbnail file; the operating system will not necessarily display it as the folder icon. The app compares selfies with the saved face embeddings associated with those thumbnails. Existing indexed photos are grouped automatically the next time the app starts.

Use **Choose photos** or **choose a folder** to select images from a mounted pen drive. Folder selection depends on browser support. Large selections are sent in batches up to 10 photos or 45 MB, with progress shown in the page. Face detection is CPU-intensive, and each image must be indexed; speed depends on image size and hardware. Photos are hard-linked into groups when possible, otherwise copied. Grouping uses one representative face per group, so mistakes and missed matches are possible, particularly with changes in pose or lighting. Back up the storage and validate grouping before relying on it.

## Cloudflare R2 setup

1. In the Cloudflare dashboard, open **Storage & databases → R2 → Overview**, create a bucket, and note its name.
2. On the R2 overview page, select **Manage** next to API Tokens and create an account or user API token. Give it **Object Read & Write** access scoped to your bucket. Copy the **Access Key ID** and **Secret Access Key** when shown; the secret cannot be viewed again. Find the S3 API endpoint on the R2 overview or token confirmation page. Cloudflare documents these steps at https://developers.cloudflare.com/r2/get-started/s3/.
3. In the `face-photo-finder` directory, run `cp .env.example .env`. Edit `.env` and fill in `R2_ENDPOINT_URL`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY`. Keep `.env` private; it is ignored by Git. These are environment variables for the **Python app**, not variables configured on the Cloudflare dashboard. Actual process environment variables take precedence over `.env`.
4. Install dependencies with `pip install -r requirements.txt`, then run `python app.py`. Keep the bucket private. The server accesses R2 using its credentials; the browser does not receive them.
5. To copy the existing local photo library and group thumbnails to the configured bucket, stop the server and run `python sync_to_r2.py` once, then restart the server. The command copies files and can be rerun; it does not remove local files.

In R2, `photos/` holds indexed JPEGs and `groups/<group-id>/` holds face thumbnails and copies of matching photos. R2 uses object-key prefixes rather than real folders. New uploads are saved to R2 and cached locally. The SQLite index and biometric embeddings remain local in `PHOTO_FINDER_DATA`; back up that entire directory as well as the bucket. R2 alone cannot reconstruct the index. If a cached original is missing but its index remains, the app retrieves it from R2. An upload failure can leave unreferenced objects in the bucket. This prototype is for photos, not PDF or Word documents. It does not index objects uploaded directly to R2. Upload them through the app.
