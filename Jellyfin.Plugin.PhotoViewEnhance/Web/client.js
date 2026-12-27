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

    // 아이템 조회와 파일명 표시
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
            console.error('[PhotoViewEnhance] 아이템 조회 실패', error);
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

    function showNameInViewer(viewer) {
        let label = viewer.querySelector('.photoViewEnhanceName');
        if (!label) {
            label = document.createElement('div');
            label.className = 'photoViewEnhanceName';
            viewer.append(label);
        }
        const name = fileName(viewer.querySelector('.swiper-slide-active')?.dataset.itemid) ?? '';
        // 같은 값도 다시 쓰면 변경으로 감지되어 처리가 반복됨
        if (label.textContent !== name) {
            label.textContent = name;
        }
    }

    // 뷰어의 비디오 재생
    // playbackManager는 공개되지 않으므로, 목록의 클릭 처리에 임시 재생 요소를 전달해 Jellyfin의 재생 기능 호출.
    // 서버를 통한 재생 명령(Sessions/{id}/Playing)은 같은 브라우저의 다른 탭에 전달될 수 있어 사용하지 않음
    function play({ Id, ServerId, Type, MediaType }) {
        const target = document.createElement('div');
        target.className = 'itemAction';
        Object.assign(target.dataset, { action: 'play', id: Id, serverid: ServerId, type: Type, mediatype: MediaType });
        document.querySelector('.page:not(.hide) .itemsContainer').append(target);
        target.click();
        target.remove();
    }

    // 비디오 슬라이드마다 버튼 추가. 슬라이드 밖에 두면 Swiper가 버튼 위에서 시작한 swipe를 처리하지 않음
    function addPlayButton(viewer, slide) {
        slide.insertAdjacentHTML('beforeend', `<button is="emby-button" type="button" class="photoViewEnhancePlay fab"
            title="비디오 재생" aria-label="비디오 재생"><span class="material-icons play_arrow" aria-hidden="true"></span></button>`);
        const button = slide.lastElementChild;
        // 닫히는 중에 누르면 주소를 한 번 더 되돌려 목록보다 이전 화면으로 이동
        viewer.addEventListener('closing', () => { button.disabled = true; });
        button.addEventListener('click', (event) => {
            if (event.defaultPrevented) {
                return; // swipe가 버튼 위에서 끝남
            }
            button.disabled = true; // closing은 history.back()보다 늦게 발생하므로 두 번 클릭은 여기서 차단
            // 닫을 때 주소를 되돌리므로 완전히 닫힌 뒤에 재생
            viewer.addEventListener('close', () => play(items.get(slide.dataset.itemid)), { once: true });
            history.back();
        });
    }

    function showPlayButtons(viewer) {
        viewer.querySelectorAll('.swiper-slide').forEach((slide) => {
            if (items.get(slide.dataset.itemid)?.MediaType === 'Video' && !slide.querySelector('.photoViewEnhancePlay')) {
                addPlayButton(viewer, slide);
            }
        });
    }

    // 뷰어의 움짤 재생과 일시정지
    // <img>의 애니메이션은 멈출 수 없고, 프레임을 읽는 ImageDecoder는 http 주소로 접속하면 사용할 수 없음.
    // 따라서 파일을 프레임별 정지 이미지로 나누어 canvas에 직접 재생
    const animations = new WeakMap(); // 슬라이드별로 멈춘 재생을 다시 확인하는 함수

    // 브라우저와 같이 10ms 이하의 표시 시간은 100ms로 처리
    const frameDuration = (ms) => (ms <= 10 ? 100 : ms);

    // dispose: 다음 프레임을 그리기 전의 처리. 2는 영역 지우기, 3은 그리기 전으로 복원, 그 외는 유지
    function splitGif(bytes) {
        const view = new DataView(bytes.buffer);
        const colorTableSize = (flags) => (flags & 0x80 ? 3 << ((flags & 7) + 1) : 0);
        const skipBlocks = (position) => {
            while (bytes[position]) {
                position += bytes[position] + 1;
            }
            return position + 1;
        };
        const frames = [];
        let plays = 1; // 반복 정보가 없으면 한 번만 재생
        let control = new Uint8Array(8); // 다음 프레임의 표시 시간, 투명색, dispose
        let position = 13 + colorTableSize(bytes[10]);
        const header = bytes.slice(0, position);
        while (position < bytes.length) {
            const start = position;
            if (bytes[start] === 0x21) {
                position = skipBlocks(start + 2);
                if (bytes[start + 1] === 0xF9) {
                    control = bytes.slice(start, position);
                } else if (bytes[start + 1] === 0xFF && bytes[start + 14] === 3 && bytes[start + 15] === 1) {
                    const loops = view.getUint16(start + 16, true);
                    plays = loops ? loops + 1 : Infinity;
                }
            } else if (bytes[start] === 0x2C) {
                position = skipBlocks(start + 11 + colorTableSize(bytes[start + 9]));
                if (position > bytes.length) {
                    break; // 끝이 잘린 파일
                }
                const [x, y, width, height] = [1, 3, 5, 7].map((offset) => view.getUint16(start + offset, true));
                // 프레임 하나의 크기와 같은 GIF 생성. 위치는 canvas에 그릴 때 적용
                const image = bytes.slice(start, position);
                image.fill(0, 1, 5);
                header.set(image.subarray(5, 9), 6);
                frames.push({
                    blob: new Blob([header, control[0] ? control : '', image, new Uint8Array([0x3B])]),
                    x, y, width, height,
                    duration: frameDuration((control[4] | control[5] << 8) * 10),
                    dispose: control[3] >> 2 & 7
                });
                control = new Uint8Array(8);
            } else {
                break;
            }
        }
        return { frames, plays };
    }

    function splitWebp(bytes) {
        const view = new DataView(bytes.buffer);
        const uint24 = (position) => view.getUint16(position, true) | bytes[position + 2] << 16;
        const frames = [];
        let plays = Infinity;
        let profile = new Uint8Array(0); // 색 정보
        for (let start = 12, end; start + 8 <= bytes.length; start = end) {
            const name = String.fromCharCode(...bytes.subarray(start, start + 4));
            const data = start + 8;
            const size = view.getUint32(start + 4, true);
            end = data + size + (size & 1);
            if (name === 'ICCP') {
                profile = bytes.slice(start, end);
            } else if (name === 'ANIM') {
                plays = view.getUint16(data + 4, true) || Infinity;
            } else if (name === 'ANMF' && data + size <= bytes.length) {
                const image = bytes.subarray(data + 16, data + size);
                // 프레임 하나의 크기와 같은 WebP 생성. 위치는 canvas에 그릴 때 적용
                const header = new Uint8Array(30);
                header.set(new TextEncoder().encode('RIFF....WEBPVP8X'));
                new DataView(header.buffer).setUint32(4, 22 + profile.length + image.length, true);
                header[16] = 10;
                header[20] = profile.length ? 0x30 : 0x10; // 투명도와 색 정보의 포함 여부
                header.set(bytes.subarray(data + 6, data + 12), 24);
                frames.push({
                    blob: new Blob([header, profile, image]),
                    x: uint24(data) * 2, y: uint24(data + 3) * 2,
                    width: uint24(data + 6) + 1, height: uint24(data + 9) + 1,
                    duration: frameDuration(uint24(data + 12)),
                    dispose: bytes[data + 15] & 1 ? 2 : 0,
                    replace: Boolean(bytes[data + 15] & 2) // 이전 내용과 섞지 않고 교체
                });
            }
        }
        return { frames, plays };
    }

    async function animate(slide, canvas) {
        const image = slide.querySelector('img');
        await image.decode(); // 먼저 받은 파일을 다시 사용하도록 이미지가 준비될 때까지 대기
        const bytes = new Uint8Array(await (await fetch(image.src, { cache: 'force-cache' })).arrayBuffer());
        const { frames, plays } = bytes[0] === 0x47 ? splitGif(bytes) : splitWebp(bytes);
        if (frames.length < 2) {
            return;
        }

        let paused;
        let wake;
        const setPaused = (value) => {
            paused = value;
            canvas.setAttribute('aria-label', paused ? '재생' : '일시정지');
            wake?.();
        };
        const isActive = () => canvas.isConnected && slide.matches('.swiper-slide-active');
        setPaused(false);
        animations.set(slide, () => wake?.());
        canvas.className = 'photoViewEnhanceAnimation';
        canvas.setAttribute('role', 'button');
        canvas.tabIndex = 0;
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        canvas.addEventListener('click', (event) => {
            if (!event.defaultPrevented) { // swipe가 사진 위에서 끝난 경우 제외
                setPaused(!paused);
            }
        });
        canvas.addEventListener('keydown', (event) => {
            if (['Enter', ' '].includes(event.key) && !event.repeat && isActive()) {
                event.preventDefault();
                setPaused(!paused);
            }
        });

        const context = canvas.getContext('2d');
        let remaining = plays;
        let due = 0; // 다음 프레임을 표시할 시각
        let previous;
        let dispose;
        for (let index = 0; ; index = (index + 1) % frames.length) {
            const frame = frames[index];
            const { x, y, width, height } = frame;
            const bitmap = await createImageBitmap(frame.blob);
            for (;;) {
                await new Promise((resolve) => setTimeout(resolve, due - performance.now()));
                if (!previous || (!paused && isActive())) {
                    break;
                }
                // 뷰어가 닫히면 다시 호출되지 않으므로 여기서 끝남
                await new Promise((resolve) => { wake = resolve; });
                due = performance.now() + previous.duration;
            }

            dispose?.();
            if (index === 0) {
                context.clearRect(0, 0, canvas.width, canvas.height);
            }
            const before = frame.dispose === 3 ? context.getImageData(x, y, width, height) : undefined;
            dispose = before ? () => context.putImageData(before, x, y)
                : frame.dispose === 2 ? () => context.clearRect(x, y, width, height) : undefined;
            if (frame.replace) {
                context.clearRect(x, y, width, height);
            }
            context.drawImage(bitmap, x, y);
            bitmap.close();
            if (!previous) {
                image.parentNode.prepend(canvas); // Swiper는 첫 번째 이미지 요소를 확대
            }
            previous = frame;
            due = Math.max(due + frame.duration, performance.now());
            if (index === frames.length - 1 && --remaining === 0) {
                remaining = plays;
                setPaused(true); // 누르면 처음부터 다시 재생
            }
        }
    }

    function showAnimations(viewer) {
        viewer.querySelectorAll('.swiper-slide').forEach((slide) => {
            if (animations.has(slide)) {
                animations.get(slide)();
            } else if (/\.(gif|webp)$/i.test(fileName(slide.dataset.itemid))) {
                animations.set(slide, () => {});
                const canvas = document.createElement('canvas');
                animate(slide, canvas).catch((error) => {
                    canvas.remove(); // 원래 이미지로 표시
                    console.error('[PhotoViewEnhance] 움짤 재생 실패', error);
                });
            }
        });
    }

    // 키보드와 리모컨은 Enter로 바로 조작. 사용 중인 뷰어 버튼의 focus는 유지
    function focusControl(viewer) {
        const focused = viewer.querySelector(':focus');
        if (!focused || focused.matches('.photoViewEnhancePlay, .photoViewEnhanceAnimation')) {
            viewer.querySelector('.swiper-slide-active .photoViewEnhancePlay, .swiper-slide-active .photoViewEnhanceAnimation')
                ?.focus({ preventScroll: true });
        }
    }

    // 다른 슬라이드로 넘어가면 떠난 사진의 재생 위치와 보관된 슬라이드를 초기화
    function resetOnLeave(viewer) {
        const swiper = viewer.querySelector('.slideshowSwiperContainer')?.swiper;
        if (!swiper?.params.virtual.cache) {
            return; // 준비 전이거나 이미 적용함
        }
        // Swiper는 지나간 슬라이드를 뷰어를 닫을 때까지 모두 보관하므로, 보관하지 않고 다시 표시할 때 새로 만들게 함
        swiper.params.virtual.cache = false;
        swiper.virtual.cache = {};
        // 가까운 슬라이드는 화면 밖에 남아 재생 시간이 계속 흐름.
        // 넘어가는 동안에는 아직 보이므로 끝난 뒤에 초기화. 빠르게 넘기면 한 번에 여러 장을 지나감
        const left = new Set();
        swiper.on('slideChange', () => left.add(swiper.previousIndex));
        // slideChangeTransitionEnd는 천천히 끌어서 넘기면 발생하지 않음
        swiper.on('transitionEnd', () => {
            left.forEach((index) => {
                const slide = viewer.querySelector(`[data-swiper-slide-index="${index}"]`);
                if (!slide) {
                    return; // 멀어져서 이미 제거됨
                }
                const image = slide.querySelector('.swiper-slide-img');
                image.src = image.src; // 같은 주소를 다시 지정하면 첫 프레임부터 재생
                const canvas = slide.querySelector('.photoViewEnhanceAnimation');
                if (canvas) { // 준비 중이면 아직 재생하지 않았으므로 그대로 사용
                    animations.delete(slide); // canvas를 제거하면 update()가 새로 만듦
                    canvas.remove();
                }
            });
            left.clear();
        });
    }

    function showInViewer(viewer) {
        // 슬라이드 이동은 class만 바뀌므로 뷰어에서만 추가로 감지. 같은 요소를 반복해서 지정해도 한 번만 등록됨
        observer.observe(viewer, { subtree: true, attributeFilter: ['class'] });
        if (settings.EnableViewerFileNames) {
            showNameInViewer(viewer);
        }
        if (settings.EnableViewerVideoPlayback) {
            showPlayButtons(viewer);
        }
        if (settings.EnableViewerAnimationToggle) {
            showAnimations(viewer);
        }
        focusControl(viewer);
    }

    // 유형 필터
    const TYPES = { '': '전체', Photo: '사진만', Video: '비디오만' };
    const selected = new Map(); // 라이브러리 id별 선택값. 없으면 전체
    const libraries = new Map(); // 폴더 id별 사진 라이브러리 id. 사진 라이브러리가 아니면 undefined
    const lists = new WeakMap(); // 목록 요소별로 마지막에 요청한 유형과 첫 페이지의 위치
    let changes = 0; // 필터를 바꾼 횟수
    const typeOf = (library) => selected.get(library) ?? '';
    const includeTypes = (type) => `Folder,PhotoAlbum,${type}`;

    // 필터를 적용할 수 있는 화면의 폴더. 유형이 이미 정해진 화면은 제외
    function currentFolder() {
        const [path, query] = location.hash.split('?');
        const params = new URLSearchParams(query);
        if (path === '#/homevideos') {
            const id = params.get('topParentId');
            // 주소에 탭이 없으면 사용자가 정한 기본 탭 표시
            const landing = localStorage.getItem(`${ApiClient.getCurrentUserId()}-landing-${id}`) ?? 'folders';
            return (params.get('tab') ?? (landing === 'folders' ? '0' : '')) === '0' ? { id, isTop: true } : undefined;
        }
        return path === '#/list' && params.has('parentId')
            && !['type', 'genreId', 'musicGenreId', 'studioId', 'personId'].some((name) => params.has(name))
            ? { id: params.get('parentId'), isTop: false } : undefined;
    }

    async function findLibrary(id) {
        try {
            const parents = await Promise.all([ApiClient.getItem(ApiClient.getCurrentUserId(), id), ApiClient.getAncestorItems(id)]);
            return parents.flat().find((item) => item.CollectionType === 'homevideos')?.Id;
        } catch (error) {
            libraries.delete(id); // 다음에 화면이 바뀔 때 다시 조회
            console.error('[PhotoViewEnhance] 라이브러리 조회 실패', error);
            return undefined;
        }
    }

    function libraryOf({ id, isTop }) {
        if (!libraries.has(id)) {
            libraries.set(id, isTop ? Promise.resolve(id) : findLibrary(id));
        }
        return libraries.get(id);
    }

    const listElement = (id) => document.querySelector(`.page:not(.hide) .itemsContainer[data-parentid="${id}"]`);

    // 목록과 뷰어의 요청 주소에 선택한 유형 추가
    async function filterRequest(address, folder) {
        const type = typeOf(await libraryOf(folder));
        const url = new URL(address, location.href);
        const params = url.searchParams;
        const element = params.has('MediaTypes') ? null : listElement(folder.id);
        if (element) {
            // 현재 페이지 번호는 Jellyfin 내부에 있어 바꿀 수 없으므로, 필터를 바꾼 시점의 위치를 첫 페이지로 계산
            const [start, limit] = [Number(params.get('StartIndex')), params.get('Limit')];
            const list = lists.get(element) ?? { type: '', first: 0 };
            if (list.type !== type) {
                lists.set(element, Object.assign(list, { type, first: start, limit }));
            } else if (start < list.first && limit === list.limit) {
                list.first = 0; // 알파벳을 선택하면 Jellyfin이 0부터 다시 시작
            }
            params.set('StartIndex', Math.max(0, start - list.first));
        }
        if (type) {
            params.set('IncludeItemTypes', includeTypes(type));
            // 지정하지 않으면 서버가 라이브러리 최상위에서는 하위 폴더까지 모두 검색
            params.set('Recursive', false);
        }
        return url.href;
    }

    // 폴더 안 목록과 뷰어의 요청
    function isFiltered(address, folder) {
        const { pathname, searchParams: params } = new URL(address, location.href);
        if (!/\/Items$/i.test(pathname) || params.has('IncludeItemTypes')) {
            return false;
        }
        // 최상위 폴더에 있는 사진의 ParentId는 라이브러리 id가 아니므로 뷰어의 요청은 ParentId를 비교하지 않음
        return params.get('MediaTypes') === 'Photo,Video'
            || (!params.has('MediaTypes') && !params.has('Recursive') && !folder.isTop && params.get('ParentId') === folder.id);
    }

    function interceptRequests() {
        const { fetch } = window;
        window.fetch = async (input, init) => {
            const folder = typeof input === 'string' ? currentFolder() : undefined;
            if (!folder || !isFiltered(input, folder)) {
                return fetch(input, init);
            }
            // Jellyfin은 늦게 도착한 응답으로 목록을 덮어쓰므로, 기다리는 동안 필터가 바뀌면 새 조건으로 다시 요청
            for (;;) {
                const before = changes;
                const response = await fetch(selected.size ? await filterRequest(input, folder) : input, init);
                if (before === changes) {
                    return response;
                }
            }
        };
        // Modern 최상위 목록의 요청. 사진 라이브러리의 폴더 탭만 유형 4개를 함께 지정
        const { open } = XMLHttpRequest.prototype;
        XMLHttpRequest.prototype.open = function (method, address, ...rest) {
            const url = new URL(address, location.href);
            const type = typeOf(url.searchParams.get('parentId'));
            if (type && /\/Items$/i.test(url.pathname)
                && url.searchParams.getAll('includeItemTypes').join().split(',').sort().join() === 'Folder,Photo,PhotoAlbum,Video') {
                url.searchParams.set('includeItemTypes', includeTypes(type));
                return open.call(this, method, url.href, ...rest);
            }
            return open.call(this, method, address, ...rest);
        };
    }

    // Modern 최상위 목록은 이 보기 설정이 바뀌면 다시 요청하고, 응답도 설정값별로 보관.
    // 매번 새 값을 넣어 다른 유형이나 다른 탭에서 보관한 응답이 표시되지 않게 함
    function renewTopList(library, changes) {
        const key = `folders - ${library}`;
        const view = JSON.parse(localStorage.getItem(key)) ?? {
            // Jellyfin의 기본값. 사용자가 보기 설정을 바꾼 적이 없으면 저장된 값이 없음
            ShowTitle: true, ShowYear: true, ViewMode: 'grid', ImageType: 'Primary', CardLayout: false,
            SortBy: ['SortName'], SortOrder: 'Ascending', StartIndex: 0
        };
        localStorage.setItem(key, JSON.stringify({ ...view, ...changes, PhotoViewEnhance: Math.random() }));
        window.dispatchEvent(new StorageEvent('local-storage', { key }));
    }

    const bar = document.createElement('div');
    bar.className = 'photoViewEnhanceFilter';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', '유형 필터');
    bar.innerHTML = Object.entries(TYPES).map(([type, label]) =>
        `<button is="emby-button" type="button" class="button-flat" data-type="${type}">${label}</button>`).join('');
    bar.addEventListener('click', async ({ target }) => {
        const type = target.closest('button')?.dataset.type;
        const folder = currentFolder();
        const library = folder && await libraryOf(folder);
        if (type === undefined || !library || type === typeOf(library)) {
            return;
        }
        selected.set(library, type);
        changes++;
        showFilter();
        renewTopList(library, { StartIndex: 0 });
        listElement(folder.id)?.refreshItems?.();
    });

    // 현재 화면의 도구 모음에 필터 버튼을 표시. 사진 라이브러리가 아니면 제거
    async function showFilter() {
        const folder = currentFolder();
        const library = folder && await libraryOf(folder);
        if (folder?.id !== currentFolder()?.id) {
            return; // 조회하는 동안 다른 화면으로 이동
        }
        // React는 자신이 만든 요소만 추가하고 제거하므로 도구 모음의 끝에 추가하면 충돌하지 않음
        const toolbar = !library ? null : folder.isTop
            ? document.querySelector('[aria-controls=library-view-menu]')?.closest('.MuiToolbar-root')
            : document.querySelector('.page:not(.hide) .itemsViewSettingsContainer');
        if (!toolbar) {
            bar.remove();
            return;
        }
        if (bar.parentNode !== toolbar) {
            toolbar.append(bar);
        }
        bar.querySelectorAll('button').forEach((button) =>
            button.setAttribute('aria-pressed', button.dataset.type === typeOf(library)));
        // 목록이 그려지기 전에는 Jellyfin이 보기 설정의 변경을 받지 못함
        if (folder.isTop && !selected.has(library) && document.querySelector('.page:not(.hide) .itemsContainer')) {
            selected.set(library, '');
            // 페이지를 다시 불러오면 선택값은 전체로 돌아가지만, 필터를 적용한 응답은 브라우저에 남아 있음
            if (localStorage.getItem(`folders - ${library}`)?.includes('PhotoViewEnhance')) {
                renewTopList(library);
            }
        }
    }

    // 뒤로 가기로 다시 표시한 목록은 이전 내용을 그대로 사용하므로, 그동안 필터가 바뀌었으면 갱신
    async function refreshRestored({ detail }) {
        const folder = detail?.isRestored ? currentFolder() : undefined;
        const element = folder && listElement(folder.id);
        if (element && (lists.get(element)?.type ?? '') !== typeOf(await libraryOf(folder))) {
            element.needsRefresh = true; // Jellyfin이 화면을 다시 시작할 때 확인하는 값
        }
    }

    if (settings.EnableTypeFilter) {
        interceptRequests();
        document.addEventListener('viewshow', refreshRestored);
        document.addEventListener('photoviewenhance:pagechange', showFilter);
    }

    function update() {
        if (settings.EnableTypeFilter) {
            showFilter();
        }
        const cards = settings.EnableListFileNames
            ? [...document.querySelectorAll('.card[data-mediatype=Photo], .listItem[data-mediatype=Photo]')] : [];
        // 만화책 뷰어도 같은 class를 사용하므로 제외
        document.querySelectorAll('.slideshowDialog:not(#comicsPlayer)').forEach(resetOnLeave);
        const viewers = settings.EnableViewerFileNames || settings.EnableViewerVideoPlayback || settings.EnableViewerAnimationToggle
            ? [...document.querySelectorAll('.slideshowDialog')] : [];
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
        .photoViewEnhanceFilter {
            display: flex;
        }
        .photoViewEnhanceFilter > button {
            margin: 0;
        }
        .photoViewEnhanceFilter > [aria-pressed=true] {
            text-decoration: underline;
            text-decoration-thickness: 2px;
            text-underline-offset: 0.4em;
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
        /* 재생, 이동 버튼과 함께 표시. TV layout에는 버튼이 없으므로 항상 표시 */
        .photoViewEnhanceName:empty, .topActionButtons.hide ~ .photoViewEnhanceName {
            display: none;
        }
        .photoViewEnhancePlay {
            position: absolute;
            /* inset은 Chrome 87부터 지원 */
            top: 0;
            right: 0;
            bottom: 0;
            left: 0;
            z-index: 2; /* 슬라이드의 이미지보다 위 */
            width: max-content;
            height: max-content;
            margin: auto;
            padding: 0;
            background: rgba(0, 0, 0, 0.6);
            color: #fff;
            font-size: 2.5em;
            transition-property: transform; /* visibility가 늦게 바뀌면 focus를 받지 못함 */
        }
        /* 선택된 버튼에서 직접 시작한 swipe는 Swiper가 무시하므로 안쪽 요소가 버튼 전체를 차지 */
        .photoViewEnhancePlay > .material-icons {
            padding: 0.4em;
        }
        .swiper-slide:not(.swiper-slide-active) > .photoViewEnhancePlay {
            visibility: hidden;
        }
        /* TV layout에서 뷰어 전체를 덮는 빈 요소. 포인터로 버튼을 누를 수 있게 함 */
        .slideshowDialog:has(.photoViewEnhancePlay, .photoViewEnhanceAnimation) > .slideshowImage {
            pointer-events: none;
        }
        .photoViewEnhanceAnimation {
            outline: none; /* 슬라이드를 이동할 때마다 자동으로 선택되므로 테두리 생략 */
            cursor: pointer;
        }
        /* 원래 이미지와 Safari의 확대용 이미지 */
        .photoViewEnhanceAnimation ~ * {
            display: none;
        }`;
    document.head.append(style);
    const observer = new MutationObserver(update);
    observer.observe(document.body, { subtree: true, childList: true });
    update();
})();
