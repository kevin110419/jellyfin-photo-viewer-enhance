using System.IO;
using System.Linq;
using Jellyfin.Plugin.PhotoViewEnhance.Drawing;
using Jellyfin.Plugin.PhotoViewEnhance.Web;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Drawing;
using MediaBrowser.Controller.Plugins;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.PhotoViewEnhance;

/// <summary>
/// 서버 시작 시 플러그인의 서비스를 등록. 서버가 직접 생성하므로 매개변수 없는 생성자 필요.
/// </summary>
public class PluginServiceRegistrator : IPluginServiceRegistrator
{
    public void RegisterServices(IServiceCollection serviceCollection, IServerApplicationHost applicationHost)
    {
        // 서버의 등록이 끝난 뒤 호출되므로 기존 처리기를 찾을 수 있음.
        // 같은 interface를 다시 등록하면 서버는 마지막에 등록된 것을 사용
        var original = serviceCollection.Last(service => service.ServiceType == typeof(IImageProcessor)).ImplementationType!;
        serviceCollection.AddSingleton(original);
        serviceCollection.AddSingleton<IImageProcessor>(provider => new StillImageProcessor(
            (IImageProcessor)provider.GetRequiredService(original),
            new StillFrameExtractor(Path.Combine(
                provider.GetRequiredService<IApplicationPaths>().CachePath, "photo-view-enhance")),
            provider.GetRequiredService<ILogger<StillImageProcessor>>()));
        serviceCollection.AddSingleton<IStartupFilter, ScriptInjectionStartupFilter>();
    }
}
