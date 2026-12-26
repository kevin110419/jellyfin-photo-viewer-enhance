# 0단계 기준값

- 측정일: 2026-12-25
- 상태: 플러그인 없는 Jellyfin 12.4.0 (`jellyfin/jellyfin:12.4` 컨테이너, Linux x64)
- 브라우저: Chromium 159.0.8154.112, headless, 1280x800
- 측정 컴퓨터: Intel Xeon 2.10GHz 4코어, GPU 없음
- 원본 기록: [results/baseline](results/baseline)

## 1. 시험 환경 실행

- 필요 프로그램: Docker, Python 3.10 이상, Pillow 11 이상, ffmpeg(libwebp·libx264 포함), Node.js, Playwright(Chromium)
- .NET 10 SDK: `mcr.microsoft.com/dotnet/sdk:10.0` 컨테이너 사용(10.0.405 실행 확인)

| 순서 | 명령(`testenv` 폴더에서 실행) | 내용 |
|---|---|---|
| 1 | `python3 make_media.py` | 시험 파일 49개 생성. 이 중 `파일명 확인` 폴더의 3개는 4단계, 이름이 `최상위`로 시작하는 3개는 5단계에서 추가했으므로 아래 기준값에 없음 |
| 2 | `docker compose up -d` | 서버 시작. 주소는 `http://127.0.0.1:8096` |
| 3 | `python3 setup_server.py` | 라이브러리와 사용자 생성, 스캔 2회 |
| 4 | `python3 measure_images.py results/<이름>/images.csv` | 이미지 응답 기록. `results/<이름>` 폴더를 먼저 생성 |
| 5 | `node measure_browser.js cpu results/<이름>` | CPU 사용률 기록 |
| 6 | `node measure_browser.js screens results/<이름>` | 화면과 뷰어 요청 기록 |

- 초기화: `docker compose down -v` 실행 후 2번부터 다시 진행
- 스캔을 2회 하는 이유: 첫 스캔에서는 앨범 커버가 생성되지 않음
- 4번은 단독으로 실행. 오류 건수를 서버 전체 로그에서 세므로, 다른 화면이 열려 있으면 그 화면의 오류도 포함됨

| 사용자 | 다운로드 권한 | 비밀번호 |
|---|---|---|
| `admin` | 있음 | `test` |
| `download-on` | 있음 | `test` |
| `download-off` | 없음 | `test` |

## 2. 섬네일 응답

목록과 같은 조건(`fillWidth=320&fillHeight=240&quality=96`)으로 요청한 결과.

| 대상 | 개수 | 응답 크기 | 해상도 | 프레임 수 | 오류 로그 |
|---|---|---|---|---|---|
| animated WebP | 13 | 3,203,604~5,967,862 byte | 1000x750(원본) | 60 | 요청마다 1건 |
| animated GIF | 13 | 2,477,674~2,549,437 byte | 1000x750(원본) | 60 | 없음 |
| `움짤` 앨범 커버(GIF) | 1 | 2,477,674 byte | 1000x750(원본) | 60 | 없음 |
| 정지 GIF | 1 | 5,239 byte | 1600x1200(원본) | 1 | 없음 |
| 손상된 WebP | 1 | 3,000 byte(원본) | 판독 불가 | 판독 불가 | 요청마다 1건 |
| JPEG, PNG, 정지 WebP | 10 | 2,186~3,584 byte | 320x240, 회전 사진은 320x427 | 1 | 없음 |

- 같은 이미지를 두 번째로 요청해도 결과와 오류 건수가 동일. 실패한 변환은 cache에 남지 않음
- 정지 이미지의 비교 기준은 `images.csv`의 `sha256` 열

## 3. CPU 사용률

Modern layout, 빈 브라우저 cache, 3회 측정. 100%는 코어 1개 전체 사용을 의미.

| 폴더 | 이미지 요청 | 전송량 | 연 상태의 브라우저 | 연 상태의 서버 | 여는 동안의 서버 CPU 시간 | `Error encoding image` |
|---|---|---|---|---|---|---|
| `움짤` | 26건 | 96.72 MB | 194.0~196.4% | 0.6~0.9% | 0.27~0.39초 | 13건 |
| `사진만`(비교용) | 7건 | 0.02 MB | 0.6~0.9% | 0.6~6.1% | 0.05~1.18초 | 1건(손상 파일) |

- 부담의 대부분은 브라우저의 애니메이션 재생에서 발생. 서버는 목록을 여는 동안에만 사용
- `사진만`의 서버 최댓값(6.1%, 1.18초)은 모두 첫 회차의 값. 2~3회차는 0.6~0.7%, 0.05~0.07초
- GPU가 없는 환경의 값이므로 일반 PC의 수치와 다를 수 있음. 2단계의 비교는 같은 컴퓨터에서 0단계 측정부터 다시 실행해 진행

## 4. 화면

파일은 `results/baseline/<layout>-<화면>.jpg`.

| 화면 | Modern | Legacy | TV |
|---|---|---|---|
| 최상위 목록 | 앨범 이름 표시 | 앨범 이름 표시 | 앨범 이름 표시 |
| 폴더 안 목록 | 사진·비디오 이름 없음 | 사진·비디오 이름 없음 | 사진·비디오 이름 없음 |
| 뷰어의 사진 | 파일명 없음 | 파일명 없음 | 파일명과 버튼 없음 |
| 뷰어의 비디오 | 정지 이미지만 표시 | 정지 이미지만 표시 | 정지 이미지만 표시, 버튼 없음 |

- Legacy는 desktop만 기록. mobile은 미기록

뷰어의 애니메이션 요청:

| 사용자 | 요청 | 애니메이션 재생 |
|---|---|---|
| `download-on` | `Items/{id}/Download` | WebP, GIF 모두 재생 |
| `download-off` | `Items/{id}/Images/Primary?tag&quality` | WebP, GIF 모두 재생 |

## 5. 추가 기능용 기록

- A3: `IMG_1.mp4`와 같은 폴더의 `IMG_10.jpg`는 등록되지 않음. 비교용 `IMG_2.jpg`는 등록됨
- A6: `단색 첫 프레임 webp.webp`, `단색 첫 프레임 gif.gif` 생성. 첫 프레임만 검은색

## 6. 이후 단계에 영향을 주는 확인 사항

모두 시험 서버에서 실행해 확인.

| 단계 | 확인 내용 |
|---|---|
| 4 | Modern에서도 폴더 안 목록(`#/list`)은 Legacy와 같은 카드 구조 사용. `data-id`, `data-mediatype` 존재 |
| 4 | 폴더 안 목록의 카드에는 전체 경로가 든 `data-path`도 존재. 다운로드 권한과 무관. Modern 최상위 목록(`#/homevideos`)의 카드에는 `data-id`와 `data-mediatype`은 있지만 `data-path`는 없음 |
| 5 | Modern 최상위 목록은 XHR, 폴더 안 목록과 뷰어는 세 layout 모두 `fetch`로 요청 |
| 5 | Modern 최상위 목록의 요청에는 `includeItemTypes`가 이미 4개(`Folder`, `Photo`, `PhotoAlbum`, `Video`) 포함됨. 값을 추가하는 대신 교체 필요 |
| 5 | 뷰어의 목록 요청에는 `MediaTypes=Photo,Video` 포함 |
| 6 | TV layout의 뷰어에는 버튼이 없음. 재생 버튼을 리모컨으로 선택하는 방법 결정 필요 |
