# 8단계 결과: 배포

- 확인일: 2026-12-27
- 상태: **완료**. 릴리스 [v1.0](https://github.com/kevin110419/jellyfin-photo-viewer-enhance/releases/tag/v1.0), 플러그인 버전 1.0.0.0

## 1. 배포 전에 구현한 항목(R2)

| 항목 | 수정 전 | 수정 후 |
|---|---|---|
| 적용 대상 제한 | 영화의 GIF 포스터도 정지 이미지로 응답 | 원본 GIF로 응답 |
| 라이브러리 표지 | 애니메이션 파일만 있는 라이브러리의 표지가 생성되지 않음 | 표지 생성 |
| 보관 폴더에 저장할 수 없을 때 | 원본 애니메이션을 200으로 응답 | 500으로 응답, 복구 후 정지 이미지 |
| 저장 중 디스크가 가득 찼을 때 | **Jellyfin 서버 종료**(종료 코드 139) | 해당 요청만 500, 서버는 계속 동작 |

- 서버 종료의 원인: SkiaSharp에 Stream을 전달하면 C#의 예외가 네이티브 코드를 통과하지 못해 프로세스가 종료됨. 파일을 읽을 때도 같으므로, 읽기와 저장 모두 메모리를 거치도록 수정
- 시험: `check_targets.js`(`run_all.sh`에 포함), 단위 시험 `StillImageProcessorTests.cs`. 디스크가 가득 찬 상황은 컨테이너의 보관 폴더에 64KB tmpfs를 연결해 수동으로 확인
- 읽는 중에 연결이 끊기는 상황은 별도 시험 프로그램으로만 확인. 서버에서는 미시험
- Linux x64에서 단위 시험 48건과 `run_all.sh`의 시험 10개 통과

## 2. 설치 시험

새 시험 서버(Linux x64 공식 컨테이너)의 대시보드에서 README의 순서대로 실행.

| 순서 | 결과 |
|---|---|
| 릴리스의 zip 확인 | MD5가 `manifest.json`의 값과 일치(`2c149a73381ebbaca25d7bce837b3d15`), 최상위에 DLL 배치 |
| 저장소 주소 추가 | `main`의 `manifest.json`을 읽고 "사용가능"에 1.0.0.0 표시 |
| 설치 | 경고 창에서 확인한 뒤 상태 Restart |
| 재시작 | 상태 Active. 설치된 DLL이 릴리스의 DLL과 동일 |
| 설치한 DLL로 실행한 시험 | `check_still.js`, `check_targets.js`, `check_script.js`, `check_names.js`, `check_filter.js`, `check_video.js`, `check_settings.js` 통과 |

- 시험 서버의 외부 접속에는 proxy 설정 사용
- 새 버전으로 갱신하는 동작은 미시험. 배포한 버전이 하나뿐이기 때문

## 3. 서버별 검증

첫 실행([기록](https://github.com/kevin110419/jellyfin-photo-viewer-enhance/actions/runs/52063821531))은 Linux arm64만 통과. 단위 시험 48건과 `check_targets.js`는 세 조합 모두 통과. 실패 원인은 플러그인 외부에 있음.

| 실패 | 원인 | 조치 |
|---|---|---|
| macOS: `check_names.js` 도중 Jellyfin 서버 종료 | Jellyfin 12.4의 결함. 연결이 닫힐 때 이미 정리된 `WebSocketController`를 사용해 `ObjectDisposedException` 발생. `async void` 함수의 예외이므로 서버가 종료됨. 서버 로그와 소스로 확인, 재현은 실패 | 없음. 플러그인에서 수정할 수 없음 |
| Windows: `check_video.js`의 재생 횟수가 0 | Jellyfin 12.4의 결함. 재생 시작과 진행 보고가 겹치면 이전 값으로 덮어씀. 플러그인을 삭제한 서버에서 두 보고를 동시에 보내 107회 중 38회 재현 | 브라우저가 보낸 재생 시작 보고가 1건인지 확인하도록 시험 변경. 7단계의 QEMU 실패도 같은 증상 |
| Windows: `check_script.js`의 카드 클릭 | 화면이 바뀌는 중에 홈 화면의 카드를 선택한 것으로 추정. 로그의 카드가 `data-context="home"`. 재현은 실패 | 홈 화면의 카드가 사라진 뒤 선택하도록 시험 변경 |

수정한 시험으로 다시 실행한 결과([기록](https://github.com/kevin110419/jellyfin-photo-viewer-enhance/actions/runs/52068034693)): Windows x64, macOS arm64, Linux arm64 모두 단위 시험 48건과 `run_all.sh`의 시험 10개 통과.

- Linux arm64는 첫 실행에서 플러그인 설치 전의 기준값을 기록하다 실패(`KeyError: 'Primary'`)하고 재실행에서 통과. 대표 이미지가 없는 항목이 있었으며, 원인은 미확인
