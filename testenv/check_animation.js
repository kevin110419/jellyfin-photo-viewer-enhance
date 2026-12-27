// 뷰어의 움짤 재생/일시정지 확인: 누르기, 터치, Enter, swipe, 프레임 합성, 반복 횟수, 설정
// 사용법: node check_animation.js (플러그인을 설치한 시험 서버 필요)
const assert = require('node:assert/strict');
const { BROWSER, openBrowser, openAlbum, recordErrors } = require('./measure_browser.js');

const CORNER = { position: { x: 20, y: 20 } }; // 카드 가운데에는 재생 버튼이 있으므로 모서리를 클릭
const ACTIVE = '.slideshowDialog .swiper-slide-active';
const CANVAS = `${ACTIVE} .photoViewEnhanceAnimation`;

// Pillow로 만든 5프레임 파일. 일부 영역만 바뀌는 프레임과 여러 dispose, 투명도, 색 정보 포함
const FIXTURES = {
    // 표시 시간이 서로 다르고 dispose 1, 2, 3 사용
    'GIF': { type: 'image/gif', duration: 650, data: 'R0lGODlhMAAkAIEAAAAAAMgeHh483AAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQFCgAAACwAAAAAMAAkAAAIsQADCBxIsKBBAAgTKlzIkKHBhxAbSpyYEKJFghQzOrx4UaNHhBw7ftQY0uJIkiEFqFQ58GTGlCtXCnRJkWPMmwFoTrx4s6dOiRZ7Cv258aFQn0QVQjw6NClIo0xvOn1qMKrUqUutrpwKIKtWAVy9ag0L9SvZslG5dhXLVC3PtG7fCs0ZV27MmXXtCmiZtyTGvn7xng3MdzBhuoYJq117WDDWxo6dQo6cdDLix5AXW14cEAAh+QQNDwAAACwIAAYAFQATAIEAAADIHh4eZNwAAAAIVwABCBQYoGBBAAISJhzIkKDBggojNnT4MKLFhg8hWrxI0eDGjx01fpSYMcDIjyVPbkypMiLLlglfwpTZkqZKADZB4swIU8DAnBIZAvU5MefEnw8RBh0YEAAh+QQJCgAAACwOAAYAFQATAIEAAADIHh4ejNwAAAAIXwABCBQYIMBAAAISJjzIsKBBgQojMiToEGJEiQcdFkR48eJAjQU7iqSoUWRHACADmBSZcmXHli4jwoyZcCZNmzFxukQJkqYAkg59ftTIcWXDikVPTkSaVOHEoQc9HgwIACH5BA0UAAAALAAAAAAwACQAgQAAAB603AAAAAAAAAh0AAEIHEiwoMGDCBMqXMiwocOHECNKnEixosWLGCcG2LgxY0SOID06BElS5EKSKE0iRMlSpUGWKV0OhNlSJgCaMWXiLGlzZ8iePjsCDWrzZtAARY3uTKoUJ9OmNZ/SfEowKlWBPK9q3cq1q9evYMOKHUsWYkAAIfkECQoAAAAsGgAGABUAEwCBAAAAHtzcAAAAAAAACEgAAQgcSBBAgIMHCyokiLDhQoUNIz4cGLHixIoYH2K0CHEjR4YeJRYMKRIkyYQjT6I0ebKjyoUvYbbUGHKiQI82KX7MadAhwYAAOw==' },
    // 반투명, 이전 내용을 교체하는 프레임, ICC
    'WebP 투명': { type: 'image/webp', duration: 650, data: 'UklGRrAEAABXRUJQVlA4WAoAAAAyAAAALwAAIwAASUNDUEwCAAAAAAJMbGNtcwRAAABtbnRyUkdCIFhZWiAH6gAMABsAEQAAADJhY3NwQVBQTAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA9tYAAQAAAADTLWxjbXMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAtkZXNjAAABCAAAADZjcHJ0AAABQAAAAEx3dHB0AAABjAAAABRjaGFkAAABoAAAACxyWFlaAAABzAAAABRiWFlaAAAB4AAAABRnWFlaAAAB9AAAABRyVFJDAAACCAAAACBnVFJDAAACCAAAACBiVFJDAAACCAAAACBjaHJtAAACKAAAACRtbHVjAAAAAAAAAAEAAAAMZW5VUwAAABoAAAAcAHMAUgBHAEIAIABiAHUAaQBsAHQALQBpAG4AAG1sdWMAAAAAAAAAAQAAAAxlblVTAAAAMAAAABwATgBvACAAYwBvAHAAeQByAGkAZwBoAHQALAAgAHUAcwBlACAAZgByAGUAZQBsAHlYWVogAAAAAAAA9tYAAQAAAADTLXNmMzIAAAAAAAEMQgAABd7///MlAAAHkwAA/ZD///uh///9ogAAA9wAAMBuWFlaIAAAAAAAAG+gAAA49QAAA5BYWVogAAAAAAAAJJ8AAA+EAAC2w1hZWiAAAAAAAABilwAAt4cAABjZcGFyYQAAAAAAAwAAAAJmZgAA8qcAAA1ZAAAT0AAACltjaHJtAAAAAAADAAAAAKPXAABUewAATM0AAJmaAAAmZgAAD1xBTklNBgAAAAAAAAAAAEFOTUZ8AAAAAAAAAAAAFgAAIwAAZAAAAlZQOExkAAAALxbACBAXIBBIAtsfZCqBbHKS/BelQCCJbX+EYQQCSdgbrB1Q9w0GkSQ1KpIEpGUJ+EFCHJt8fgMR/SeQtDHB9xgAyA/4trkqoTgnITsnwDtnzpxz9hvXa4/7Dy3HrlPj4Y1/SUFOTUZwAAAABAAAAwAAFAAAEgAAlgAAA1ZQOExYAAAALxSABBAXIBBIgp1yUoFscpL8F6VAIIltf4RhBAJJ2BusHVD3DQWNJDVHk4C0LgFpq5OuIKL/AoLCAt2AkSToyQhyCoKUohgppbWeUjJ/2t7O/7NlcU1GAUFOTUZwAAAABAAAAwAAGgAAEgAAZAAAAlZQOExXAAAALxqABBAXICZN1h8v0wtkk5PkvygFAkls+yMMIxBIwt5g7YC6byhoJKmhSnhDSCAsIs8mHQUR/RcQFC3ghqTQshuwocBQwUvqkHcA++mUvbzMZ+vnfO0AAEFOTUZoAAAAAAAAAAAAKAAAIwAAyAAAA1ZQOExPAAAALyjACBAPMLTjMdyDF/BgFUmyk0YBEpCCNJCGFCTwmeMLBAUR/SeQtDHB9xgAAAAAgLYMuiro62BogvHIWY/iH9m18f64Je7KNQIAAPx1FABBTk1GTAAAABAAAAMAAA4AABIAAGQAAAJWUDhMNAAAAC8OgAQQDzDc4zHcgxfwUBRJUkPmeRJOyknDKhJ45hw0RPR/HLwMNkLFTp2G+zuTihGC9RI=' },
    // 이전 내용과 섞는 손실 압축 프레임(ALPH + VP8), 2회 재생
    'WebP 2회': { type: 'image/webp', plays: 2, data: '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' },
    // 반복 정보 없음
    'GIF 1회': { type: 'image/gif', plays: 1, data: 'R0lGODlhMAAkAIEAAAAAAMgeHh483AAAACH5BAkKAAAALAAAAAAwACQAAAixAAMIHEiwoEEACBMqXMiQocGHEBtKnJgQokWCFDM6vHhRo0eEHDt+1BjS4kiSIQWoVDnwZMaUK1cKdEmRY8ybAWhOvHizp06JFnsK/bnxoVCfRBVCPDo0KUijTG86fWowqtSpS62unAogq1YBXL1qDQv1K9myUbl2FctULc+0bt8KzRlXbsyZde0KaJm3JMa+fvGeDcx3MGG6hgmrXXtYMNbGjp1Cjpx0MuLHkBdbXhwQACH5BAkKAAAALAAAAAAwACQAgQAAAMgeHh5k3AAAAAirAAMIHEiwoEEACBMqXMiQocGHEBtKnJgQokWCFDM6vHhRo0eEHDt+1BjS4kiSJQsKWLnypMSUBFnKdLkRpsybNBXCDHCzZ06QKXsK/WlTKM6cQY36pJlU6UymJZ0eddlUqgCkUa22hBpS61aqWbViDeuUaFWlZs8uHauW5U+gO4e+BbBz4NS3dTHO1ZlX4F6+ff9W7BtAMNy8hukSTky4sOHGjBc/liwYsuGAACH5BAkKAAAALAAAAAAwACQAgQAAAMgeHh6M3AAAAAiyAAMIHEiwoEEACBMqXMiQocGHEBtKnJgQokWCFDM6vHhRo0eEHDt+1BjS4kiSJR8qFMCS5UmQKQ8ibEnzZUyZNHOevFkQQM6fI3kS/En0o9CBRIF6PBogaVGUQp0qzchUqk6oPK3WxHpTa8ulR7265BpTrACwYbUaraoWrVCfUoMynZl051y6V+UeXbnV7t6XE5kGABz4LuGNfw8vFKwY8dvGChlDrmh4suTJAC5brgw5IAAh+QQJCgAAACwAAAAAMAAkAIEAAAAetNwAAAAAAAAIdAABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgnBti4MWNEjiA9OgRJUuRCkihNIkTJUqVBlildDoTZUiYAmjFl4ixpc2fInj47Ag1q82bQAEWN7kyqFCfTpjWf0nxKMCpVgTyvat3KtavXr2DDih1LFmJAACH5BAkKAAAALAAAAAAwACQAgQAAAB7c3AAAAAAAAAh0AAEIHEiwoMGDCBMqXMiwocOHECNKnEixosWLGDMG2LgxY0SOID06BElS5EKSKE0iRMlSpUGWKV0OhNlSJgCaMWXiLGlzZ8iePjsCDWrzZtAARY3uTKoUJ9OmNZ/SfEowKlWBPK9q3cq1q9evYMOKHUtWYUAAOw==' }
};

