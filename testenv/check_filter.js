// 5단계 확인: 유형 필터의 목록과 뷰어, 페이지 이동, 다른 기능과 함께 사용, 다른 라이브러리의 요청
// 사용법: node check_filter.js [화면 기록 폴더] (플러그인을 설치한 시험 서버 필요)
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { SERVER, CONTAINER, openBrowser, openAlbum, recordErrors, call, login } = require('./measure_browser.js');

const [OUTPUT] = process.argv.slice(2);
const CORNER = { position: { x: 20, y: 20 } }; // 카드 가운데에는 재생 버튼이 있으므로 모서리를 클릭
const CARD = ':is(.card, .listItem)[data-id]:visible';
const PHOTO = '.card[data-type=Photo]:visible';
const BAR = '.photoViewEnhanceFilter';
const LABELS = { '': '전체', Photo: '사진만', Video: '비디오만' };

async function capture(page, name) {
    if (OUTPUT) {
        await page.screenshot({ path: path.join(OUTPUT, `${name}.jpg`), type: 'jpeg', quality: 80 });
    }
}

// 필터 없이 조회한 폴더의 항목에서 구한 정답
async function readItems(page, id) {
    return page.evaluate(async (ParentId) => (await ApiClient.getItems(ApiClient.getCurrentUserId(),
        { ParentId, Recursive: false })).Items.map(({ Id, Type }) => ({ id: Id, type: Type })), id);
}
const pick = (items, type) => items.filter((item) => !type || ['Folder', 'PhotoAlbum', type].includes(item.type))
    .map(({ id }) => id).sort();

const readCards = (page) => page.locator(CARD).evaluateAll((cards) => cards.map((card) => card.dataset.id));

// 화면 갱신을 기다린 뒤 카드 목록 비교
async function expectCards(page, expected, name) {
    let cards;
    for (let attempt = 0; attempt < 60; attempt++) {
        cards = (await readCards(page)).sort();
        if (JSON.stringify(cards) === JSON.stringify(expected)) {
            return;
        }
        await page.waitForTimeout(100);
    }
    assert.deepEqual(cards, expected, name);
}

async function choose(page, type) {
    await page.locator(BAR).getByText(LABELS[type], { exact: true }).click();
    await expectPressed(page, type);
}

// 화면을 이동하는 동안 버튼이 잠시 사라지므로 한 번에 비교
async function expectPressed(page, type) {
    await page.waitForFunction(([bar, text]) => {
        const pressed = [...document.querySelectorAll(`${bar} [aria-pressed=true]`)];
        return pressed.length === 1 && pressed[0].textContent === text;
    }, [BAR, LABELS[type]], { timeout: 10000 }).catch(() => { throw new Error(`선택 표시 없음: ${LABELS[type]}`); });
}

const albumId = (url) => new URLSearchParams(url.split('?')[1]).get('parentId');

async function openLibrary(page, library, layout, serverId) {
    const server = await page.evaluate(() => window.ApiClient?.serverId()) ?? serverId;
    await page.goto(`${SERVER}/web/${layout === 'modern' ? '#/homevideos?topParentId=' : '#/list?parentId='}${library}&serverId=${server}`);
    await page.locator(BAR).waitFor();
    await page.locator(CARD).first().waitFor();
}

const findLibrary = (page, name) => page.evaluate(async (text) =>
    (await ApiClient.getUserViews()).Items.find(({ Name }) => Name === text).Id, name);

// 뷰어를 처음까지, 이어서 끝까지 이동하며 표시된 id 수집
async function readSlides(page, expected, name) {
    await page.locator(PHOTO).first().click(CORNER);
    const active = page.locator('.slideshowDialog .swiper-slide-active');
    await active.locator('img').waitFor();
    const seen = new Set();
    for (const key of ['ArrowLeft', 'ArrowRight']) {
        for (let i = 0; i <= expected.length; i++) {
            seen.add(await active.getAttribute('data-itemid'));
            await page.keyboard.press(key);
            await page.waitForTimeout(500);
        }
    }
    assert.deepEqual([...seen].sort(), expected, name);
    await page.goBack();
    await page.locator('.slideshowDialog').waitFor({ state: 'detached' });
}

