using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Threading;
using Autodesk.AutoCAD.Runtime;
using KJLBridge.Handlers;
using Newtonsoft.Json;
using AcadApp = Autodesk.AutoCAD.ApplicationServices.Core.Application;

[assembly: ExtensionApplication(typeof(KJLBridge.PluginEntry))]
[assembly: CommandClass(typeof(KJLBridge.PluginCommands))]

namespace KJLBridge;

/// <summary>
/// Registers sibling assembly resolution before any type referencing
/// Newtonsoft.Json is JIT-compiled. AutoCAD on .NET Framework does not read
/// plugin .deps.json or apply NuGet binding redirects.
/// </summary>
internal static class BridgeAssemblyResolver
{
    private static int _registered;

    [ThreadStatic]
    private static bool _resolving;

#if NETFRAMEWORK
    [ModuleInitializer]
    internal static void ModuleInit() => EnsureRegistered();
#endif

    internal static void EnsureRegistered()
    {
#if NETFRAMEWORK
        if (Interlocked.Exchange(ref _registered, 1) != 0)
            return;
        AppDomain.CurrentDomain.AssemblyResolve += ResolveSiblingAssembly;
#endif
    }

#if NETFRAMEWORK
    private static Assembly? ResolveSiblingAssembly(object? sender, ResolveEventArgs args)
    {
        if (_resolving || string.IsNullOrWhiteSpace(args.Name))
            return null;

        _resolving = true;
        try
        {
            var requested = new AssemblyName(args.Name);
            var simpleName = requested.Name;
            if (string.IsNullOrEmpty(simpleName))
                return null;

            foreach (var loaded in AppDomain.CurrentDomain.GetAssemblies())
            {
                try
                {
                    if (string.Equals(loaded.GetName().Name, simpleName, StringComparison.OrdinalIgnoreCase))
                        return loaded;
                }
                catch { }
            }

            var pluginDir = Path.GetDirectoryName(typeof(BridgeAssemblyResolver).Assembly.Location);
            if (string.IsNullOrEmpty(pluginDir))
                return null;

            var candidate = Path.Combine(pluginDir, simpleName + ".dll");
            if (File.Exists(candidate))
                return Assembly.LoadFrom(candidate);
        }
        catch { }
        finally { _resolving = false; }
        return null;
    }
#endif
}

/// <summary>
/// KJLBridge — local HTTP bridge between KJL AutoCAD Automation Studio and
/// AutoCAD. Single execution path: every command goes through the
/// ICadCommandHandler registry onto the CAD thread via CadRuntime.
/// Versioned contract: /v1/*. Token auth on every route. No COM.
/// </summary>
public sealed class PluginEntry : IExtensionApplication
{
    public const int DefaultPort = 5055;
    public const int MaxPortScan = 16;

    internal static CadRuntime? Runtime { get; private set; }
    internal static int ActivePort { get; private set; } = DefaultPort;
    internal static string AuthToken { get; private set; } = string.Empty;
    internal static string? LastStartupError { get; private set; }

    private static int _initializedFlag;
    private static Action? _stopActiveHost;
    private Action? _stopOwnedHost;

    static PluginEntry() => BridgeAssemblyResolver.EnsureRegistered();

