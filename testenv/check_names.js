// 4단계 확인: 목록과 뷰어의 파일명, 조회 요청 수, 설정별 동작, 조회 실패 후 재시도
// 사용법: node check_names.js [화면 기록 폴더] (플러그인을 설치한 시험 서버 필요)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SERVER, openBrowser, openAlbum, recordErrors, clearCache } = require('./measure_browser.js');

const [OUTPUT] = process.argv.slice(2);
const INJECTION = '<img src=x onerror=window.injected=1>.jpg';
// Windows에서는 파일명에 쓸 수 없는 문자가 있어 '파일명 확인' 폴더에 긴 이름의 사진만 있음
const WINDOWS = process.platform === 'win32';
const NAME_COUNT = WINDOWS ? 1 : 3;
const CORNER = { position: { x: 20, y: 20 } }; // 카드 가운데에는 재생 버튼이 있으므로 모서리를 클릭
const PHOTO = ':is(.card, .listItem)[data-mediatype=Photo]:visible';
const LABEL = '.slideshowDialog .photoViewEnhanceName';
const isLookup = (request) => /[?&]Ids=/.test(request.url());

async function capture(page, name) {
    if (OUTPUT) {
        await page.screenshot({ path: path.join(OUTPUT, `${name}.jpg`), type: 'jpeg', quality: 80 });
    }
}

// 플러그인과 별도로 구한 정답. 사진 id별 실제 파일명
const readPhotos = (page) => page.evaluate(async () => {
    const { Items } = await ApiClient.getItems(ApiClient.getCurrentUserId(),
        { Recursive: true, IncludeItemTypes: 'Photo', Fields: 'Path' });
    // Windows 서버의 경로는 드라이브 이름으로 시작
    return Object.fromEntries(Items.map(({ Id, Path }) => [Id, Path.slice(Path.lastIndexOf(/^[A-Z]:/i.test(Path) ? '\\' : '/') + 1)]));
});

// 화면에 보이는 카드별 출력 문자열. 기존 제목이 파일명 옆에 보이면 함께 기록
const readCards = (page) => page.evaluate(() =>
    [...document.querySelectorAll(':is(.card, .listItem)[data-id]')].filter((card) => card.offsetParent).map((card) => {
        const names = [card, ...card.querySelectorAll('*')].flatMap((element) =>
            ['::before', '::after'].map((pseudo) => getComputedStyle(element, pseudo))
                .filter(({ content }) => content.startsWith('"') && element.hasAttribute('data-photoviewenhance-name'))
                .map(({ content }) => JSON.parse(content)));
        const titles = [...card.querySelectorAll('.cardFooter .cardText, .cardBox > .cardText, .listItemBodyText')]
            .filter((element) => {
                const range = document.createRange();
                const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
                const text = walker.nextNode();
                if (!text?.data.trim()) {
                    return false;
                }
                range.selectNodeContents(text);
                return range.getBoundingClientRect().left < element.getBoundingClientRect().right - 1;
            }).map((element) => element.textContent);
        return { id: card.dataset.id, photo: card.dataset.mediatype === 'Photo', names, titles };
    }));

// parent: 제목 앞에 표시되는 앨범 이름. 바꾸지 않아야 하는 줄
async function expectNames(page, photos, count, name, parent) {
    const wrong = async () => (await readCards(page)).filter((card) =>
        JSON.stringify(card.names) !== JSON.stringify(card.photo ? [photos[card.id]] : [])
        || (card.photo && card.titles.some((title) => title !== parent)));
    for (let attempt = 0; attempt < 50; attempt++) {
        const shown = (await readCards(page)).filter(({ photo }) => photo).length;
        if (shown === count && (await wrong()).length === 0) {
            assert.equal(await page.evaluate(() => window.injected), undefined, `${name}: 파일명이 HTML로 실행됨`);
            return;
        }
        await page.waitForTimeout(100);
    }
    assert.deepEqual(await wrong(), [], `${name}: 파일명 불일치`);
    assert.equal(await page.locator(PHOTO).count(), count, `${name}: 사진 수`);
}

// 현재 슬라이드의 사진 파일명과 표시된 문자열 비교. 재생 버튼이 보일 때만 표시(TV는 항상). 비디오는 표시 없음
async function expectLabel(page, photos, name, previous) {
    const slide = page.locator('.slideshowDialog .swiper-slide-active');
    await page.waitForFunction((id) => {
        const active = document.querySelector('.slideshowDialog .swiper-slide-active');
        return active && active.dataset.itemid !== id;
    }, previous, { timeout: 10000 }).catch(() => { throw new Error(`${name}: 슬라이드 이동 없음`); });
    const id = await slide.getAttribute('data-itemid');
    await page.waitForFunction(([selector, text]) => document.querySelector(selector)?.textContent === text,
        [LABEL, photos[id] ?? ''], { timeout: 5000 }).catch(() => { throw new Error(`${name}: 파일명 불일치`); });
    const [label, controls] = await page.evaluate((selector) => {
        const button = document.querySelector('.slideshowDialog .btnSlideshowPause');
        return [document.querySelector(selector).offsetHeight > 0, !button || button.offsetHeight > 0];
    }, LABEL);
    assert.equal(label, id in photos && controls, name);
    return id;
}

