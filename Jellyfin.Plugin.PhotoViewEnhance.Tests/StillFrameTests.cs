using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.PhotoViewEnhance.Drawing;
using SkiaSharp;
using Xunit;

namespace Jellyfin.Plugin.PhotoViewEnhance.Tests;

/// <summary>
/// 애니메이션 판별과 첫 프레임 추출 시험. 시험 이미지는 모두 8x6이며 두 번째 프레임에는 빨간색 없음.
/// </summary>
public sealed class StillFrameTests : IDisposable
{
    // 첫 프레임: 왼쪽 절반 빨강, 오른쪽 절반 파랑
    private const string AnimatedWebp = "UklGRooAAABXRUJQVlA4WAoAAAACAAAABwAABQAAQU5JTQYAAAAAAAAAAABBTk1GKgAAAAAAAAAAAAcAAAUAAGQAAAJWUDhMEgAAAC8HQAEADxDzv//zHw76ENH/AEFOTUYsAAAAAAAAAAAABwAABQAAZAAAAFZQOEwTAAAALwdAAQAPMP/zP//zH2kofET/AwA=";
    private const string AnimatedGif = "R0lGODlhCAAGAIEAAP8AAAAA/wAAAAAAACH5BAAKAAAALAAAAAAIAAYAAAgXAAEIBBCgYICBBA0iNHhwIMOFCh0aDAgAIfkEAQoAAgAsAAAAAAgABgCB////AP8AAAAAAAAACBcAAwgMAKAggIEEDSI0eHAgw4UKHRoMCAA7";
    private const string StillGif = "R0lGODdhCAAGAIEAAP8AAAAA/wAAAAAAACwAAAAACAAGAAAIFwABCAQQoGCAgQQNIjR4cCDDhQodGgwIADs=";
    private const string StillWebp = "UklGRiQAAABXRUJQVlA4TBcAAAAvB0ABAA8Q87//8x8OAIJI8N9rIqL/IQA=";

    // VP8X 형식이지만 애니메이션이 아닌 파일
    private const string StillExtendedWebp = "UklGRlgAAABXRUJQVlA4WAoAAAAIAAAABwAABQAAVlA4TBcAAAAvB0ABAA8Q87//8x8OAIJI8N9rIqL/IQBFWElGGgAAAE1NACoAAAAIAAEBEgADAAAAAQAGAAAAAAAA";

    // 첫 프레임: 왼쪽 위 1/4만 빨강, 나머지 파랑. 회전 정보의 값은 뒤에서 7번째 byte
    private const string RotatedAnimatedWebp = "UklGRqoAAABXRUJQVlA4WAoAAAAKAAAABwAABQAAQU5JTQYAAAAAAAAAAABBTk1GLAAAAAAAAAAAAAcAAAUAAGQAAAJWUDhMEwAAAC8HQAEADxDzv//zHw7mIaL/cQAAQU5NRigAAAAAAAAAAAAHAAAFAABkAAAAVlA4TA8AAAAvB0ABAAfQ/4j+ByKi/wEARVhJRhoAAABNTQAqAAAACAABARIAAwAAAAEABgAAAAAAAA==";

    // 한글과 공백이 포함된 경로
    private readonly string _root = Path.Combine(Path.GetTempPath(), $"사진 폴더 {Guid.NewGuid():N}");
    private readonly string _stillDirectory;
    private readonly StillFrameExtractor _extractor;

    public StillFrameTests()
    {
        Directory.CreateDirectory(_root);
        _stillDirectory = Path.Combine(_root, "정지 이미지");
        _extractor = new StillFrameExtractor(_stillDirectory);
    }

    public void Dispose() => Directory.Delete(_root, recursive: true);

    [Theory]
    [InlineData(AnimatedWebp, true)]
    [InlineData(RotatedAnimatedWebp, true)]
    [InlineData(StillWebp, false)]
    [InlineData(StillExtendedWebp, false)]
    [InlineData(AnimatedGif, false)]
    [InlineData("", false)]
    public void IsAnimatedWebp_ReadsAnimationFlag(string content, bool expected)
        => Assert.Equal(expected, AnimatedImageDetector.IsAnimatedWebp(Save("움짤 01.webp", content)));

