using MediaBrowser.Controller;
using MediaBrowser.Controller.Plugins;
using Microsoft.Extensions.DependencyInjection;

namespace Jellyfin.Plugin.PhotoViewEnhance;

/// <summary>
/// 서버 시작 시 플러그인의 서비스를 등록. 서버가 직접 생성하므로 매개변수 없는 생성자 필요.
/// </summary>
public class PluginServiceRegistrator : IPluginServiceRegistrator
{
    // 1단계에는 등록할 서비스 없음
    public void RegisterServices(IServiceCollection serviceCollection, IServerApplicationHost applicationHost)
    {
    }
}