async function checkViewer(page, layout, photos, albums) {
    // 이름순 목록: 하위 폴더, 비디오 01, 비디오 02, 사진 01, 사진 02, 사진 03
    await openAlbum(page, albums['혼합 폴더']);
    await page.locator(PHOTO).first().click(CORNER);
    let id = await expectLabel(page, photos, '뷰어 열기');
    await page.keyboard.press('ArrowRight');
    id = await expectLabel(page, photos, '키보드', id);
    await page.waitForTimeout(500);
    // TV layout의 뷰어는 버튼이 없고, 화면 전체를 덮는 요소가 있어 swipe도 불가
    if (layout !== 'tv') {
        // 천천히 끌면 화면 폭의 절반을 넘어야 이동하므로 충분히 길게
        await page.mouse.move(1100, 400);
        await page.mouse.down();
        await page.mouse.move(200, 400, { steps: 10 });
        await page.mouse.up();
        id = await expectLabel(page, photos, 'swipe', id);
        await page.waitForTimeout(500);
        await page.mouse.move(600, 300, { steps: 5 });
        // mobile layout은 버튼이 위쪽에 있고 하단 버튼은 없음
        if (layout !== 'mobile-legacy') {
            const bar = page.locator('.slideshowBottomBar');
            await bar.waitFor();
            await page.waitForTimeout(500);
            const [label, buttons] = [await page.locator(LABEL).boundingBox(), await bar.boundingBox()];
            assert.ok(label.y + label.height <= buttons.y, '파일명과 하단 버튼이 겹침');
        }
        await page.locator('.btnSlideshowPrevious').click();
        id = await expectLabel(page, photos, '버튼', id);
        await page.waitForTimeout(500);
    }
    while (id in photos) {
        await page.keyboard.press('ArrowLeft');
        id = await expectLabel(page, photos, '비디오로 이동', id);
        await page.waitForTimeout(500);
    }
    if (layout !== 'tv') {
        // 비디오 02에서 자동 재생을 시작해 다음 사진으로 이동
        await page.mouse.move(700, 350, { steps: 5 });
        await page.locator('.btnSlideshowPause').click();
        await expectLabel(page, photos, '자동 재생', id);
    }

    await openAlbum(page, albums['파일명 확인']);
    await page.locator(PHOTO).first().click(CORNER);
    await expectLabel(page, photos, '특수 문자');
    if (!WINDOWS) {
        assert.equal(await page.locator(LABEL).textContent(), INJECTION);
    }
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => window.injected), undefined, '파일명이 HTML로 실행됨');
    if (layout !== 'tv') {
        // 마우스를 움직이면 버튼과 함께 표시되고, 3초 뒤 함께 숨김
        await page.mouse.move(600, 300);
        await page.mouse.move(700, 350, { steps: 5 });
        await page.locator(LABEL).waitFor();
        assert.ok(await page.locator('.btnSlideshowPause').isVisible(), '버튼 없이 파일명만 표시됨');
        await page.locator(LABEL).waitFor({ state: 'hidden', timeout: 10000 });
        assert.ok(await page.locator('.btnSlideshowPause').isHidden(), '파일명만 숨겨짐');
        await page.mouse.move(600, 300, { steps: 5 });
    }
    await page.locator(LABEL).waitFor();
    await capture(page, `${layout}-뷰어`);
}