// Firefox의 TV layout에서는 마우스를 누르면 화면이 움직여 클릭이 무시되므로, 리모컨과 같은 방법으로 열기
async function openFolder(page, layout, id) {
    const folder = page.locator(`.card[data-id="${id}"]:visible`);
    if (layout === 'tv') {
        await folder.focus();
        await page.keyboard.press('Enter');
    } else {
        await folder.click(CORNER);
    }
}

async function checkLayout(layout) {
    const { page, albums, close } = await openBrowser(layout, 'download-on', 2);
    try {
        const errors = recordErrors(page);
        const library = await findLibrary(page, '사진');
        const top = await readItems(page, library);
        const mixed = await readItems(page, albumId(albums['혼합 폴더']));
        const sub = await readItems(page, albumId(albums['하위 폴더']));
        const files = (items, type) => pick(items.filter((item) => ['Photo', 'Video'].includes(item.type)), type);
        assert.ok(files(top, 'Photo').length && files(top, 'Video').length, '최상위 시험 파일 없음');

        await openLibrary(page, library, layout);
        await expectPressed(page, '');
        for (const type of ['Photo', 'Video', '']) {
            await choose(page, type);
            await expectCards(page, pick(top, type), `최상위 ${LABELS[type]}`);
        }
        await choose(page, 'Photo');
        await expectCards(page, pick(top, 'Photo'), '최상위 사진만');
        await capture(page, `${layout}-최상위-사진만`);
        await readSlides(page, files(top, 'Photo'), '최상위 뷰어');

        // 하위 폴더로 이동해도 선택값 유지. 앨범에서 바꾼 뒤 뒤로 가면 이전 목록도 갱신
        await openFolder(page, layout, albumId(albums['혼합 폴더']));
        await page.waitForURL(/#\/list\?parentId=/);
        await expectPressed(page, 'Photo');
        await expectCards(page, pick(mixed, 'Photo'), '앨범 사진만');
        await readSlides(page, files(mixed, 'Photo'), '앨범 뷰어');
        await openFolder(page, layout, albumId(albums['하위 폴더']));
        await expectCards(page, pick(sub, 'Photo'), '하위 폴더 사진만');
        await choose(page, 'Video');
        await expectCards(page, pick(sub, 'Video'), '하위 폴더 비디오만');
        await capture(page, `${layout}-하위 폴더-비디오만`);
        await page.goBack();
        await expectCards(page, pick(mixed, 'Video'), '앨범으로 뒤로 가기');
        await expectPressed(page, 'Video');
        await page.goBack();
        await expectCards(page, pick(top, 'Video'), '최상위로 뒤로 가기');
        await expectPressed(page, 'Video');

        // 전체로 되돌리면 뷰어에 비디오 포함
        await openAlbum(page, albums['혼합 폴더']);
        await choose(page, '');
        await expectCards(page, pick(mixed, ''), '앨범 전체');
        await readSlides(page, files(mixed, ''), '앨범 전체 뷰어');

        // 다시 불러오면 전체로 시작하며, 필터를 적용했던 응답을 재사용하지 않음
        await openLibrary(page, library, layout);
        await choose(page, 'Photo');
        await expectCards(page, pick(top, 'Photo'), '다시 불러오기 전');
        await page.waitForTimeout(1500); // 응답을 IndexedDB에 보관하는 간격은 1초
        await page.reload();
        await expectCards(page, pick(top, ''), '다시 불러온 뒤');
        await expectPressed(page, '');

        await page.goto(`${SERVER}/web/#/home`);
        await page.locator(BAR).waitFor({ state: 'detached' });
        assert.deepEqual(errors, []);
        console.log(`${layout}: 최상위, 앨범, 하위 폴더, 뷰어, 뒤로 가기, 다시 불러오기 정상`);
    } catch (error) {
        throw new Error(`${layout} 확인 실패`, { cause: error });
    } finally {
        await close();
    }
}

// 한 페이지에 2개씩 표시한 상태의 페이지 이동, 전체 개수, 정렬, 알파벳, 기본 필터
async function checkPaging(layout) {
    const { page, albums, close } = await openBrowser(layout, 'download-off', 1);
    try {
        await page.evaluate(() => localStorage.setItem(`${ApiClient.getCurrentUserId()}-libraryPageSize`, '2'));
        // 정렬과 기본 필터는 서버에 저장되므로, 다른 시험에 남지 않도록 저장 요청 차단
        await page.route(/\/DisplayPreferences\//i, (route) =>
            route.request().method() === 'GET' ? route.continue() : route.fulfill({ status: 204 }));
        await page.reload();
        await page.waitForLoadState('networkidle');
        const library = await findLibrary(page, '사진');
        const requests = [];
        page.on('request', (request) => {
            const params = new URL(request.url()).searchParams;
            if (/\/Items$/i.test(new URL(request.url()).pathname) && (params.get('ParentId') ?? params.get('parentId'))) {
                requests.push(Object.fromEntries([...params].map(([key, value]) => [key.toLowerCase(), value])));
            }
        });
        // 동작 후 새로 보낸 목록 요청의 조건 확인
        const expectRequest = async (action, expected, name) => {
            const before = requests.length;
            await action();
            for (let i = 0; i < 50 && requests.length === before; i++) {
                await page.waitForTimeout(100);
            }
            await page.waitForTimeout(500);
            const last = requests.at(-1);
            assert.equal(requests.length, before + 1, `${name}: 요청 ${requests.length - before}건`);
            for (const [key, value] of Object.entries(expected)) {
                assert.equal(last[key], value, `${name}: ${key}`);
            }
        };
        const PHOTOS = { includeitemtypes: 'Folder,PhotoAlbum,Photo' };
        const VIDEOS = { includeitemtypes: 'Folder,PhotoAlbum,Video' };
        const modern = layout === 'modern';
        const next = () => modern ? page.getByRole('button', { name: '다음' }).first().click()
            : page.locator('.btnNextPage:visible').first().click();
        const previous = () => modern ? page.getByRole('button', { name: '이전' }).first().click()
            : page.locator('.btnPreviousPage:visible').first().click();
        const shown = () => page.locator(modern ? '.MuiChip-label:visible' : '.paging:visible').first().textContent();

        await openLibrary(page, library, layout);
        const top = await readItems(page, library);
        const count = (type) => pick(top, type).length;
        await expectRequest(next, { startindex: '2' }, '전체 2쪽');
        await expectRequest(next, { startindex: '4' }, '전체 3쪽');
        await expectRequest(() => choose(page, 'Photo'), { ...PHOTOS, startindex: '0' }, '3쪽에서 사진만');
        assert.match(await shown(), new RegExp(`1-2.*${count('Photo')}`));
        const seen = new Set(await readCards(page));
        for (let start = 2; start < count('Photo'); start += 2) {
            await expectRequest(next, { ...PHOTOS, startindex: String(start) }, `사진만 ${start}부터`);
            (await readCards(page)).forEach((id) => seen.add(id));
        }
        assert.deepEqual([...seen].sort(), pick(top, 'Photo'), '모든 페이지의 항목');
        // Modern은 방금 본 페이지를 다시 요청하지 않으므로 표시된 범위로 확인
        await previous();
        const start = 2 * Math.ceil(count('Photo') / 2) - 3;
        await page.locator(modern ? '.MuiChip-label:visible' : '.paging:visible', { hasText: `${start}-${start + 1}` }).first().waitFor();
        await page.waitForTimeout(500);
        await expectRequest(() => choose(page, 'Video'), { ...VIDEOS, startindex: '0' }, '비디오만');
        await expectRequest(next, { ...VIDEOS, startindex: '2' }, '비디오만 2쪽');
        // 알파벳: 첫 페이지로 이동. 다음 페이지 위치도 어긋나지 않음
        const letter = (text) => modern ? page.getByRole('button', { name: text, exact: true }).click()
            : page.locator('.alphaPicker:visible button', { hasText: text }).first().click();
        await expectRequest(() => letter('#'), { ...VIDEOS, startindex: '0', namelessthan: 'A' }, '알파벳');
        await expectRequest(() => letter('B'), { ...VIDEOS, startindex: '0', namestartswith: 'B' }, '다른 알파벳');
        await expectRequest(() => choose(page, 'Photo'), { ...PHOTOS, startindex: '0', namestartswith: 'B' }, '알파벳 유지');
        await expectRequest(() => letter('B'), { ...PHOTOS, startindex: '0', namestartswith: undefined }, '알파벳 해제');
        await expectRequest(next, { ...PHOTOS, startindex: '2' }, '알파벳 해제 후 2쪽');

        if (!modern) {
            // 정렬 순서 변경: 메뉴를 닫을 때 다시 요청
            await page.locator('.btnSort:visible').first().click();
            const order = page.locator('.selectSortOrder:visible');
            await order.selectOption('Descending');
            await page.locator('.dialog .btnCancel:visible, .dialog .btnClose:visible').first().click();
            await page.waitForTimeout(1000);
            assert.equal(requests.at(-1).sortorder, 'Descending', '역순 정렬');
            assert.equal(requests.at(-1).includeitemtypes, PHOTOS.includeitemtypes, '정렬 후 필터');
            // 기본 필터: 즐겨찾기
            await page.locator('.btnFilter:visible').first().click();
            await page.locator('.dialog .simpleFilter[data-settingname=IsFavorite] input').evaluate((input) => input.click());
            await page.locator('.dialog .btnCancel:visible, .dialog .btnClose:visible').first().click();
            await page.waitForTimeout(1000);
            assert.equal(requests.at(-1).filters, 'IsFavorite', '기본 필터');
            assert.equal(requests.at(-1).includeitemtypes, PHOTOS.includeitemtypes, '기본 필터와 함께 사용');
        } else {
            // Modern의 메뉴는 이 보기 설정을 바꾸는 방식이므로 같은 경로로 확인
            const change = (values) => page.evaluate(([key, changes]) => {
                localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), ...changes }));
                window.dispatchEvent(new StorageEvent('local-storage', { key }));
            }, [`folders - ${library}`, values]);
            await expectRequest(() => change({ SortOrder: 'Descending' }), { ...PHOTOS, sortorder: 'Descending' }, '역순 정렬');
            await expectRequest(() => change({ Filters: { Status: ['IsFavorite'] } }), { ...PHOTOS, filters: 'IsFavorite' }, '기본 필터');
            // 유형이 정해진 탭에서는 버튼이 없고 요청도 그대로임
            for (const [tab, types] of [['1', 'Photo'], ['2', 'PhotoAlbum'], ['3', 'Video']]) {
                const before = requests.length;
                await page.goto(`${SERVER}/web/#/homevideos?topParentId=${library}&tab=${tab}`);
                await page.waitForTimeout(1500);
                // 탭을 바꾸면 Jellyfin이 보기 설정을 읽기 전과 후에 한 번씩 요청
                const sent = requests.slice(before).map(({ includeitemtypes }) => includeitemtypes);
                assert.ok(sent.length > 0 && sent.every((value) => value === types), `탭 ${tab}: ${sent}`);
                assert.equal(await page.locator(BAR).count(), 0, `탭 ${tab}의 버튼`);
            }
        }
        // 앨범에는 알파벳 선택이 없음
        await openAlbum(page, albums['움짤']);
        const clips = pick(await readItems(page, albumId(albums['움짤'])), '');
        const nextInAlbum = () => page.locator('.btnNextPage:visible').first().click();
        await expectRequest(nextInAlbum, { ...PHOTOS, startindex: '2' }, '앨범 2쪽');
        await expectRequest(() => choose(page, ''), { startindex: '0', includeitemtypes: undefined }, '앨범 2쪽에서 전체');
        await expectRequest(nextInAlbum, { startindex: '2' }, '앨범 전체 2쪽');
        assert.match(await page.locator('.paging:visible').first().textContent(), new RegExp(`3-4.*${clips.length}`));
        console.log(`${layout}: 페이지 이동, 개수, 알파벳, 정렬, 기본 필터 정상`);
    } catch (error) {
        throw new Error(`${layout} 페이지 확인 실패`, { cause: error });
    } finally {
        await close();
    }
}