async function openPhoto(page, albums, album, file) {
    await openAlbum(page, albums[album]);
    await page.locator(`.card[data-path$="${file}"]`).click(CORNER);
    await page.locator(`${ACTIVE} :is(img, canvas)`).first().waitFor();
}

// 현재 화면의 내용. 페이지 안에서 비교하므로 화면을 캡처하는 방식보다 빠름
const readCanvas = (page) => page.locator(CANVAS).evaluate((canvas) => canvas.toDataURL());

async function expectState(page, playing, name) {
    await page.waitForTimeout(150); // 누르는 순간에 그리던 프레임
    const before = await readCanvas(page);
    await page.waitForTimeout(500);
    const after = await readCanvas(page);
    assert.equal(before !== after, playing, `${name}: ${playing ? '재생되지 않음' : '멈추지 않음'}`);
    assert.equal(await page.locator(CANVAS).getAttribute('aria-label'), playing ? '일시정지' : '재생', name);
    return after;
}

async function drag(page, distance) {
    const { x, y, width, height } = await page.locator(CANVAS).boundingBox();
    const [startX, startY] = [x + width / 2, y + height / 2];
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + distance, startY, { steps: 20 });
    await page.mouse.up();
    await page.waitForTimeout(800);
}

async function checkLayout(layout, user, file) {
    const { page, albums, close } = await openBrowser(layout, user, 1);
    const name = `${layout} ${file}`;
    try {
        const errors = recordErrors(page);
        await openPhoto(page, albums, '움짤', file);
        await page.locator(CANVAS).waitFor();
        assert.equal(await page.locator(`${ACTIVE} img`).isVisible(), false, `${name}: 원래 이미지가 함께 표시됨`);
        await expectState(page, true, name);

        const press = () => (layout === 'mobile-legacy' ? page.locator(CANVAS).tap() : page.locator(CANVAS).click());
        await press();
        await expectState(page, false, `${name} 누르기`);
        await press();
        await expectState(page, true, `${name} 다시 누르기`);
        await page.locator(CANVAS).focus();
        await page.keyboard.press('Enter');
        await expectState(page, false, `${name} Enter`);

        // 짧은 swipe는 상태를 바꾸지 않고, 다른 움짤로 이동했다가 돌아오면 다시 재생
        if (layout !== 'mobile-legacy') {
            await drag(page, 40);
            await expectState(page, false, `${name} 짧은 swipe`);
            const id = await page.locator(ACTIVE).getAttribute('data-itemid');
            await drag(page, -800);
            assert.notEqual(await page.locator(ACTIVE).getAttribute('data-itemid'), id, `${name}: swipe로 이동하지 않음`);
            await page.locator(CANVAS).waitFor();
            await expectState(page, true, `${name} 다음 움짤`);
            // 슬라이드로 이동하면 선택된 상태이므로 바로 Enter 사용 가능
            await page.keyboard.press('ArrowLeft');
            await page.waitForTimeout(800);
            assert.equal(await page.locator(ACTIVE).getAttribute('data-itemid'), id);
            await expectState(page, true, `${name} 돌아온 움짤`);
            if (layout === 'tv') {
                assert.ok(await page.locator(CANVAS).evaluate((canvas) => canvas === document.activeElement), `${name}: 선택되지 않음`);
                await page.keyboard.press('Enter');
                await expectState(page, false, `${name} 이동 후 Enter`);
            }
        }
        assert.deepEqual(errors, []);
        console.log(`${name}(${user}): 재생, 일시정지 정상`);
    } finally {
        await close();
    }
}

