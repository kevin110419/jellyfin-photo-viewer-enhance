// 목록을 연 상태의 CPU 사용률 측정과 화면 기록
// 사용법: node measure_browser.js <cpu|screens> <결과 폴더>
// 필요 프로그램: Playwright, Docker
// 환경 변수: BROWSER(chromium, firefox, webkit), SERVER와 CONTAINER(다른 시험 서버). cpu 측정은 chromium과 컨테이너만 가능
const playwright = require('playwright');
const { execFileSync, spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BROWSER = process.env.BROWSER ?? 'chromium';
const SERVER = process.env.SERVER ?? 'http://127.0.0.1:8096';
const CONTAINER = process.env.CONTAINER ?? 'photo-view-enhance-test';
// NATIVE를 지정하면 컨테이너 대신 native_server.py로 이 컴퓨터에서 실행한 서버 사용
const { NATIVE } = process.env;
const DATA = path.join(__dirname, 'data');
const MEDIA = NATIVE ? path.join(DATA, 'media') : '/media';
const WORK = NATIVE ? path.join(DATA, 'work') : '/tmp'; // 임시 라이브러리용
const CACHE = NATIVE ? path.join(DATA, 'server', 'cache') : '/cache';
const FFMPEG = NATIVE ? process.env.FFMPEG : '/usr/lib/jellyfin-ffmpeg/ffmpeg';
const PASSWORD = 'test';
const LAYOUTS = ['modern', 'desktop-legacy', 'tv'];
const MEASURE_SECONDS = 10;
const RUNS = 3;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 매번 빈 프로필로 시작해 브라우저 cache의 영향을 제거
// 시크릿 모드(newContext)에서는 약 4MB 이상의 WebP를 두 번 요청하는 현상이 있어 일반 프로필 사용
async function openBrowser(layout, user, deviceScaleFactor) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-view-'));
    const context = await playwright[BROWSER].launchPersistentContext(profile, {
        viewport: { width: 1280, height: 800 }, locale: 'ko-KR', deviceScaleFactor, hasTouch: layout === 'mobile-legacy',
        // WebKit은 service worker가 등록되면 page.route()가 적용되지 않음. Jellyfin은 알림 처리에만 사용
        serviceWorkers: BROWSER === 'webkit' ? 'block' : 'allow'
    });
    // 기기 id의 기본값은 브라우저 이름과 시각(ms)이므로, 동시에 연 브라우저끼리 같아지면 먼저 로그인한 쪽이 로그아웃됨
    await context.addInitScript(([value, deviceId]) => {
        localStorage.setItem('layout', value);
        localStorage.setItem('_deviceId2', deviceId);
    }, [layout, randomUUID()]);
    if (BROWSER === 'webkit') {
        // Playwright의 WebKit은 screenX, screenY가 항상 0이라 마우스를 움직여도 뷰어의 버튼이 표시되지 않음
        await context.addInitScript(() => ['X', 'Y'].forEach((axis) => Object.defineProperty(
            MouseEvent.prototype, `screen${axis}`, { get() { return this[`client${axis}`]; } })));
    }
    const page = context.pages()[0];
    await page.goto(`${SERVER}/web/`);
    await page.fill('#txtManualName', user);
    await page.fill('#txtManualPassword', PASSWORD);
    await page.keyboard.press('Enter');
    await page.waitForURL(/#\/home/); // 로그인 화면의 주소에도 home이 포함됨
    // 홈 화면의 요청이 끝난 상태로 시작. networkidle은 페이지를 불러올 때만 새로 확인되므로 직접 대기.
    // 요청 중에 페이지를 떠나면 Firefox에서 Jellyfin이 빈 응답을 보관해 홈 화면에 오류가 발생함
    let last = Date.now();
    page.on('request', () => { last = Date.now(); });
    await page.locator('.card[data-type=CollectionFolder]:visible').first().waitFor();
    while (Date.now() - last < 1000) {
        await sleep(100);
    }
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

// 서버가 실행되는 환경에서 shell 명령 실행
function runOnServer(script) {
    const [command, ...args] = NATIVE ? ['sh', '-c', script] : ['docker', 'exec', CONTAINER, 'sh', '-c', script];
    execFileSync(command, args);
}

async function restartServer() {
    if (NATIVE) {
        execFileSync('python3', [path.join(__dirname, 'native_server.py')], { stdio: 'inherit' });
    } else {
        execFileSync('docker', ['restart', CONTAINER]);
    }
    for (let second = 0; second < 600; second++) {
        const info = await fetch(`${SERVER}/System/Info/Public`).then((response) => response.json()).catch(() => ({}));
        // DB 준비 중에 응답하는 임시 서버에는 이 값이 없음
        if ('StartupWizardCompleted' in info) {
            return;
        }
        await sleep(1000);
    }
    throw new Error('서버 재시작 실패');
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

// 브라우저에 보관된 서버 응답(보기 설정, 목록)을 지움. Jellyfin 화면이 사용 중이면 지울 수 없으므로 다른 주소에서 실행
async function clearCache(page) {
    await page.goto(`${SERVER}/health`);
    await page.evaluate(() => new Promise((resolve, reject) => {
        Object.assign(indexedDB.deleteDatabase('keyval-store'), { onsuccess: resolve, onerror: reject, onblocked: reject });
    }));
}

// 화면에서 발생한 오류 기록. 플러그인과 무관하게 화면을 빨리 벗어날 때 발생하는 오류는 제외
// - scrollHandler: Jellyfin의 emby-scrollbuttons
// - access control checks, ChunkLoadError: WebKit이 이동으로 취소한 요청을 오류로 알림
function recordErrors(page) {
    const errors = [];
    page.on('pageerror', ({ message, stack }) => {
        if (!message.includes('scrollHandler') && !(BROWSER === 'webkit' && /access control checks|ChunkLoadError/.test(message))) {
            errors.push(`${message}\n${stack}`);
        }
    });
    return errors;
}

// Playwright의 WebKit은 화면 캡처가 가끔 끝나지 않으므로 다시 시도
async function shoot(page) {
    for (let attempt = 1; ; attempt++) {
        try {
            return await page.screenshot({ timeout: BROWSER === 'webkit' ? 5000 : 30000 });
        } catch (error) {
            if (BROWSER !== 'webkit' || attempt === 5) {
                throw error;
            }
        }
    }
}

// 0.5초 간격으로 찍은 두 화면이 다르면 애니메이션 재생 중
async function isAnimated(page) {
    const firstShot = await shoot(page);
    await sleep(500);
    return !firstShot.equals(await shoot(page));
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
    await page.locator(`.card[data-path$="${fileName}"]`).click({ position: { x: 20, y: 20 } });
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

module.exports = {
    BROWSER, SERVER, MEDIA, WORK, CACHE, FFMPEG, runOnServer, restartServer, openBrowser, openAlbum, clearCache, recordErrors, isAnimated, call, login
};
