using System;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using Jellyfin.Data.Enums;
using Jellyfin.Plugin.PhotoViewEnhance.Configuration;
using Jellyfin.Plugin.PhotoViewEnhance.Drawing;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller.Drawing;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Entities.Movies;
using MediaBrowser.Controller.Entities.TV;
using MediaBrowser.Model.Dto;
using MediaBrowser.Model.Serialization;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.PhotoViewEnhance.Tests;

/// <summary>
/// 정지 이미지의 적용 대상, 표지 합성, 오류 처리 시험. 서버의 이미지 처리기 대신 전달받은 경로를 그대로 반환하는 Fake 사용.
/// </summary>
public sealed class StillImageProcessorTests : IDisposable
{
    private const string AnimatedGif = "R0lGODlhCAAGAIEAAP8AAAAA/wAAAAAAACH5BAAKAAAALAAAAAAIAAYAAAgXAAEIBBCgYICBBA0iNHhwIMOFCh0aDAgAIfkEAQoAAgAsAAAAAAgABgCB////AP8AAAAAAAAACBcAAwgMAKAggIEEDSI0eHAgw4UKHRoMCAA7";

    private readonly string _root = Path.Combine(Path.GetTempPath(), $"처리기 {Guid.NewGuid():N}");
    private readonly string _gif;
    private readonly string _damaged;
    private readonly string _stillDirectory;
    private readonly IImageProcessor _inner = DispatchProxy.Create<IImageProcessor, Fake>();
    private readonly StillImageProcessor _processor;

    public StillImageProcessorTests()
    {
        Directory.CreateDirectory(_root);
        _gif = Path.Combine(_root, "움짤.gif");
        File.WriteAllBytes(_gif, Convert.FromBase64String(AnimatedGif));
        _damaged = Path.Combine(_root, "손상.gif");
        File.WriteAllBytes(_damaged, [1, 2, 3]);
        _stillDirectory = Path.Combine(_root, "정지 이미지");
        _processor = new StillImageProcessor(
            _inner, new StillFrameExtractor(_stillDirectory), NullLogger<StillImageProcessor>.Instance);

        // 설정값을 읽는 Plugin.Instance 준비. 생성자가 요구하는 서비스도 Fake로 대신함
        _ = new Plugin(
            DispatchProxy.Create<IApplicationPaths, Fake>(), DispatchProxy.Create<IXmlSerializer, Fake>());
    }

    public static TheoryData<BaseItem, bool> Items => new()
    {
        { new Photo(), true },
        { new PhotoAlbum(), true },
        { new Folder(), true },
        { new Movie(), false },
        { new Series(), false },
        { new BoxSet(), false }
    };

    public void Dispose() => Directory.Delete(_root, recursive: true);

    [Theory]
    [MemberData(nameof(Items), DisableDiscoveryEnumeration = true)]
    public async Task OnlyPhotoItemsUseStillImage(BaseItem item, bool expected)
    {
        var image = new ItemImageInfo { Path = _gif };

        var (path, _, _) = await _processor.ProcessImage(new ImageProcessingOptions { Item = item, Image = image, Width = 4 });

        Assert.Equal(expected, path != _gif);
        Assert.Equal(expected, _processor.GetImageCacheTag(item, image) != Fake.Tag);
    }

    [Theory]
    [InlineData(BaseItemKind.Photo, true)]
    [InlineData(BaseItemKind.PhotoAlbum, true)]
    [InlineData(BaseItemKind.Folder, true)]
    [InlineData(BaseItemKind.Movie, false)]
    [InlineData(BaseItemKind.Series, false)]
    public void TagOfDtoFollowsItemType(BaseItemKind type, bool expected)
        => Assert.Equal(
            expected,
            _processor.GetImageCacheTag(new BaseItemDto { Type = type }, new ItemImageInfo { Path = _gif }) != Fake.Tag);

    [Fact]
    public void CollageUsesStillImagesAndSkipsDamagedFiles()
    {
        var photo = Path.Combine(_root, "사진.jpg");
        var missing = Path.Combine(_root, "없는 파일.webp");
        var options = new ImageCollageOptions { InputPaths = [_gif, _damaged, photo, missing] };

        _processor.CreateImageCollage(options, null);

        Assert.Equal([Directory.GetFiles(_stillDirectory)[0], photo, missing], options.InputPaths);
    }

    [Fact]
    public void CollageKeepsInputsWhenNothingCanBeExtracted()
    {
        var options = new ImageCollageOptions { InputPaths = [_damaged] };

        _processor.CreateImageCollage(options, null);

        Assert.Equal([_damaged], options.InputPaths);
    }

    [Fact]
    public async Task DamagedImageFallsBackToOriginal()
    {
        var (path, _, _) = await _processor.ProcessImage(Request(_damaged));

        Assert.Equal(_damaged, path);
    }

    [Fact]
    public async Task FileErrorIsNotReplacedByOriginal()
    {
        // 보관 폴더의 자리에 파일이 있어 폴더를 만들 수 없는 상황
        File.WriteAllText(_stillDirectory, string.Empty);

        await Assert.ThrowsAnyAsync<IOException>(() => _processor.ProcessImage(Request(_gif)));
        Assert.ThrowsAny<IOException>(() => _processor.CreateImageCollage(
            new ImageCollageOptions { InputPaths = [_gif] }, null));
    }

    private static ImageProcessingOptions Request(string path)
        => new() { Item = new Photo(), Image = new ItemImageInfo { Path = path }, Width = 4 };

    /// <summary>interface의 모든 함수를 대신하는 시험용 객체.</summary>
    public class Fake : DispatchProxy
    {
        public const string Tag = "원래 tag";

        protected override object? Invoke(MethodInfo? method, object?[]? args) => method!.Name switch
        {
            nameof(IImageProcessor.ProcessImage) => Task.FromResult<(string, string?, DateTime)>(
                (((ImageProcessingOptions)args![0]!).Image.Path, null, default)),
            nameof(IImageProcessor.GetImageCacheTag) => Tag,
            nameof(IXmlSerializer.DeserializeFromFile) => new PluginConfiguration(),
            _ when method.ReturnType == typeof(string) => Path.GetTempPath(),
            _ => method.ReturnType.IsValueType && method.ReturnType != typeof(void)
                ? Activator.CreateInstance(method.ReturnType) : null
        };
    }
}
