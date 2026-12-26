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

    // 파일명 표시
    const NAME = 'data-photoviewenhance-name';
    const items = new Map(); // 조회한 아이템. 조회 중이거나 응답에 없는 id의 값은 undefined

    // 표시할 파일명. 사진이 아니면 undefined
    // Linux에서는 '\'도 파일명에 쓸 수 있으므로 '/'로 시작하는 경로는 '/'로만 구분
    function fileName(id) {
        const item = items.get(id);
        return item?.MediaType === 'Photo'
            ? item.Path?.split(item.Path.startsWith('/') ? '/' : /[\\/]/).pop()
            : undefined;
    }

    async function load(ids) {
        ids.forEach((id) => items.set(id, undefined));
        try {
            const result = await ApiClient.getItems(ApiClient.getCurrentUserId(),
                { Ids: ids.join(), Fields: 'Path', EnableImages: false, EnableUserData: false, EnableTotalRecordCount: false });
            result.Items.forEach((item) => items.set(item.Id, item));
        } catch (error) {
            // 다음에 화면이 바뀔 때 다시 조회
            ids.forEach((id) => items.delete(id));
            console.error('[PhotoViewEnhance] 파일명 조회 실패', error);
            return;
        }
        update();
    }

    // React가 관리하는 요소를 추가하거나 바꾸지 않도록 속성만 지정하고 CSS로 출력.
    // 제목이 있으면 제목 자리에(링크 유지), 없으면 이미지 아래에 표시
    function showInCard(card) {
        const name = fileName(card.dataset.id);
        const lines = [...card.querySelectorAll('.cardFooter .cardText, .cardBox > .cardText')];
        const find = (text) => lines.filter((line) => line.textContent.trim() === text);
        // 앨범 이름과 연도가 함께 표시되는 화면에서도 링크는 제목에만 있음
        const target = lines.map((line) => line.querySelector('a')).find(Boolean)
            ?? card.querySelector('.listItemBodyText')
            // TV에는 링크가 없으므로 내용으로 찾음. 제목이 빈 줄인 화면도 있음
            // shortcut: 제목이 연도와 같거나 페이지를 연 뒤 편집되면 다른 위치에 표시, TV 카드에 제목을 구분할 속성이 생기면 교체
            ?? find(items.get(card.dataset.id)?.Name.trim()).pop() ?? find('')[0]
            ?? card.querySelector('.cardBox');
        card.querySelectorAll(`[${NAME}]`).forEach((element) => {
            if (element !== target || !name) {
                element.removeAttribute(NAME);
            }
        });
        if (name && target) {
            target.setAttribute(NAME, name);
        }
    }

    function showInViewer(viewer) {
        let label = viewer.querySelector('.photoViewEnhanceName');
        if (!label) {
            label = document.createElement('div');
            label.className = 'photoViewEnhanceName';
            viewer.append(label);
            // 슬라이드 이동은 class만 바뀌므로 뷰어에서만 추가로 감지
            observer.observe(viewer, { subtree: true, attributeFilter: ['class'] });
        }
        const name = fileName(viewer.querySelector('.swiper-slide-active')?.dataset.itemid) ?? '';
        // 같은 값도 다시 쓰면 변경으로 감지되어 처리가 반복됨
        if (label.textContent !== name) {
            label.textContent = name;
        }
    }

    function update() {
        const cards = settings.EnableListFileNames
            ? [...document.querySelectorAll('.card[data-mediatype=Photo], .listItem[data-mediatype=Photo]')] : [];
        const viewers = settings.EnableViewerFileNames ? [...document.querySelectorAll('.slideshowDialog')] : [];
        cards.forEach(showInCard);
        viewers.forEach(showInViewer);

        const slides = viewers.flatMap((viewer) => [...viewer.querySelectorAll('[data-itemid]')]);
        const ids = [...new Set([...cards.map((card) => card.dataset.id), ...slides.map((slide) => slide.dataset.itemid)])]
            .filter((id) => !items.has(id));
        // 주소 길이 제한(8KB)을 넘지 않도록 100개씩 조회
        while (ids.length) {
            load(ids.splice(0, 100));
        }
    }

    const style = document.createElement('style');
    style.textContent = `
        .cardBox[${NAME}]::after, :not(.cardBox)[${NAME}]::before {
            content: attr(${NAME});
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .cardBox[${NAME}]::after {
            display: block;
            padding: 0.24em 2px 0;
            text-align: center;
        }
        /* 파일명이 한 줄을 모두 차지해 기존 제목은 영역 밖으로 밀려남 */
        :not(.cardBox)[${NAME}] {
            display: block;
            overflow: hidden;
            text-overflow: clip;
            white-space: nowrap;
        }
        :not(.cardBox)[${NAME}]::before {
            display: inline-block;
            width: 100%;
            margin-inline-end: 1em; /* 안쪽 여백에 기존 제목이 보이지 않게 함 */
            text-decoration: inherit;
            vertical-align: bottom;
        }
        .photoViewEnhanceName {
            position: absolute;
            bottom: 4.5em;
            left: 50%;
            z-index: 1002;
            box-sizing: border-box;
            max-width: 90%;
            padding: 0.3em 0.8em;
            transform: translateX(-50%);
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            border-radius: 0.25em;
            background: rgba(0, 0, 0, 0.6);
            color: #fff;
            pointer-events: none;
        }
        .photoViewEnhanceName:empty {
            display: none;
        }`;
    document.head.append(style);
    const observer = new MutationObserver(update);
    observer.observe(document.body, { subtree: true, childList: true });
    update();
})();