// 다른 탭에서 같은 라이브러리의 필터를 바꿔도 각 탭의 선택값과 목록이 일치
async function checkTabs() {
    const { context, page, close } = await openBrowser('modern', 'download-on', 1);
    try {
        const library = await findLibrary(page, '사진');
        const top = await readItems(page, library);
        await openLibrary(page, library, 'modern');
        await choose(page, 'Photo');
        await expectCards(page, pick(top, 'Photo'), '첫 탭');
        const other = await context.newPage();
        await openLibrary(other, library, 'modern', await page.evaluate(() => ApiClient.serverId()));
        await expectCards(other, pick(top, ''), '새 탭은 전체');
        await choose(other, 'Video');
        await expectCards(other, pick(top, 'Video'), '새 탭 비디오만');
        await page.waitForTimeout(1000);
        await expectCards(page, pick(top, 'Photo'), '첫 탭 유지');
        await expectPressed(page, 'Photo');
        console.log('탭 두 개: 선택값이 섞이지 않음');
    } finally {
        await close();
    }
}

// 늦게 도착한 이전 응답이 새 필터의 목록을 덮어쓰지 않음. delayed번째 목록 요청의 응답만 늦춤
async function checkSlowResponse(delayed, types) {
    const { page, albums, close } = await openBrowser('desktop-legacy', 'download-on', 1);
    try {
        const id = albumId(albums['혼합 폴더']);
        const mixed = await readItems(page, id);
        let count = 0;
        await page.route((url) => /\/Items$/i.test(url.pathname) && url.searchParams.get('ParentId') === id, async (route) => {
            if (++count === delayed) {
                await page.waitForTimeout(2000);
            }
            await route.continue();
        });
        await page.goto(`${SERVER}/web/${albums['혼합 폴더']}`);
        await page.locator(BAR).waitFor();
        if (delayed > 1) {
            await expectCards(page, pick(mixed, ''), '필터를 바꾸기 전');
        }
        for (const type of types) {
            await choose(page, type);
        }
        await page.waitForTimeout(4000);
        assert.ok(count > types.length, '늦은 응답을 만들지 못함');
        await expectCards(page, pick(mixed, types.at(-1)), '늦은 응답이 도착한 뒤');
        console.log(`${delayed}번째 목록 응답이 늦을 때 ${types.map((type) => LABELS[type]).join(', ')} 선택: 정상`);
    } finally {
        await close();
    }
}

