import io
import threading
import os
import sqlite3
import uuid
import zipfile
from pathlib import Path

import face_recognition
import numpy as np
from flask import Flask, abort, jsonify, render_template, request, send_file
from PIL import Image, ImageOps, UnidentifiedImageError
from storage import create_storage

storage = create_storage()

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ.get('PHOTO_FINDER_DATA', ROOT / 'data'))
PHOTOS = DATA / 'photos'
PHOTOS.mkdir(parents=True, exist_ok=True)
GROUPS = DATA / 'groups'
GROUPS.mkdir(parents=True, exist_ok=True)
index_lock = threading.Lock()
app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = 50 * 1024 * 1024
THRESHOLD = float(os.environ.get('FACE_MATCH_THRESHOLD', '0.45'))


def db():
    connection = sqlite3.connect(DATA / 'photos.db')
    connection.row_factory = sqlite3.Row
    return connection


with db() as connection:
    connection.executescript('''CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS faces (photo_id TEXT NOT NULL, encoding BLOB NOT NULL, FOREIGN KEY(photo_id) REFERENCES photos(id));
    CREATE TABLE IF NOT EXISTS face_groups (id TEXT PRIMARY KEY, encoding BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS group_photos (group_id TEXT NOT NULL, photo_id TEXT NOT NULL, UNIQUE(group_id, photo_id));''')


def load_image(file):
    try:
        image = ImageOps.exif_transpose(Image.open(file))
        image.load()
        if image.width * image.height > 40_000_000:
            raise ValueError('Image is too large.')
        image = image.convert('RGB')
        image.thumbnail((2000, 2000))
        return image
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise ValueError('Please choose a valid image.') from exc


def detect(image):
    pixels = np.asarray(image)
    locations = face_recognition.face_locations(pixels, model='hog', number_of_times_to_upsample=1)
    return list(zip(face_recognition.face_encodings(pixels, locations, num_jitters=1, model='large'), locations))


def encodings(image):
    return [encoding for encoding, _ in detect(image)]


def add_to_groups(connection, photo_id, image, faces):
    # Serialize assignments so concurrent uploads cannot create duplicate groups.
    for encoding, (top, right, bottom, left) in faces:
        groups = connection.execute('SELECT id, encoding FROM face_groups').fetchall()
        group_id = None
        if groups:
            matrix = np.stack([np.frombuffer(row['encoding'], dtype=np.float64) for row in groups])
            distances = np.linalg.norm(matrix - encoding, axis=1)
            best = int(np.argmin(distances))
            if distances[best] <= THRESHOLD:
                group_id = groups[best]['id']
        if group_id is None:
            group_id = uuid.uuid4().hex
            folder = GROUPS / group_id
            folder.mkdir(parents=True, exist_ok=True)
            margin = int(max(right-left, bottom-top) * .3)
            image.crop((max(0, left-margin), max(0, top-margin), min(image.width, right+margin), min(image.height, bottom+margin))).save(folder / 'thumbnail.jpg', 'JPEG', quality=90)
            if storage:
                storage.put(folder / 'thumbnail.jpg', f'groups/{group_id}/thumbnail.jpg')
            connection.execute('INSERT INTO face_groups VALUES (?, ?)', (group_id, np.asarray(encoding, dtype=np.float64).tobytes()))
        folder = GROUPS / group_id
        folder.mkdir(parents=True, exist_ok=True)
        target = folder / f'{photo_id}.jpg'
        if not target.exists():
            try:
                os.link(PHOTOS / f'{photo_id}.jpg', target)
            except OSError:
                import shutil
                shutil.copy2(PHOTOS / f'{photo_id}.jpg', target)
        if storage:
            storage.put(target, f'groups/{group_id}/{photo_id}.jpg')
        connection.execute('INSERT OR IGNORE INTO group_photos VALUES (?, ?)', (group_id, photo_id))


def migrate_existing():
    with index_lock, db() as connection:
        rows = connection.execute('SELECT id, path FROM photos WHERE id NOT IN (SELECT photo_id FROM group_photos)').fetchall()
        for row in rows:
            path = PHOTOS / row['path']
            if not path.exists():
                continue
            image = load_image(path)
            add_to_groups(connection, row['id'], image, detect(image))