    public void Initialize()
    {
        BridgeAssemblyResolver.EnsureRegistered();

        if (Interlocked.CompareExchange(ref _initializedFlag, 1, 0) != 0)
        {
            WriteBannerToEditor(
                $"[KJL Bridge] Serveur déjà actif sur http://127.0.0.1:{ActivePort}/ (PID {CadHelpers.CurrentProcessId})");
            return;
        }

        try
        {
            StartBridgeNoInline();
            LastStartupError = null;
        }
        catch (System.Exception ex)
        {
            _initializedFlag = 0;
            try { Runtime?.DetachEvents(); } catch { }
            Runtime = null;
            LastStartupError = FormatExceptionDetails(ex);
            LogStartupError(LastStartupError);
            WriteBannerToEditor($"[KJL Bridge] Erreur d'initialisation : {ex.Message}");
        }
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private void StartBridgeNoInline()
    {
        var portStr = Environment.GetEnvironmentVariable("KJL_CAD_PLUGIN_PORT");
        int preferredPort = int.TryParse(portStr, out int p) && p > 0 ? p : DefaultPort;

        var dispatcher = Dispatcher.CurrentDispatcher;
        var runtime = new CadRuntime(dispatcher);
        runtime.AttachEvents();
        Runtime = runtime;

        var host = new BridgeHttpHost(runtime);
        var bound = host.Start(preferredPort, DefaultPort, MaxPortScan);

        ActivePort = bound.port;
        AuthToken = bound.authToken;
        _stopOwnedHost = host.Stop;
        _stopActiveHost = host.Stop;

        runtime.SetActivePort(ActivePort);
        runtime.RefreshSnapshot();

        WriteBannerToEditor(
            $"[KJL Bridge v{CadRuntime.PluginVersion}] http://127.0.0.1:{ActivePort}/v1 (PID {CadHelpers.CurrentProcessId})");
    }

    public void Terminate()
    {
        try
        {
            var stop = _stopOwnedHost ?? _stopActiveHost;
            stop?.Invoke();
            Runtime?.DetachEvents();

            if (!string.IsNullOrEmpty(AuthToken))
            {
                try
                {
                    var tokenPath = GetTokenFilePath(ActivePort);
                    if (File.Exists(tokenPath)) File.Delete(tokenPath);
                }
                catch { }
            }
        }
        catch { /* shutdown errors are harmless */ }
    }

    internal static string GetTokenFilePath(int port)
    {
        var localAppData = Environment.GetEnvironmentVariable("LOCALAPPDATA");
        if (string.IsNullOrWhiteSpace(localAppData))
            localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        if (string.IsNullOrWhiteSpace(localAppData))
            throw new InvalidOperationException("LOCALAPPDATA est indisponible pour enregistrer le token du bridge.");

        return Path.Combine(localAppData, "KJLBridge", $"bridge_token_{port}.txt");
    }

    internal static void RefreshAuthTokenFileForPort(int port, string token)
    {
        if (port <= 0 || string.IsNullOrWhiteSpace(token))
            throw new InvalidOperationException("Port ou token du bridge invalide.");

        var tokenPath = GetTokenFilePath(port);
        Directory.CreateDirectory(Path.GetDirectoryName(tokenPath)!);
        File.WriteAllText(tokenPath, token, new UTF8Encoding(encoderShouldEmitUTF8Identifier: false));

        var persisted = File.ReadAllText(tokenPath, Encoding.UTF8).Trim();
        if (!string.Equals(persisted, token, StringComparison.Ordinal))
            throw new IOException("Le token écrit ne correspond pas au token actif du bridge.");
    }

    internal static void RefreshAuthTokenFile()
    {
        if (ActivePort <= 0 || string.IsNullOrEmpty(AuthToken))
            throw new InvalidOperationException("Le bridge n'a pas de token actif à synchroniser.");
        RefreshAuthTokenFileForPort(ActivePort, AuthToken);
    }

    private static string FormatExceptionDetails(System.Exception ex)
    {
        var sb = new StringBuilder();
        sb.AppendLine(ex.ToString());
        if (ex is ReflectionTypeLoadException rtle && rtle.LoaderExceptions != null)
        {
            foreach (var le in rtle.LoaderExceptions)
            {
                if (le != null)
                    sb.AppendLine("LoaderException: " + le);
            }
        }
        return sb.ToString();
    }

    private static void LogStartupError(string details)
    {
        try
        {
            var dir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "KJLBridge");
            Directory.CreateDirectory(dir);
            File.AppendAllText(
                Path.Combine(dir, "bridge_startup.log"),
                $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] PID={CadHelpers.CurrentProcessId}\n{details}\n---\n",
                Encoding.UTF8);
        }
        catch { }
    }

    internal static void WriteBannerToEditor(string message)
    {
        try
        {
            var doc = AcadApp.DocumentManager.MdiActiveDocument;
            doc?.Editor.WriteMessage($"\n{message}\n");
        }
        catch { /* document may not be open yet during startup */ }
    }
}

