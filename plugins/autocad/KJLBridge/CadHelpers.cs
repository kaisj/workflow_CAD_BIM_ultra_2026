using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.Colors;
using Autodesk.AutoCAD.DatabaseServices;
using AcadApp = Autodesk.AutoCAD.ApplicationServices.Core.Application;

namespace KJLBridge;

/// <summary>Shared helpers: timing, JSON scalars, wildcards, handles, layers.</summary>
public static class CadHelpers
{
    public static readonly int CurrentProcessId = ResolveCurrentProcessId();
    private static readonly DateTime UnixEpochUtc = new(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);

    private static int ResolveCurrentProcessId()
    {
        try { return Process.GetCurrentProcess().Id; }
        catch { return 0; }
    }

    public static long GetTickCount64()
    {
#if NETFRAMEWORK
        return (Stopwatch.GetTimestamp() * 1000L) / Stopwatch.Frequency;
#else
        return Environment.TickCount64;
#endif
    }

    public static int Clamp(int value, int min, int max)
    {
        if (value < min) return min;
        if (value > max) return max;
        return value;
    }

    public static bool IsFinite(double value) => !double.IsNaN(value) && !double.IsInfinity(value);

    public static long GetUnixTimeMilliseconds()
    {
#if NET45
        return (long)(DateTime.UtcNow - UnixEpochUtc).TotalMilliseconds;
#else
        return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
#endif
    }

    public static TaskCompletionSource<T> CreateAsyncTcs<T>()
    {
#if NET45
        return new TaskCompletionSource<T>();
#else
        return new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
#endif
    }

    public static T[] EmptyArray<T>()
    {
#if NET45
        return EmptyArrayHolder<T>.Value;
#else
        return Array.Empty<T>();
#endif
    }

#if NET45
    private static class EmptyArrayHolder<T>
    {
        internal static readonly T[] Value = new T[0];
    }
#endif

