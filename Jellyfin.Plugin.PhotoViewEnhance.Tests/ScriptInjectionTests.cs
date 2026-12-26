using System.IO;
using System.Text;
using System.Threading.Tasks;
using Jellyfin.Plugin.PhotoViewEnhance.Web;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Jellyfin.Plugin.PhotoViewEnhance.Tests;

/// <summary>
/// script 추가 시험. 서버 대신 정해진 본문을 응답하는 pipeline 사용.
/// </summary>
public sealed class ScriptInjectionTests
{
    private const string Script = "<script defer src=\"../PhotoViewEnhance/client.js\"></script>";

    [Theory]
    [InlineData("/web/")]
    [InlineData("/web/index.html")]
    [InlineData("/jellyfin/web/")]
    [InlineData("/jellyfin/Web/Index.html")]
    public async Task AddsScriptOnceBeforeLastBodyEnd(string path)
    {
        // 앞쪽의 </body>는 다른 플러그인이 추가한 script 안의 문자열을 가정
        var (context, body) = await Send("GET", path, "<body>한글<script>'</body>'</script></body></html>");

        var expected = $"<body>한글<script>'</body>'</script>{Script}</body></html>";
        Assert.Equal(expected, body);
        Assert.Equal(Encoding.UTF8.GetByteCount(expected), context.Response.ContentLength);
        Assert.False(context.Response.Headers.ContainsKey("ETag"));
        Assert.False(context.Response.Headers.ContainsKey("Last-Modified"));
    }

    [Theory]
    [InlineData("Accept-Encoding")]
    [InlineData("Range")]
    [InlineData("If-None-Match")]
    [InlineData("If-Modified-Since")]
    public async Task RemovesHeadersThatPreventInjection(string name)
    {
        var (target, _) = await Send("GET", "/web/", "</body>");
        var (other, _) = await Send("GET", "/web/main.js", "</body>");

        Assert.False(target.Request.Headers.ContainsKey(name));
        Assert.True(other.Request.Headers.ContainsKey(name));
    }

    [Theory]
    [InlineData("HEAD", "/web/", "</body>")]
    [InlineData("GET", "/web/main.js", "</body>")]
    [InlineData("GET", "/web/ConfigurationPage", "</body>")]
    [InlineData("GET", "/web/", "본문의 끝 표시가 없는 응답")]
    [InlineData("GET", "/web/", "")]
    public async Task KeepsOtherResponses(string method, string path, string content)
    {
        var (context, body) = await Send(method, path, content);

        Assert.Equal(content, body);
        Assert.Equal("\"원본\"", context.Response.Headers.ETag);
    }

    private static async Task<(HttpContext Context, string Body)> Send(string method, string path, string content)
    {
        var app = new ApplicationBuilder(new ServiceCollection().BuildServiceProvider());
        new ScriptInjectionStartupFilter().Configure(inner => inner.Run(async context =>
        {
            context.Response.Headers.ETag = "\"원본\"";
            context.Response.Headers.LastModified = "Mon, 26 Oct 2026 21:19:35 GMT";
            context.Response.ContentLength = Encoding.UTF8.GetByteCount(content);
            await context.Response.WriteAsync(content);
        }))(app);

        using var output = new MemoryStream();
        var context = new DefaultHttpContext();
        context.Request.Method = method;
        context.Request.Path = path;
        foreach (var name in new[] { "Accept-Encoding", "Range", "If-None-Match", "If-Modified-Since" })
        {
            context.Request.Headers[name] = "값";
        }

        context.Response.Body = output;
        await app.Build()(context);
        return (context, Encoding.UTF8.GetString(output.ToArray()));
    }
}
