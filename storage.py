"""Optional R2 object storage; local files remain a cache and index workspace."""
import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / '.env')


def create_storage():
    mode = os.getenv('PHOTO_STORAGE', 'local').lower()
    if mode == 'local':
        return None
    if mode != 'r2':
        raise RuntimeError('PHOTO_STORAGE must be local or r2')
    required = ['R2_ENDPOINT_URL', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']
    missing = [key for key in required if not os.getenv(key)]
    if missing:
        raise RuntimeError('Missing R2 settings: ' + ', '.join(missing))
    import boto3
    return R2Storage(boto3.client('s3', endpoint_url=os.environ['R2_ENDPOINT_URL'],
                                aws_access_key_id=os.environ['R2_ACCESS_KEY_ID'],
                                aws_secret_access_key=os.environ['R2_SECRET_ACCESS_KEY'],
                                region_name='auto'), os.environ['R2_BUCKET'])


class R2Storage:
    def __init__(self, client, bucket):
        self.client, self.bucket = client, bucket

    def put(self, path, key):
        self.client.upload_file(str(path), self.bucket, key, ExtraArgs={'ContentType': 'image/jpeg'})

    def get(self, key, path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.client.download_file(self.bucket, key, str(path))