    [Theory]
    [InlineData("움짤 01.webp", AnimatedWebp)]
    [InlineData("움짤 01.gif", AnimatedGif)]
    [InlineData("정지.gif", StillGif)]
    public void GetStillImage_ReturnsFirstFrame(string name, string content)
    {
        var path = Save(name, content);
        var modified = File.GetLastWriteTimeUtc(path);

        var still = _extractor.GetStillImage(path);

        using var codec = SKCodec.Create(still);
        Assert.Equal(SKEncodedImageFormat.Webp, codec.EncodedFormat);
        Assert.Equal(0, codec.FrameCount);
        using var bitmap = SKBitmap.Decode(still);
        Assert.Equal((8, 6), (bitmap.Width, bitmap.Height));
        Assert.Equal(SKColors.Red, bitmap.GetPixel(0, 0));
        Assert.Equal(SKColors.Blue, bitmap.GetPixel(7, 5));
        Assert.Equal(Convert.FromBase64String(content), File.ReadAllBytes(path));
        Assert.Equal(modified, File.GetLastWriteTimeUtc(path));
    }

    // 빨간 부분이 이동할 모서리는 EXIF 규격의 회전 값별 정의와 동일
    [Theory]
    [InlineData(1, 8, 6, 0, 0)]
    [InlineData(2, 8, 6, 7, 0)]
    [InlineData(3, 8, 6, 7, 5)]
    [InlineData(4, 8, 6, 0, 5)]
    [InlineData(5, 6, 8, 0, 0)]
    [InlineData(6, 6, 8, 5, 0)]
    [InlineData(7, 6, 8, 5, 7)]
    [InlineData(8, 6, 8, 0, 7)]
    public void GetStillImage_AppliesOrientation(byte orientation, int width, int height, int redX, int redY)
    {
        var content = Convert.FromBase64String(RotatedAnimatedWebp);
        content[^7] = orientation;
        var path = Path.Combine(_root, "회전.webp");
        File.WriteAllBytes(path, content);

        using var bitmap = SKBitmap.Decode(_extractor.GetStillImage(path));

        Assert.Equal((width, height), (bitmap.Width, bitmap.Height));
        foreach (var x in new[] { 0, width - 1 })
        {
            foreach (var y in new[] { 0, height - 1 })
            {
                Assert.Equal((x, y) == (redX, redY) ? SKColors.Red : SKColors.Blue, bitmap.GetPixel(x, y));
            }
        }
    }

    [Fact]
    public void GetStillImage_ReusesStoredFileUntilSourceChanges()
    {
        var path = Save("움짤 01.gif", AnimatedGif);
        var still = _extractor.GetStillImage(path);
        var created = File.GetLastWriteTimeUtc(still);

        Assert.Equal(still, _extractor.GetStillImage(path));
        Assert.Equal(created, File.GetLastWriteTimeUtc(still));

        File.SetLastWriteTimeUtc(path, DateTime.UtcNow.AddMinutes(1));
        Assert.NotEqual(still, _extractor.GetStillImage(path));
    }

    [Fact]
    public async Task GetStillImage_HandlesConcurrentRequests()
    {
        // 동시에 저장하는 상황이 확실히 발생하도록 8개 thread를 함께 출발시키는 과정을 20회 반복
        for (var round = 1; round <= 20; round++)
        {
            var path = Save($"움짤 {round}.webp", AnimatedWebp);
            using var start = new Barrier(8);
            await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => Task.Factory.StartNew(
                () =>
                {
                    start.SignalAndWait();
                    _extractor.GetStillImage(path);
                },
                TestContext.Current.CancellationToken,
                TaskCreationOptions.LongRunning,
                TaskScheduler.Default)));

            // 임시 파일 없이 원본마다 정지 이미지 하나만 존재
            Assert.Equal(round, Directory.GetFiles(_stillDirectory).Length);
        }
    }

    [Fact]
    public void GetStillImage_ThrowsForDamagedFile()
    {
        var path = Path.Combine(_root, "손상.webp");
        File.WriteAllBytes(path, Convert.FromBase64String(AnimatedWebp)[..60]);

        Assert.Throws<InvalidDataException>(() => _extractor.GetStillImage(path));
        Assert.False(Directory.Exists(_stillDirectory));
    }

    private string Save(string name, string content)
    {
        var path = Path.Combine(_root, name);
        File.WriteAllBytes(path, Convert.FromBase64String(content));
        return path;
    }
}
