using System;
using System.IO;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Net.Http.Headers;

namespace Jellyfin.Plugin.PhotoViewEnhance.Web;

/// <summary>
/// Web client의 index.html 응답에 client.js를 불러오는 script 한 줄을 추가. 설치된 파일은 수정하지 않음.
/// </summary>
public class ScriptInjectionStartupFilter : IStartupFilter
{
    // index.html이 있는 /web/ 기준의 상대 주소이므로 base URL이 있어도 동일하게 동작
    private static ReadOnlySpan<byte> Script => "<script defer src=\"../PhotoViewEnhance/client.js\"></script>"u8;

    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
    {
        app.Use(InjectScript);
        next(app);
    };

    private static async Task InjectScript(HttpContext context, RequestDelegate next)
    {
        var path = context.Request.Path.Value ?? string.Empty;
        if (!HttpMethods.IsGet(context.Request.Method)
            || !(path.EndsWith("/web/", StringComparison.OrdinalIgnoreCase)
                || path.EndsWith("/web/index.html", StringComparison.OrdinalIgnoreCase)))
        {
            await next(context);
            return;
        }

        // 압축된 응답, 일부만 담긴 응답, 본문이 없는 304 응답에는 추가할 수 없으므로 원인이 되는 요청 header 제거.
        // 304를 허용하면 브라우저가 플러그인 설치 전에 보관한 index.html을 계속 사용
        var requestHeaders = context.Request.Headers;
        requestHeaders.Remove(HeaderNames.AcceptEncoding);
        requestHeaders.Remove(HeaderNames.Range);
        requestHeaders.Remove(HeaderNames.IfNoneMatch);
        requestHeaders.Remove(HeaderNames.IfModifiedSince);

        var body = context.Response.Body;
        using var buffer = new MemoryStream();
        context.Response.Body = buffer;
        try
        {
            await next(context);
        }
        finally
        {
            context.Response.Body = body;
        }

        var html = buffer.GetBuffer().AsMemory(0, (int)buffer.Length);
        var position = html.Span.LastIndexOf("</body>"u8);
        if (position < 0)
        {
            // 추가할 위치가 없으면 원래 응답을 그대로 전송
            await body.WriteAsync(html);
            return;
        }

        context.Response.ContentLength = html.Length + Script.Length;
        context.Response.Headers.Remove(HeaderNames.ETag);
        context.Response.Headers.Remove(HeaderNames.LastModified);
        await body.WriteAsync(html[..position]);
        await body.WriteAsync(Script.ToArray());
        await body.WriteAsync(html[position..]);
    }
}
