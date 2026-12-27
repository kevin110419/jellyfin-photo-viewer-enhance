# photo-view-enhance 작업 계획

- 기능 정의와 ID: [feature-spec.md](feature-spec.md)
- 기준 버전: Jellyfin 12.4.0, .NET 10 SDK, SkiaSharp 3.119.4
- 진행 원칙: 각 단계의 완료 조건을 모두 충족한 뒤 다음 단계 진행

## 전체 흐름

| 단계 | 내용 | 기능 | 선행 단계 | 상태 |
|---|---|---|---|---|
| 0 | 시험 환경과 기준값 | 공통 | 없음 | 완료 |
| 1 | 플러그인 골격과 설정 | R7 | 0 | 완료 |
| 2 | 정지 섬네일 | R2, R3 | 1 | 완료 |
| 3 | 스크립트 주입 | R6 | 1 | 완료 |
| 4 | 파일명 표시 | R4, R5 | 3 | 완료 |
| 5 | 유형 필터 | R1 | 3 | 완료 |
| 6 | 뷰어의 비디오 재생 | R8 | 4, 5 | 완료 |
| 7 | 통합 검증 | 필수 전체 | 2, 6 | 완료 |
| 8 | 배포 | 필수 전체 | 7 | 완료 |
| 9 | 추가 기능 | A2~A8 | 8 | A8 완료, 나머지 대기 |

- 2단계(서버)와 3~6단계(Web client)는 서로 독립적이므로 순서 교체 가능
- 2단계를 먼저 두는 이유: CPU 문제를 해결하며, 화면 구조에 의존하지 않아 변경 위험이 낮음

## 예정 파일 구조

```
jellyfin-photo-viewer-enhance/
  feature-spec.md
  masterplan.md
  LICENSE                              GPL-3.0
  manifest.json                        플러그인 저장소 목록
  .github/workflows/test-servers.yml   서버별 통합 시험
  Jellyfin.Plugin.PhotoViewEnhance/
    Jellyfin.Plugin.PhotoViewEnhance.csproj
    build.yaml                         패키지 정보
    Plugin.cs                          플러그인 본체
    PluginServiceRegistrator.cs        서비스 등록
    Configuration/
      PluginConfiguration.cs           설정값
      configPage.html                  설정 화면
    Drawing/
      StillImageProcessor.cs           IImageProcessor decorator
      StillFrameExtractor.cs           첫 프레임 추출과 보관
      AnimatedImageDetector.cs         WebP animation flag 판별
    Web/
      ScriptInjectionStartupFilter.cs  index.html에 script 추가
      ClientController.cs              스크립트와 설정값 제공
      client.js                        필터, 파일명, 비디오 재생 버튼, 움짤 일시정지
  Jellyfin.Plugin.PhotoViewEnhance.Tests/
  testenv/                             시험 서버, 시험 파일 생성, 측정
    baseline.md                        0단계 기준값
    stage2.md                          2단계 결과와 비교값
    stage3.md                          3단계 결과
    stage4.md                          4단계 결과
    stage5.md                          5단계 결과
    stage6.md                          6단계 결과
    stage7.md                          7단계 결과
    stage8.md                          8단계 결과
```

## 0단계. 시험 환경과 기준값

- 결과: [testenv/baseline.md](testenv/baseline.md)

**선행 조건**
- Jellyfin 12.4.0 시험 서버. 실제 사용 서버와 분리
- .NET 10 SDK

**진입점**
- 시험용 `homevideos` 라이브러리 생성, `EnablePhotos` 활성화
- 시험 파일 구성
  - 사진과 비디오가 섞인 폴더, 사진만 있는 폴더, 하위 폴더
  - 정지·animated WebP, 정지·animated GIF, JPEG(EXIF orientation 포함), 투명 PNG, 손상된 WebP
  - 한글과 공백이 포함된 경로, title 태그가 있는 사진
- 다운로드 권한이 있는 사용자와 없는 사용자 생성

**완료 조건**
- 플러그인 없는 상태에서 다음 값 기록
  - animated WebP·GIF 섬네일의 응답 크기와 프레임 수
  - 움짤 목록을 연 상태의 브라우저 CPU 사용률, 서버 CPU 사용률
  - `Error encoding image` 로그 건수
- Modern, Legacy, TV layout에서 목록과 뷰어의 현재 화면 기록

**추가 기능 연계**
- A3: `IMG_1.mp4`와 `IMG_10.jpg`를 같은 폴더에 배치해 누락 여부 기록
- A6: 첫 프레임이 단색인 애니메이션 파일 포함

## 1단계. 플러그인 골격과 설정

