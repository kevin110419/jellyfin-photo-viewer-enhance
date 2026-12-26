using System;
using System.IO;

namespace Jellyfin.Plugin.PhotoViewEnhance.Drawing;

/// <summary>
/// 이미지를 decode하지 않고 파일 앞부분만 읽어 애니메이션 여부를 판별.
/// </summary>
public static class AnimatedImageDetector
{
    // 파일 구조: "RIFF"(4) + 파일 크기(4) + "WEBP"(4) + "VP8X"(4) + chunk 크기(4) + flag(1)
    private const int FlagOffset = 20;
    private const byte AnimationFlag = 0b0000_0010;

    public static bool IsAnimatedWebp(string path)
    {
        Span<byte> header = stackalloc byte[FlagOffset + 1];
        using var stream = File.OpenRead(path);
        return stream.ReadAtLeast(header, header.Length, throwOnEndOfStream: false) == header.Length
            && header[..4].SequenceEqual("RIFF"u8)
            && header[8..16].SequenceEqual("WEBPVP8X"u8)
            && (header[FlagOffset] & AnimationFlag) != 0;
    }
}
