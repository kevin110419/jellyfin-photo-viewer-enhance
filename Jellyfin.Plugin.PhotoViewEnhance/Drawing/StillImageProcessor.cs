using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Threading.Tasks;
using Jellyfin.Database.Implementations.Entities;
using MediaBrowser.Common.Extensions;
using MediaBrowser.Controller.Drawing;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Model.Drawing;
using MediaBrowser.Model.Dto;
using MediaBrowser.Model.Entities;
using MediaBrowser.Model.Net;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.PhotoViewEnhance.Drawing;

/// <summary>
/// 서버의 이미지 처리기를 감싸 GIF와 animated WebP의 섬네일만 정지 이미지로 변경.
/// 나머지 요청은 서버의 처리기(inner)에 그대로 전달.
/// </summary>
public class StillImageProcessor(
    IImageProcessor inner,
    StillFrameExtractor extractor,
    ILogger<StillImageProcessor> logger) : IImageProcessor
{
    public IReadOnlyCollection<string> SupportedInputFormats => inner.SupportedInputFormats;

    public bool SupportsImageCollageCreation => inner.SupportsImageCollageCreation;

    public Task<(string Path, string? MimeType, DateTime DateModified)> ProcessImage(ImageProcessingOptions options)
    {
        var image = options.Image;
        try
        {
            if (IsTarget(image.Path) && (IsGif(image.Path) || AnimatedImageDetector.IsAnimatedWebp(image.Path)))
            {
                var size = options.Width ?? options.Height ?? options.MaxWidth
                    ?? options.MaxHeight ?? options.FillWidth ?? options.FillHeight;
                if (size is null)
                {
                    // 뷰어의 요청. 애니메이션이 재생되도록 원본 반환
                    return Task.FromResult<(string, string?, DateTime)>(
                        (image.Path, MimeTypes.GetMimeType(image.Path), image.DateModified));
                }

                var stillPath = extractor.GetStillImage(image.Path);
                var dimensions = inner.GetImageDimensions(stillPath);
                // image는 라이브러리의 데이터이므로 값을 바꾸지 않고 새로 생성.
                // options는 서버가 요청마다 새로 만들기 때문에 변경 가능
                options.Image = new ItemImageInfo
                {
                    Path = stillPath,
                    Type = image.Type,
                    DateModified = image.DateModified,
                    Width = dimensions.Width,
                    Height = dimensions.Height
                };
            }
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "정지 이미지 추출 실패: {Path}", image.Path);
        }

        return inner.ProcessImage(options);
    }

    // 브라우저가 플러그인 설치 전의 원본 응답을 최대 1년간 보관하므로 tag를 바꿔 새 주소로 요청하게 함
    public string GetImageCacheTag(BaseItem item, ItemImageInfo image)
        => ChangeTag(inner.GetImageCacheTag(item, image), image.Path);

    public string GetImageCacheTag(BaseItemDto item, ItemImageInfo image)
        => ChangeTag(inner.GetImageCacheTag(item, image), image.Path);

    // 챕터 이미지는 서버가 만든 JPEG이므로 대상 아님
    public string? GetImageCacheTag(string baseItemPath, DateTime imageDateModified)
        => inner.GetImageCacheTag(baseItemPath, imageDateModified);

    public string? GetImageCacheTag(BaseItemDto item, ChapterInfo image)
        => inner.GetImageCacheTag(item, image);

    public string? GetImageCacheTag(BaseItem item, ChapterInfo chapter)
        => inner.GetImageCacheTag(item, chapter);

    // 서버는 프로필 이미지를 항상 크기 없이 처리하므로 응답이 바뀌지 않음
    public string? GetImageCacheTag(User user) => inner.GetImageCacheTag(user);

    public ImageDimensions GetImageDimensions(string path) => inner.GetImageDimensions(path);

    public ImageDimensions GetImageDimensions(BaseItem item, ItemImageInfo info) => inner.GetImageDimensions(item, info);

    public string GetImageBlurHash(string path) => inner.GetImageBlurHash(path);

    public string GetImageBlurHash(string path, ImageDimensions imageDimensions)
        => inner.GetImageBlurHash(path, imageDimensions);

    public IReadOnlyCollection<ImageFormat> GetSupportedImageOutputFormats() => inner.GetSupportedImageOutputFormats();

    public void CreateImageCollage(ImageCollageOptions options, string? libraryName)
        => inner.CreateImageCollage(options, libraryName);

    private static bool IsTarget(string path)
        => Plugin.Instance?.Configuration.EnableStillThumbnails == true
            && (IsGif(path) || Path.GetExtension(path).Equals(".webp", StringComparison.OrdinalIgnoreCase));

    private static bool IsGif(string path)
        => Path.GetExtension(path).Equals(".gif", StringComparison.OrdinalIgnoreCase);

    private static string ChangeTag(string tag, string imagePath)
        => IsTarget(imagePath)
            ? (tag + Plugin.Instance!.Version).GetMD5().ToString("N", CultureInfo.InvariantCulture)
            : tag;
}