- 결과: 완료 조건을 0단계 시험 서버에서 모두 확인
- GUID: `12ffe9b7-8f7a-4357-b687-3f8e0b162142`

| 순서 | 명령(저장소 최상위 폴더에서 실행) | 내용 |
|---|---|---|
| 1 | `docker run --rm -v "$PWD:/src" -w /src mcr.microsoft.com/dotnet/sdk:10.0 dotnet build Jellyfin.Plugin.PhotoViewEnhance -c Release` | 빌드 |
| 2 | `docker exec photo-view-enhance-test mkdir -p /config/plugins/PhotoViewEnhance` | 플러그인 폴더 생성 |
| 3 | `docker cp Jellyfin.Plugin.PhotoViewEnhance/bin/Release/net10.0/Jellyfin.Plugin.PhotoViewEnhance.dll photo-view-enhance-test:/config/plugins/PhotoViewEnhance/` | DLL 복사 |
| 4 | `docker restart photo-view-enhance-test` | 플러그인 적용 |
| 5 | `node testenv/check_settings.js` | 플러그인 상태, 설정 저장, 재시작 후 값 유지 확인 |

**선행 조건**
- 0단계 완료
- 플러그인 GUID 확정. 배포 후에는 변경 불가

**진입점**
- `Plugin.cs`: `BasePlugin<PluginConfiguration>` 상속, `IHasWebPages`로 설정 화면 등록
- `PluginServiceRegistrator.cs`: `IPluginServiceRegistrator` 구현. 매개변수 없는 생성자 필요
- csproj: `Jellyfin.Controller` 12.4.0, `Jellyfin.Model` 12.4.0, `SkiaSharp` 3.119.4 참조. 서버가 가진 DLL은 `ExcludeAssets="runtime"`으로 출력에서 제외

**완료 조건**
- 빌드 결과물이 플러그인 DLL 하나
- 서버 로그에 `Loaded plugin` 표시, 대시보드 상태가 Active
- 설정 5개를 저장하고 서버를 재시작해도 값 유지

**추가 기능 연계**
- A5, A6, A7의 설정 항목은 해당 기능을 구현할 때 추가. 미구현 항목을 화면에 미리 표시하지 않음

## 2단계. 정지 섬네일 (R2, R3)

- 결과: [testenv/stage2.md](testenv/stage2.md)
- 빌드와 설치 명령은 1단계와 동일

**선행 조건**
- 1단계 완료
- 0단계의 섬네일 응답 기준값

**진입점**
- `PluginServiceRegistrator.RegisterServices()`: 등록된 `IImageProcessor`를 찾아 `StillImageProcessor`로 감쌈
  - 플러그인의 등록은 코어 등록 이후 호출되므로 기존 등록 정보를 찾을 수 있음 [소스]
- `StillImageProcessor.ProcessImage()`의 판단 순서
  1. 기능이 꺼졌거나 대상 확장자가 아님 → 기존 처리기에 위임
  2. `.webp`이면서 animation flag 없음 → 기존 처리기에 위임
  3. 크기 옵션 없음 → 원본 반환 (R3)
  4. 크기 옵션 있음 → 정지 이미지 경로로 바꿔 기존 처리기에 위임 (R2)
- `StillFrameExtractor`
  - 원본을 `FileShare.Read`의 `Stream`으로 열고 `SKCodecOptions(0)`으로 decode
  - 회전 정보가 있으면 추출할 때 적용. 추출 파일에는 회전 정보가 남지 않기 때문
  - 보관 파일명은 원본 경로와 수정 시각의 hash. 한글 경로가 ASCII로 바뀌므로 `skia_*` 임시 파일도 발생하지 않음
  - 임시 이름으로 쓴 뒤 `File.Move`로 이름 변경. 다른 요청이 먼저 저장했으면 그 파일을 사용
- `StillImageProcessor.GetImageCacheTag()`: 대상 확장자의 tag에 버전 값 추가. 챕터 이미지와 사용자 프로필 이미지는 제외

**완료 조건**
- 단위 시험: animation flag 판별, 정지 GIF, 손상 파일, 한글 경로, 회전
- 시험 서버에서 feature-spec R2, R3의 수용 기준 충족
- 앨범 커버도 정지 이미지로 응답
- 원본 파일의 내용과 수정 시각이 시험 전과 동일
- 이전에 방문한 브라우저에서도 cache를 수동으로 지우지 않고 정지 이미지 표시
- 0단계와 같은 화면에서 CPU 사용률을 다시 측정해 비교값 기록

