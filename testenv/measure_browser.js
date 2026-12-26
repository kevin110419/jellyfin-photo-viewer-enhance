// 목록을 연 상태의 CPU 사용률 측정과 화면 기록
// 사용법: node measure_browser.js <cpu|screens> <결과 폴더>
// 필요 프로그램: Playwright(Chromium), Docker
const { chromium } = require('playwright');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SERVER = 'http://127.0.0.1:8096';
const CONTAINER = 'photo-view-enhance-test';
const PASSWORD = 'test';
const LAYOUTS = ['modern', 'desktop-legacy', 'tv'];
const MEASURE_SECONDS = 10;
const RUNS = 3;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 매번 빈 프로필로 시작해 브라우저 cache의 영향을 제거
// 시크릿 모드(newContext)에서는 약 4MB 이상의 WebP를 두 번 요청하는 현상이 있어 일반 프로필 사용
async function openBrowser(layout, user, deviceScaleFactor) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-view-'));
    const context = await chromium.launchPersistentContext(profile, {
        viewport: { width: 1280, height: 800 }, locale: 'ko-KR', deviceScaleFactor
    });
    await context.addInitScript((value) => localStorage.setItem('layout', value), layout);
    const page = context.pages()[0];
    await page.goto(`${SERVER}/web/`);
    await page.fill('#txtManualName', user);
    await page.fill('#txtManualPassword', PASSWORD);
    await page.keyboard.press('Enter');
    await page.waitForURL(/home/);
    await page.waitForLoadState('networkidle');
    // 앨범 이름으로 목록 주소를 찾기 위한 표
    const albums = await page.evaluate(async () => {
        const result = await ApiClient.getItems(ApiClient.getCurrentUserId(),
            { Recursive: true, IncludeItemTypes: 'PhotoAlbum' });
        return Object.fromEntries(result.Items.map((item) =>
            [item.Name, `#/list?parentId=${item.Id}&serverId=${item.ServerId}`]));
    });
    const close = async () => {
        await context.close();
        fs.rmSync(profile, { recursive: true, force: true });
    };
    return { context, page, albums, close };
}

// 브라우저 없이 서버 API 호출. 로그인 전에는 token에 빈 문자열 전달
async function call(token, method, address, body) {
    const response = await fetch(SERVER + address, { method, body: body && JSON.stringify(body), headers: {
        'Content-Type': 'application/json',
        Authorization: `MediaBrowser Client="testenv", Device="testenv", DeviceId="testenv-check", Version="1"${token ? `, Token="${token}"` : ''}`
    } });
    if (!response.ok) {
        throw new Error(`${method} ${address}: ${response.status}`);
    }
    const text = await response.text();
    return text ? JSON.parse(text) : undefined;
}

const login = () => call('', 'POST', '/Users/AuthenticateByName', { Username: 'admin', Pw: PASSWORD });

async function openAlbum(page, url) {
    await page.goto(`${SERVER}/web/${url}`);
    await page.locator('.card[data-type]:visible').first().waitFor();
    await page.waitForLoadState('networkidle');
    await sleep(1000);
}

// 0.5초 간격으로 찍은 두 화면이 다르면 애니메이션 재생 중
async function isAnimated(page) {
    const firstShot = await page.screenshot();
    await sleep(500);
    return !firstShot.equals(await page.screenshot());
}

// 컨테이너의 1번 프로세스(Jellyfin)와 종료된 자식 프로세스가 사용한 CPU 시간(초)
function serverCpu() {
    const stat = execFileSync('docker', ['exec', CONTAINER, 'cat', '/proc/1/stat'], { encoding: 'utf8' });
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return fields.slice(11, 15).reduce((sum, ticks) => sum + Number(ticks), 0) / 100;
}

function errorCount() {
    const log = spawnSync('docker', ['logs', CONTAINER], { encoding: 'utf8', maxBuffer: 2 ** 30 });
    return (log.stdout + log.stderr).split('Error encoding image').length - 1;
}