// 뷰어에 표시한 프레임을 브라우저의 ImageDecoder가 만든 프레임과 비교
async function checkFrames() {
    const { page, albums, close } = await openBrowser('modern', 'download-on', 1);
    try {
        await openAlbum(page, albums['움짤']);
        const id = await page.locator('.card[data-path$="gif 01.gif"]').getAttribute('data-id');
        for (const [name, { type, data, plays, duration }] of Object.entries(FIXTURES)) {
            const requests = new RegExp(`/Items/${id}/(Download|Images)`, 'i');
            await page.route(requests, (route) => route.fulfill({ body: Buffer.from(data, 'base64'), contentType: type }));
            await page.reload();
            await openAlbum(page, albums['움짤']);
            // canvas에 그릴 때마다 내용과 시각 기록
            await page.evaluate(() => {
                window.drawn = [];
                const { drawImage } = CanvasRenderingContext2D.prototype;
                CanvasRenderingContext2D.prototype.drawImage = function (...args) {
                    drawImage.apply(this, args);
                    const { width, height, className } = this.canvas;
                    if (className === 'photoViewEnhanceAnimation' && width < 100) {
                        window.drawn.push({ time: performance.now(), pixels: this.getImageData(0, 0, width, height).data });
                    }
                };
            });
            await page.locator(`.card[data-id="${id}"]`).click(CORNER);
            await page.waitForTimeout(2500);
            if (!plays) {
                // 멈췄다가 재생해도 다음 프레임부터 이어지는지 아래의 순서 비교로 함께 확인
                await page.locator(CANVAS).click();
                await page.waitForTimeout(400);
                await page.locator(CANVAS).click();
                await page.waitForTimeout(800);
            }
            const result = await page.evaluate(async ([base64, mimeType]) => {
                const decoder = new ImageDecoder({ data: Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)), type: mimeType });
                await Promise.all([decoder.completed, decoder.tracks.ready]);
                const count = decoder.tracks.selectedTrack.frameCount;
                const differences = [];
                for (let index = 0; index < count; index++) {
                    const { image } = await decoder.decode({ frameIndex: index });
                    const context = new OffscreenCanvas(image.displayWidth, image.displayHeight).getContext('2d');
                    context.drawImage(image, 0, 0);
                    const expected = context.getImageData(0, 0, image.displayWidth, image.displayHeight).data;
                    // 투명도를 곱한 값으로 비교. 거의 투명한 픽셀의 색 차이는 보이지 않음
                    differences.push(Math.max(...window.drawn.filter((_, order) => order % count === index).map(({ pixels }) =>
                        pixels.length === expected.length ? pixels.reduce((max, value, at) => Math.max(max, at % 4 === 3
                            ? Math.abs(value - expected[at])
                            : Math.abs(value * pixels[at | 3] - expected[at] * expected[at | 3]) / 255), 0) : Infinity)));
                }
                return { count, differences, times: window.drawn.map(({ time }) => time) };
            }, [data, type]);
            assert.equal(result.count, 5, name);
            assert.ok(Math.max(...result.differences) <= 4, `${name}: 프레임이 다름 ${result.differences}`);
            if (plays) {
                assert.equal(result.times.length, plays * 5, `${name}: 재생 횟수`);
                assert.equal(await page.locator(CANVAS).getAttribute('aria-label'), '재생', name);
                await page.locator(CANVAS).click();
                await page.waitForTimeout(2500);
                assert.equal(await page.evaluate(() => window.drawn.length), plays * 10, `${name}: 끝난 뒤 다시 재생`);
            } else {
                // 한 번 재생하는 시간. 컴퓨터가 잠시 느려져 늦게 그린 프레임의 영향이 없도록 중앙값 사용
                const loops = result.times.slice(5, 11).map((time, index) => time - result.times[index]).sort((a, b) => a - b);
                const loop = (loops[2] + loops[3]) / 2;
                assert.ok(Math.abs(loop - duration) < 60, `${name}: 한 번 재생에 ${loop}ms`);
            }
            await page.unroute(requests);
            console.log(`${name}: 프레임, 표시 시간, 재생 횟수 정상. 픽셀 차이 최대 ${Math.max(...result.differences).toFixed(1)}`);
        }
    } finally {
        await close();
    }
}

