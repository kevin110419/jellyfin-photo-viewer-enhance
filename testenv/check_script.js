// 3단계 확인: layout별 script 실행 횟수와 화면 전환 알림, script 오류 시 Jellyfin의 동작
// 사용법: node check_script.js (플러그인을 설치한 시험 서버 필요)
// 서버의 base URL 설정이나 다른 플러그인 설치 여부와 관계없이 같은 명령으로 확인
const assert = require('node:assert/strict');
const { openBrowser, openAlbum } = require('./measure_browser.js');

const CORNER = { position: { x: 20, y: 20 } }; // 카드 가운데에는 재생 버튼이 있으므로 모서리를 클릭
const card = (page, type, text = '') => page.locator(`.card[data-type=${type}]:visible`, { hasText: text }).first();

// 마지막 화면 전환 알림을 받은 시점의 주소와 표시 중인 화면 기록
function recordPageChange() {
    window.visiblePage = () => document.querySelector('.page:not(.hide)');
    document.addEventListener('photoviewenhance:pagechange', () => {
        window.lastChange = { url: location.href, page: window.visiblePage() };
    });
}

// 새 주소와 새 화면이 모두 준비된 뒤에도 알림이 도착하는지 확인
async function expectPageChange(page, name, action) {
    const before = page.url();
    await action();
    await page.waitForFunction((url) => location.href !== url
        && window.lastChange.url === location.href
        && window.lastChange.page === window.visiblePage(), before, { timeout: 10000 })
        .catch(() => { throw new Error(`화면 전환 알림 없음: ${name}`); });
}

async function checkLayout(layout) {
    const { context, close } = await openBrowser(layout, 'download-on', 1);
    try {
        // 로그인된 상태의 새 탭에서 첫 화면부터 script 실행 횟수를 기록
        const page = await context.newPage();
        const starts = [];
        page.on('console', (message) => {
            if (message.text().startsWith('[PhotoViewEnhance] 시작')) {
                starts.push(message.text());
            }
        });
        await page.addInitScript(recordPageChange);
        await page.goto(context.pages()[0].url());
        await card(page, 'CollectionFolder').waitFor();
        assert.equal(await page.locator('script[src*="PhotoViewEnhance/client.js"]').count(), 1);

        await expectPageChange(page, '라이브러리', () => card(page, 'CollectionFolder').click(CORNER));
        if (layout === 'modern') {
            const menu = page.locator('[aria-controls=library-view-menu]');
            await expectPageChange(page, '사진 탭', async () => {
                await menu.click();
                await page.locator('#library-view-menu [role=menuitem]:not(.Mui-selected)').first().click();
            });
            await expectPageChange(page, '폴더 탭', () => page.goBack());
        }
        await expectPageChange(page, '폴더', () => card(page, 'PhotoAlbum', '혼합 폴더').click(CORNER));
        await expectPageChange(page, '하위 폴더', () => card(page, 'PhotoAlbum', '하위 폴더').click(CORNER));
        await expectPageChange(page, '뒤로 가기', () => page.goBack());
        assert.equal(starts.length, 1, starts.join('\n'));
        console.log(`${layout}: 1회 실행, 화면 전환 알림 정상`);
    } finally {
        await close();
    }
}

// script를 바꿔치기한 상태에서 목록 조회, 뷰어, 비디오 재생 확인
async function checkFailure(name, breakPage) {
    const { context, albums, close } = await openBrowser('modern', 'download-on', 1);
    try {
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await breakPage(page);
        await openAlbum(page, albums['혼합 폴더']);
        await card(page, 'Photo').click(CORNER);
        await page.locator('.slideshowDialog .swiper-slide-active img').waitFor();
        await page.goBack();
        await page.locator('.slideshowDialog').waitFor({ state: 'detached' });
        await card(page, 'Video').hover();
        await card(page, 'Video').locator('[data-action=play], [data-action=resume]').first().click();
        await page.waitForFunction(() => document.querySelector('video')?.currentTime > 0, null, { timeout: 20000 });
        console.log(`${name}: 목록, 뷰어, 비디오 재생 정상. 발생한 오류 ${errors.length}건`);
        return errors;
    } finally {
        await close();
    }
}

async function main() {
    const SCRIPT = '**/PhotoViewEnhance/client.js';
    const SETTINGS = '**/PhotoViewEnhance/settings';
    await Promise.all(['modern', 'desktop-legacy', 'tv'].map(checkLayout));
    const [thrown, listener, settings] = await Promise.all([
        checkFailure('script 실행 오류', (page) => page.route(SCRIPT,
            (route) => route.fulfill({ contentType: 'text/javascript', body: 'throw new Error("시험 오류");' }))),
        checkFailure('화면 전환 처리 중 오류', (page) => page.addInitScript(() =>
            document.addEventListener('photoviewenhance:pagechange', () => { throw new Error('시험 오류'); }))),
        checkFailure('설정값 응답 오류', (page) => page.route(SETTINGS, (route) => route.fulfill({ status: 500, body: '' }))),
        checkFailure('script 응답 없음', (page) => page.route(SCRIPT, (route) => route.abort()))
    ]);
    // 오류를 실제로 발생시킨 상태에서 확인했는지 검사
    assert.ok(thrown.includes('시험 오류') && listener.includes('시험 오류') && settings.length > 0);
}

main();
