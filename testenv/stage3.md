# 3단계 결과: 스크립트 주입

- 확인일: 2026-12-26
- 상태: Jellyfin 12.4.0 (`jellyfin/jellyfin:12.4` 컨테이너, Linux x64), 플러그인 1.0.0.0
- 브라우저: Chromium, headless, 1280x800

## 1. 확인 방법

| 명령 | 내용 |
|---|---|
| `docker run --rm -v "$PWD:/src" -w /src mcr.microsoft.com/dotnet/sdk:10.0 dotnet test Jellyfin.Plugin.PhotoViewEnhance.Tests` | 단위 시험 33건(3단계 13건). 저장소 최상위 폴더에서 실행 |
| `node check_script.js` | 두 주소의 응답(설정 이름 4개, `no-store`), layout 3종의 실행 횟수와 화면 전환 알림, 오류 상황 4종. `testenv` 폴더에서 실행 |

- base URL 확인: 서버의 네트워크 설정에서 base URL을 `/jellyfin`으로 바꾸고 재시작한 뒤 `check_script.js`를 다시 실행

## 2. 서버 응답

| 요청 | 결과 |
|---|---|
| `GET /web/`, `GET /web/index.html` | `</body>` 앞에 script 한 줄 추가. 5,441 → 5,500 byte |
| `GET /web` | `/web/`로 이동하는 기존 응답(301) 유지. 본문이 없으므로 대상 아님 |
| `Accept-Encoding`, `Range`, `If-None-Match`를 포함한 요청 | 항상 압축하지 않은 전체 본문(200) 응답 |
| `HEAD /web/`, 그 외 web 파일 | 설치 전과 동일 |
| `PhotoViewEnhance/client.js`, `PhotoViewEnhance/settings` | 로그인 없이 응답. `Cache-Control: no-store` |

- 설치 전에는 서버가 `If-Modified-Since` 요청에 304를 응답. 이 header를 제거하지 않으면 이전에 방문한 브라우저가 script 없는 `index.html`을 계속 사용
- `settings`의 내용은 화면 기능의 설정 4개. 서버에서만 쓰는 "정지 섬네일 사용"은 제외

## 3. 브라우저 확인

| 항목 | 결과 |
|---|---|
| Modern, Legacy(desktop), TV layout | 페이지를 불러올 때 1회 실행. 화면을 4~6회 이동해도 추가 실행 없음 |
| base URL 없음, `/jellyfin` | 같은 시험 모두 통과 |
| 설치 전에 방문한 브라우저 | cache를 지우지 않아도 script 실행 |
| `client.js`가 다른 플러그인 빌드로 교체 | 이전 빌드를 사용한 브라우저가 다음 방문에서 새 `client.js` 실행 |
| 설치된 web 폴더 | 전체 파일의 hash가 설치 전과 동일 |
| Media Bar 3.0.2.0과 함께 설치 | 홈 화면에 Media Bar의 영화 표시, `check_script.js` 모두 통과 |

- Media Bar는 `File Transformation` 3.0.3.0이 필요하며, 두 플러그인 모두 배포 파일 대신 해당 버전의 소스를 빌드해 사용
- Media Bar와의 확인은 Modern 홈 화면 기준. `File Transformation`이 바깥쪽에서 동작하는 순서만 확인

오류 상황에서 목록 조회, 뷰어, 비디오 재생을 확인한 결과(Modern):

| 상황 | 결과 |
|---|---|
| `client.js` 실행 중 오류 | 정상 |
| 화면 전환 알림을 받은 코드에서 오류 | 정상 |
| `settings`가 500 응답 | 정상. 플러그인의 화면 기능만 동작하지 않음 |
| `client.js` 응답 없음 | 정상 |

## 4. 화면 전환 알림

`client.js`가 `document`에 `photoviewenhance:pagechange` 이벤트를 발생시킴. 원인이 되는 Jellyfin의 이벤트는 두 가지이며, 하나를 빼면 `check_script.js`가 실패하는 것까지 확인.

| 이동 | `viewshow` | `HISTORY_UPDATE` |
|---|---|---|
| 목록 열기, 폴더 이동, 뒤로 가기 | 발생 | 발생 |
| Modern의 탭 전환(사진 / 폴더) | 없음 | 발생 |
| 뷰어 열기·닫기 | 없음 | 발생 |

- `HISTORY_UPDATE`는 화면이 바뀌기 전에, `viewshow`는 새 화면의 요소가 준비된 뒤에 발생. 한 번의 이동에 알림이 여러 번 전달됨
- 새로 여는 목록은 `viewshow` 시점에도 카드가 없음. 카드는 4단계의 `MutationObserver`로 감지 필요
