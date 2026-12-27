// 6단계 확인: 뷰어의 비디오 재생 버튼, 재생 방법별 시작, 재생 후 화면, 재생 기록, 트랜스코딩, 설정
// 사용법: node check_video.js [화면 기록 폴더] (플러그인을 설치한 시험 서버 필요)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { BROWSER, SERVER, MEDIA, WORK, FFMPEG, runOnServer, openBrowser, openAlbum, clearCache, recordErrors, call, login } = require('./measure_browser.js');

const [OUTPUT] = process.argv.slice(2);
const CORNER = { position: { x: 20, y: 20 } }; // 카드 가운데에는 재생 버튼이 있으므로 모서리를 클릭
const PHOTO = '.card[data-mediatype=Photo]:visible';
const VIEWER = '.slideshowDialog';
const ACTIVE = `${VIEWER} .swiper-slide-active`;
const BUTTON = `${ACTIVE} .photoViewEnhancePlay`;

async function capture(page, name) {
    if (OUTPUT) {
        await page.screenshot({ path: path.join(OUTPUT, `${name}.jpg`), type: 'jpeg', quality: 80 });
    }
}

// 플러그인과 별도로 구한 정답. 비디오 id별 이름
const readVideos = (page) => page.evaluate(async () => {
    const { Items } = await ApiClient.getItems(ApiClient.getCurrentUserId(), { Recursive: true, MediaTypes: 'Video' });
    return Object.fromEntries(Items.map(({ Id, Name }) => [Id, Name]));
});

const readUserData = (page, id) => page.evaluate(async (itemId) =>
    (await ApiClient.getItem(ApiClient.getCurrentUserId(), itemId)).UserData, id);
// 재생 기록이 남으면 다른 시험의 카드가 달라지므로 삭제
const clearUserData = (page, id) => page.evaluate((itemId) => ApiClient.markUnplayed(ApiClient.getCurrentUserId(), itemId), id);

// 현재 슬라이드에 맞게 버튼이 표시되는지 확인
async function expectButton(page, videos, name) {
    const id = await page.locator(ACTIVE).getAttribute('data-itemid');
    await page.locator(BUTTON).waitFor({ state: id in videos ? 'visible' : 'hidden', timeout: 5000 })
        .catch(() => { throw new Error(`${name}: 버튼 표시 불일치`); });
    return id;
}

async function openViewer(page) {
    await page.locator(PHOTO).first().click(CORNER);
    await page.locator(`${ACTIVE} img`).waitFor();
    await page.waitForTimeout(1000); // 여는 효과와 아이템 조회
}

// 지정한 비디오까지 키보드로 이동하며 모든 슬라이드에서 버튼 확인
async function moveTo(page, videos, title) {
    for (const key of ['ArrowLeft', 'ArrowRight']) {
        for (let i = 0; i < 8; i++) {
            const id = await expectButton(page, videos, title);
            if (videos[id] === title) {
                return id;
            }
            await page.keyboard.press(key);
            await page.waitForTimeout(500);
        }
    }
    throw new Error(`${title}: 슬라이드 없음`);
}

