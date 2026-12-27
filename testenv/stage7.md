# 7단계 결과: 통합 검증

- 확인일: 2026-12-26, 2026-12-27(Windows, macOS, 실제 arm64)
- 상태: **완료**. 6장의 항목은 미시험으로 두고 완료 처리(사용자 결정, 2026-12-27). 통과로 처리하지 않음
- 서버: Jellyfin 12.4.0 (`jellyfin/jellyfin:12.4` 컨테이너), 플러그인 1.0.0.0(1장의 결함 수정 포함)
- 화면과 응답 기록: [results/stage7](results/stage7)

## 1. 발견해 수정한 결함(R1)

- 증상: 폴더 안 목록과 Legacy 최상위 목록을 불러오는 중에 필터를 누르면, 선택 표시는 "사진만"인데 목록에 비디오가 남음. 필터를 연속으로 바꿀 때도 발생
- 원인: Jellyfin은 요청이 겹치면 늦게 도착한 응답으로 목록을 그림. 필터를 누르기 전의 요청이 나중에 끝나면 이전 결과가 표시됨
- 수정: 응답을 기다리는 동안 필터가 바뀌었으면 새 조건으로 다시 요청(`client.js`의 `interceptRequests()`)
- 회귀 시험: `check_filter.js`의 `checkSlowResponse()`. 수정 전에는 실패, 수정 후에는 통과

## 2. 확인 방법

| 명령(`testenv` 폴더에서 실행) | 내용 |
|---|---|
| `node check_<이름>.js` | 기존 시험. 환경 변수 `BROWSER`(`chromium`, `firefox`, `webkit`), `SERVER`, `CONTAINER`로 대상 지정 |
| `node check_remove.js` | 플러그인 삭제 후 복귀. 실행하면 플러그인이 삭제되므로 이후에 다시 설치 |
| `./run_all.sh <플러그인 DLL> <결과 폴더>` | 새 서버에서 설치 전 기록, 설치, 전체 시험, 삭제, 원본 파일 비교를 차례로 실행. `NATIVE=1`이면 컨테이너 대신 `native_server.py`로 서버 실행 |

- 서버별 시험: `.github/workflows/test-servers.yml`. `dev`에 플러그인이나 시험 스크립트의 변경을 푸시하면 GitHub Actions에서 Windows x64, macOS arm64, Linux arm64의 `run_all.sh` 실행

- Firefox, WebKit: `mcr.microsoft.com/playwright:v1.63.0-noble` 컨테이너에서 실행
- 쓰기 가능한 미디어 폴더: 시험 파일의 사본을 `:ro` 없이 연결한 두 번째 서버
- arm64: `tonistiigi/binfmt`로 QEMU를 등록하고 `--platform linux/arm64`로 실행. 실제 arm64 기기가 아님
- `check_names.js`, `check_filter.js`, `check_script.js`에 Legacy mobile 추가. `check_video.js`에 홈 화면의 "최근 사진"에서 연 뷰어 추가

## 3. 조합별 결과

| 시험 | Chromium 159, 읽기 전용 | Chromium 159, 쓰기 가능 | Firefox 155 | WebKit 26.6 |
|---|---|---|---|---|
| `check_images.py` | 통과 | 통과 | 해당 없음 | 해당 없음 |
| `check_still.js` | 통과 | 통과 | 통과 | 통과 |
| `check_script.js` | 통과 | 통과 | 통과 | 통과 |
| `check_names.js` | 통과 | 통과 | 통과 | 통과 |
| `check_filter.js` | 통과 | 통과 | 통과 | 통과 |
| `check_video.js` | 통과 | 통과 | 통과 | 일부 미시험(아래) |
| `check_settings.js` | 통과 | 통과 | 통과 | 통과 |
| 뷰어의 WebP·GIF 재생(다운로드 권한 있음, 없음) | 통과 | 미실행 | 통과 | 통과 |

