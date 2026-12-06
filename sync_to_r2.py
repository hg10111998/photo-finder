"""Copy an existing local photo library and group thumbnails to configured R2."""
from pathlib import Path
import os
from storage import create_storage

storage = create_storage()
if storage is None:
    raise SystemExit('Set PHOTO_STORAGE=r2 and configure .env first.')
root = Path(os.getenv('PHOTO_FINDER_DATA', Path(__file__).resolve().parent / 'data'))
count = 0
for directory in ('photos', 'groups'):
    for path in (root / directory).rglob('*.jpg'):
        storage.put(path, path.relative_to(root).as_posix())
        count += 1
print(f'Uploaded {count} objects to R2.')
