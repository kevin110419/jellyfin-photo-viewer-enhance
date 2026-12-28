# jellyfin-photo-viewer-enhance

- Jellyfin의 사진 라이브러리를 개선하는 플러그인
- 최신 릴리스: [v1.0.2](https://github.com/kevin110419/jellyfin-photo-viewer-enhance/releases/tag/v1.0.2)(플러그인 버전 1.0.2.0)

## 기능

| 기능 | 제공 버전 |
|---|---|
| 움직이는 WebP·GIF를 목록에서는 정지 이미지로, 뷰어에서는 애니메이션으로 표시 | 1.0.0.0 이상 |
| 목록과 뷰어에 파일명 표시 | 1.0.0.0 이상 |
| 사진·비디오 유형 필터 | 1.0.0.0 이상 |
| 뷰어에서 비디오 재생 | 1.0.0.0 이상 |
| 뷰어의 파일명을 재생·이동 버튼과 함께 표시하고 숨김 | 1.0.1.0 이상 |
| 뷰어에서 움직이는 WebP·GIF를 눌러 재생·일시정지 | 1.0.2.0 이상 |
| 다른 사진으로 넘어갔다가 돌아오면 첫 프레임부터 재생 | 1.0.2.0 이상 |

- 설정 화면에서 기능별로 켜고 끄기 가능. 항목 6개, 기본값은 모두 켜짐(1.0.2.0 기준)

## 요구사항(Requirements)

| 용도 | 필요 항목 |
|---|---|
| 서버 | Jellyfin 12.4.0 이상. 12.4.0에서만 시험 |
| 브라우저 | Chrome 80 이상에 해당하는 브라우저. 정지 섬네일은 서버 기능이므로 브라우저 버전과 무관 |
| 배포 파일 만들기 | .NET 10 SDK, Python, [JPRM](https://pypi.org/project/jprm/) |
| 시험 실행 | Docker, Python 3.10 이상, Pillow 11 이상, ffmpeg, Node.js, Playwright. 상세 조건은 [testenv/baseline.md](testenv/baseline.md) 1장 참조 |

- 사용만 하는 경우 서버와 브라우저 항목만 해당

## 설치

- 아래 순서로 설치되는 버전은 1.0.0.0. 1.0.1.0과 1.0.2.0은 `manifest.json`에 미등록이며 [릴리스](https://github.com/kevin110419/jellyfin-photo-viewer-enhance/releases)의 zip으로만 제공

1. Jellyfin 대시보드의 플러그인 화면에서 "저장소 관리"를 누르고 "새 저장소"에 이름과 다음 주소 추가

   ```
   https://raw.githubusercontent.com/kevin110419/jellyfin-photo-viewer-enhance/main/manifest.json
   ```

2. 플러그인 화면으로 돌아가 "사용가능"을 누르고, "Photo View Enhance" 카드의 그림을 눌러 설치
   - 목록은 기본으로 "설치됨"만 표시
   - 공식 저장소가 아니므로 표시되는 경고 창에서 "설치"를 한 번 더 선택
3. 서버를 재시작하고 상태가 Active인지 확인

- 삭제: 플러그인 화면에서 제거하고 서버 재시작. 이후 원래 화면으로 복귀

## 확인한 환경

| 구분 | 확인함 | 미시험 |
|---|---|---|
| 서버 | Linux x64·arm64 공식 컨테이너, Windows x64(zip), macOS arm64(tar.xz) | Windows와 macOS의 설치 프로그램, Intel Mac |
| 브라우저 | Chromium 159, Firefox 155 | Safari(Playwright의 Linux용 WebKit으로만 확인. 터치 재생과 트랜스코딩 제외) |
| layout | Modern, Legacy desktop·mobile, TV | 실제 touch 기기, TV 리모컨 |
| 네이티브 앱 | Jellyfin Desktop(Linux)의 목록과 뷰어 | Jellyfin Desktop의 비디오 재생, 그 외 앱 |

- 뷰어의 움짤 재생·일시정지는 Chromium에서만 확인. Firefox, Safari, 실제 touch 기기, TV 리모컨은 미시험
- 미디어 폴더는 읽기 전용과 쓰기 가능 모두 확인. 원본 파일의 변경 없음

## 제약

- Chrome 80 미만에 해당하는 브라우저에서는 필터, 파일명, 비디오 재생 버튼, 움짤 일시정지 없이 Jellyfin의 원래 화면만 표시
- Jellyfin for Android TV는 뷰어에서도 크기를 지정해 요청하므로, "정지 섬네일 사용"을 켜면 뷰어의 움직이는 WebP·GIF도 정지 이미지로 표시(앱의 소스와 서버 응답으로 확인, 앱에서는 미시험)

## 배포 파일 만들기

- 필요 프로그램: [요구사항](#요구사항requirements) 참조
- 버전과 변경 내용: `Jellyfin.Plugin.PhotoViewEnhance/build.yaml`에서 변경

```
pip install jprm
mkdir -p bin
jprm plugin build Jellyfin.Plugin.PhotoViewEnhance --output bin
jprm repo add --plugin-url <zip의 다운로드 주소> ./manifest.json bin/photo-view-enhance_<버전>.zip
```

- zip은 GitHub 릴리스에 업로드, 같은 zip으로 만든 `manifest.json`은 `main`에 반영
- 다시 빌드하면 MD5가 달라지므로 업로드한 파일을 그대로 사용

## 라이선스

- [GPL-3.0](LICENSE)

## 문서

| 문서 | 내용 |
|---|---|
| [feature-spec.md](feature-spec.md) | 기능 정의, 수용 기준, 제약 |
| [masterplan.md](masterplan.md) | 단계별 작업 계획과 상태, 빌드·설치 명령 |
| [testenv/baseline.md](testenv/baseline.md) | 시험 서버 실행 방법, 플러그인 없는 상태의 기준값 |
| [testenv/stage2.md](testenv/stage2.md) | 정지 섬네일의 확인 방법과 측정 결과 |
| [testenv/stage3.md](testenv/stage3.md) | 스크립트 주입의 확인 방법과 결과 |
| [testenv/stage4.md](testenv/stage4.md) | 파일명 표시의 확인 방법과 결과 |
| [testenv/stage5.md](testenv/stage5.md) | 유형 필터의 확인 방법과 결과 |
| [testenv/stage6.md](testenv/stage6.md) | 뷰어의 비디오 재생 확인 방법과 결과 |
| [testenv/stage7.md](testenv/stage7.md) | 통합 검증 결과, 미시험 항목과 확인 방법 |
| [testenv/stage8.md](testenv/stage8.md) | 배포 전 구현과 설치 시험 결과 |