    public static string NormalizePathKey(string? path)
    {
        if (string.IsNullOrWhiteSpace(path)) return "";
        try
        {
            return Path.GetFullPath(path.Trim()).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)
                .ToLowerInvariant();
        }
        catch { return path.Trim().ToLowerInvariant(); }
    }

    public static bool TryResolveHandle(Database db, string handleStr, out ObjectId objectId)
    {
        objectId = ObjectId.Null;
        if (string.IsNullOrWhiteSpace(handleStr)) return false;
        if (!long.TryParse(handleStr.Trim(), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out long val))
            return false;
        return db.TryGetObjectId(new Handle(val), out objectId) && !objectId.IsNull && !objectId.IsErased;
    }

    public static string GetEffectiveBlockName(BlockReference br, Transaction tr, out string rawName)
    {
        rawName = br.Name ?? "";
        try
        {
            if (br.IsDynamicBlock && !br.DynamicBlockTableRecord.IsNull)
            {
                if (tr.GetObject(br.DynamicBlockTableRecord, OpenMode.ForRead) is BlockTableRecord dynBtr
                    && !string.IsNullOrEmpty(dynBtr.Name))
                    return dynBtr.Name;
            }
            if (!br.BlockTableRecord.IsNull
                && tr.GetObject(br.BlockTableRecord, OpenMode.ForRead) is BlockTableRecord btr
                && !string.IsNullOrEmpty(btr.Name))
                rawName = btr.Name;
        }
        catch { /* fallback to rawName */ }
        return rawName;
    }

    public static void EnsureExpectedDocument(Document doc, string? expectedDocument)
    {
        if (string.IsNullOrWhiteSpace(expectedDocument)) return;
        var name = Path.GetFileName(doc?.Name ?? "");
        if (!name.Equals(expectedDocument.Trim(), StringComparison.OrdinalIgnoreCase))
        {
            throw new ApiException(409,
                "Le dessin actif a changé depuis le scan. Relancez le scan avant l'opération.");
        }
    }

    // ---------- wildcards ----------

    public static bool MatchesWildcard(string? candidate, string? pattern, bool caseSensitive = false)
    {
        if (string.IsNullOrWhiteSpace(pattern)) return true;
        if (candidate == null) return false;

        string q = pattern.Trim();
        string target = candidate;

        bool hasWildcard = q.IndexOf('*') >= 0 || q.IndexOf('?') >= 0;
        if (!hasWildcard)
        {
            var comparison = caseSensitive ? StringComparison.Ordinal : StringComparison.OrdinalIgnoreCase;
#if NETFRAMEWORK
            return target.IndexOf(q, comparison) >= 0;
#else
            return target.Contains(q, comparison);
#endif
        }

        string regexPattern = "^" + Regex.Escape(q).Replace("\\*", ".*").Replace("\\?", ".") + "$";
        var options = RegexOptions.Singleline | (caseSensitive ? RegexOptions.None : RegexOptions.IgnoreCase);
        return Regex.IsMatch(target, regexPattern, options);
    }

    public static bool MatchesWildcardList(string? candidate, string? patternList, bool caseSensitive = false)
    {
        if (string.IsNullOrWhiteSpace(patternList)) return true;
        if (candidate == null) return false;

        var tokens = Regex.Split(patternList.Trim(), @"\s*(?:[,;|]|\s+(?:ou|or)\s+)\s*", RegexOptions.IgnoreCase);
        bool anyNonEmpty = false;
        foreach (var raw in tokens)
        {
            var token = raw.Trim();
            if (string.IsNullOrEmpty(token)) continue;
            anyNonEmpty = true;
            if (MatchesWildcard(candidate, token, caseSensitive))
                return true;
        }

        return !anyNonEmpty || MatchesWildcard(candidate, patternList, caseSensitive);
    }

    // ---------- entity helpers shared by batch handlers ----------

    public static Color? ParseCadEntityColor(string? rawColor)
    {
        var trimmed = (rawColor ?? string.Empty).Trim();
        if (string.IsNullOrEmpty(trimmed))
            return null;
        if (trimmed.Equals("ByLayer", StringComparison.OrdinalIgnoreCase)
            || trimmed.Equals("DuCalque", StringComparison.OrdinalIgnoreCase))
            return Color.FromColorIndex(ColorMethod.ByLayer, 256);
        if (trimmed.Equals("ByBlock", StringComparison.OrdinalIgnoreCase)
            || trimmed.Equals("DuBloc", StringComparison.OrdinalIgnoreCase))
            return Color.FromColorIndex(ColorMethod.ByBlock, 0);
        if (trimmed.StartsWith("#") && trimmed.Length == 7
            && byte.TryParse(trimmed.Substring(1, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var hr)
            && byte.TryParse(trimmed.Substring(3, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var hg)
            && byte.TryParse(trimmed.Substring(5, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var hb))
        {
            return Color.FromRgb(hr, hg, hb);
        }
        var rgbParts = trimmed.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries);
        if (rgbParts.Length == 3
            && byte.TryParse(rgbParts[0].Trim(), out var pr)
            && byte.TryParse(rgbParts[1].Trim(), out var pg)
            && byte.TryParse(rgbParts[2].Trim(), out var pb))
        {
            return Color.FromRgb(pr, pg, pb);
        }
        if (int.TryParse(trimmed, NumberStyles.Integer, CultureInfo.InvariantCulture, out var aci)
            && aci >= 1 && aci <= 255)
            return Color.FromColorIndex(ColorMethod.ByAci, (short)aci);
        return null;
    }

    public static string FormatEntityColor(Color c)
    {
        if (c.IsByLayer) return "ByLayer";
        if (c.IsByBlock) return "ByBlock";
        if (c.IsByAci) return c.ColorIndex.ToString();
        return $"{c.Red},{c.Green},{c.Blue}";
    }

    public static ObjectId EnsureLayer(Database db, Transaction tr, string layerName)
    {
        if (string.IsNullOrWhiteSpace(layerName)) return db.Clayer;
        var lt = (LayerTable)tr.GetObject(db.LayerTableId, OpenMode.ForRead);
        if (lt.Has(layerName)) return lt[layerName];
        if (!lt.IsWriteEnabled) lt.UpgradeOpen();
        var rec = new LayerTableRecord { Name = layerName };
        var id = lt.Add(rec);
        tr.AddNewlyCreatedDBObject(rec, true);
        return id;
    }

    public static (double? x, double? y, double? z) ExtractEntityAnchor(Entity ent)
    {
        switch (ent)
        {
            case BlockReference br:
                return (br.Position.X, br.Position.Y, br.Position.Z);
            case DBPoint pt:
                return (pt.Position.X, pt.Position.Y, pt.Position.Z);
            case DBText txt:
                return (txt.Position.X, txt.Position.Y, txt.Position.Z);
            case MText mt:
                return (mt.Location.X, mt.Location.Y, mt.Location.Z);
            case Line line:
                return (line.StartPoint.X, line.StartPoint.Y, line.StartPoint.Z);
            case Circle circle:
                return (circle.Center.X, circle.Center.Y, circle.Center.Z);
            case Arc arc:
                return (arc.Center.X, arc.Center.Y, arc.Center.Z);
            case Polyline pl when pl.NumberOfVertices > 0:
            {
                var pt = pl.GetPoint3dAt(0);
                return (pt.X, pt.Y, pt.Z);
            }
            case Curve curve:
                try
                {
                    var sp = curve.StartPoint;
                    return (sp.X, sp.Y, sp.Z);
                }
                catch { return (null, null, null); }
            default:
                return (null, null, null);
        }
    }

    public static object DescribeBatchEntity(Entity ent, Transaction tr)
    {
        string? blockName = ent is BlockReference br
            ? CadHelpers.GetEffectiveBlockName(br, tr, out _)
            : null;
        var (x, y, z) = ExtractEntityAnchor(ent);

        return new
        {
            handle = ent.Handle.ToString(),
            entityType = ent.GetType().Name,
            layer = ent.Layer,
            color = FormatEntityColor(ent.Color),
            linetype = ent.Linetype,
            lineweight = ent.LineWeight.ToString(),
            linetypeScale = ent.LinetypeScale,
            blockName,
            x,
            y,
            z
        };
    }

    // ---------- foreground window (interactive prompts) ----------

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    private static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern IntPtr SetFocus(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern void SwitchToThisWindow(IntPtr hWnd, bool fAltTab);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter,
        int X, int Y, int cx, int cy, uint uFlags);

    private const int SW_RESTORE = 9;
    private const int SW_MAXIMIZE = 3;
    private static readonly IntPtr HWND_TOPMOST = new(-1);
    private static readonly IntPtr HWND_NOTOPMOST = new(-2);
    private const uint SWP_NOMOVE = 0x0002;
    private const uint SWP_NOSIZE = 0x0001;
    private const uint SWP_SHOWWINDOW = 0x0040;

    public static void BringAutoCADToFrontMaximized() => BringAutoCADToFront(maximize: true);

    /// <summary>
    /// Restores AutoCAD if minimized, maximizes it, and forces it to the
    /// foreground ahead of browser/IDE windows on AutoCAD's UI thread.
    /// </summary>
    public static void BringAutoCADToFront(bool maximize = false)
    {
        try
        {
            IntPtr hwnd = IntPtr.Zero;
            try { hwnd = AcadApp.MainWindow?.Handle ?? IntPtr.Zero; }
            catch { hwnd = IntPtr.Zero; }
            if (hwnd == IntPtr.Zero)
                hwnd = Process.GetCurrentProcess().MainWindowHandle;
            if (hwnd == IntPtr.Zero) return;

            IntPtr fgHwnd = GetForegroundWindow();
            uint currentThread = GetCurrentThreadId();
            uint fgThread = fgHwnd != IntPtr.Zero ? GetWindowThreadProcessId(fgHwnd, out _) : 0;
            uint targetThread = GetWindowThreadProcessId(hwnd, out _);

            bool fgAttached = false;
            bool targetAttached = false;
            try
            {
                if (fgThread != 0 && fgThread != currentThread)
                    fgAttached = AttachThreadInput(currentThread, fgThread, true);
                if (targetThread != 0 && targetThread != currentThread && targetThread != fgThread)
                    targetAttached = AttachThreadInput(currentThread, targetThread, true);

                if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
                if (maximize) ShowWindow(hwnd, SW_MAXIMIZE);

                BringWindowToTop(hwnd);
                SetForegroundWindow(hwnd);

                if (GetForegroundWindow() != hwnd)
                {
                    SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
                    SetWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
                    SwitchToThisWindow(hwnd, true);
                    if (maximize) ShowWindow(hwnd, SW_MAXIMIZE);
                    SetForegroundWindow(hwnd);
                }

                SetFocus(hwnd);
            }
            finally
            {
                if (targetAttached) AttachThreadInput(currentThread, targetThread, false);
                if (fgAttached) AttachThreadInput(currentThread, fgThread, false);
            }

            try { AcadApp.MainWindow?.Focus(); }
            catch { /* transient main window focus errors */ }
        }
        catch { /* never abort a CAD command due to focus management */ }
    }
}
