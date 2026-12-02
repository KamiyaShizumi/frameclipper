// SPDX-License-Identifier: GPL-3.0-or-later

using System;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

internal static class Probe
{
    private const string Host = "frame-clipper.test";
    private const string Entry = "https://" + Host + "/index.html";
    private const string InlineHtml = "<body>webview2-check</body>";

    [STAThread]
    public static int Main(string[] args)
    {
        Console.OutputEncoding = new System.Text.UTF8Encoding(false);
        Console.SetError(new StreamWriter(Console.OpenStandardError(), Console.OutputEncoding) { AutoFlush = true });
        if (args.Length != 3)
        {
            Console.Error.WriteLine("Expected the Rust CLI path, the pinned media tools directory and the fixture dimensions.");
            return 2;
        }

        var root = AppDomain.CurrentDomain.BaseDirectory;
        var runtime = Path.Combine(root, "runtime");
        var temp = Path.Combine(root, "temp");
        var stopwatch = Stopwatch.StartNew();
        CoreWebView2Controller controller = null;
        string expectedReply = null;
        long transferStarted = 0;
        var requested = false;
        var result = 1;

        using (var form = new Form { Width = 960, Height = 720, Opacity = 0, ShowInTaskbar = false })
        using (var timeout = new Timer { Interval = 90000 })
        {
            timeout.Tick += delegate
            {
                Console.Error.WriteLine("WebView2 probe timed out.");
                form.Close();
            };
            form.Shown += async delegate
            {
                try
                {
                    var environment = await CoreWebView2Environment.CreateAsync(null, runtime);
                    if (!string.Equals(Path.GetFullPath(environment.UserDataFolder), runtime, StringComparison.OrdinalIgnoreCase))
                    {
                        throw new InvalidOperationException("WebView2 selected a different user data folder.");
                    }
                    controller = await environment.CreateCoreWebView2ControllerAsync(form.Handle);
                    controller.Bounds = form.ClientRectangle;
                    var webview = controller.CoreWebView2;
                    var inlineCheck = true;
                    var inlineUrl = "data:text/html;charset=utf-8;base64," +
                        Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(InlineHtml));
                    Console.WriteLine("runtime=" + environment.BrowserVersionString);
                    Console.WriteLine("sdk=" + typeof(CoreWebView2Environment).Assembly.GetName().Version);
                    Console.WriteLine("controller_ms=" + stopwatch.ElapsedMilliseconds);

                    webview.Settings.IsWebMessageEnabled = true;
                    webview.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs navigation)
                    {
                        navigation.Cancel = navigation.Uri != Entry && !(inlineCheck && navigation.Uri == inlineUrl);
                    };
                    webview.ProcessFailed += (sender, failed) => Console.Error.WriteLine(
                        "WebView2 process failure: " + failed.ProcessFailedKind + " / " + failed.Reason + " / " + failed.ExitCode);
                    webview.NewWindowRequested += (sender, window) => window.Handled = true;
                    webview.SetVirtualHostNameToFolderMapping(Host, Path.Combine(root, "www"), CoreWebView2HostResourceAccessKind.Deny);
                    webview.WebMessageReceived += async delegate(object sender, CoreWebView2WebMessageReceivedEventArgs message)
                    {
                        if (message.Source != Entry)
                        {
                            return;
                        }
                        try
                        {
                            var text = message.TryGetWebMessageAsString();
                            if (text == "request-preview" && !requested)
                            {
                                requested = true;
                                var started = stopwatch.ElapsedMilliseconds;
                                var preview = await Task.Run(() => ReadPreview(args[0], args[1], temp));
                                using (var sha256 = SHA256.Create())
                                {
                                    expectedReply = args[2] + " " + BitConverter.ToString(sha256.ComputeHash(preview)).Replace("-", "").ToLowerInvariant();
                                }
                                Console.WriteLine("backend_ms=" + (stopwatch.ElapsedMilliseconds - started));
                                Console.WriteLine("preview_bytes=" + preview.Length);
                                transferStarted = stopwatch.ElapsedMilliseconds;
                                using (var buffer = environment.CreateSharedBuffer((ulong)preview.Length))
                                {
                                    using (var stream = buffer.OpenStream())
                                    {
                                        stream.Write(preview, 0, preview.Length);
                                    }
                                    webview.PostSharedBufferToScript(buffer, CoreWebView2SharedBufferAccess.ReadOnly, null);
                                }
                            }
                            else if (expectedReply != null && text == expectedReply)
                            {
                                Console.WriteLine("browser_preview=" + text);
                                Console.WriteLine("transfer_and_decode_ms=" + (stopwatch.ElapsedMilliseconds - transferStarted));
                                Console.WriteLine("total_ms=" + stopwatch.ElapsedMilliseconds);
                                result = 0;
                                form.Close();
                            }
                            else if (text.StartsWith("error:", StringComparison.Ordinal))
                            {
                                throw new InvalidOperationException(text);
                            }
                        }
                        catch (Exception error)
                        {
                            Console.Error.WriteLine(error);
                            form.Close();
                        }
                    };
                    webview.NavigationCompleted += async delegate(object sender, CoreWebView2NavigationCompletedEventArgs navigation)
                    {
                        try
                        {
                            if (!navigation.IsSuccess)
                            {
                                throw new InvalidOperationException("Navigation to " + webview.Source + " failed: " + navigation.WebErrorStatus);
                            }
                            if (inlineCheck)
                            {
                                inlineCheck = false;
                                if (await webview.ExecuteScriptAsync("document.body.textContent === 'webview2-check'") != "true")
                                {
                                    throw new InvalidOperationException("The inline rendering check failed.");
                                }
                                webview.Navigate(Entry);
                                return;
                            }
                            await WaitForFrontend(webview);
                            Console.WriteLine("frontend_ms=" + stopwatch.ElapsedMilliseconds);
                            await webview.ExecuteScriptAsync(PreviewScript);
                        }
                        catch (Exception error)
                        {
                            Console.Error.WriteLine(error);
                            form.Close();
                        }
                    };
                    webview.NavigateToString(InlineHtml);
                }
                catch (Exception error)
                {
                    Console.Error.WriteLine(error);
                    form.Close();
                }
            };
            timeout.Start();
            Application.Run(form);
            if (controller != null)
            {
                controller.Close();
            }
        }
        return result;
    }

    private static async Task WaitForFrontend(CoreWebView2 webview)
    {
        for (var attempt = 0; attempt < 40; attempt++)
        {
            var mounted = await webview.ExecuteScriptAsync("Boolean(document.getElementById('root')?.firstElementChild)");
            if (mounted == "true")
            {
                return;
            }
            await Task.Delay(125);
        }
        throw new InvalidOperationException("The production React entry did not mount.");
    }

    private static byte[] ReadPreview(string backend, string tools, string temp)
    {
        var fixture = Path.Combine(temp, "fixture.mkv");
        var start = new ProcessStartInfo(backend, string.Format("preview-png \"{0}\" \"{1}\" 0 f:2 original", tools, fixture))
        {
            WorkingDirectory = temp,
            CreateNoWindow = true,
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        using (var child = Process.Start(start))
        using (var bytes = new MemoryStream())
        {
            var copy = child.StandardOutput.BaseStream.CopyToAsync(bytes);
            var errors = child.StandardError.ReadToEndAsync();
            if (!child.WaitForExit(45000))
            {
                child.Kill();
                child.WaitForExit();
                throw new TimeoutException("The Rust preview process timed out.");
            }
            copy.GetAwaiter().GetResult();
            if (child.ExitCode != 0)
            {
                throw new InvalidOperationException(errors.GetAwaiter().GetResult());
            }
            return bytes.ToArray();
        }
    }

    private const string PreviewScript = @"
        void (() => {
            chrome.webview.addEventListener('sharedbufferreceived', async (event) => {
                try {
                    const buffer = event.getBuffer();
                    let blob, digest;
                    try {
                        blob = new Blob([buffer], { type: 'image/png' });
                        digest = await crypto.subtle.digest('SHA-256', buffer);
                    } finally {
                        chrome.webview.releaseBuffer(buffer);
                    }
                    const url = URL.createObjectURL(blob);
                    try {
                        const image = new Image();
                        image.src = url;
                        await image.decode();
                        const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
                        chrome.webview.postMessage(`${image.naturalWidth}x${image.naturalHeight} ${hex}`);
                    } finally {
                        URL.revokeObjectURL(url);
                    }
                } catch (error) {
                    chrome.webview.postMessage(`error: ${error.message}`);
                }
            });
            chrome.webview.postMessage('request-preview');
        })();";
}