// 정지 이미지, 손상된 파일, 설정이 꺼진 상태에서는 Jellyfin의 원래 이미지 사용
async function checkUntouched() {
    const { page, albums, close } = await openBrowser('modern', 'download-on', 1);
    try {
        for (const file of ['정지.gif', '정지.webp', '기본.jpg', '손상.webp']) {
            await openPhoto(page, albums, '사진만', file);
            await page.waitForTimeout(1500);
            assert.equal(await page.locator(CANVAS).count(), 0, file);
        }
        await page.route('**/PhotoViewEnhance/settings', (route) => route.fulfill({ json: { EnableViewerFileNames: true } }));
        await page.reload();
        await openPhoto(page, albums, '움짤', 'gif 01.gif');
        await page.waitForTimeout(1500);
        assert.equal(await page.locator('.photoViewEnhanceAnimation').count(), 0);
        console.log('정지 이미지, 손상된 파일, 설정 꺼짐: 원래 이미지 유지');
    } finally {
        await close();
    }
}

async function main() {
    await Promise.all([
        checkLayout('modern', 'download-on', 'webp 01.webp'),
        checkLayout('tv', 'admin', 'webp 02.webp'),
        checkUntouched()
    ]);
    await Promise.all([
        checkLayout('desktop-legacy', 'download-off', 'gif 01.gif'),
        // Playwright의 WebKit은 pointerdown이 취소되면 터치로 click을 만들지 않으므로 확인 불가
        BROWSER === 'webkit' ? console.log('mobile-legacy 터치: 미시험') : checkLayout('mobile-legacy', 'download-off', 'gif 02.gif')
    ]);
    // 표시 시간을 측정하므로 단독으로 실행
    if (BROWSER === 'chromium') {
        await checkFrames();
    } else {
        console.log('프레임 비교: 미시험');
    }
}

main();