- layout은 Modern, Legacy desktop·mobile, TV. 단위 시험 33건 통과
- WebKit은 Playwright의 Linux용 빌드이며 실제 Safari가 아님. Firefox도 Playwright의 빌드
- WebKit의 `check_video.js`
  - 터치 재생: 미시험. 이 빌드는 `pointerdown`이 취소되면 터치로 `click`을 만들지 않으며, 뷰어의 Swiper가 이를 취소함. Jellyfin 없는 페이지에서도 재현. 실제 iPhone·iPad의 동작은 미확인
  - 트랜스코딩: 미시험. 플러그인을 차단하고 Jellyfin 카드로 재생해도 실패
  - 나머지 항목은 통과한 실행과, 플레이어로 이동한 뒤 비디오가 멈춰 실패한 실행이 모두 있음. 반복 비교에서 플러그인 버튼은 14회 중 2회, 플러그인을 차단한 Jellyfin 카드는 14회 중 1회 멈춤

원본 파일: 두 서버 모두 시험 전후의 파일 목록, 크기, 수정 시각, SHA-256이 동일.

서버별 결과(Chromium 159, GitHub Actions [실행 기록](https://github.com/kevin110419/jellyfin-photo-viewer-enhance/actions/runs/52055775313)):

| 서버 | 실행 방법 | 단위 시험 33건 | `run_all.sh`의 시험 9개 |
|---|---|---|---|
| Windows Server 2025 x64 | 공식 zip | 통과 | 통과 |
| macOS 15 arm64 | 공식 tar.xz | 통과 | 통과 |
| Ubuntu 24.04 arm64(실제 arm64) | 공식 컨테이너 | 통과 | 통과 |

- 시험 9개: 이미지 응답, `check_still.js`, `check_script.js`, `check_names.js`, `check_filter.js`, `check_video.js`, `check_settings.js`, `check_remove.js`, 원본 파일 비교
- Windows: 파일명에 쓸 수 없는 문자(`<`, `>`, `\`)가 있는 시험 파일 2개 제외. 이미지 응답은 188건 비교
- 첫 실행의 macOS 실패: `check_video.js`의 끌기가 300ms를 넘으면 Swiper의 이동 조건(첫 이동을 뺀 거리가 화면 폭의 절반 이상)에 미달. 플러그인을 차단해도 동일하므로 시험의 끄는 거리를 수정
- 설치 프로그램(Windows exe, macOS dmg)과 Intel Mac은 미시험

arm64(QEMU, 실제 arm64 시험 전의 기록):

| 항목 | 결과 |
|---|---|
| 이미지 응답 | 플러그인 유무 비교 통과. 정지 이미지 56건, 그 외 140건은 동일 |
| `check_still.js`, `check_script.js`, `check_settings.js`, `check_remove.js` | 통과 |
| `check_names.js`, `check_filter.js`의 layout 4종 | 원래의 대기 시간(5~10초)으로는 실패, 약 10배로 늘린 사본에서 통과 |
| `check_video.js` | 재생은 시작되지만 재생 횟수가 기록되지 않아 실패. 실제 arm64에서는 통과 |

- 비디오에서 만든 앨범 커버는 플러그인이 없어도 x64와 byte가 다르므로, x64 기준값 대신 같은 서버에서 비교

구형 브라우저(Chrome 78, Modern·Legacy desktop·TV):

- `client.js`에서 구문 오류가 발생해 필터, 파일명, 비디오 버튼은 표시되지 않음
- Jellyfin의 로그인, 목록, 뷰어, 비디오 재생은 정상. 정지 섬네일은 서버 기능이므로 브라우저 버전과 무관

## 4. 플러그인 삭제 후 복귀

| 항목 | 결과 |
|---|---|
| 이미지 응답 196건 | 설치 전 기록과 모두 동일 |
| `index.html`, `PhotoViewEnhance/settings` | script 없음, 404 |
| 필터를 선택했던 브라우저 | 목록, 이미지 주소, 요청이 새 브라우저와 동일. 오류 없음 |

- 브라우저에 남은 보기 설정의 `PhotoViewEnhance` 값과 이미지 cache는 영향 없음
- 서버에는 설정 파일(`plugins/configurations/Jellyfin.Plugin.PhotoViewEnhance.xml`)이 남음. Jellyfin이 삭제하지 않는 파일

## 5. 네이티브 앱

| 앱 | 결과 |
|---|---|
| Jellyfin Desktop 2.1.0-pre2(Linux, 소스 빌드) | 서버의 web client를 표시하는 앱. 목록은 정지 이미지, 뷰어는 WebP·GIF 애니메이션 재생. 필터, 파일명, 비디오 버튼 표시 [서버] |
| Jellyfin for Android TV | **뷰어에서도 정지 이미지로 표시됨**. 뷰어가 `maxWidth`, `maxHeight`를 지정해 요청 [소스] |

- Desktop의 비디오 재생은 미시험. 재생 요청은 앱의 플레이어(mpv)로 전달되지만 GPU가 없는 환경에서 mpv가 시작되지 않음
- Android TV의 요청 조건(`maxWidth=1920&maxHeight=1080`)으로 확인한 응답 [서버]: 정지 섬네일을 끄면 60프레임, 켜면 1프레임. 목록도 같은 이름의 옵션을 사용하므로 요청 형식만으로는 뷰어를 구분할 수 없음 [소스]
- Android TV 앱을 실제로 실행한 확인은 하지 않음

## 6. 미시험 항목

| 항목 | 이 환경에서 확인하지 못한 이유 | 확인 방법 |
|---|---|---|
| Safari(macOS, iOS) | Apple 기기 필요 | 비디오 슬라이드의 버튼을 터치해 재생되는지 우선 확인 |
| 실제 touch 기기, TV 리모컨 | 기기 필요 | 뷰어의 swipe, 비디오 버튼 |
| Android TV 앱 | 기기 필요 | 뷰어에서 움직이는 WebP·GIF가 정지 상태인지 확인 |
| 4~6단계 기능과 Media Bar의 동시 사용 | 다른 플러그인의 빌드를 실행하지 않음 | 두 플러그인을 설치하고 필터, 파일명, 비디오 버튼 확인 |

직접 확인 순서:

1. `Jellyfin.Plugin.PhotoViewEnhance.dll`을 서버의 플러그인 폴더 아래 `PhotoViewEnhance` 폴더에 복사
   - Windows: `%LOCALAPPDATA%\jellyfin\plugins`(서비스로 설치했으면 `%PROGRAMDATA%\Jellyfin\Server\plugins`)
   - macOS: `~/Library/Application Support/jellyfin/plugins`
2. 서버를 재시작하고 대시보드에서 상태가 Active인지 확인
3. 움직이는 WebP·GIF가 있는 폴더에서 목록은 정지, 뷰어는 애니메이션인지 확인
4. 비디오와 사진이 섞인 폴더에서 세 필터, 목록과 뷰어의 파일명, 비디오 슬라이드의 재생 확인
5. 플러그인을 삭제하고 재시작한 뒤 원래 화면으로 돌아오는지 확인

## 7. 시험 중 확인된 사항

모두 플러그인을 차단한 상태에서도 재현되며, 시험 스크립트에서 발생 조건을 피함.

- Jellyfin의 기기 id는 브라우저 이름과 시각(ms)으로 생성. 같은 순간에 연 두 브라우저가 같은 사용자로 로그인하면 먼저 로그인한 쪽이 로그아웃됨. 플러그인 차단 시험 대신 서버 로그와 소스로 확인
- Firefox에서 홈 화면을 불러오는 중에 페이지를 떠나면, Jellyfin이 빈 응답을 보관해 다음 홈 화면에 오류가 발생하거나 "라이브러리가 없습니다"가 표시됨
- Firefox의 TV layout에서 뷰어를 닫은 뒤 마우스로 폴더를 클릭하면 열리지 않음. Enter로는 열림
- Playwright의 WebKit: service worker가 있으면 `page.route()` 미적용, `screenX`가 항상 0, 화면 캡처가 가끔 끝나지 않음
