using System;
using System.Globalization;
using System.IO;
using MediaBrowser.Common.Extensions;
using SkiaSharp;

namespace Jellyfin.Plugin.PhotoViewEnhance.Drawing;

/// <summary>
/// 애니메이션 이미지의 첫 프레임을 정지 WebP로 추출해 보관. 원본은 읽기만 함.
/// </summary>
public class StillFrameExtractor(string directory)
{
    /// <summary>정지 이미지의 경로를 반환. 보관된 파일이 없으면 추출.</summary>
    public string GetStillImage(string path)
    {
        // 원본이 바뀌면 수정 시각도 바뀌므로 새 이름으로 다시 추출됨
        var key = (path + File.GetLastWriteTimeUtc(path).Ticks).GetMD5();
        var target = Path.Combine(directory, key.ToString("N", CultureInfo.InvariantCulture) + ".webp");
        if (File.Exists(target))
        {
            return target;
        }

        using var bitmap = DecodeFirstFrame(path);
        Directory.CreateDirectory(directory);
        // 쓰는 도중의 파일을 다른 요청이 읽지 않도록 임시 이름으로 저장한 뒤 이름 변경
        var temporary = $"{target}.{Guid.NewGuid():N}.tmp";
        try
        {
            // Encode()나 SKCodec에 Stream을 전달하면 입출력 예외가 네이티브 코드를 통과하면서 서버가 종료됨.
            // 따라서 파일 입출력은 메모리를 거쳐 C# 코드에서만 수행. WebP의 품질 100은 무손실
            using (var data = bitmap.Encode(SKEncodedImageFormat.Webp, 100)
                ?? throw new InvalidDataException("정지 WebP 생성 실패"))
            using (var output = File.Create(temporary))
            {
                data.SaveTo(output);
            }

            File.Move(temporary, target);
        }
        catch (IOException) when (File.Exists(target))
        {
            // 같은 원본을 동시에 추출한 다른 요청이 먼저 저장한 경우
        }
        finally
        {
            File.Delete(temporary);
        }

        return target;
    }

    private static SKBitmap DecodeFirstFrame(string path)
    {
        using var data = SKData.CreateCopy(File.ReadAllBytes(path));
        using var codec = SKCodec.Create(data) ?? throw new InvalidDataException("이미지 판독 실패");

        var bitmap = new SKBitmap(codec.Info with { AlphaType = SKAlphaType.Premul });
        var result = codec.GetPixels(bitmap.Info, bitmap.GetPixels(), new SKCodecOptions(0));
        if (result != SKCodecResult.Success)
        {
            bitmap.Dispose();
            throw new InvalidDataException($"첫 프레임 decode 실패: {result}");
        }

        return codec.EncodedOrigin == SKEncodedOrigin.TopLeft ? bitmap : Rotate(bitmap, codec.EncodedOrigin);
    }

    // 추출 파일에는 회전 정보가 남지 않으므로 픽셀을 직접 회전
    private static SKBitmap Rotate(SKBitmap source, SKEncodedOrigin origin)
    {
        using (source)
        {
            int width = source.Width, height = source.Height;
            // 값의 순서: 새 x = a*x + b*y + c, 새 y = d*x + e*y + f
            var matrix = origin switch
            {
                SKEncodedOrigin.TopRight => new SKMatrix(-1, 0, width, 0, 1, 0, 0, 0, 1),
                SKEncodedOrigin.BottomRight => new SKMatrix(-1, 0, width, 0, -1, height, 0, 0, 1),
                SKEncodedOrigin.BottomLeft => new SKMatrix(1, 0, 0, 0, -1, height, 0, 0, 1),
                SKEncodedOrigin.LeftTop => new SKMatrix(0, 1, 0, 1, 0, 0, 0, 0, 1),
                SKEncodedOrigin.RightTop => new SKMatrix(0, -1, height, 1, 0, 0, 0, 0, 1),
                SKEncodedOrigin.RightBottom => new SKMatrix(0, -1, height, -1, 0, width, 0, 0, 1),
                SKEncodedOrigin.LeftBottom => new SKMatrix(0, 1, 0, -1, 0, width, 0, 0, 1),
                _ => SKMatrix.Identity
            };
            var size = matrix.MapRect(source.Info.Rect).Size.ToSizeI();

            var rotated = new SKBitmap(source.Info with { Width = size.Width, Height = size.Height });
            using var canvas = new SKCanvas(rotated);
            canvas.Clear(SKColors.Transparent);
            canvas.SetMatrix(matrix);
            canvas.DrawBitmap(source, 0, 0);
            return rotated;
        }
    }
}
