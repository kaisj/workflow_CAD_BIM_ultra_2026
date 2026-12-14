namespace KJLBridge.Handlers;

/// <summary>
/// Single execution path for every bridge command. One implementation per
/// route — replaces the legacy giant switch. Handlers receive the parsed
/// request body and return a plain object serialized to JSON.
/// </summary>
public interface ICadCommandHandler
{
    /// <summary>Route path relative to /v1/, e.g. "cad/document/stats" or "state".</summary>
    string Route { get; }

    /// <summary>HTTP method: "GET", "POST", or "*" for either.</summary>
    string Method { get; }

    Task<object> ExecuteAsync(JsonBody body);
}