// 설정을 끄면 버튼이 없고 요청을 변경하는 함수도 설치하지 않음
async function checkDisabled() {
    const { page, albums, close } = await openBrowser('modern', 'download-on', 1);
    try {
        await page.route('**/PhotoViewEnhance/settings', (route) => route.fulfill({ json: { EnableListFileNames: true } }));
        await page.reload();
        await openAlbum(page, albums['혼합 폴더']);
        assert.equal(await page.locator(BAR).count(), 0);
        assert.match(await page.evaluate(() => String(XMLHttpRequest.prototype.open)), /native code/);
        console.log('설정 꺼짐: 원래 동작');
    } finally {
        await close();
    }
}

// 라이브러리 조회에 실패해도 목록은 표시되고, 다음 화면에서 다시 조회
async function checkLookupFailure() {
    const { page, albums, close } = await openBrowser('desktop-legacy', 'download-on', 1);
    try {
        const library = await findLibrary(page, '사진');
        await openLibrary(page, library, 'desktop-legacy');
        await choose(page, 'Photo');
        await page.route(/\/Ancestors/, (route) => route.abort());
        await openAlbum(page, albums['혼합 폴더']);
        assert.equal(await page.locator(BAR).count(), 0);
        await page.unroute(/\/Ancestors/);
        await page.goBack();
        await page.locator(BAR).waitFor();
        await openAlbum(page, albums['혼합 폴더']);
        await expectPressed(page, 'Photo');
        console.log('라이브러리 조회 실패: 목록 정상, 다음 화면에서 재시도');
    } finally {
        await close();
    }
}

