'''모든 사진과 앨범 커버의 이미지 응답을 기록해 CSV로 저장.

사용법: python3 measure_images.py results/baseline/images.csv
'''
import csv
import hashlib
import io
import os
import subprocess
import sys
import time
import urllib.parse
import urllib.request

from PIL import Image

from setup_server import DATA, NATIVE, PASSWORD, SERVER, call

CONTAINER = os.environ.get('CONTAINER', 'photo-view-enhance-test')
ACCEPT = 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8'  # Chrome의 <img> 요청과 동일
REQUESTS = {
    '목록': {'fillHeight': 240, 'fillWidth': 320, 'quality': 96},
    '뷰어(다운로드 권한 없음)': {'quality': 90},
}


def error_count():
    if NATIVE:
        return (DATA / 'server.log').read_text(encoding='utf-8', errors='replace').count('Error encoding image')
    log = subprocess.run(['docker', 'logs', CONTAINER], capture_output=True, text=True, check=True)
    return (log.stdout + log.stderr).count('Error encoding image')


def fetch(item, options):
    query = urllib.parse.urlencode(options | {'tag': item['ImageTags']['Primary']})
    request = urllib.request.Request(f'{SERVER}/Items/{item["Id"]}/Images/Primary?{query}',
                                     headers={'Accept': ACCEPT})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.headers['Content-Type'], response.read()


def inspect(content):
    try:
        with Image.open(io.BytesIO(content)) as image:
            return f'{image.width}x{image.height}', getattr(image, 'n_frames', 1)
    except OSError:
        return '판독 불가', '판독 불가'


def main():
    token = call('POST', '/Users/AuthenticateByName', {'Username': 'admin', 'Pw': PASSWORD})['AccessToken']
    items = call('GET', '/Items', token=token, recursive='true', fields='Path',
                 includeItemTypes='Photo,PhotoAlbum')['Items']
    with open(sys.argv[1], 'w', newline='', encoding='utf-8') as file:
        writer = csv.writer(file, lineterminator='\n')
        writer.writerow(['경로', '유형', '요청', '회차', 'Content-Type', 'byte', '크기', '프레임 수',
                         '새 오류 로그', 'sha256'])
        for name, options in REQUESTS.items():
            for attempt in (1, 2):
                for item in sorted(items, key=lambda item: item['Path']):
                    before = error_count()
                    content_type, content = fetch(item, options)
                    time.sleep(0.05)  # 로그는 응답과 별도로 기록되므로 잠시 대기
                    writer.writerow([item['Path'], item['Type'], name, attempt, content_type, len(content),
                                     *inspect(content), error_count() - before,
                                     hashlib.sha256(content).hexdigest()[:16]])


if __name__ == '__main__':
    main()
