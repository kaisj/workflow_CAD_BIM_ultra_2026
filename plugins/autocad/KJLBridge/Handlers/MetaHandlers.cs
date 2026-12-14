using Autodesk.AutoCAD.ApplicationServices;
using AcadApp = Autodesk.AutoCAD.ApplicationServices.Core.Application;

namespace KJLBridge.Handlers;

/// <summary>GET /v1/ping — unauthenticated-by-design minimal liveness probe? No:
/// auth is enforced globally; this just reports plugin identity.</summary>
public sealed class PingHandler : ICadCommandHandler
{
    private readonly CadRuntime _runtime;
    public PingHandler(CadRuntime runtime) => _runtime = runtime;

    public string Route => "ping";
    public string Method => "GET";

    public Task<object> ExecuteAsync(JsonBody body)
    {
        var snap = _runtime.GetSnapshot();
        return Task.FromResult<object>(new
        {
            ok = true,
            plugin = CadRuntime.PluginName,
            plugin_version = CadRuntime.PluginVersion,
            api = "v1",
            port = snap.port,
            pid = CadHelpers.CurrentProcessId,
            autocad_version = AcadApp.Version?.ToString() ?? "",
            cad_state = snap.cad_state,
            updated_at_ms = snap.updated_at_ms
        });
    }
}

/// <summary>GET /v1/state — full live snapshot of the AutoCAD session.</summary>
public sealed class StateHandler : ICadCommandHandler
{
    private readonly CadRuntime _runtime;
    public StateHandler(CadRuntime runtime) => _runtime = runtime;

    public string Route => "state";
    public string Method => "GET";

    public Task<object> ExecuteAsync(JsonBody body)
        => Task.FromResult<object>(_runtime.GetSnapshot());
}