// 영화, TV, 음악 라이브러리에서 script가 있을 때와 없을 때의 요청 비교
const OTHERS = [['영화 시험', 'movies'], ['TV 시험', 'tvshows'], ['음악 시험', 'music']];

async function addLibraries(token) {
    execFileSync('docker', ['exec', CONTAINER, 'sh', '-c', `
        mkdir -p '/tmp/filter/movies/영화 (2020)' '/tmp/filter/tvshows/드라마/Season 01' '/tmp/filter/music/가수/앨범' &&
        cp '/media/혼합 폴더/비디오 01.mp4' '/tmp/filter/movies/영화 (2020)/영화 (2020).mp4' &&
        cp '/media/혼합 폴더/비디오 01.mp4' '/tmp/filter/tvshows/드라마/Season 01/드라마 S01E01.mp4' &&
        /usr/lib/jellyfin-ffmpeg/ffmpeg -v error -y -f lavfi -i sine=duration=5 -metadata title=노래 -metadata artist=가수 \
            -metadata album=앨범 -metadata album_artist=가수 '/tmp/filter/music/가수/앨범/노래.mp3'`]);
    for (const [name, type] of OTHERS) {
        await call(token, 'POST', `/Library/VirtualFolders?name=${encodeURIComponent(name)}&collectionType=${type}&refreshLibrary=${type === 'music'}`,
            { LibraryOptions: { EnableInternetProviders: false, PathInfos: [{ Path: `/tmp/filter/${type}` }] } });
    }
    for (let i = 0; i < 60; i++) {
        const { Items } = await call(token, 'GET', '/Items?recursive=true&includeItemTypes=Movie,Episode,Audio');
        if (Items.length === 3) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error('시험용 라이브러리 등록 실패');
}

async function removeLibraries(token) {
    for (const [name] of OTHERS) {
        await call(token, 'DELETE', `/Library/VirtualFolders?name=${encodeURIComponent(name)}&refreshLibrary=true`).catch(console.error);
    }
    execFileSync('docker', ['exec', CONTAINER, 'rm', '-rf', '/tmp/filter']);
}

async function recordOthers(layout, withScript) {
    const { page, close } = await openBrowser(layout, 'admin', 1);
    try {
        if (!withScript) {
            await page.route('**/PhotoViewEnhance/client.js', (route) => route.abort());
            await page.reload();
            await page.waitForLoadState('networkidle');
        }
        const photos = await findLibrary(page, '사진');
        if (withScript) {
            // 사진 라이브러리에서 필터를 선택한 상태로 비교
            await openLibrary(page, photos, layout);
            await choose(page, 'Photo');
        }
        const pages = await page.evaluate(async (others) => {
            const views = (await ApiClient.getUserViews()).Items;
            const paths = { movies: 'movies', tvshows: 'tv', music: 'music' };
            return others.flatMap(([name, type]) => {
                const { Id } = views.find(({ Name }) => Name === name);
                return [`#/${paths[type]}?topParentId=${Id}&collectionType=${type}`, `#/list?parentId=${Id}&serverId=${ApiClient.serverId()}`];
            });
        }, OTHERS);
        const result = {};
        for (const address of pages) {
            await page.goto(`${SERVER}/web/#/home`);
            await page.waitForLoadState('networkidle');
            await page.waitForTimeout(500);
            const requests = [];
            // 화면과 관계없이 주기적으로 실행되는 속도 측정은 제외
            const record = (request) => ['xhr', 'fetch'].includes(request.resourceType())
                && !/BitrateTest|System\/Endpoint/.test(request.url()) && requests.push(request.url());
            page.on('request', record);
            await page.goto(`${SERVER}/web/${address}`);
            await page.locator(CARD).first().waitFor();
            await page.waitForTimeout(1500);
            page.off('request', record);
            assert.equal(await page.locator(BAR).count(), 0, `${address}: 필터 버튼 표시`);
            result[address] = requests.sort();
        }
        return result;
    } finally {
        await close();
    }
}

async function checkOthers(layout) {
    const [without, withScript] = await Promise.all([recordOthers(layout, false), recordOthers(layout, true)]);
    for (const [address, expected] of Object.entries(without)) {
        const extra = [...withScript[address]];
        const missing = expected.filter((url) => {
            const index = extra.indexOf(url);
            return index < 0 || !extra.splice(index, 1);
        });
        assert.deepEqual(missing, [], `${layout} ${address}: 변경되거나 사라진 요청`);
        // 플러그인이 추가한 조회: 폴더 목록이 사진 라이브러리인지 확인하는 2건
        const lookup = address.startsWith('#/list') ? 2 : 0;
        assert.equal(extra.length, lookup, `${layout} ${address}: 추가된 요청\n${extra.join('\n')}`);
    }
    console.log(`${layout}: 영화, TV, 음악 라이브러리의 기존 요청 변경 없음`);
}

async function main() {
    if (OUTPUT) {
        fs.mkdirSync(OUTPUT, { recursive: true });
    }
    await Promise.all(['modern', 'desktop-legacy', 'mobile-legacy', 'tv'].map(checkLayout));
    await Promise.all([checkPaging('modern'), checkPaging('desktop-legacy'), checkTabs(), checkDisabled(), checkLookupFailure()]);
    await Promise.all([checkSlowResponse(1, ['Photo']), checkSlowResponse(2, ['Video', 'Photo'])]);
    const token = (await login()).AccessToken;
    try {
        await addLibraries(token);
        await Promise.all(['modern', 'desktop-legacy'].map(checkOthers));
    } finally {
        await removeLibraries(token);
    }
}

main();
