// 2단계 확인: 설정을 끄면 원본 섬네일로 복귀하고, 켜면 브라우저 cache를 지우지 않아도 정지 섬네일 표시
// 사용법: node check_still.js (플러그인을 설치한 시험 서버 필요)
// 설정이 꺼진 상태의 이미지 주소는 플러그인 설치 전과 동일하므로, 꺼진 상태의 방문이 설치 전의 방문을 대신함
const assert = require('node:assert/strict');
const { openBrowser, openAlbum, isAnimated } = require('./measure_browser.js');

const PLUGIN_ID = '12ffe9b7-8f7a-4357-b687-3f8e0b162142';

async function main() {
    const { page, albums, close } = await openBrowser('modern', 'admin', 1);
    const setEnabled = (enabled) => page.evaluate(async ([id, value]) => {
        const config = await ApiClient.getPluginConfiguration(id);
        await ApiClient.updatePluginConfiguration(id, { ...config, EnableStillThumbnails: value });
        return config.EnableStillThumbnails;
    }, [PLUGIN_ID, enabled]);

    const original = await setEnabled(false);
    try {
        for (const enabled of [false, true, false]) {
            await setEnabled(enabled);
            // 이전 화면의 이미지를 보지 않도록 빈 페이지를 거쳐 전체를 다시 불러옴
            await page.goto('about:blank');
            await openAlbum(page, albums['움짤']);
            assert.equal(await isAnimated(page), !enabled);
            console.log(`설정 ${enabled ? '켜짐: 정지' : '꺼짐: 애니메이션'}`);
        }
    } finally {
        await setEnabled(original);
        await close();
    }
}

main();
