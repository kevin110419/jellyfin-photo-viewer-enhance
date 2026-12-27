using Microsoft.AspNetCore.Mvc;

namespace Jellyfin.Plugin.PhotoViewEnhance.Web;

/// <summary>
/// index.html에 추가한 script가 사용하는 주소. 로그인 전에도 요청되므로 인증을 요구하지 않으며, 화면 표시용 설정값만 제공.
/// 플러그인이나 설정이 바뀌면 다음 화면부터 적용되도록 브라우저가 보관하지 않게 함.
/// </summary>
[ApiController]
[Route("PhotoViewEnhance")]
[ResponseCache(NoStore = true)]
public class ClientController : ControllerBase
{
    [HttpGet("client.js")]
    public FileStreamResult GetScript()
        => File(GetType().Assembly.GetManifestResourceStream($"{GetType().Namespace}.client.js")!, "text/javascript");

    [HttpGet("settings")]
    public object GetSettings()
    {
        var configuration = Plugin.Instance!.Configuration;
        return new
        {
            configuration.EnableTypeFilter,
            configuration.EnableListFileNames,
            configuration.EnableViewerFileNames,
            configuration.EnableViewerVideoPlayback,
            configuration.EnableViewerAnimationToggle
        };
    }
}