migrate_existing()


@app.get('/')
def index():
    with db() as connection:
        count = connection.execute('SELECT COUNT(*) FROM photos').fetchone()[0]
    return render_template('index.html', count=count, storage_mode='Cloudflare R2 and this server' if storage else 'this server')


@app.post('/api/photos')
def upload():
    files = request.files.getlist('photos')
    if not files or len(files) > 50:
        return jsonify(error='Choose between 1 and 50 photos at a time.'), 400
    added, skipped = 0, []
    for file in files:
        name = Path(file.filename or 'photo').name
        try:
            image = load_image(file)
            faces = detect(image)
            if not faces:
                skipped.append(f'{name}: no face found')
                continue
            photo_id = uuid.uuid4().hex
            path = PHOTOS / f'{photo_id}.jpg'
            image.save(path, 'JPEG', quality=92)
            try:
                if storage:
                    storage.put(path, f'photos/{path.name}')
                with index_lock, db() as connection:
                    connection.execute('INSERT INTO photos VALUES (?, ?, ?)', (photo_id, name, path.name))
                    connection.executemany('INSERT INTO faces VALUES (?, ?)', [(photo_id, np.asarray(face, dtype=np.float64).tobytes()) for face, _ in faces])
                    add_to_groups(connection, photo_id, image, faces)
            except Exception:
                path.unlink(missing_ok=True)
                raise
            added += 1
        except ValueError as exc:
            skipped.append(f'{name}: {exc}')
    return jsonify(added=added, skipped=skipped)


@app.post('/api/search')
def search():
    if 'selfie' not in request.files:
        return jsonify(error='Please provide a selfie.'), 400
    try:
        faces = encodings(load_image(request.files['selfie']))
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    if len(faces) != 1:
        return jsonify(error='Please use a clear selfie with exactly one face.'), 400
    with db() as connection:
        groups = connection.execute('SELECT id, encoding FROM face_groups').fetchall()
        matching = [row['id'] for row in groups if np.linalg.norm(np.frombuffer(row['encoding'], dtype=np.float64) - faces[0]) <= THRESHOLD]
        if not matching:
            return jsonify(photos=[])
        placeholders = ','.join('?' for _ in matching)
        rows = connection.execute(f'SELECT DISTINCT photos.id, photos.name FROM photos JOIN group_photos ON photos.id = group_photos.photo_id WHERE group_photos.group_id IN ({placeholders})', matching).fetchall()
    return jsonify(photos=[dict(row) for row in rows])


def photo_path(photo_id):
    with db() as connection:
        row = connection.execute('SELECT path FROM photos WHERE id = ?', (photo_id,)).fetchone()
    if row is None:
        abort(404)
    path = PHOTOS / row['path']
    if not path.exists() and storage:
        storage.get(f"photos/{row['path']}", path)
    return path


@app.get('/photo/<photo_id>')
def photo(photo_id):
    return send_file(photo_path(photo_id), mimetype='image/jpeg', as_attachment=request.args.get('download') == '1', download_name=f'photo-{photo_id[:8]}.jpg')


@app.post('/api/download')
def download():
    ids = (request.get_json(silent=True) or {}).get('ids', [])
    if not isinstance(ids, list) or not ids or len(ids) > 500 or not all(isinstance(i, str) for i in ids):
        return jsonify(error='Choose up to 500 photos to download.'), 400
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as out:
        for photo_id in dict.fromkeys(ids):
            out.write(photo_path(photo_id), f'photo-{photo_id[:12]}.jpg')
    archive.seek(0)
    return send_file(archive, mimetype='application/zip', as_attachment=True, download_name='my-photos.zip')


@app.errorhandler(413)
def too_large(error):
    return jsonify(error='Upload is too large. The limit is 50 MB per request.'), 413


if __name__ == '__main__':
    app.run(host='127.0.0.1', port=5000, debug=False)
