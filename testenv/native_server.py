'''컨테이너 없이 이 컴퓨터에서 Jellyfin 시험 서버를 시작. 이미 실행 중이면 종료 후 다시 시작.

환경 변수: JELLYFIN(실행 파일), FFMPEG(ffmpeg 실행 파일)
설정과 플러그인은 data/server, 로그는 data/server.log에 저장
'''
import os
import signal
import subprocess
import time
from pathlib import Path

DATA = Path(__file__).resolve().parent / 'data'
PID_FILE = DATA / 'server.pid'


def stop():
    try:
        pid = int(PID_FILE.read_text())
        os.kill(pid, signal.SIGTERM)
    except OSError:
        return  # 실행한 적이 없거나 이미 종료됨
    if os.name == 'nt':
        time.sleep(3)  # Windows에서는 즉시 강제 종료되며, 파일 잠금이 풀릴 때까지 대기
        return
    for _ in range(60):
        try:
            os.kill(pid, 0)
        except OSError:
            return
        time.sleep(0.5)
    raise TimeoutError('서버 종료 실패')


def main():
    DATA.mkdir(exist_ok=True)
    stop()
    server = DATA / 'server'
    with open(DATA / 'server.log', 'ab') as log:
        # 이 스크립트가 끝나도 서버가 계속 실행되도록 분리
        options = {'creationflags': subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.DETACHED_PROCESS} \
            if os.name == 'nt' else {'start_new_session': True}
        process = subprocess.Popen(
            [os.environ['JELLYFIN'], '--datadir', server, '--configdir', server / 'config', '--cachedir', server / 'cache',
             '--logdir', server / 'log', '--ffmpeg', os.environ['FFMPEG']],
            stdin=subprocess.DEVNULL, stdout=log, stderr=log, **options)
    PID_FILE.write_text(str(process.pid))


if __name__ == '__main__':
    main()