// action으로 재생을 시작하고, 선택한 비디오 하나만 재생되는지 확인
async function expectPlayback(page, id, name, action) {
    const infos = [];
    const record = (request) => {
        const [, itemId] = request.url().match(/\/Items\/([^/]+)\/PlaybackInfo/) ?? [];
        if (itemId) {
            infos.push(request);
        }
    };
    page.on('request', record);
    await action();
    await page.waitForFunction(() => document.querySelector('video')?.currentTime > 0.5, null, { timeout: 30000 })
        .catch(() => { throw new Error(`${name}: 재생 시작 안 됨`); });
    page.off('request', record);
    assert.deepEqual(infos.map((request) => request.url().match(/\/Items\/([^/]+)\//)[1]), [id], name);
    assert.equal(await page.locator(VIEWER).count(), 0, `${name}: 뷰어가 남음`);
    assert.match(page.url(), /#\/video/, name);
    return (await infos[0].response()).json();
}

// 재생이 끝난 뒤 목록으로 돌아오고, 한 번 더 뒤로 가면 목록 이전의 화면 표시
async function expectReturn(page, list, previous, name) {
    await page.waitForURL(list, { timeout: 30000 }).catch(() => { throw new Error(`${name}: 목록으로 돌아오지 않음 ${page.url()}`); });
    await page.locator(PHOTO).first().waitFor();
    await page.waitForTimeout(1000);
    assert.equal(page.url(), list, name);
    assert.equal(await page.locator(`${VIEWER}, video`).count(), 0, `${name}: 뷰어나 플레이어가 남음`);
    await page.goBack();
    await page.waitForURL(previous);
    await page.waitForTimeout(1000);
    assert.equal(page.url(), previous, `${name}: 뒤로 가기`);
    assert.equal(await page.locator(`${VIEWER}, video`).count(), 0, `${name}: 뒤로 간 화면`);
}

async function tap(page) {
    const { x, y, width, height } = await page.locator(BUTTON).boundingBox();
    await page.touchscreen.tap(x + width / 2, y + height / 2);
}

// 버튼 위에서 시작한 swipe는 재생하지 않고 이동
async function checkSwipe(page, videos) {
    const before = await page.locator(ACTIVE).getAttribute('data-itemid');
    const { x, y, width, height } = await page.locator(BUTTON).boundingBox();
    const [startX, startY] = [x + width / 2, y + height / 2];
    // 버튼을 벗어나지 않는 짧은 이동
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 25, startY, { steps: 10 });
    await page.waitForTimeout(500);
    await page.mouse.up();
    await page.waitForTimeout(1500);
    assert.equal(await page.locator(VIEWER).count(), 1, '짧은 swipe로 재생이 시작됨');
    assert.equal(await page.locator(ACTIVE).getAttribute('data-itemid'), before);
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX - 700, startY, { steps: 20 }); // 천천히 끌면 첫 이동을 뺀 거리가 화면 폭의 절반을 넘어야 이동
    await page.mouse.up();
    await page.waitForTimeout(1500);
    assert.equal(await page.locator(VIEWER).count(), 1, 'swipe로 재생이 시작됨');
    assert.notEqual(await page.locator(ACTIVE).getAttribute('data-itemid'), before, '버튼 위에서 시작한 swipe로 이동하지 않음');
    await expectButton(page, videos, 'swipe');
}

const METHODS = {
    클릭: (page) => page.locator(BUTTON).click(),
    // 두 번째 클릭으로 목록보다 이전 화면까지 이동하지 않는지 함께 확인
    '두 번 클릭': (page) => page.locator(BUTTON).dblclick(),
    '터치': tap,
    // 비디오로 이동하면 버튼이 선택된 상태이므로 바로 실행 가능
    Enter: async (page) => {
        assert.ok(await page.locator(BUTTON).evaluate((button) => button === document.activeElement), '버튼이 선택되지 않음');
        await page.keyboard.press('Enter');
    },
    '자동 재생 중 클릭': async (page) => {
        await page.mouse.move(600, 300);
        await page.mouse.move(700, 350, { steps: 5 });
        await page.locator('.btnSlideshowPause').click();
        await page.locator('.btnSlideshowPause .pause').waitFor();
        await page.locator(BUTTON).click();
    }
};

// 사용자마다 재생 기록이 따로 저장되므로 layout별로 다른 사용자 사용
async function checkLayout(layout, user, methods) {
    const { page, albums, close } = await openBrowser(layout, user, 2);
    try {
        const errors = recordErrors(page);
        const videos = await readVideos(page);
        const home = page.url();
        await clearUserData(page, Object.keys(videos).find((id) => videos[id] === '비디오 02'));

        for (const [index, method] of methods.entries()) {
            const name = `${layout} ${method}`;
            await openAlbum(page, albums['혼합 폴더']);
            const list = page.url();
            await openViewer(page);
            const id = await moveTo(page, videos, '비디오 02');
            if (index === 0) {
                await capture(page, `${layout}-비디오 슬라이드`);
            }
            // 마우스를 움직이면 뷰어의 버튼이 선택되므로 Enter 확인보다 뒤에 실행
            if (index === methods.length - 1) {
                await checkSwipe(page, videos);
                await moveTo(page, videos, '비디오 02');
            }
            let starts = 0;
            const countStart = (request) => { starts += /\/Sessions\/Playing$/i.test(new URL(request.url()).pathname) && request.method() === 'POST' ? 1 : 0; };
            page.on('request', countStart);
            await expectPlayback(page, id, name, () => METHODS[method](page));
            // 첫 번째는 끝까지 재생, 나머지는 중간에 중단
            if (index > 0) {
                await page.goBack();
            }
            await expectReturn(page, list, home, name);
            page.off('request', countStart);
            // 서버의 PlayCount는 시작과 진행 보고가 겹치면 Jellyfin이 0으로 덮어쓰므로, 브라우저가 보낸 시작 보고의 횟수 확인
            assert.equal(starts, 1, `${name}: 재생 시작 보고 횟수`);
            if (index === 0) {
                const data = await readUserData(page, id);
                assert.ok(data.Played, `${name}: 재생 기록 없음 ${JSON.stringify(data)}`);
            }
            await clearUserData(page, id);
        }
        assert.deepEqual(errors, []);
        console.log(`${layout}(${user}): ${methods.join(', ')} 재생, 목록 복귀, 재생 기록 정상`);
    } catch (error) {
        throw new Error(`${layout} 확인 실패`, { cause: error });
    } finally {
        await close();
    }
}

// 뒤로 가기로 뷰어가 사라지는 동안에는 버튼을 눌러도 재생하지 않고 목록 유지
async function checkClosing(layout) {
    const { page, albums, close } = await openBrowser(layout, 'download-on', 1);
    try {
        const videos = await readVideos(page);
        await openAlbum(page, albums['혼합 폴더']);
        const list = page.url();
        await openViewer(page);
        await moveTo(page, videos, '비디오 02');
        const pressed = await page.locator(BUTTON).evaluate((button) => new Promise((resolve) => {
            history.back();
            setTimeout(() => {
                resolve(button.isConnected);
                button.click();
            }, 150);
        }));
        assert.ok(pressed, '뷰어가 이미 닫혀 확인할 수 없음');
        await page.waitForTimeout(3000);
        assert.equal(page.url(), list, `${layout} 닫히는 중에 누름`);
        assert.equal(await page.locator(`${VIEWER}, video`).count(), 0);
        console.log(`${layout}: 닫히는 중에 눌러도 목록 유지`);
    } finally {
        await close();
    }
}

// Modern 최상위 목록은 다른 목록과 구현이 다르므로 별도로 확인
async function checkModernTop() {
    const { page, close } = await openBrowser('modern', 'admin', 1);
    try {
        const videos = await readVideos(page);
        const home = page.url();
        await page.locator('.card[data-type=CollectionFolder]:visible', { hasText: '사진' }).first().click(CORNER);
        await page.locator('.card[data-type=Photo]:visible').first().waitFor();
        await page.waitForTimeout(1000);
        const list = page.url();
        await openViewer(page);
        const id = await moveTo(page, videos, '최상위 비디오');
        await expectPlayback(page, id, '최상위', () => METHODS['클릭'](page));
        await page.goBack();
        await expectReturn(page, list, home, '최상위');
        await clearUserData(page, id);
        console.log('modern 최상위 목록: 재생, 목록 복귀 정상');
    } finally {
        await close();
    }
}

// 홈 화면의 "최근 사진"에서 연 뷰어. 비디오가 있는 폴더의 사진이 표시되도록 홈 화면의 응답을 변경
async function checkHome(layout) {
    const { page, close } = await openBrowser(layout, 'admin', 1);
    try {
        const videos = await readVideos(page);
        const photo = await page.evaluate(async () => (await ApiClient.getItems(ApiClient.getCurrentUserId(),
            { Recursive: true, SearchTerm: '사진 01', IncludeItemTypes: 'Photo' })).Items[0]);
        await page.route(/\/Items\/Latest/i, (route) => route.fulfill({ json: [photo] }));
        const home = page.url();
        await clearCache(page);
        await page.goto(home);
        await page.locator(`.card[data-id="${photo.Id}"]:visible`).first().waitFor();
        await openViewer(page);
        const id = await moveTo(page, videos, '비디오 02');
        await expectPlayback(page, id, `${layout} 홈`, () => METHODS.Enter(page));
        await page.goBack();
        await page.waitForURL(home);
        await page.locator(PHOTO).first().waitFor();
        await page.waitForTimeout(1000);
        assert.equal(page.url(), home);
        assert.equal(await page.locator(`${VIEWER}, video`).count(), 0, `${layout} 홈: 뷰어나 플레이어가 남음`);
        await clearUserData(page, id);
        console.log(`${layout} 홈 화면의 최근 사진: 재생, 홈 복귀 정상`);
    } finally {
        await close();
    }
}

// 파일명 표시를 끄거나 비디오 재생을 끈 상태
async function checkSettings(settings, shown) {
    const { page, albums, close } = await openBrowser('modern', 'download-on', 1);
    try {
        const videos = await readVideos(page);
        await page.route('**/PhotoViewEnhance/settings', (route) => route.fulfill({ json: settings }));
        await page.reload();
        await openAlbum(page, albums['혼합 폴더']);
        await openViewer(page);
        if (shown) {
            await moveTo(page, videos, '비디오 02');
            assert.equal(await page.locator(`${VIEWER} .photoViewEnhanceName`).count(), 0);
        } else {
            await page.keyboard.press('ArrowLeft');
            await page.waitForTimeout(1500);
            assert.ok(await page.locator(ACTIVE).getAttribute('data-itemid') in videos);
            assert.equal(await page.locator('.photoViewEnhancePlay').count(), 0);
        }
        console.log(`설정 ${JSON.stringify(settings)}: 정상`);
    } finally {
        await close();
    }
}

// 브라우저에서 직접 재생할 수 없는 형식(AVI, MPEG-4 Part 2, MP3). 사진 개수를 비교하는 다른 시험에 영향이 없도록 임시 라이브러리 사용
async function checkTranscoding() {
    const LIBRARY = '변환 시험';
    const { AccessToken: token } = await login();
    runOnServer(`
        mkdir -p '${WORK}/video/앨범' && cp '${MEDIA}/혼합 폴더/사진 01.jpg' '${WORK}/video/앨범/' &&
        '${FFMPEG}' -v error -y -i '${MEDIA}/혼합 폴더/비디오 01.mp4' -c:v mpeg4 -c:a libmp3lame '${WORK}/video/앨범/변환.avi'`);
    try {
        await call(token, 'POST', `/Library/VirtualFolders?name=${encodeURIComponent(LIBRARY)}&collectionType=homevideos&refreshLibrary=true`,
            { LibraryOptions: { EnablePhotos: true, PathInfos: [{ Path: path.join(WORK, 'video') }] } });
        let album;
        for (let i = 0; i < 60 && !album; i++) {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            const { Items } = await call(token, 'GET', '/Items?recursive=true&searchTerm=변환&mediaTypes=Video&fields=ParentId');
            const { Items: photos } = Items.length
                ? await call(token, 'GET', `/Items?parentId=${Items[0].ParentId}&mediaTypes=Photo`) : { Items: [] };
            album = photos.length ? Items[0].ParentId : undefined;
        }
        assert.ok(album, '시험용 라이브러리 등록 실패');
        const { page, close } = await openBrowser('modern', 'download-off', 1);
        try {
            const videos = await readVideos(page);
            await openAlbum(page, `#/list?parentId=${album}&serverId=${await page.evaluate(() => ApiClient.serverId())}`);
            await openViewer(page);
            const id = await moveTo(page, videos, '변환');
            const { MediaSources: [source] } = await expectPlayback(page, id, '트랜스코딩', () => METHODS['클릭'](page));
            assert.ok(source.TranscodingUrl && !source.SupportsDirectPlay, '트랜스코딩하지 않고 재생');
            console.log('트랜스코딩: AVI(MPEG-4 Part 2, MP3) 재생 정상, 다운로드 권한 없는 사용자');
        } finally {
            await close();
        }
    } finally {
        await call(token, 'DELETE', `/Library/VirtualFolders?name=${encodeURIComponent(LIBRARY)}&refreshLibrary=true`);
        runOnServer(`rm -rf '${WORK}/video'`);
    }
}

// 서버를 시작한 뒤 첫 비디오 요청이 동시에 오면 Jellyfin이 임시 파일 충돌로 500을 응답하므로 한 번 먼저 요청
async function warmUp() {
    const { AccessToken: token } = await login();
    const { Items: [video] } = await call(token, 'GET', '/Items?recursive=true&mediaTypes=Video&limit=1');
    const response = await fetch(`${SERVER}/Videos/${video.Id}/stream.mp4?static=true&ApiKey=${token}`);
    assert.ok(response.ok, `비디오 요청: ${response.status}`);
    await response.arrayBuffer();
}

async function main() {
    if (OUTPUT) {
        fs.mkdirSync(OUTPUT, { recursive: true });
    }
    await warmUp();
    await Promise.all([
        checkLayout('modern', 'download-on', ['Enter', '두 번 클릭', '클릭']),
        checkLayout('desktop-legacy', 'download-off', ['Enter', '자동 재생 중 클릭']),
        checkLayout('tv', 'admin', ['Enter', '클릭'])
    ]);
    await Promise.all([
        // Playwright의 WebKit은 pointerdown이 취소되면 터치로 click을 만들지 않고, 뷰어의 Swiper가 이를 취소하므로 확인 불가
        BROWSER === 'webkit' ? console.log('mobile-legacy 터치: 미시험') : checkLayout('mobile-legacy', 'download-off', ['터치']),
        checkModernTop(),
        checkClosing('modern'),
        checkClosing('tv'),
        checkSettings({ EnableViewerVideoPlayback: true }, true),
        checkSettings({ EnableListFileNames: true, EnableViewerFileNames: true, EnableViewerVideoPlayback: false }, false)
    ]);
    await Promise.all(['modern', 'desktop-legacy', 'tv'].map(checkHome));
    if (BROWSER === 'webkit') {
        // Playwright의 WebKit은 플러그인이 없어도 HLS 재생 불가
        console.log('트랜스코딩: 미시험');
        return;
    }
    // 라이브러리를 추가하고 삭제하는 동안에는 서버가 다른 시험의 재생 기록을 저장하지 않는 경우가 있어 단독으로 실행
    await checkTranscoding();
}

main();
