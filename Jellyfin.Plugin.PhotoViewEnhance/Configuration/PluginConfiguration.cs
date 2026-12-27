using MediaBrowser.Model.Plugins;

namespace Jellyfin.Plugin.PhotoViewEnhance.Configuration;

/// <summary>
/// 설정값. 서버가 XML 파일로 저장하며, 파일이 없으면 아래의 기본값 사용.
/// </summary>
public class PluginConfiguration : BasePluginConfiguration
{
    /// <summary>정지 섬네일 사용 (R2, R3).</summary>
    public bool EnableStillThumbnails { get; set; } = true;

    /// <summary>유형 필터 사용 (R1).</summary>
    public bool EnableTypeFilter { get; set; } = true;

    /// <summary>목록 파일명 표시 (R4).</summary>
    public bool EnableListFileNames { get; set; } = true;

    /// <summary>뷰어 파일명 표시 (R5).</summary>
    public bool EnableViewerFileNames { get; set; } = true;

    /// <summary>뷰어 비디오 재생 (R8).</summary>
    public bool EnableViewerVideoPlayback { get; set; } = true;

    /// <summary>뷰어 움짤 재생/일시정지 (A8).</summary>
    public bool EnableViewerAnimationToggle { get; set; } = true;
}
