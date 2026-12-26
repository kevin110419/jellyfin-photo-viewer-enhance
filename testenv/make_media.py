'''시험용 사진과 비디오를 data/media에 생성.

필요 프로그램: ffmpeg(libwebp, libx264 포함), Pillow 11 이상
'''
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).parent / 'data' / 'media'
ANIMATED_COUNT = 12
FRAMES = 60


def ffmpeg(*args):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *map(str, args)], check=True)


def animated(path, hue, solid_first=False):
    '''1000x750, 60프레임, 20fps 애니메이션 생성.'''
    path.parent.mkdir(parents=True, exist_ok=True)
    source = f'testsrc2=s=1000x750:r=20:d={FRAMES / 20},hue=h={hue}'
    if path.suffix == '.webp':
        source += ',noise=alls=12:allf=t:all_seed=1'
    if solid_first:
        source += ",drawbox=t=fill:c=black:enable='eq(n,0)'"
    if path.suffix == '.webp':
        encode = ['-c:v', 'libwebp_anim', '-quality', 75, '-compression_level', 2]
    else:
        source += ',split[a][b];[a]palettegen[p];[b][p]paletteuse'
        encode = []
    ffmpeg('-f', 'lavfi', '-i', source, '-frames:v', FRAMES, *encode, '-loop', 0, path)


def video(path, hue):
    path.parent.mkdir(parents=True, exist_ok=True)
    ffmpeg('-f', 'lavfi', '-i', f'testsrc2=s=1280x720:r=30:d=10,hue=h={hue}',
           '-f', 'lavfi', '-i', 'sine=frequency=440:duration=10',
           '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path)


def photo(path, color, **save_options):
    '''위쪽 왼편에 흰 사각형을 넣어 회전 여부를 눈으로 구분 가능한 사진 생성.'''
    path.parent.mkdir(parents=True, exist_ok=True)
    mode = 'RGBA' if path.suffix == '.png' else 'RGB'
    background = (0, 0, 0, 0) if mode == 'RGBA' else color
    image = Image.new(mode, (1600, 1200), background)
    draw = ImageDraw.Draw(image)
    draw.ellipse((500, 300, 1100, 900), fill=color if mode == 'RGBA' else 'white')
    draw.rectangle((50, 50, 350, 250), fill='white')
    image.save(path, **save_options)


def title_xmp(title):
    return (
        '<x:xmpmeta xmlns:x="adobe:ns:meta/">'
        '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
        '<rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/">'
        f'<dc:title><rdf:Alt><rdf:li xml:lang="x-default">{title}</rdf:li></rdf:Alt></dc:title>'
        '</rdf:Description></rdf:RDF></x:xmpmeta>'
    ).encode()


def main():
    mixed = ROOT / '혼합 폴더'
    photo(mixed / '사진 01.jpg', 'firebrick')
    photo(mixed / '사진 02.jpg', 'seagreen')
    photo(mixed / '사진 03.jpg', 'royalblue')
    photo(mixed / '하위 폴더' / '사진 04.jpg', 'darkorange')

    # 라이브러리 최상위에 바로 있는 파일. 상위 폴더의 id가 라이브러리 id와 다름
    photo(ROOT / '최상위 사진 1.jpg', 'chocolate')
    photo(ROOT / '최상위 사진 2.jpg', 'steelblue')

    only = ROOT / '사진만'
    exif = Image.Exif()
    exif[0x0112] = 6  # Orientation: 시계 방향 90도 회전해 표시
    photo(only / '기본.jpg', 'slateblue')
    photo(only / '회전 6.jpg', 'purple', exif=exif)
    photo(only / '제목 태그.jpg', 'teal', xmp=title_xmp('태그에 적힌 제목'))
    photo(only / '투명.png', 'crimson')
    photo(only / '정지.webp', 'olive', quality=80)
    photo(only / '정지.gif', 'navy')

    missing = ROOT / '누락 확인'
    photo(missing / 'IMG_10.jpg', 'indigo')
    photo(missing / 'IMG_2.jpg', 'sienna')  # 비디오 이름과 겹치지 않는 비교용 파일

    names = ROOT / '파일명 확인'
    photo(names / '<img src=x onerror=window.injected=1>.jpg', 'maroon')
    photo(names / '역슬래시\\포함.jpg', 'darkgreen')
    photo(names / f'{"긴 이름 " * 20}.jpg', 'midnightblue')

    clips = ROOT / '움짤'
    jobs = [
        (video, mixed / '비디오 01.mp4', 0),
        (video, mixed / '비디오 02.mp4', 90),
        (video, mixed / '하위 폴더' / '비디오 03.mp4', 180),
        (video, missing / 'IMG_1.mp4', 270),
        (video, ROOT / '최상위 비디오.mp4', 45),
    ]
    for kind in ('webp', 'gif'):
        for number in range(1, ANIMATED_COUNT + 1):
            jobs.append((animated, clips / f'{kind} {number:02}.{kind}', number * 25))
        jobs.append((animated, clips / f'단색 첫 프레임 {kind}.{kind}', 0, True))
    with ThreadPoolExecutor(4) as pool:
        for job in [pool.submit(function, *args) for function, *args in jobs]:
            job.result()

    # 앞부분 3,000 byte만 남긴 손상 파일
    (only / '손상.webp').write_bytes((clips / 'webp 01.webp').read_bytes()[:3000])

    for kind in ('webp', 'gif'):
        for path in sorted(clips.glob(f'*.{kind}')):
            with Image.open(path) as image:
                assert image.n_frames == FRAMES, f'{path}: {image.n_frames}프레임'


if __name__ == '__main__':
    main()
