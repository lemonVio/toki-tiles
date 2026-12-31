using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class TilesWindow : Form
{
    [StructLayout(LayoutKind.Sequential)]
    struct MARGINS
    {
        public int Left, Right, Top, Bottom;
    }

    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    static extern bool IsZoomed(IntPtr hwnd);

    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    [DllImport("dwmapi.dll")]
    static extern int DwmExtendFrameIntoClientArea(IntPtr window, ref MARGINS margins);

    [DllImport("user32.dll")]
    static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int w, int h, uint flags);

    readonly string statePath;
    bool clientTitle;
    int clientTitleHeight;
    bool restoringBounds;
    bool isDark = true;
    bool lastMaximized;
    Color currentBg = Color.FromArgb(0x0d, 0x1e, 0x22);
    Rectangle fullBounds;
    int compactHeight, compactWidth, expandedHeight;
    Timer resizeTimer;
    int animStartTop, animStartH, animTargetTop, animTargetH;
    const int CompactWidth = 1040, CompactHeight = 420;
    readonly System.Diagnostics.Stopwatch resizeClock = new System.Diagnostics.Stopwatch();

    [DllImport("user32.dll")]
    static extern bool SystemParametersInfo(uint action, uint param, out int value, uint flags);

    WebView2 view;

    protected override void SetBoundsCore(int x, int y, int width, int height, BoundsSpecified specified)
    {
        // Windows has already restored the outer rectangle. WinForms converts
        // the saved client size back to a window size with a second caption.
        if (restoringBounds && WindowState == FormWindowState.Normal &&
            width == Width && height == Height + clientTitleHeight)
            height = Height;
        base.SetBoundsCore(x, y, width, height, specified);
    }

    protected override void WndProc(ref Message m)
    {
        const int WM_WINDOWPOSCHANGED = 0x47, WM_NCCALCSIZE = 0x83;
        if (clientTitle && m.Msg == WM_WINDOWPOSCHANGED && lastMaximized && !IsZoomed(m.HWnd))
        {
            restoringBounds = true;
            try { base.WndProc(ref m); }
            finally { restoringBounds = false; }
            return;
        }
        // Keep the system resize frame and place the title inside the WebView.
        if (clientTitle && m.Msg == WM_NCCALCSIZE && m.WParam != IntPtr.Zero)
        {
            int top = Marshal.ReadInt32(m.LParam, 4);
            int left = Marshal.ReadInt32(m.LParam);
            base.WndProc(ref m);
            int frame = Marshal.ReadInt32(m.LParam) - left;
            // WindowState still reports the previous state during this message.
            bool maximized = IsZoomed(m.HWnd);
            if (!maximized) clientTitleHeight = Marshal.ReadInt32(m.LParam, 4) - top;
            Marshal.WriteInt32(m.LParam, 4, top + (maximized ? frame : 0));
            m.Result = IntPtr.Zero;
            return;
        }
        base.WndProc(ref m);
    }

    void ApplyDwmFrame()
    {
        if (SystemInformation.HighContrast || !IsHandleCreated) return;
        try
        {
            int corner = 2; // DWMWCP_ROUND
            DwmSetWindowAttribute(Handle, 33, ref corner, 4);
            var margins = new MARGINS { Left = 0, Right = 0, Top = 1, Bottom = 0 };
            DwmExtendFrameIntoClientArea(Handle, ref margins);
        }
        catch { /* older Windows */ }
    }

    void SetCaption(Color color, bool dark)
    {
        currentBg = color;
        isDark = dark;
        BackColor = color;
        if (view != null) view.DefaultBackgroundColor = color;
        if (SystemInformation.HighContrast || !IsHandleCreated) return;
        try
        {
            int mode = dark ? 1 : 0;
            int caption = ColorTranslator.ToWin32(color);
            int text = ColorTranslator.ToWin32(dark ? Color.WhiteSmoke : Color.FromArgb(32, 39, 52));
            Color borderColor = dark
                ? Color.FromArgb(Math.Min(255, color.R + 18), Math.Min(255, color.G + 20), Math.Min(255, color.B + 24))
                : Color.FromArgb(Math.Max(0, color.R - 20), Math.Max(0, color.G - 20), Math.Max(0, color.B - 18));
            int border = ColorTranslator.ToWin32(borderColor);
            DwmSetWindowAttribute(Handle, 34, ref border, 4);
            DwmSetWindowAttribute(Handle, 20, ref mode, 4);
            DwmSetWindowAttribute(Handle, 35, ref caption, 4);
            DwmSetWindowAttribute(Handle, 36, ref text, 4);
        }
        catch { /* older Windows */ }
    }

    void SyncMaximizedState(bool force = false)
    {
        bool maximized = WindowState == FormWindowState.Maximized;
        if (!force && maximized == lastMaximized) return;
        lastMaximized = maximized;
        try
        {
            view?.CoreWebView2?.PostWebMessageAsString(maximized ? "maximized:1" : "maximized:0");
        }
        catch { /* WebView not ready */ }
    }

    void AnimateHeightTo(int targetTop, int targetH)
    {
        if (resizeTimer == null)
        {
            resizeTimer = new Timer { Interval = 15 };
            resizeTimer.Tick += (s, e) =>
            {
                double t = resizeClock.Elapsed.TotalMilliseconds / 230.0;
                if (t >= 1 || WindowState != FormWindowState.Normal)
                {
                    resizeTimer.Stop();
                    if (WindowState == FormWindowState.Normal)
                        Bounds = new Rectangle(Left, animTargetTop, Width, animTargetH);
                    return;
                }
                double ease = 1.0 - Math.Pow(1.0 - t, 3.0);
                int h = (int)Math.Round(animStartH + (animTargetH - animStartH) * ease);
                int y = (int)Math.Round(animStartTop + (animTargetTop - animStartTop) * ease);
                Bounds = new Rectangle(Left, y, Width, h);
            };
        }
        resizeTimer.Stop();
        animStartTop = Top;
        animStartH = Height;
        animTargetTop = targetTop;
        animTargetH = targetH;
        const uint SPI_GETCLIENTAREAANIMATION = 0x1042;
        if ((SystemParametersInfo(SPI_GETCLIENTAREAANIMATION, 0, out int enabled, 0) && enabled == 0) ||
            (Math.Abs(targetH - Height) < 4 && Math.Abs(targetTop - Top) < 4))
        {
            Bounds = new Rectangle(Left, targetTop, Width, targetH);
            return;
        }
        resizeClock.Restart();
        resizeTimer.Start();
    }

    void SetInsights(bool expand)
    {
        if (WindowState != FormWindowState.Normal) return;
        var area = Screen.FromControl(this).WorkingArea;
        float scale;
        using (var g = CreateGraphics()) scale = g.DpiX / 96f;
        if (expand)
        {
            compactHeight = (resizeTimer != null && resizeTimer.Enabled) ? animTargetH : Height;
            compactWidth = Width;
            int minExpanded = Math.Min(area.Height, (int)(705 * scale));
            if (Height < minExpanded)
            {
                int targetTop = Top + minExpanded > area.Bottom ? Math.Max(area.Top, area.Bottom - minExpanded) : Top;
                expandedHeight = minExpanded;
                AnimateHeightTo(targetTop, minExpanded);
            }
            else expandedHeight = 0;
        }
        else
        {
            // A tall restored window can open Insights without an explicit expand request.
            // Return to the previous compact height, or the launch aspect ratio after resizing.
            int curH = (resizeTimer != null && resizeTimer.Enabled) ? animTargetH : Height;
            bool restore = expandedHeight > 0 && Math.Abs(curH - expandedHeight) < 16
                && Width == compactWidth && compactHeight >= MinimumSize.Height;
            int compact = restore ? compactHeight : Math.Max(MinimumSize.Height,
                Math.Min((int)(650 * scale), (int)Math.Round(Width * (double)CompactHeight / CompactWidth)));
            if (compact < curH)
            {
                int targetTop = Math.Min(Top, Math.Max(area.Top, area.Bottom - compact));
                AnimateHeightTo(targetTop, compact);
            }
            expandedHeight = 0;
        }
    }

    void SaveWindowState()
    {
        try
        {
            var main = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            int saveH = main.Height;
            if (expandedHeight > 0 && WindowState == FormWindowState.Normal && compactHeight >= MinimumSize.Height)
            {
                int effectiveH = (resizeTimer != null && resizeTimer.Enabled) ? animTargetH : Height;
                if (Math.Abs(effectiveH - expandedHeight) < 16) saveH = compactHeight;
            }
            string bgHex = $"#{currentBg.R:x2}{currentBg.G:x2}{currentBg.B:x2}";
            string json = string.Format(
                "{{\"bg\":\"{0}\",\"dark\":{1},\"mainX\":{2},\"mainY\":{3},\"mainW\":{4},\"mainH\":{5}}}",
                bgHex, isDark ? "true" : "false", main.X, main.Y, main.Width, saveH);
            Directory.CreateDirectory(Path.GetDirectoryName(statePath));
            File.WriteAllText(statePath, json);
        }
        catch { /* ignore persistence errors */ }
    }

    static int? ReadInt(string json, string key)
    {
        var m = Regex.Match(json, "\"" + key + "\"\\s*:\\s*(-?\\d+)");
        int v;
        return m.Success && int.TryParse(m.Groups[1].Value, out v) ? v : (int?)null;
    }

    static bool? ReadBool(string json, string key)
    {
        var m = Regex.Match(json, "\"" + key + "\"\\s*:\\s*(true|false)");
        return m.Success ? m.Groups[1].Value == "true" : (bool?)null;
    }

    static bool IsRectVisible(Rectangle r)
    {
        if (r.Width < 300 || r.Height < 200) return false;
        foreach (var s in Screen.AllScreens)
        {
            var overlap = Rectangle.Intersect(s.WorkingArea, r);
            if (overlap.Width >= 120 && overlap.Height >= 80) return true;
        }
        return false;
    }

    void LoadWindowState()
    {
        try
        {
            if (!File.Exists(statePath)) return;
            string json = File.ReadAllText(statePath);
            var bgMatch = Regex.Match(json, "\"bg\"\\s*:\\s*\"(#[0-9a-fA-F]{6})\"");
            if (bgMatch.Success) currentBg = ColorTranslator.FromHtml(bgMatch.Groups[1].Value);
            var d = ReadBool(json, "dark");
            if (d.HasValue) isDark = d.Value;
            var mx = ReadInt(json, "mainX");
            var my = ReadInt(json, "mainY");
            var mw = ReadInt(json, "mainW");
            var mh = ReadInt(json, "mainH");
            if (mx.HasValue && my.HasValue && mw.HasValue && mh.HasValue)
            {
                var r = new Rectangle(mx.Value, my.Value, mw.Value, mh.Value);
                if (IsRectVisible(r)) fullBounds = r;
            }
        }
        catch { /* ignore invalid state */ }
    }

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length != 2 || !Regex.IsMatch(args[0], @"^http://127\.0\.0\.1:\d+/$")) return 1;
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        using (var window = new TilesWindow(args[0], args[1]))
            Application.Run(window);
        return Environment.ExitCode;
    }

    TilesWindow(string url, string profile)
    {
        statePath = Path.Combine(profile, "toki-window.json");
        LoadWindowState();

        Text = "toki-tiles";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.Manual;
        var area = Screen.FromPoint(Cursor.Position).WorkingArea;
        using (var g = Graphics.FromHwnd(IntPtr.Zero))
        {
            var scale = g.DpiX / 96f;
            int w = Math.Min((int)(CompactWidth * scale), (int)(area.Width * .94));
            int h = Math.Min((int)(CompactHeight * scale), (int)(area.Height * .94));
            MinimumSize = new Size(Math.Min(w, (int)(740 * scale)), Math.Min(h, (int)(420 * scale)));
            if (IsRectVisible(fullBounds))
            {
                int cw = Math.Max(MinimumSize.Width, fullBounds.Width);
                int ch = Math.Max(MinimumSize.Height, fullBounds.Height);
                Bounds = new Rectangle(fullBounds.X, fullBounds.Y, cw, ch);
            }
            else
            {
                Bounds = new Rectangle(area.Left + (area.Width - w) / 2, area.Top + (area.Height - h) / 2, w, h);
                fullBounds = Bounds;
            }
        }

        BackColor = currentBg;
        view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = currentBg };
        Controls.Add(view);
        Resize += (s, e) => SyncMaximizedState();
        FormClosing += (s, e) => { resizeTimer?.Stop(); SaveWindowState(); };
        Shown += async (sender, args) =>
        {
            try
            {
                SetCaption(currentBg, isDark);
                ApplyDwmFrame();
                var options = new CoreWebView2EnvironmentOptions { AreBrowserExtensionsEnabled = false };
                var env = await CoreWebView2Environment.CreateAsync(null, profile, options);
                await view.EnsureCoreWebView2Async(env);
                view.AllowExternalDrop = false;
                var web = view.CoreWebView2;
                web.Settings.IsStatusBarEnabled = false;
                web.Settings.IsGeneralAutofillEnabled = false;
                web.Settings.IsPasswordAutosaveEnabled = false;
                web.Settings.AreDefaultContextMenusEnabled = false;
                web.NewWindowRequested += (s, e) => e.Handled = true;
                web.NavigationStarting += (s, e) => e.Cancel = e.Uri != url;
                web.NavigationCompleted += (s, e) => SyncMaximizedState(true);
                if (!SystemInformation.HighContrast)
                {
                    try
                    {
                        web.Settings.IsNonClientRegionSupportEnabled = true;
                        await web.AddScriptToExecuteOnDocumentCreatedAsync("window.tokiDesktop = true;");
                        clientTitle = true;
                        SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, 0x37);
                        ApplyDwmFrame();
                    }
                    catch (NotImplementedException) { /* use native caption on older runtimes */ }
                }
                string lastTheme = null;
                web.WebMessageReceived += (s, e) =>
                {
                    if (e.Source != url) return;
                    var message = e.WebMessageAsJson;
                    if (clientTitle)
                    {
                        switch (message)
                        {
                            case "\"close\"": BeginInvoke(new Action(Close)); return;
                            case "\"minimize\"": WindowState = FormWindowState.Minimized; return;
                            case "\"maximize\"":
                                WindowState = WindowState == FormWindowState.Maximized ?
                                    FormWindowState.Normal : FormWindowState.Maximized;
                                return;
                            case "\"expandInsights\"": SetInsights(true); return;
                            case "\"collapseInsights\"": SetInsights(false); return;
                        }
                    }
                    if (!Regex.IsMatch(message, "^\"#[0-9a-fA-F]{6}:(dark|light)\"$")) return;
                    if (message == lastTheme) return;
                    lastTheme = message;
                    var color = ColorTranslator.FromHtml(message.Substring(1, 7));
                    SetCaption(color, message.Contains("dark"));
                    SaveWindowState();
                };
                web.Navigate(url);
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine(ex);
                if (IsDisposed) return;
                Environment.ExitCode = 2;
                Close();
            }
        };
    }
}
