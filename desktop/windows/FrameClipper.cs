// SPDX-License-Identifier: GPL-3.0-or-later

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

internal sealed class FrameClipper : Form
{
    private const string Host = "frame-clipper.test";
    private const string Entry = "https://" + Host + "/index.html";
    private const string Developer = "https://github.com/KamiyaShizumi";
    private const int MaxHeader = 16 * 1024 * 1024;
    private const int MaxPreview = 72 * 1024 * 1024;
    private const int TransferChunkBytes = 128 * 1024;
    private static readonly Encoding Utf8 = new UTF8Encoding(false, true);
    private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = MaxHeader };
    private readonly string root;
    private readonly string verificationFixture;
    private readonly bool verifyDark;
    private readonly HashSet<string> pending = new HashSet<string>();
    private Process media;
    private StreamWriter mediaInput;
    private CoreWebView2Environment environment;
    private CoreWebView2Controller controller;
    private string temp;
    private volatile bool closing;
    private bool mediaStopped;
    private int exitCode;

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    [STAThread]
    private static int Main(string[] args)
    {
        var compact = args.Length == 3 && args[2] == "--compact";
        var verify = (args.Length == 2 || compact) && args[0] == "--verify";
        if (args.Length != 0 && !verify) return 2;
        try
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            var root = AppDomain.CurrentDomain.BaseDirectory;
            var data = ControlledDirectory(root, "data");
            var instancePath = Path.Combine(data, "instance.lock");
            RejectRedirect(instancePath);
            using (new FileStream(instancePath, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None))
            using (var window = new FrameClipper(root, verify ? Path.GetFullPath(args[1]) : null, compact))
            {
                Application.Run(window);
                return window.exitCode;
            }
        }
        catch (Exception error)
        {
            ReportStartup(error, verify);
            return 1;
        }
    }

    private FrameClipper(string root, string verificationFixture, bool compact)
    {
        this.root = root;
        this.verificationFixture = verificationFixture;
        verifyDark = compact;
        exitCode = verificationFixture == null ? 0 : 1;
        Text = "Frame Clipper";
        ClientSize = compact ? new Size(780, 620) : new Size(1240, 780);
        MinimumSize = new Size(740, 540);
        StartPosition = FormStartPosition.CenterScreen;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        AllowDrop = false;
        if (verificationFixture != null) { Opacity = 0; ShowInTaskbar = false; }
    }

    protected override async void OnShown(EventArgs e)
    {
        base.OnShown(e);
        try
        {
            UpdateSystemAppearance();
            temp = ControlledDirectory(root, "temp");
            var data = ControlledDirectory(root, "data");
            RejectRedirect(Path.Combine(data, "settings.json"));
            var runtime = ControlledDirectory(root, "runtime");
            var www = ControlledDirectory(root, "www");
            Environment.SetEnvironmentVariable("TEMP", temp);
            Environment.SetEnvironmentVariable("TMP", temp);
            Environment.SetEnvironmentVariable("TMPDIR", temp);
            StartMedia();

            environment = await CoreWebView2Environment.CreateAsync(null, runtime);
            if (closing) return;
            if (!String.Equals(Path.GetFullPath(environment.UserDataFolder), runtime, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("The WebView2 data folder is outside the configured path.");
            controller = await environment.CreateCoreWebView2ControllerAsync(Handle);
            if (closing) { controller.Close(); return; }
            controller.Bounds = ClientRectangle;
            var view = controller.CoreWebView2;
            view.Profile.PreferredColorScheme = CoreWebView2PreferredColorScheme.Auto;
            controller.DefaultBackgroundColor = BackColor;
            view.Settings.AreHostObjectsAllowed = false;
            view.Settings.AreDevToolsEnabled = false;
            view.Settings.AreDefaultContextMenusEnabled = false;
            view.Settings.AreDefaultScriptDialogsEnabled = false;
            view.Settings.IsStatusBarEnabled = false;
            view.Settings.IsZoomControlEnabled = false;
            view.NavigationStarting += (sender, args) => args.Cancel = args.Uri != Entry;
            view.FrameNavigationStarting += (sender, args) => args.Cancel = true;
            view.PermissionRequested += (sender, args) => args.State = CoreWebView2PermissionState.Deny;
            view.DownloadStarting += (sender, args) => args.Cancel = true;
            view.NewWindowRequested += (sender, args) =>
            {
                args.Handled = true;
                if (args.IsUserInitiated && args.Uri == Developer)
                    Process.Start(new ProcessStartInfo(Developer) { UseShellExecute = true });
            };
            view.SetVirtualHostNameToFolderMapping(Host, www, CoreWebView2HostResourceAccessKind.Deny);
            view.WebMessageReceived += (sender, args) =>
            {
                if (args.Source == Entry && view.Source == Entry) Accept(args.WebMessageAsJson);
            };
            await view.AddScriptToExecuteOnDocumentCreatedAsync("if (location.href === '" + Entry + "') { " +
                "window.__FRAME_CLIPPER_HOST__ = Object.freeze({protocol_version:1,bridge:'webview2-v1'}); }");
            view.NavigationCompleted += ValidateNavigation;
            view.Navigate(Entry);
        }
        catch (Exception error) { if (!closing) Abort(error); }
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        if (controller != null && !closing) controller.Bounds = ClientRectangle;
    }

    protected override void WndProc(ref Message message)
    {
        base.WndProc(ref message);
        if ((message.Msg == 0x001A || message.Msg == 0x031A) && IsHandleCreated && !closing)
            UpdateSystemAppearance();
    }

    private void UpdateSystemAppearance()
    {
        var mode = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
            "AppsUseLightTheme", 1);
        var dark = !SystemInformation.HighContrast && Object.Equals(mode, 0);
        BackColor = SystemInformation.HighContrast ? SystemColors.Window :
            dark ? Color.FromArgb(16, 26, 36) : Color.FromArgb(229, 238, 244);
        if (controller != null) controller.DefaultBackgroundColor = BackColor;
        var flag = dark ? 1 : 0;
        DwmSetWindowAttribute(Handle, 20, ref flag, sizeof(int));
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        closing = true;
        if (controller != null) controller.Close();
        if (media != null)
        {
            try
            {
                mediaInput.Close();
                media.StandardOutput.BaseStream.Close();
                if (!media.WaitForExit(2500)) media.Kill();
            }
            catch (InvalidOperationException) { }
            catch (IOException) { }
            finally { media.Dispose(); }
        }
        base.OnFormClosed(e);
    }

    private static string ControlledDirectory(string root, string name)
    {
        var path = Path.Combine(root, name);
        RejectRedirect(path);
        Directory.CreateDirectory(path);
        RejectRedirect(path);
        return path;
    }

    private static void RejectRedirect(string path)
    {
        try
        {
            if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                throw new IOException("An application path redirects outside its managed location: " + path);
        }
        catch (FileNotFoundException) { }
        catch (DirectoryNotFoundException) { }
    }

    private void StartMedia()
    {
        var toolDir = ControlledDirectory(root, "bin");
        var start = new ProcessStartInfo(Path.Combine(root, "FrameClipper.Media.exe"), "desktop-service \"" + toolDir + "\"")
        {
            WorkingDirectory = temp,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        media = Process.Start(start);
        mediaInput = new StreamWriter(media.StandardInput.BaseStream, Utf8);
        var diagnostic = media.StandardError.ReadToEndAsync();
        var output = media.StandardOutput.BaseStream;
        Task.Run(() => ReadMedia(output, diagnostic));
    }

    private void ReadMedia(Stream output, Task<string> diagnostic)
    {
        try
        {
            using (var reader = new BinaryReader(output, Utf8))
            {
                var parser = new JavaScriptSerializer { MaxJsonLength = MaxHeader };
                var chunk = new byte[TransferChunkBytes];
                while (true)
                {
                    int length = reader.ReadInt32();
                    if (length <= 0 || length > MaxHeader) throw new IOException("Invalid media reply header.");
                    var header = reader.ReadBytes(length);
                    if (header.Length != length) throw new EndOfStreamException();
                    var packet = parser.Deserialize<Dictionary<string, object>>(Utf8.GetString(header));
                    var reply = (Dictionary<string, object>)packet["reply"];
                    var meta = packet["preview"] as Dictionary<string, object>;
                    if (closing) break;
                    if (meta == null)
                    {
                        Invoke(new Action(() => Deliver(reply, null, null)));
                    }
                    else
                    {
                        var transfer = (Task)Invoke(new Func<Task>(() => ReadPreview(output, reply, meta, chunk)));
                        transfer.GetAwaiter().GetResult();
                    }
                }
            }
        }
        catch (Exception error)
        {
            if (closing || !IsHandleCreated) return;
            try { BeginInvoke(new Action(() => MediaFailed(diagnostic.Status == TaskStatus.RanToCompletion ? diagnostic.Result : error.Message))); }
            catch (InvalidOperationException) { }
        }
    }

    private async Task ReadPreview(Stream output, Dictionary<string, object> reply, Dictionary<string, object> meta, byte[] chunk)
    {
        var length = Convert.ToInt32(meta["byte_length"]);
        if (length <= 0 || length > MaxPreview) throw new IOException("Invalid media payload size.");
        var id = (string)reply["rpc_id"];
        CoreWebView2SharedBuffer buffer = null;
        Stream destination = null;
        try
        {
            if (!closing && pending.Contains(id))
            {
                try
                {
                    buffer = environment.CreateSharedBuffer((ulong)length);
                    destination = buffer.OpenStream();
                }
                catch (System.Runtime.InteropServices.COMException) { }
            }
            var remaining = length;
            while (remaining > 0 && !closing)
            {
                // The pipe read yields to the message pump. The WebView stream stays on the UI thread.
                var count = await output.ReadAsync(chunk, 0, Math.Min(chunk.Length, remaining));
                if (count == 0) throw new EndOfStreamException();
                if (destination != null && !closing)
                {
                    try { destination.Write(chunk, 0, count); }
                    catch (System.Runtime.InteropServices.COMException) { destination.Dispose(); destination = null; }
                }
                remaining -= count;
            }
            if (closing) return;
            if (destination != null) Deliver(reply, meta, buffer);
            else if (pending.Remove(id)) SendError(id, "host_error");
        }
        finally
        {
            if (destination != null) destination.Dispose();
            if (buffer != null) buffer.Dispose();
        }
    }

    private void Accept(string raw)
    {
        if (raw.Length > 16000 || Utf8.GetByteCount(raw) >= 64 * 1024) return;
        Dictionary<string, object> request;
        try { request = json.Deserialize<Dictionary<string, object>>(raw); }
        catch (ArgumentException) { return; }
        catch (InvalidOperationException) { return; }
        object kind, version, method, identity, payload;
        if (request == null || !request.TryGetValue("kind", out kind) || !Object.Equals(kind, "rpc_request")
            || !request.TryGetValue("protocol_version", out version) || !Object.Equals(version, 1)
            || !request.TryGetValue("method", out method) || !(method is string)
            || !request.TryGetValue("payload", out payload) || !(payload is Dictionary<string, object>)
            || !request.TryGetValue("rpc_id", out identity) || !(identity is string)) return;
        var id = (string)identity;
        if (id.Length == 0 || id.Length > 128) return;
        var isCancel = Object.Equals(method, "cancelPreview") || Object.Equals(method, "cancelMediaOperation");
        if (!isCancel && !pending.Add(id)) return;
        try
        {
            if (mediaStopped) throw new IOException("Media service has stopped.");
            mediaInput.WriteLine(raw.Replace("\r", "").Replace("\n", ""));
            mediaInput.Flush();
        }
        catch (IOException) { MediaFailed(null); }
        catch (InvalidOperationException) { MediaFailed(null); }
    }

    private void Deliver(Dictionary<string, object> reply, Dictionary<string, object> meta, CoreWebView2SharedBuffer buffer)
    {
        if (closing || controller == null || controller.CoreWebView2.Source != Entry) return;
        var id = (string)reply["rpc_id"];
        var progress = Object.Equals(reply["kind"], "rpc_progress");
        if (!(progress ? pending.Contains(id) : pending.Remove(id))) return;
        var view = controller.CoreWebView2;
        try
        {
            if (buffer != null) view.PostSharedBufferToScript(buffer, CoreWebView2SharedBufferAccess.ReadOnly, json.Serialize(meta));
            view.PostWebMessageAsJson(json.Serialize(reply));
        }
        catch (COMException) { if (pending.Remove(id) || !progress) SendError(id, "host_error"); }
    }

    private void MediaFailed(string diagnostic)
    {
        if (closing) return;
        mediaStopped = true;
        if (verificationFixture != null && !String.IsNullOrWhiteSpace(diagnostic)) Console.Error.WriteLine(diagnostic);
        foreach (var id in pending) SendError(id, "host_unavailable");
        pending.Clear();
    }

    private void SendError(string id, string code)
    {
        if (controller != null && controller.CoreWebView2.Source == Entry)
            controller.CoreWebView2.PostWebMessageAsJson(json.Serialize(new {
                protocol_version = 1, kind = "rpc_response", rpc_id = id, ok = false, error = new { code }
            }));
    }

    private async void ValidateNavigation(object sender, CoreWebView2NavigationCompletedEventArgs args)
    {
        try
        {
            if (!args.IsSuccess) throw new InvalidOperationException("The local interface failed to load: " + args.WebErrorStatus);
            if (verificationFixture == null) return;
            var view = controller.CoreWebView2;
            var script = File.ReadAllText(Path.Combine(root, "temp", "verify.js"), Utf8);
            var scheme = verifyDark ? "dark" : "light";
            await view.CallDevToolsProtocolMethodAsync("Emulation.setEmulatedMedia", json.Serialize(new {
                features = new[] { new { name = "prefers-color-scheme", value = scheme } }
            }));
            await view.ExecuteScriptAsync("window.__frameClipperExpectedScheme = " + json.Serialize(scheme));
            await view.ExecuteScriptAsync("window.__frameClipperFixture = " + json.Serialize(verificationFixture));
            await view.ExecuteScriptAsync(script);
            for (var second = 0; second < 90 && !closing; second++)
            {
                var result = await view.ExecuteScriptAsync("window.__frameClipperVerification ?? null");
                if (result != "null")
                {
                    var data = json.Deserialize<Dictionary<string, object>>(result);
                    File.WriteAllText(Path.Combine(temp, "verification.json"), result, Utf8);
                    exitCode = Object.Equals(data["ok"], true) ? 0 : 1;
                    Close();
                    return;
                }
                await Task.Delay(1000);
            }
            throw new TimeoutException("The desktop verification did not complete.");
        }
        catch (Exception error) { if (!closing) Abort(error); }
    }

    private void Abort(Exception error)
    {
        exitCode = 1;
        ReportStartup(error, verificationFixture != null);
        Close();
    }

    private static void ReportStartup(Exception error, bool verify)
    {
        if (verify) { Console.Error.WriteLine(error); return; }
        var title = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "zh"
            ? "Frame Clipper 无法启动" : "Frame Clipper could not start";
        MessageBox.Show(error.Message, title, MessageBoxButtons.OK, MessageBoxIcon.Error);
    }
}
