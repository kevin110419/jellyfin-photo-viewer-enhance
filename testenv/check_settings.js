// 1단계 확인: 플러그인 상태, 설정 화면 저장, 서버 재시작 후 값 유지
// 사용법: node check_settings.js (플러그인을 설치한 시험 서버 필요)
// 확인이 끝나면 처음 설정값으로 복원
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { SERVER, CONTAINER, openBrowser } = require('./measure_browser.js');

const PLUGIN_ID = '12ffe9b7-8f7a-4357-b687-3f8e0b162142';
const PAGE_URL = `${SERVER}/web/#/configurationpage?name=Photo%20View%20Enhance`;
const SETTINGS = [
    'EnableStillThumbnails', 'EnableTypeFilter', 'EnableListFileNames',
    'EnableViewerFileNames', 'EnableViewerVideoPlayback'
];

const readConfig = (page) => page.evaluate((id) => ApiClient.getPluginConfiguration(id), PLUGIN_ID);

async function readPage(page) {
    await page.goto(`${SERVER}/web/#/home`);
    const loaded = page.waitForResponse((response) => /\/Plugins\/[^/]+\/Configuration/i.test(response.url()));
    await page.goto(PAGE_URL);
    await loaded;
    await page.waitForLoadState('networkidle');
    const form = page.locator('#photoViewEnhanceConfigPage:visible form');
    const values = {};
    for (const name of SETTINGS) {
        values[name] = await form.locator(`[name=${name}]`).isChecked();
    }
    return { form, values };
}

async function savePage(page, values) {
    const { form } = await readPage(page);
    for (const name of SETTINGS) {
        // 화면에는 checkbox 대신 꾸민 요소가 보이므로 사용자와 같이 항목 전체를 클릭
        if (await form.locator(`[name=${name}]`).isChecked() !== values[name]) {
            await form.locator('label', { has: page.locator(`[name=${name}]`) }).click();
        }
    }
    const saved = page.waitForResponse((response) => response.request().method() === 'POST'
        && /\/Plugins\/[^/]+\/Configuration/i.test(response.url()));
    await form.locator('button[type=submit]').click();
    assert.equal((await saved).status(), 204);
    assert.deepEqual(await readConfig(page), values);
}

async function restartServer() {
    execFileSync('docker', ['restart', CONTAINER]);
    for (let second = 0; second < 60; second++) {
        const info = await fetch(`${SERVER}/System/Info/Public`).then((response) => response.json()).catch(() => ({}));
        // DB 준비 중에 응답하는 임시 서버에는 이 값이 없음
        if ('StartupWizardCompleted' in info) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error('서버 재시작 실패');
}

async function main() {
    const { page, close } = await openBrowser('modern', 'admin', 1);
    try {
        const plugins = await page.evaluate(() => ApiClient.getInstalledPlugins());
        const plugin = plugins.find(({ Id }) => Id.replaceAll('-', '') === PLUGIN_ID.replaceAll('-', ''));
        assert.equal(plugin?.Status, 'Active');

        const { values: original } = await readPage(page);
        assert.deepEqual(await readConfig(page), original);
        console.log('처음 설정값', original);

        // 항목이 서로 바뀌어 저장되는 오류도 찾도록 켜짐과 꺼짐을 섞은 값과 그 반대 값을 모두 확인
        for (const remainder of [0, 1]) {
            const values = Object.fromEntries(SETTINGS.map((name, index) => [name, index % 2 === remainder]));
            await savePage(page, values);
            await restartServer();
            assert.deepEqual((await readPage(page)).values, values);
            console.log('재시작 후 유지', values);
        }
        await savePage(page, original);
    } finally {
        await close();
    }
}

main();