**추가 구현(2026-12-27 검토에서 추가, 8단계에서 완료)**
- 대상 항목 제한: `ProcessImage()`와 `GetImageCacheTag()`에서 `Photo`, `PhotoAlbum`, 정확히 `Folder` 유형인 항목만 처리. 시리즈, 박스 세트 등도 `Folder`를 상속하므로 상속 유형은 제외
- 라이브러리 표지: `CreateImageCollage()`의 입력 경로 중 애니메이션 파일을 정지 이미지 경로로 교체. 추출할 수 없는 파일은 입력에서 제외
- 파일 입출력 오류: decode 실패와 구분해 예외를 그대로 전달
- 확인: `testenv/check_targets.js`, `StillImageProcessorTests.cs`. 결과는 [testenv/stage8.md](testenv/stage8.md)

**추가 기능 연계**
- A4: `AnimatedImageDetector`에 프레임 수 확인을 더해 배지 판별에 사용
- A5: 예약 작업이 `StillFrameExtractor`를 그대로 호출할 수 있도록 HTTP 요청과 분리
  - 서버의 cache 정리 작업이 30일 지난 정지 이미지를 삭제하므로 [소스], 사전 생성 주기는 30일보다 짧게 설정
- A6: 추출할 프레임 번호를 매개변수로 받으면 확장 가능. 번호가 달라지면 보관 파일명도 달라져야 함

## 3단계. 스크립트 주입 (R6)

- 결과: [testenv/stage3.md](testenv/stage3.md)
- 빌드와 설치 명령은 1단계와 동일

**선행 조건**
- 1단계 완료

**진입점**
- `ScriptInjectionStartupFilter.cs`: `IStartupFilter`로 등록
  - 대상은 `/web/`, `/web/index.html`의 GET 요청. `/web`은 `/web/`로 이동하는 응답이므로 제외 [서버]
  - 요청의 `Accept-Encoding`, `Range`, `If-None-Match`, `If-Modified-Since` 제거 후 받은 HTML의 `</body>` 앞에 script 추가
  - 조건부 요청의 header까지 제거하는 이유: 설치 전에 방문한 브라우저가 304 응답을 받으면 script 없는 `index.html`을 계속 사용
  - 본문이 바뀌므로 `Content-Length` 재계산, `ETag`·`Last-Modified` 제거
  - script 주소는 `/web/` 기준의 상대 주소. base URL에 따른 분기 불필요
- `ClientController.cs`: `client.js`와 화면 표시용 설정값 제공. 그 외 서버 정보는 포함하지 않음
  - 두 응답 모두 `no-store`. 플러그인이나 설정이 바뀌면 다음에 페이지를 불러올 때 적용
- `client.js`: 화면 전환 감지. Jellyfin은 페이지 전체를 다시 불러오지 않는 SPA이므로 최초 1회 실행만으로는 부족
  - `viewshow`와 `HISTORY_UPDATE`를 받아 `photoviewenhance:pagechange` 이벤트 하나로 전달. 4~6단계의 기능은 이 이벤트를 사용

**완료 조건**
- Modern, Legacy, TV layout에서 스크립트가 한 번만 실행됨
- base URL 설정 유무 모두에서 동작
- 플러그인 버전이 바뀌면 브라우저가 새 `client.js`를 사용
- 스크립트에서 오류가 발생해도 목록 조회와 재생 정상
- Media Bar와 함께 설치한 상태에서 양쪽 모두 동작
- 설치된 web 폴더의 파일 변경 없음

**추가 기능 연계**
- A2, A4, A7의 화면 처리가 이 단계의 화면 전환 감지 기능을 공유

## 4단계. 파일명 표시 (R4, R5)

- 결과: [testenv/stage4.md](testenv/stage4.md)
- 빌드와 설치 명령은 1단계와 동일

**선행 조건**
- 3단계 완료

**진입점**
- 목록: `data-mediatype="Photo"`인 카드의 `data-id` 수집
  - 세 layout의 최상위 목록과 폴더 안 목록 모두에 `data-id`와 `data-mediatype` 존재 [서버]
  - 전체 경로가 든 `data-path`도 존재하지만 Modern 최상위 목록에는 없으므로 아래의 파일명 조회 필요 [서버]
