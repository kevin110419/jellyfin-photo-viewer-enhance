# jellyfin-photo-viewer-enhance

Jellyfin 12.4.0의 사진 라이브러리를 개선하는 플러그인. 개발 중이며 배포 파일 없음.

| 기능 | 상태 |
|---|---|
| 움직이는 WebP·GIF를 목록에서는 정지 이미지로, 뷰어에서는 애니메이션으로 표시 | 구현 완료 |
| 목록과 뷰어에 파일명 표시 | 구현 완료 |
| 사진·비디오 유형 필터 | 구현 완료 |
| 뷰어에서 비디오 재생 | 구현 완료 |

- 확인한 환경: Linux x64 컨테이너, Chromium. 그 외 환경은 미시험
- 설정 화면의 5개 항목 모두 동작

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
