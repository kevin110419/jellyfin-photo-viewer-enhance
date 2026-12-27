'''새 시험 서버의 초기 설정, 라이브러리, 사용자 생성.

compose.yaml의 서버를 처음 시작한 뒤 한 번만 실행.
'''
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

SERVER = os.environ.get('SERVER', 'http://127.0.0.1:8096')
DATA = Path(__file__).resolve().parent / 'data'
NATIVE = os.environ.get('NATIVE')  # 컨테이너 대신 native_server.py의 서버 사용
MEDIA = str(DATA / 'media') if NATIVE else '/media'
PASSWORD = 'test'  # 이 컴퓨터에서만 접속 가능한 시험 서버 전용 값
CLIENT = 'MediaBrowser Client="testenv", Device="testenv", DeviceId="testenv", Version="1"'


def call(method, path, body=None, token=None, **query):
    url = f'{SERVER}{path}?{urllib.parse.urlencode(query)}'
    headers = {'Authorization': CLIENT + (f', Token="{token}"' if token else '')}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers['Content-Type'] = 'application/json'
    request = urllib.request.Request(url, data, headers, method=method)
    with urllib.request.urlopen(request, timeout=30) as response:
        content = response.read()
    return json.loads(content) if content else None


def wait(check, message, seconds=60):
    '''check()가 참인 값을 반환할 때까지 1초 간격으로 확인.'''
    for _ in range(seconds):
        try:
            if result := check():
                return result
        except (urllib.error.URLError, ConnectionError):
            pass  # 서버 시작 중
        time.sleep(1)
    raise TimeoutError(message)


def main():
    def server_info():
        info = call('GET', '/System/Info/Public')
        # DB 준비 중에 응답하는 임시 서버에는 이 값이 없음
        return info if 'StartupWizardCompleted' in info else None

    if wait(server_info, '서버 시작 실패')['StartupWizardCompleted']:
        raise SystemExit('이미 설정된 서버. 초기화: docker compose down -v')

    call('POST', '/Startup/Configuration',
         {'UICulture': 'ko', 'MetadataCountryCode': 'KR', 'PreferredMetadataLanguage': 'ko'})
    call('GET', '/Startup/User')  # 첫 사용자를 만드는 요청
    call('POST', '/Startup/User', {'Name': 'admin', 'Password': PASSWORD})
    call('POST', '/Startup/RemoteAccess', {'EnableRemoteAccess': True})
    call('POST', '/Startup/Complete')

    login = call('POST', '/Users/AuthenticateByName', {'Username': 'admin', 'Pw': PASSWORD})
    token = login['AccessToken']

    for name, can_download in (('download-on', True), ('download-off', False)):
        user = call('POST', '/Users/New', {'Name': name, 'Password': PASSWORD}, token)
        policy = user['Policy'] | {'EnableContentDownloading': can_download}
        call('POST', f'/Users/{user["Id"]}/Policy', policy, token)

    call('POST', '/Library/VirtualFolders',
         {'LibraryOptions': {'EnablePhotos': True, 'PathInfos': [{'Path': MEDIA}]}},
         token, name='사진', collectionType='homevideos', refreshLibrary='true')

    def scan_end_time():
        tasks = call('GET', '/ScheduledTasks', token=token)
        scan = next(task for task in tasks if task['Key'] == 'RefreshLibrary')
        return scan['State'] == 'Idle' and scan.get('LastExecutionResult', {}).get('EndTimeUtc')

    first_end = wait(scan_end_time, '라이브러리 스캔 미완료')
    # 앨범 커버는 하위 사진이 등록된 뒤의 스캔에서 생성되므로 한 번 더 실행
    call('POST', '/Library/Refresh', token=token)
    wait(lambda: scan_end_time() not in (False, None, first_end), '두 번째 스캔 미완료')

    items = call('GET', '/Items', token=token, recursive='true', fields='Path')
    for item in sorted(items['Items'], key=lambda item: item.get('Path') or ''):
        print(item['Type'], item['Name'], item.get('Path'), sep=' | ')


if __name__ == '__main__':
    main()