async function checkLayout(layout) {
    const { page, albums, close } = await openBrowser(layout, 'download-on', 2);
    try {
        const errors = recordErrors(page);
        const lookups = [];
        page.on('request', (request) => isLookup(request) && lookups.push(request.url()));
        const photos = await readPhotos(page);
        const albumId = new URLSearchParams(albums['파일명 확인'].split('?')[1]).get('parentId');

        // 목록에서 사진 id를 모두 처음 조회하는 상태로 시작
        await page.reload();
        for (const [album, count] of [['혼합 폴더', 3], ['하위 폴더', 1], ['사진만', 7], ['움짤', 26], ['파일명 확인', NAME_COUNT]]) {
            const before = lookups.length;
            await openAlbum(page, albums[album]);
            await expectNames(page, photos, count, album);
            assert.ok(lookups.length - before <= 1, `${album}: 조회 ${lookups.length - before}건`);
        }
        await capture(page, `${layout}-목록-제목 없음`);

        await checkViewer(page, layout, photos, albums);

        // 보기 설정은 서버에 저장되므로, 동시에 실행하는 시험과 섞이지 않도록 응답만 변경
        let custom = {};
        await page.route(/\/DisplayPreferences\/usersettings/i, async (route) => {
            if (route.request().method() !== 'GET') {
                return route.fulfill({ status: 204 });
            }
            const response = await route.fetch();
            const body = await response.json();
            return route.fulfill({ response, json: { ...body, CustomPrefs: { ...body.CustomPrefs, ...custom } } });
        });
        for (const [name, key, value] of [['제목 있음', 'showTitle', 'true'], ['목록 보기', 'imageType', 'list']]) {
            custom = { [`items-${albumId}-Folder-${key}`]: value };
            await clearCache(page);
            await page.goto(`${SERVER}/web/${albums['파일명 확인']}`);
            await page.locator(PHOTO).first().waitFor();
            await expectNames(page, photos, NAME_COUNT, name, '파일명 확인');
            // 보기 설정이 실제로 바뀐 상태에서 확인했는지 검사
            assert.ok(await page.locator(key === 'showTitle' ? '.cardText' : '.listItem').count() > 0, name);
            await capture(page, `${layout}-목록-${name}`);
        }

        assert.deepEqual(errors, []);
        console.log(`${layout}: 목록 3가지 보기, 뷰어 정상`);
    } catch (error) {
        // 동시에 실행한 시험 중 어느 것이 실패했는지 표시
        throw new Error(`${layout} 확인 실패`, { cause: error });
    } finally {
        await close();
    }
}

// Modern 최상위의 사진 탭: 카드에 data-path가 없는 화면. 보기 4가지와 페이지 이동, 정렬 변경 확인
async function checkModernTop() {
    const { page, close } = await openBrowser('modern', 'download-off', 2);
    try {
        const photos = await readPhotos(page);
        const total = Object.keys(photos).length;
        const library = await page.evaluate(async () =>
            (await ApiClient.getUserViews()).Items.find(({ Name }) => Name === '사진').Id);
        const open = async (view) => {
            await page.evaluate(([key, value]) => localStorage.setItem(key, JSON.stringify(value)), [`photos - ${library}`, {
                ShowTitle: true, ShowYear: true, ViewMode: 'grid', ImageType: 'Primary', CardLayout: false,
                SortBy: ['SortName'], SortOrder: 'Ascending', StartIndex: 0, ...view
            }]);
            await clearCache(page);
            await page.goto(`${SERVER}/web/#/homevideos?topParentId=${library}&collectionType=homevideos&tab=1`);
            await page.locator(PHOTO).first().waitFor();
        };
        for (const [name, view] of [['제목 없음', { ShowTitle: false }], ['제목 있음', {}],
            ['카드 배경', { CardLayout: true }], ['목록 보기', { ViewMode: 'list' }]]) {
            const lookups = [];
            const record = (request) => isLookup(request) && lookups.push(request.url());
            page.on('request', record);
            await open(view);
            await expectNames(page, photos, total, name);
            page.off('request', record);
            assert.equal(lookups.length, 1, `${name}: 조회 ${lookups.length}건`);
            await capture(page, `modern-사진 탭-${name}`);
        }

        // 제목이 연도와 같은 사진, 페이지를 연 뒤 제목을 편집한 사진(목록의 제목과 조회한 제목이 다름)
        const rename = async (route) => {
            const response = await route.fetch();
            const body = await response.json();
            const edited = !isLookup(route.request());
            body.Items.forEach((item) => Object.assign(item, { Name: edited ? title : '2024', ProductionYear: 2024 }));
            return route.fulfill({ response, json: body });
        };
        let title = '2024';
        await page.route(/\/Items\?.*(topParentId|parentId|Ids)=/i, rename);
        for (const [name, newTitle, view] of [['제목이 연도와 같음', '2024', {}], ['제목 편집', '새 제목', {}],
            ['제목 편집, 목록 보기', '새 제목', { ViewMode: 'list' }]]) {
            title = newTitle;
            await open(view);
            await expectNames(page, photos, total, name, '2024');
            assert.equal(await page.locator(':is(.cardText-first, .listItemBodyText):visible')
                .evaluateAll((lines) => lines.filter((line) => line.matches('[data-photoviewenhance-name], :has([data-photoviewenhance-name])')).length),
            total, `${name}: 제목이 아닌 줄을 대체`);
        }
        await page.unroute(/\/Items\?.*(topParentId|parentId|Ids)=/i, rename);

        // 한 페이지에 10개씩 표시
        await page.evaluate(() => localStorage.setItem(`${ApiClient.getCurrentUserId()}-libraryPageSize`, '10'));
        await open({});
        await expectNames(page, photos, 10, '첫 페이지');
        const first = (await readCards(page)).map(({ id }) => id);
        await page.getByRole('button', { name: '다음' }).first().click();
        await page.waitForFunction((id) => !document.querySelector(`.card[data-id="${id}"]`), first[0]);
        await expectNames(page, photos, 10, '다음 페이지');
        await open({ SortOrder: 'Descending' });
        await expectNames(page, photos, 10, '역순 정렬');
        assert.notEqual((await readCards(page))[0].id, first[0]);
        console.log('modern 사진 탭: 보기 4가지, 페이지 이동, 정렬 정상');
    } finally {
        await close();
    }
}

