// R2 확인: 정지 이미지의 적용 대상 제한, 애니메이션 파일만 있는 라이브러리의 표지, 파일 입출력 오류 처리
// 사용법: node check_targets.js (플러그인을 설치한 시험 서버 필요)
const assert = require('node:assert/strict');
const path = require('node:path');
const { SERVER, MEDIA, WORK, CACHE, runOnServer, call, login } = require('./measure_browser.js');

const LIBRARIES = [['영화 포스터 시험', 'movies', 'movies'], ['움짤 시험', 'homevideos', 'clips']];
const STILL = `${CACHE}/photo-view-enhance`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(read, message) {
    for (let i = 0; i < 90; i++) {
        const value = await read();
        if (value) {
            return value;
        }
        await sleep(1000);
    }
    throw new Error(message);
}

const readImage = (id, query) => fetch(`${SERVER}/Items/${id}/Images/Primary?${query}`, { headers: { Accept: 'image/webp' } });

async function main() {
    const { AccessToken: token } = await login();
    const readItems = async (query) => (await call(token, 'GET', `/Items?recursive=true&fields=Path&${query}`)).Items;
    runOnServer(`
        mkdir -p '${WORK}/targets/movies/포스터 (2020)' '${WORK}/targets/clips/앨범' &&
        cp '${MEDIA}/혼합 폴더/비디오 01.mp4' '${WORK}/targets/movies/포스터 (2020)/포스터 (2020).mp4' &&
        cp '${MEDIA}/움짤/gif 01.gif' '${WORK}/targets/movies/포스터 (2020)/poster.gif' &&
        cp '${MEDIA}/움짤/gif 02.gif' '${MEDIA}/움짤/webp 02.webp' '${WORK}/targets/clips/앨범/'`);
    try {
        for (const [name, type, folder] of LIBRARIES) {
            await call(token, 'POST', `/Library/VirtualFolders?name=${encodeURIComponent(name)}&collectionType=${type}&refreshLibrary=true`,
                { LibraryOptions: { EnablePhotos: true, EnableInternetProviders: false, PathInfos: [{ Path: path.join(WORK, 'targets', folder) }] } });
        }
        const [movie] = await waitFor(async () => {
            const items = await readItems('includeItemTypes=Movie');
            return items[0]?.ImageTags.Primary && items;
        }, '영화 등록 실패');
        const photos = await waitFor(async () => {
            const items = (await readItems('includeItemTypes=Photo')).filter((item) => item.Path.includes('targets'));
            // 등록 직후에는 이미지 정보가 없어 404로 응답하는 순간이 있음
            return items.length === 2 && items.every((item) => item.ImageTags.Primary) && items;
        }, '움짤 등록 실패');

        // 크기를 지정해도 플러그인이 없을 때와 같이 GIF 원본 응답
        const poster = Buffer.from(await (await readImage(movie.Id, 'width=100')).arrayBuffer());
        const original = Buffer.from(await (await readImage(movie.Id, '')).arrayBuffer());
        assert.ok(poster.equals(original) && poster.subarray(0, 3).toString() === 'GIF', '영화의 GIF 포스터가 변경됨');
        assert.equal((await readImage(photos[0].Id, 'width=100')).headers.get('Content-Type'), 'image/webp');
        console.log('적용 대상: 사진은 정지 이미지, 영화의 GIF 포스터는 원본');

        // 하위 사진이 등록된 뒤의 스캔에서 표지 생성
        const readCover = async () => (await call(token, 'GET', '/Library/MediaFolders')).Items.find(({ Name }) => Name === '움짤 시험');
        if (!(await readCover()).ImageTags.Primary) {
            await call(token, 'POST', '/Library/Refresh');
        }
        const cover = await waitFor(async () => {
            const item = await readCover();
            return item.ImageTags.Primary && item;
        }, '애니메이션 파일만 있는 라이브러리의 표지가 생성되지 않음');
        assert.equal((await readImage(cover.Id, 'width=100')).status, 200);
        console.log('애니메이션 파일만 있는 라이브러리: 표지 생성');

        // 보관 폴더의 자리에 파일을 두어 저장할 수 없게 함
        runOnServer(`mv '${STILL}' '${STILL}-backup' && touch '${STILL}'`);
        let failed;
        try {
            failed = await readImage(photos[1].Id, 'width=101');
        } finally {
            runOnServer(`rm '${STILL}' && mv '${STILL}-backup' '${STILL}'`);
        }
        assert.equal(failed.status, 500, '저장하지 못했는데 원본을 응답함');
        assert.ok(!/max-age=[1-9]/.test(failed.headers.get('Cache-Control') ?? ''));
        const restored = await readImage(photos[1].Id, 'width=101');
        assert.deepEqual([restored.status, restored.headers.get('Content-Type')], [200, 'image/webp']);
        console.log('저장 실패: 오류로 응답, 복구 후 정지 이미지');
    } finally {
        for (const [name] of LIBRARIES) {
            await call(token, 'DELETE', `/Library/VirtualFolders?name=${encodeURIComponent(name)}&refreshLibrary=true`).catch(console.error);
        }
        runOnServer(`rm -rf '${WORK}/targets'`);
    }
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
