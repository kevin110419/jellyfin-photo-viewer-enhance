using System;
using System.Collections.Generic;
using Jellyfin.Plugin.PhotoViewEnhance.Configuration;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Model.Serialization;

namespace Jellyfin.Plugin.PhotoViewEnhance;

/// <summary>
/// 플러그인 본체. 서버가 이름, GUID, 설정 화면을 읽는 진입점.
/// </summary>
public class Plugin : BasePlugin<PluginConfiguration>, IHasWebPages
{
    public Plugin(IApplicationPaths applicationPaths, IXmlSerializer xmlSerializer)
        : base(applicationPaths, xmlSerializer)
    {
        Instance = this;
    }

    /// <summary>현재 설정값과 버전을 읽기 위한 접근 지점. 서버가 플러그인을 생성하기 전에는 null.</summary>
    public static Plugin? Instance { get; private set; }

    public override string Name => "Photo View Enhance";

    // 서버가 플러그인을 구분하는 값이므로 배포 후 변경 불가. configPage.html의 pluginId와 동일해야 함
    public override Guid Id => new("12ffe9b7-8f7a-4357-b687-3f8e0b162142");

    public IEnumerable<PluginPageInfo> GetPages() =>
    [
        new PluginPageInfo
        {
            Name = Name,
            EmbeddedResourcePath = $"{GetType().Namespace}.Configuration.configPage.html"
        }
    ];
}
