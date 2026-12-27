#!/bin/bash
# 새 시험 서버에서 플러그인 설치 전 기록, 설치, 전체 시험, 삭제까지 실행
# 사용법: ./run_all.sh <플러그인 DLL> <결과 폴더> (시험 파일을 먼저 생성. NATIVE를 지정하면 컨테이너 없이 실행)
set -eo pipefail
DLL=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
mkdir -p "$2"
OUTPUT=$(cd "$2" && pwd)
cd "$(dirname "$0")"

# 원본 파일의 크기, 수정 시각, 내용
snapshot() {
    python3 -c "
import hashlib
from pathlib import Path
for path in sorted(p for p in Path('data/media').rglob('*') if p.is_file()):
    print(path.as_posix(), path.stat().st_size, path.stat().st_mtime_ns, hashlib.sha256(path.read_bytes()).hexdigest())
" > "$OUTPUT/$1"
}

snapshot media-before.txt
if [ "$NATIVE" ]; then
    python3 native_server.py
    PLUGIN=data/server/plugins/PhotoViewEnhance
else
    docker compose up -d
fi
python3 setup_server.py > "$OUTPUT/setup.txt"
python3 measure_images.py "$OUTPUT/before.csv"

if [ "$NATIVE" ]; then
    mkdir -p "$PLUGIN"
    cp "$DLL" "$PLUGIN/"
else
    docker exec photo-view-enhance-test mkdir -p /config/plugins/PhotoViewEnhance
    docker cp "$DLL" photo-view-enhance-test:/config/plugins/PhotoViewEnhance/
fi
node -e "require('./measure_browser.js').restartServer()"

# 하나가 실패해도 나머지 결과를 모두 기록
FAILED=
check() {
    local name=$1
    shift
    echo "== $name"
    if "$@" > "$OUTPUT/$name.log" 2>&1; then
        cat "$OUTPUT/$name.log"
    else
        FAILED="$FAILED $name"
        cat "$OUTPUT/$name.log"
        # GitHub Actions의 화면에 실패 내용 표시. 줄바꿈은 %0A로 전달
        echo "::error title=$name::$(head -c 3000 "$OUTPUT/$name.log" | sed 's/%/%25/g' | awk '{ printf "%s%%0A", $0 }')"
    fi
}
compare_images() {
    python3 measure_images.py "$OUTPUT/after.csv" && python3 check_images.py "$OUTPUT/before.csv" "$OUTPUT/after.csv"
}
compare_media() {
    snapshot media-after.txt && cmp "$OUTPUT/media-before.txt" "$OUTPUT/media-after.txt" && echo '원본 파일 변경 없음'
}
check images compare_images
for name in still targets script names reset filter video animation settings remove; do
    check "$name" node "check_$name.js"
done
check media compare_media

if [ "$FAILED" ]; then
    echo "실패:$FAILED"
    exit 1
fi