async function measureCpu(folder) {
    const { context, page, albums, close } = await openBrowser('modern', 'download-on', 1);
    const session = await context.browser().newBrowserCDPSession();
    const snapshot = async () => {
        const { processInfo } = await session.send('SystemInfo.getProcessInfo');
        return {
            time: Date.now() / 1000,
            browser: processInfo.reduce((sum, process) => sum + process.cpuTime, 0),
            server: serverCpu()
        };
    };
    const images = [];
    page.on('response', (response) => {
        if (/\/Images\//.test(response.url())) {
            images.push(Number(response.headers()['content-length'] || 0));
        }
    });

    const errorsBefore = errorCount();
    const start = await snapshot();
    await openAlbum(page, albums[folder]);
    const loaded = await snapshot();
    const animated = await isAnimated(page);

    const idleStart = await snapshot();
    await sleep(MEASURE_SECONDS * 1000);
    const idleEnd = await snapshot();
    await close();

    const percent = (key) => +(100 * (idleEnd[key] - idleStart[key]) / (idleEnd.time - idleStart.time)).toFixed(1);
    return {
        folder,
        animated,
        images: images.length,
        megabytes: +(images.reduce((sum, bytes) => sum + bytes, 0) / 1e6).toFixed(2),
        errorLogs: errorCount() - errorsBefore,
        loadBrowserCpuSeconds: +(loaded.browser - start.browser).toFixed(2),
        loadServerCpuSeconds: +(loaded.server - start.server).toFixed(2),
        openBrowserCpuPercent: percent('browser'),
        openServerCpuPercent: percent('server')
    };
}

async function captureLayout(layout, output) {
    const { page, albums, close } = await openBrowser(layout, 'download-on', 2);
    const capture = (name) => page.screenshot({ path: path.join(output, `${layout}-${name}.jpg`), type: 'jpeg', quality: 80 });

    await page.locator('.card[data-type=CollectionFolder]:visible').first().click({ position: { x: 20, y: 20 } });
    await page.locator('.card[data-type=PhotoAlbum]:visible').first().waitFor();
    await sleep(2000);
    await capture('목록-최상위');
    await openAlbum(page, albums['움짤']);
    await sleep(3000); // 흐린 미리보기에서 실제 이미지로 바뀌는 효과가 끝날 때까지 대기
    await capture('목록-움짤');
    await openAlbum(page, albums['혼합 폴더']);
    await sleep(3000); // 흐린 미리보기에서 실제 이미지로 바뀌는 효과가 끝날 때까지 대기
    await capture('목록-혼합');

    // 마우스를 움직여 뷰어의 버튼을 표시한 상태로 기록
    const captureViewer = async (name) => {
        await sleep(1000);
        await page.mouse.move(400, 300);
        await page.mouse.move(600, 500, { steps: 5 });
        await sleep(600);
        await capture(name);
    };

    // 카드 가운데에는 재생 버튼이 있으므로 모서리를 클릭
    await page.locator('.card[data-type=Photo]:visible').first().click({ position: { x: 20, y: 20 } });
    const slide = page.locator('.slideshowDialog .swiper-slide-active img');
    await slide.waitFor();
    await captureViewer('뷰어-사진');
    // 이름순 목록에서 첫 사진의 바로 앞은 비디오
    await page.keyboard.press('ArrowLeft');
    await captureViewer('뷰어-비디오');
    await close();
}

// 뷰어가 요청하는 주소와 애니메이션 여부를 다운로드 권한별로 확인
async function inspectViewer(user, fileName) {
    const { page, albums, close } = await openBrowser('modern', user, 1);
    await openAlbum(page, albums['움짤']);
    await page.locator(`.card[data-path$="/${fileName}"]`).click({ position: { x: 20, y: 20 } });
    const slide = page.locator('.slideshowDialog .swiper-slide-active img');
    await slide.waitFor();
    await sleep(2000);
    const source = new URL(await slide.getAttribute('src'));
    const animated = await isAnimated(page);
    await close();
    const request = source.pathname.replace(/[0-9a-f]{32}/, '{id}') + '?' + [...source.searchParams.keys()].join('&');
    return { user, fileName, request, animated };
}

async function main() {
    const [mode, output] = process.argv.slice(2);
    fs.mkdirSync(output, { recursive: true });
    if (mode === 'cpu') {
        const results = [];
        for (let run = 1; run <= RUNS; run++) {
            for (const folder of ['사진만', '움짤']) {
                results.push({ run, ...await measureCpu(folder) });
            }
        }
        console.table(results);
        fs.writeFileSync(path.join(output, 'cpu.json'), JSON.stringify(results, null, 2) + '\n');
    } else {
        await Promise.all(LAYOUTS.map((layout) => captureLayout(layout, output)));
        const viewer = [];
        for (const user of ['download-on', 'download-off']) {
            for (const fileName of ['webp 01.webp', 'gif 01.gif']) {
                viewer.push(await inspectViewer(user, fileName));
            }
        }
        console.table(viewer);
        fs.writeFileSync(path.join(output, 'viewer.json'), JSON.stringify(viewer, null, 2) + '\n');
    }
}

if (require.main === module) {
    main();
}

module.exports = { SERVER, CONTAINER, openBrowser, openAlbum, isAnimated, call, login };