// 설정을 끄면 해당 표시만 사라지고, 모두 끄면 조회 요청도 없음
async function checkSettings(list, viewer) {
    const { page, albums, close } = await openBrowser('modern', 'download-on', 1);
    try {
        const photos = await readPhotos(page);
        let lookups = 0;
        page.on('request', (request) => { lookups += isLookup(request) ? 1 : 0; });
        await page.route('**/PhotoViewEnhance/settings', (route) =>
            route.fulfill({ json: { EnableListFileNames: list, EnableViewerFileNames: viewer } }));
        await page.reload();
        await openAlbum(page, albums['혼합 폴더']);
        assert.equal((await readCards(page)).filter(({ names }) => names.length > 0).length, list ? 3 : 0);
        await page.locator(PHOTO).first().click(CORNER);
        await page.locator('.slideshowDialog .swiper-slide-active img').waitFor();
        await page.waitForTimeout(1000);
        assert.equal(await page.locator(LABEL).count(), viewer ? 1 : 0);
        if (viewer) {
            await expectLabel(page, photos, '목록 표시를 끈 상태의 뷰어');
        }
        assert.equal(lookups > 0, list || viewer);
        console.log(`설정(목록 ${list}, 뷰어 ${viewer}): 정상`);
    } finally {
        await close();
    }
}

// 사진이 많으면 100개씩 나누어 조회. 카드를 새 id로 복제해 확인
async function checkBatches() {
    const { page, albums, close } = await openBrowser('modern', 'download-on', 1);
    try {
        await openAlbum(page, albums['혼합 폴더']);
        const counts = [];
        page.on('request', (request) => isLookup(request)
            && counts.push(new URL(request.url()).searchParams.get('Ids').split(',').length));
        await page.locator(PHOTO).first().evaluate((card) => {
            card.parentNode.append(...Array.from({ length: 250 }, () => {
                const copy = card.cloneNode(true);
                copy.dataset.id = crypto.randomUUID().replaceAll('-', '');
                return copy;
            }));
        });
        await page.waitForTimeout(2000);
        assert.deepEqual(counts, [100, 100, 50]);
        console.log('사진 250개: 100개씩 조회 3건');
    } finally {
        await close();
    }
}

async function checkLookupFailure() {
    const { page, albums, close } = await openBrowser('modern', 'download-on', 1);
    try {
        const photos = await readPhotos(page);
        let failures = 0;
        await page.route(/[?&]Ids=/, (route) => { failures++; return route.abort(); });
        await openAlbum(page, albums['혼합 폴더']);
        await page.waitForTimeout(3000);
        assert.ok(failures > 0 && failures < 10, `실패한 조회 ${failures}건`);
        await page.locator(PHOTO).first().click(CORNER);
        await page.locator('.slideshowDialog .swiper-slide-active img').waitFor();
        await page.goBack();
        await page.locator('.slideshowDialog').waitFor({ state: 'detached' });
        await page.unroute(/[?&]Ids=/);
        await openAlbum(page, albums['사진만']);
        await openAlbum(page, albums['혼합 폴더']);
        await expectNames(page, photos, 3, '조회 실패 후');
        console.log(`조회 실패: 목록과 뷰어 정상, 다음 화면에서 재시도. 실패한 조회 ${failures}건`);
    } finally {
        await close();
    }
}

async function main() {
    if (OUTPUT) {
        fs.mkdirSync(OUTPUT, { recursive: true });
    }
    await Promise.all(['modern', 'desktop-legacy', 'mobile-legacy', 'tv'].map(checkLayout));
    await Promise.all([checkModernTop(), checkSettings(false, true), checkSettings(true, false),
        checkSettings(false, false), checkBatches(), checkLookupFailure()]);
}

main();
