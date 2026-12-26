// 사진 라이브러리 화면의 추가 기능. 서버가 index.html에 추가하며, 페이지를 불러올 때 한 번 실행
(async () => {
    const response = await fetch(new URL('settings', document.currentScript.src));
    const settings = await response.json();
    console.debug('[PhotoViewEnhance] 시작', settings);

    // 화면 전환 알림. 한 번의 전환에 여러 번 발생하므로, 받는 쪽은 현재 화면을 기준으로 처리하고 반복 실행을 허용해야 함.
    // DOM 이벤트로 전달하면 받는 쪽의 오류가 Jellyfin의 화면 이동을 중단시키지 않음
    const notify = () => document.dispatchEvent(new Event('photoviewenhance:pagechange'));
    // 새 화면의 요소가 준비된 시점. 목록의 카드는 이후에 추가됨
    document.addEventListener('viewshow', notify);
    // Modern의 탭 전환과 뷰어 열기·닫기는 viewshow 없이 주소만 변경
    window.Events.on(document, 'HISTORY_UPDATE', notify);
    // 설정값을 읽는 동안 이미 표시된 화면 처리
    notify();
})();