/// <summary>
/// Loopback HTTP host. Token auth on every route; dispatch goes through the
/// ICadCommandHandler registry — no route switch.
/// </summary>
internal sealed class BridgeHttpHost
{
    private readonly CadRuntime _runtime;
    private readonly CadCommandHandlerRegistry _registry;

    private HttpListener? _listener;
    private CancellationTokenSource? _cts;
    private string _authToken = string.Empty;

    public BridgeHttpHost(CadRuntime runtime)
    {
        _runtime = runtime;
        _registry = BuildRegistry(runtime);
    }

    private static CadCommandHandlerRegistry BuildRegistry(CadRuntime runtime)
    {
        var registry = new CadCommandHandlerRegistry();
        registry.Register(
            new PingHandler(runtime),
            new StateHandler(runtime),
            new DrawingStatsHandler(runtime),
            new ActivateDocumentHandler(runtime),
            new FetchLayersHandler(runtime),
            new ApplyLayersHandler(runtime),
            new QueryBatchObjectsHandler(runtime),
            new BatchProcessObjectsHandler(runtime),
            new SelectByCriteriaHandler(runtime),
            new SelectBatchObjectsHandler(runtime)
        );
        return registry;
    }

    public (int port, string authToken) Start(int preferredPort, int defaultPort, int maxPortScan)
    {
        var candidatePorts = new List<int> { preferredPort };
        for (int offset = 0; offset < maxPortScan; offset++)
        {
            int candidate = defaultPort + offset;
            if (!candidatePorts.Contains(candidate))
                candidatePorts.Add(candidate);
        }

        HttpListener? boundListener = null;
        int boundPort = preferredPort;
        System.Exception? lastBindError = null;

        foreach (int candidatePort in candidatePorts)
        {
            var attempt = new HttpListener();
            try
            {
                attempt.Prefixes.Add($"http://127.0.0.1:{candidatePort}/");
                attempt.Start();
                boundListener = attempt;
                boundPort = candidatePort;
                break;
            }
            catch (System.Exception bindEx)
            {
                lastBindError = bindEx;
                try { attempt.Close(); } catch { }
            }
        }

        if (boundListener == null)
        {
            throw lastBindError
                ?? new InvalidOperationException("Aucun port disponible entre 5055 et 5070 pour KJLBridge.");
        }

        _listener = boundListener;
        _authToken = Guid.NewGuid().ToString("N");

        try
        {
            PluginEntry.RefreshAuthTokenFileForPort(boundPort, _authToken);
        }
        catch (System.Exception ex)
        {
            try { boundListener.Stop(); } catch { }
            try { boundListener.Close(); } catch { }
            _listener = null;
            throw new InvalidOperationException("Impossible d'écrire le fichier d'authentification du bridge AutoCAD.", ex);
        }

        _cts = new CancellationTokenSource();
        Task.Run(() => AcceptLoopAsync(_cts.Token));
        return (boundPort, _authToken);
    }

    public void Stop()
    {
        try { _cts?.Cancel(); } catch { }
        try { _listener?.Stop(); } catch { }
        try { _listener?.Close(); } catch { }
    }

