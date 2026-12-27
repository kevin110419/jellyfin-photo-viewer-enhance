// 뷰어에서 다른 사진으로 넘어갔다가 돌아오면 첫 프레임부터 재생하고, 지나간 슬라이드를 보관하지 않는지 확인
// 사용법: node check_reset.js (플러그인을 설치한 시험 서버 필요)
const assert = require('node:assert/strict');
const { openBrowser, openAlbum, recordErrors } = require('./measure_browser.js');

const FRAMES = 100;
const ACTIVE = '.slideshowDialog .swiper-slide-active';

// 화면의 색으로 재생 위치를 알 수 있도록, n번째 프레임의 밝기가 n * 2인 1x1 GIF 생성. 프레임당 0.1초
function numberedGif() {
    const word = (value) => [value & 255, value >> 8];
    return Buffer.from([
        ...Buffer.from('GIF89a'), ...word(1), ...word(1), 0xF6, 0, 0,
        ...Array.from({ length: 128 }, (_, index) => [index * 2, index * 2, index * 2]).flat(),
        0x21, 0xFF, 11, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0, // 무한 반복
        ...Array.from({ length: FRAMES }, (_, index) => [
            0x21, 0xF9, 4, 4, ...word(10), 0, 0,
            0x2C, 0, 0, 0, 0, ...word(1), ...word(1), 0,
            7, 3, 128, index, 129, 0
        ]).flat(),
        0x3B
    ]);
}

// canvas에 <img>를 그리면 항상 첫 프레임이 나오므로 화면을 캡처해 확인
async function readFrame(page, decoder) {
    const image = await page.screenshot({ clip: { x: 640, y: 250, width: 2, height: 2 } });
    return decoder.evaluate(async (data) => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
        const context = document.createElement('canvas').getContext('2d');
        context.drawImage(bitmap, 0, 0);
        return Math.round(context.getImageData(0, 0, 1, 1).data[0] / 2);
    }, image.toString('base64'));
}

async function showButtons(page) {
    await page.mouse.move(600, 500);
    await page.mouse.move(700, 550, { steps: 5 });
    await page.locator('.btnSlideshowNext').waitFor();
    await page.waitForTimeout(400); // 버튼이 나타나는 효과
}

async function swipe(page, from, to) {
    await page.mouse.move(from, 400);
    await page.mouse.down();
    await page.mouse.move(to, 400, { steps: 10 });
    await page.mouse.up();
}

const METHODS = {
    키보드: [(page) => page.keyboard.press('ArrowRight'), (page) => page.keyboard.press('ArrowLeft')],
    버튼: [
        async (page) => { await showButtons(page); await page.locator('.btnSlideshowNext').click(); },
        async (page) => { await showButtons(page); await page.locator('.btnSlideshowPrevious').click(); }
    ],
    swipe: [(page) => swipe(page, 1100, 200), (page) => swipe(page, 200, 1100)],
    // 두 장을 한 번에 지나가면 가운데 사진의 넘어가는 효과가 끝나기 전에 다음으로 이동
    '빠른 이동': [
        async (page) => { await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); },
        async (page) => { await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); }
    ],
    '자동 재생': [
        async (page) => { await showButtons(page); await page.locator('.btnSlideshowPause').click(); },
        (page) => page.keyboard.press('ArrowLeft')
    ]
};

async function checkLayout(layout, methods, settings) {
    const { context, page, albums, close } = await openBrowser(layout, 'download-on', 1);
    try {
        const errors = recordErrors(page);
        const decoder = await context.newPage();
        await page.bringToFront();
        const gif = numberedGif();
        await page.route(/\/Items\/[^/]+\/Download/i, (route) => route.fulfill({ body: gif, contentType: 'image/gif' }));
        if (settings) {
            await page.route('**/PhotoViewEnhance/settings', (route) => route.fulfill({ json: settings }));
        }
        await page.reload();
        await openAlbum(page, albums['움짤']);
        await page.addStyleTag({ content: '.swiper-slide-img, .photoViewEnhanceAnimation { width: 100%; height: 100%; }' });
        await page.locator('.card[data-mediatype=Photo]:visible').nth(3).click({ position: { x: 20, y: 20 } });
        await page.locator(`${ACTIVE} img`).waitFor();
        const first = await page.locator(ACTIVE).getAttribute('data-itemid');
        // 설정이 켜져 있으면 <img> 대신 canvas에 재생
        await page.locator(settings ? `${ACTIVE} img` : `${ACTIVE} canvas`).waitFor();
        const isActive = (id, expected) => page.waitForFunction(([selector, itemId, same]) =>
            (document.querySelector(selector)?.dataset.itemid === itemId) === same, [ACTIVE, id, expected], { timeout: 10000 });

        for (const method of methods) {
            const name = `${layout} ${method}`;
            const [next, previous] = METHODS[method];
            await page.waitForTimeout(3000);
            const before = await readFrame(page, decoder);
            assert.ok(before >= 25, `${name}: 애니메이션이 재생되지 않음 ${before}`);
            await next(page);
            await isActive(first, false);
            await page.waitForTimeout(1000);
            await previous(page);
            await isActive(first, true);
            await page.waitForTimeout(300); // 넘어가는 효과
            const after = await readFrame(page, decoder);
            assert.ok(after < 20, `${name}: ${before}번째 프레임에서 떠난 뒤 ${after}번째 프레임부터 재생`);
        }

        // 여러 장을 지나간 뒤에는 현재 사진과 양옆 2장씩만 남음
        for (let i = 0; i < 4; i++) {
            await page.keyboard.press('ArrowRight');
            await page.waitForTimeout(500);
        }
        const kept = await page.evaluate(() => {
            const { swiper } = document.querySelector('.slideshowSwiperContainer');
            return new Set([...Object.values(swiper.virtual.cache), ...swiper.slides]).size;
        });
        assert.equal(kept, 5, `${layout}: 보관된 슬라이드 수`);
        assert.deepEqual(errors, []);
        console.log(`${layout}: ${methods.join(', ')} 이동 후 처음부터 재생, 지나간 슬라이드 해제${settings ? '(설정 모두 꺼짐)' : ''}`);
    } catch (error) {
        throw new Error(`${layout} 확인 실패`, { cause: error });
    } finally {
        await close();
    }
}

Promise.all([
    checkLayout('modern', ['키보드', '빠른 이동', '자동 재생']),
    checkLayout('modern', ['키보드', '빠른 이동', 'swipe'], {}),
    checkLayout('desktop-legacy', ['버튼', 'swipe']),
    checkLayout('mobile-legacy', ['swipe']),
    checkLayout('tv', ['키보드'], {})
]);
