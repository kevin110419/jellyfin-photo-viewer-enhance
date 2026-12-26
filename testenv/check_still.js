// 2단계 확인: 설정을 끄면 원본 섬네일로 복귀하고, 켜면 브라우저 cache를 지우지 않아도 정지 섬네일 표시
// 사용법: node check_still.js (플러그인을 설치한 시험 서버 필요)
// 설정이 꺼진 상태의 이미지 주소는 플러그인 설치 전과 동일하므로, 꺼진 상태의 방문이 설치 전의 방문을 대신함
const assert = require('node:assert/strict');
const { openBrowser, openAlbum, isAnimated } = require('./measure_browser.js');

const PLUGIN_ID = '12ffe9b7-8f7a-4357-b687-3f8e0b162142';
const SIZE_OPTIONS = ['width', 'height', 'maxWidth', 'maxHeight', 'fillWidth', 'fillHeight'];

// GIF 하나를 크기 옵션별로 요청해 응답 형식 확인. 원본이 그대로 전송되면 image/gif
async function checkSizeOptions(page) {
    const types = await page.evaluate(async (options) => {
        const { Items } = await ApiClient.getItems(ApiClient.getCurrentUserId(),
            { Recursive: true, IncludeItemTypes: 'Photo', Fields: 'Path' });
        const { Id } = Items.find((item) => item.Path.endsWith('/gif 01.gif'));
        const responses = await Promise.all(options.map((option) => fetch(
            ApiClient.getUrl(`Items/${Id}/Images/Primary`, { [option]: 100 }),
            { headers: { Accept: 'image/webp' }, cache: 'no-store' })));
        return responses.map((response) => response.headers.get('Content-Type'));
    }, SIZE_OPTIONS);
    assert.deepEqual(Object.fromEntries(SIZE_OPTIONS.map((option, index) => [option, types[index]])),
        Object.fromEntries(SIZE_OPTIONS.map((option) => [option, 'image/webp'])));
}

async function main() {
    // page는 설정 변경에만 사용. 목록을 여는 중에 실패해도 설정을 복원할 수 있도록 목록은 새 탭에서 확인
    const { context, page, albums, close } = await openBrowser('modern', 'admin', 1);
    const setEnabled = (enabled) => page.evaluate(async ([id, value]) => {
        const config = await ApiClient.getPluginConfiguration(id);
        await ApiClient.updatePluginConfiguration(id, { ...config, EnableStillThumbnails: value });
        return config.EnableStillThumbnails;
    }, [PLUGIN_ID, enabled]);

    const original = await setEnabled(false);
    try {
        for (const enabled of [false, true, false]) {
            await setEnabled(enabled);
            const tab = await context.newPage();
            await openAlbum(tab, albums['움짤']);
            assert.equal(await isAnimated(tab), !enabled);
            await tab.close();
            console.log(`설정 ${enabled ? '켜짐: 정지' : '꺼짐: 애니메이션'}`);
            if (enabled) {
                await checkSizeOptions(page);
                console.log('크기 옵션 6개 모두 정지 이미지');
            }
        }
    } finally {
        await setEnabled(original).finally(close);
    }
}

main();