    private async Task AcceptLoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested && _listener != null && _listener.IsListening)
        {
            HttpListenerContext ctx;
            try
            {
                ctx = await _listener.GetContextAsync();
            }
            catch (HttpListenerException) when (ct.IsCancellationRequested)
            {
                break;
            }
            catch (ObjectDisposedException)
            {
                break;
            }
            catch
            {
                continue;
            }

            _ = Task.Run(() => HandleRequestAsync(ctx), ct);
        }
    }

    private async Task HandleRequestAsync(HttpListenerContext ctx)
    {
        var req = ctx.Request;
        var res = ctx.Response;
        res.ContentType = "application/json; charset=utf-8";
        res.Headers["Cache-Control"] = "no-store";

        var providedToken = req.Headers["X-KJL-Token"];
        if (!string.IsNullOrEmpty(_authToken) && providedToken != _authToken)
        {
            await WriteJsonAsync(res, 401,
                new { success = false, error = "Unauthorized: missing or invalid X-KJL-Token header." });
            return;
        }

        try
        {
            var path = (req.Url?.AbsolutePath ?? "/").TrimEnd('/');
            var method = req.HttpMethod ?? "GET";

            JsonBody body = JsonBody.Parse("");
            if (req.HasEntityBody)
            {
                using var reader = new StreamReader(req.InputStream, req.ContentEncoding ?? Encoding.UTF8);
                var raw = await reader.ReadToEndAsync();
                if (!string.IsNullOrWhiteSpace(raw))
                    body = JsonBody.Parse(raw);
            }

            if (!_registry.TryGet(method, path, out var handler) || handler == null)
                throw new ApiException(404, $"Route bridge inconnue : {method} {path}");

            var result = await handler.ExecuteAsync(body);
            await WriteJsonAsync(res, 200, result);
        }
        catch (ApiException apiEx)
        {
            await WriteJsonAsync(res, apiEx.StatusCode, new { success = false, error = apiEx.Message });
        }
        catch (JsonReaderException jsonEx)
        {
            await WriteJsonAsync(res, 400, new { success = false, error = $"JSON invalide : {jsonEx.Message}" });
        }
        catch (JsonException jsonEx)
        {
            await WriteJsonAsync(res, 400, new { success = false, error = $"JSON invalide : {jsonEx.Message}" });
        }
        catch (System.Exception ex)
        {
            await WriteJsonAsync(res, 500, new { success = false, error = ex.Message });
        }
        finally
        {
            try { res.Close(); } catch { }
        }
    }

    private static async Task WriteJsonAsync(HttpListenerResponse res, int statusCode, object payload)
    {
        res.StatusCode = statusCode;
        var json = JsonConvert.SerializeObject(payload);
        var bytes = Encoding.UTF8.GetBytes(json);
        res.ContentLength64 = bytes.Length;
        await res.OutputStream.WriteAsync(bytes, 0, bytes.Length);
    }
}

/// <summary>AutoCAD commands exposed by the plugin.</summary>
public sealed class PluginCommands
{
    static PluginCommands() => BridgeAssemblyResolver.EnsureRegistered();

    /// <summary>KJLBRIDGE — resync token file and print bridge status.</summary>
    [CommandMethod("KJLBRIDGE")]
    public void ShowBridgeStatus()
    {
        if (PluginEntry.Runtime == null)
            new PluginEntry().Initialize();

        var doc = AcadApp.DocumentManager.MdiActiveDocument;
        if (doc == null) return;

        if (PluginEntry.Runtime == null && !string.IsNullOrEmpty(PluginEntry.LastStartupError))
        {
            doc.Editor.WriteMessage($"\n[KJL Bridge] Echec : {PluginEntry.LastStartupError}\n");
            return;
        }

        try
        {
            PluginEntry.RefreshAuthTokenFile();
        }
        catch (System.Exception ex)
        {
            doc.Editor.WriteMessage($"\n[KJL Bridge] Synchronisation du token impossible : {ex.Message}\n");
            return;
        }

        var snap = PluginEntry.Runtime?.GetSnapshot();
        doc.Editor.WriteMessage(
            $"\n[KJL Bridge v{CadRuntime.PluginVersion}] Port={PluginEntry.ActivePort} | Etat={snap?.cad_state ?? "?"} " +
            $"| Dessin={snap?.active_document ?? "Aucun"} | PID={CadHelpers.CurrentProcessId}\n");
    }

    /// <summary>KJL_EXEC_CMD — drains queued command-context work (AutoCAD 2015 path).</summary>
    [CommandMethod("KJL_EXEC_CMD", CommandFlags.Modal | CommandFlags.NoHistory)]
    public void ExecuteQueuedCommandWork()
    {
        PluginEntry.Runtime?.DrainCommandContextQueue();
    }
}