- 뷰어: `.slideshowDialog` 안의 `.swiper-slide-active`에서 `data-itemid` 획득
- 파일명 조회: 여러 id를 묶어 `Items?Ids=...&Fields=Path` 한 번으로 요청
  - 경로 구분자는 `/`와 `\` 모두 처리. 서버 OS에 따라 다르기 때문
  - `/`로 시작하는 경로는 `/`로만 구분. Linux에서는 파일명에 `\`를 쓸 수 있기 때문
  - 주소 길이 제한을 넘지 않도록 100개씩 요청. 조회한 아이템은 `client.js`의 `items`에 보관하며 6단계에서도 사용
- 새 카드와 슬라이드 감지: `MutationObserver`. 3단계의 화면 전환 알림은 카드가 추가되기 전에 발생하므로 사용하지 않음

**완료 조건**
- feature-spec R4, R5의 수용 기준 충족
- 카드 보기와 목록 보기 모두 표시
- title 태그가 있는 사진도 실제 파일명으로 표시
- `<img onerror=...>` 형태의 파일명이 문자 그대로 표시됨(Linux 시험 서버)
- 카드마다 개별 요청이 발생하지 않음

**추가 기능 연계**
- A4: 카드 속성과 CSS로 출력하는 방식을 배지에도 사용
- A7: 표시 문자열을 만드는 부분을 함수 하나로 분리

## 5단계. 유형 필터 (R1)

- 결과: [testenv/stage5.md](testenv/stage5.md)
- 빌드와 설치 명령은 1단계와 동일

**선행 조건**
- 3단계 완료
- 요청 방식: Modern 최상위 목록만 `XMLHttpRequest`, 폴더 안 목록과 뷰어는 세 layout 모두 `fetch` 사용 [서버]
- 목록 갱신: 폴더 안 목록은 `itemsContainer.refreshItems()`, Modern 최상위 목록은 `localStorage`의 보기 설정 변경 [서버]

**진입점**
- 필터 버튼: 사진 라이브러리 목록 위 도구 모음의 끝에 추가. React가 만든 요소의 순서를 바꾸지 않기 위함
- 요청 변경: 목록 조회와 뷰어 목록 조회에만 `IncludeItemTypes` 지정
  - Modern 최상위 목록은 이미 지정된 유형 4개를 교체, 그 외에는 `Recursive=false`와 함께 추가 [서버]
  - 뷰어의 요청에 포함된 `MediaTypes=Photo,Video`와 함께 지정하면 선택한 유형만 응답 [서버]
  - 판별 기준: 현재 화면이 사진 라이브러리이고, 목록 요청은 `ParentId`가 현재 폴더와 일치. 뷰어 요청은 최상위 사진의 `ParentId`가 라이브러리 id와 다르므로 `ParentId`를 비교하지 않음 [서버]
  - 최상위 Photos·Videos 탭처럼 이미 유형을 하나로 지정한 요청은 제외
- 필터 변경 시 첫 페이지로 이동. 결과 수가 줄어 현재 페이지가 없어질 수 있기 때문

**완료 조건**
- feature-spec R1의 수용 기준 충족
- 최상위 목록, 하위 폴더, 앨범에서 동작
- "사진만" 상태로 뷰어를 열면 비디오 슬라이드가 나타나지 않음
- 정렬, 알파벳 선택, 기본 필터와 함께 사용 가능
- 영화, TV, 음악 라이브러리의 요청이 플러그인 설치 전과 동일

**추가 기능 연계**
- A2: 선택값은 `client.js`의 `selected`에 라이브러리별로 보관. 저장 기능은 이 값을 읽고 쓰는 부분에 추가
- A3: 복원된 사진도 `Photo` 유형이므로 필터 수정 불필요

## 6단계. 뷰어의 비디오 재생 (R8)

- 결과: [testenv/stage6.md](testenv/stage6.md)
- 빌드와 설치 명령은 1단계와 동일

**선행 조건**
- 4단계 완료: 뷰어의 현재 슬라이드 감지와 아이템 정보 조회를 그대로 사용
- 5단계 완료: 필터에 따라 뷰어에 비디오가 포함되는지가 결정됨
- 재생 시작 방법: 목록의 카드 클릭 처리에 `data-action="play"` 요소를 전달 [서버]
  - `playbackManager`는 전역으로 공개되지 않아 직접 호출 불가 [소스]
  - `POST Sessions/{sessionId}/Playing`은 같은 브라우저의 다른 탭에서 재생될 수 있어 제외 [소스]
- TV layout의 뷰어에는 버튼이 없으므로 [서버], 비디오 슬라이드로 이동하면 재생 버튼을 자동으로 선택

**진입점**
- `client.js`의 뷰어 처리
  - 4단계의 조회 결과에서 `MediaType`이 `Video`인 슬라이드에 재생 버튼 추가
  - 버튼은 슬라이드 안에 배치. 밖에 두면 버튼 위에서 시작한 swipe가 동작하지 않음 [서버]. 슬라이드가 다시 만들어지면 버튼도 다시 추가
  - 뷰어가 완전히 닫힌 뒤 재생 시작. 뷰어를 닫을 때 브라우저 history를 되돌리므로 동시에 실행하면 화면 이동이 충돌할 수 있음

**완료 조건**
- feature-spec R8의 수용 기준 충족
- 다운로드 권한이 없는 사용자도 재생 가능
- 브라우저에서 직접 재생할 수 없는 형식도 트랜스코딩으로 재생
- 재생 종료 후 뒤로 가기를 눌렀을 때 닫힌 뷰어나 플레이어로 되돌아가지 않음
- 자동 재생(slideshow) 중 비디오 슬라이드에서 버튼을 눌러도 정상 재생
- 설정을 끄면 버튼이 표시되지 않음

**추가 기능 연계**
- A2: "사진만" 선택이 저장되면 다음 방문 때도 뷰어에서 비디오 제외
- A7: 비디오 파일명 표시를 켜면 재생 버튼과 겹치지 않는 위치 필요

## 7단계. 통합 검증

- 결과: [testenv/stage7.md](testenv/stage7.md). 서버 조합은 모두 확인. Safari 등 실제 기기가 필요한 조합은 미시험

**선행 조건**
- 2, 6단계 완료

**진입점**
- 0단계의 시험 파일과 기준값

**완료 조건**
- feature-spec의 필수 기능 수용 기준 전체 재확인
- 다음 조합에서 확인

| 구분 | 대상 |
|---|---|
| 서버 | Linux x64·arm64, Windows x64, macOS, 공식 컨테이너 |
| layout | Modern, Legacy desktop·mobile, TV |
| 브라우저 | Chrome, Firefox, Safari |
| 사용자 | 다운로드 권한 있음, 없음 |
| 미디어 폴더 | 읽기 전용, 쓰기 가능 |

- 시험하지 못한 조합은 통과로 처리하지 않고 README에 미시험으로 기재
- 네이티브 앱 하나 이상에서 뷰어의 애니메이션 재생 여부 확인
- 플러그인 삭제 후 원래 동작으로 복귀

**추가 기능 연계**
- 검증 중 확인된 불편을 기준으로 A2~A7의 진행 순서 재결정

## 8단계. 배포

- 결과: [testenv/stage8.md](testenv/stage8.md)

**선행 조건**
- 7단계 완료
- GitHub 저장소와 GPL-3.0 라이선스 파일
- git 작업과 공개 배포에 대한 사용자 허락

**진입점**
- `build.yaml`, 플러그인 저장소용 `manifest.json`
- `targetAbi`는 `12.4.0.0`

**완료 조건**
- zip 최상위에 DLL 배치, manifest의 MD5와 zip 일치
- 새 시험 서버에서 저장소 URL 등록, 설치, 재시작까지 성공
- README에 설치 방법, 지원 버전, 제약, 미시험 환경 기재

**추가 기능 연계**
- 추가 기능은 이후 버전으로 배포. GUID는 유지하고 버전과 변경 내용만 갱신

## 9단계. 추가 기능

기능별로 독립 진행. 권장 순서는 A2 → A4 → A7 → A5 → A6 → A3.

- A3을 마지막에 두는 이유: 라이브러리 등록 결과를 바꾸므로 영향 범위가 가장 넓음

| 기능 | 선행 조건 | 진입점 | 완료 조건 |
|---|---|---|---|
| A2 | 5단계 | 필터 상태 저장 부분 | 브라우저를 다시 열어도 라이브러리별 선택값 복원 |
| A3 | 0단계의 누락 기록 | `IItemResolver` 구현 | 누락 사진 등록, 비디오의 실제 부속 이미지는 미등록 |
| A4 | 2, 4단계 | `AnimatedImageDetector`, `client.js` | 애니메이션 파일에만 배지 표시 |
| A5 | 2단계 | `IScheduledTask` 구현 | 미리 생성된 이미지를 목록에서 사용, 실행 주기가 30일 미만 |
| A6 | 2단계 | `StillFrameExtractor` | 첫 프레임이 단색인 파일에서 내용이 보이는 프레임 사용 |
| A7 | 4단계 | 파일명 생성 함수, 설정 화면 | 각 설정이 목록과 뷰어에 반영 |
| A8(완료) | 4, 6단계 | `client.js`의 `animate()` | feature-spec A8의 수용 기준 충족 |

**추가 기능 연계**
- A5와 A6을 함께 쓰면 프레임 선택 기준이 바뀔 때 기존 정지 이미지를 다시 생성해야 함
- A3 적용 후에는 라이브러리 재스캔 필요

`보류` 기능(H1~H4)은 단계에 배정하지 않음. 재검토 조건은 feature-spec 6장 참조.
