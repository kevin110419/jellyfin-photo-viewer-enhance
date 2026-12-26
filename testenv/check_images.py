'''2단계 확인: 플러그인 설치 전후의 이미지 응답 비교.

사용법: python3 check_images.py results/baseline/images.csv results/stage2/images.csv
'''
import csv
import sys

DAMAGED = '손상.webp'


def read(path):
    with open(path, newline='', encoding='utf-8') as file:
        return {(row['경로'], row['요청'], row['회차']): row for row in csv.DictReader(file)}


def main():
    before, after = read(sys.argv[1]), read(sys.argv[2])
    # 기준값을 기록한 뒤 추가한 시험 파일은 비교에서 제외
    assert before.keys() <= after.keys(), '기준값의 시험 파일이 없음'

    changed = 0
    for key, old in before.items():
        path, request, _ = key
        new = after[key]
        # GIF 원본을 그대로 응답하던 항목(정지 GIF, 앨범 커버 포함)과 animated WebP가 변경 대상
        if request == '목록' and (old['Content-Type'] == 'image/gif' or old['프레임 수'] == '60'):
            assert (new['Content-Type'], new['크기'], new['프레임 수']) == ('image/webp', '320x240', '1'), new
            changed += 1
        else:
            assert new['sha256'] == old['sha256'], new
            assert new['Content-Type'] == old['Content-Type'], new
        if not path.endswith(DAMAGED):
            assert new['새 오류 로그'] == '0', new
    print(f'정지 이미지로 변경 {changed}건, 기존과 동일 {len(before) - changed}건')


if __name__ == '__main__':
    main()
