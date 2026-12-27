// 7단계 확인: 플러그인을 삭제하면 이전에 방문한 브라우저를 포함해 원래 동작으로 복귀
// 사용법: node check_remove.js (플러그인을 설치한 시험 서버 필요. 실행하면 플러그인이 삭제되므로 이후에 다시 설치)
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { SERVER, CONTAINER, openBrowser, openAlbum, recordErrors, isAnimated, call, login } = require('./measure_browser.js');

const PLUGIN_ID = '12ffe9b7-8f7a-4357-b687-3f8e0b162142';
const CARD = '.card[data-id]:visible';
const TRACES = '[class*=photoViewEnhance], [data-photoviewenhance-name], script[src*=PhotoViewEnhance]';

async function restartServer() {
    execFileSync('docker', ['restart', CONTAINER]);
    for (let second = 0; second < 600; second++) {
        const info = await fetch(`${SERVER}/System/Info/Public`).then((response) => response.json()).catch(() => ({}));
        // DB 준비 중에 응답하는 임시 서버에는 이 값이 없음
        if ('StartupWizardCompleted' in info) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error('서버 재시작 실패');
}

// 화면에 표시된 카드의 id와 이미지 주소
const readCards = (page) => page.locator(CARD).evaluateAll((cards) => cards.map((card) =>
    [card.dataset.id, card.querySelector('.cardImageContainer')?.style.backgroundImage]));

// 최상위 목록, 앨범, 뷰어를 열어 보낸 요청과 표시 내용 기록
async function visit(context, albums, library) {
    const page = await context.newPage();
    const requests = [];
    const errors = recordErrors(page);
    page.on('request', (request) => /\/Items\?/.test(request.url()) && requests.push(request.url()
        .replace(/ApiKey=[^&]+/i, '')));
    await page.goto(`${SERVER}/web/#/homevideos?topParentId=${library}`);
    await page.locator(CARD).first().waitFor();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1000);
    const top = await readCards(page);
    const traces = await page.locator(TRACES).count();
    await openAlbum(page, albums['혼합 폴더']);
    const album = await readCards(page);
    await page.locator('.card[data-type=Photo]:visible').first().click({ position: { x: 20, y: 20 } });
    await page.locator('.slideshowDialog .swiper-slide-active img').waitFor();
    await page.waitForTimeout(1000);
    const result = { top, album, traces: traces + await page.locator(TRACES).count(), errors, requests: [...new Set(requests)].sort() };
    await page.goBack();
    await page.locator('.slideshowDialog').waitFor({ state: 'detached' });
    await openAlbum(page, albums['움짤']);
    result.animated = await isAnimated(page);
    await page.close();
    return result;
}

async function main() {
    const before = await openBrowser('modern', 'download-on', 1);
    try {
        // 필터를 선택해 보기 설정과 응답, 정지 이미지를 브라우저에 남김
        const { page, context, albums } = before;
        const library = await page.evaluate(async () => (await ApiClient.getUserViews()).Items.find(({ Name }) => Name === '사진').Id);
        await page.goto(`${SERVER}/web/#/homevideos?topParentId=${library}`);
        await page.locator('.photoViewEnhanceFilter').getByText('비디오만').click();
        await page.waitForTimeout(3000); // 응답을 IndexedDB에 보관하는 간격은 1초
        const installed = await visit(context, albums, library);
        assert.ok(installed.traces > 0 && !installed.animated, '플러그인이 동작하지 않는 상태');
        assert.ok(await page.evaluate((key) => localStorage.getItem(key).includes('PhotoViewEnhance'), `folders - ${library}`));
        await page.goto('about:blank');

        const { AccessToken: token } = await login();
        const plugin = (await call(token, 'GET', '/Plugins')).find(({ Id }) => Id.replaceAll('-', '') === PLUGIN_ID.replaceAll('-', ''));
        await call(token, 'DELETE', `/Plugins/${plugin.Id}/${plugin.Version}`);
        await restartServer();
        assert.equal((await call(token, 'GET', '/Plugins')).some(({ Id }) => Id === plugin.Id), false, '플러그인 목록에 남음');
        assert.doesNotMatch(await (await fetch(`${SERVER}/web/`)).text(), /PhotoViewEnhance/);
        assert.equal((await fetch(`${SERVER}/PhotoViewEnhance/settings`)).status, 404);

        const visited = await visit(context, albums, library);
        const fresh = await openBrowser('modern', 'download-on', 1);
        const clean = await visit(fresh.context, fresh.albums, library).finally(fresh.close);
        for (const [name, result] of [['이전에 방문한 브라우저', visited], ['새 브라우저', clean]]) {
            assert.deepEqual([result.traces, result.errors, result.animated], [0, [], true], name);
        }
        assert.deepEqual(visited.top, clean.top, '최상위 목록');
        assert.deepEqual(visited.album, clean.album, '앨범 목록');
        // 브라우저에 보관한 응답은 요청이 없을 수 있으므로, 새 브라우저에 없는 요청만 확인
        assert.deepEqual(visited.requests.filter((url) => !clean.requests.includes(url)), [], '새 브라우저와 다른 요청');
        console.log(`삭제 후 복귀: 목록 ${clean.top.length}개, 앨범 ${clean.album.length}개, 섬네일 애니메이션, 주소와 화면에 플러그인 흔적 없음`);
    } finally {
        await before.close();
    }
}

main();
