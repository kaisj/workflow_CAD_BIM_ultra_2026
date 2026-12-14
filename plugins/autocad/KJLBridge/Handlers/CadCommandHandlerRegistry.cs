using System.Collections.Concurrent;

namespace KJLBridge.Handlers;

/// <summary>
/// Route table for the bridge. Lookup key: "{METHOD} /v1/{route}".
/// Unknown routes return a clean 404 instead of falling through a switch.
/// </summary>
public sealed class CadCommandHandlerRegistry
{
    private readonly ConcurrentDictionary<string, ICadCommandHandler> _routes =
        new(StringComparer.OrdinalIgnoreCase);

    public void Register(params ICadCommandHandler[] handlers)
    {
        foreach (var h in handlers)
        {
            foreach (var method in h.Method == "*" ? new[] { "GET", "POST" } : new[] { h.Method })
            {
                var key = $"{method.ToUpperInvariant()} /v1/{h.Route.Trim('/')}";
                if (!_routes.TryAdd(key, h))
                    throw new InvalidOperationException($"Duplicate bridge route: {key}");
            }
        }
    }

    public bool TryGet(string method, string path, out ICadCommandHandler? handler)
    {
        handler = null;
        var clean = path.Trim('/');
        if (!clean.StartsWith("v1/", StringComparison.OrdinalIgnoreCase))
            return false;
        return _routes.TryGetValue($"{method.ToUpperInvariant()} /{clean}", out handler);
    }

    public IReadOnlyCollection<string> Routes =>
        _routes.Keys.OrderBy(k => k, StringComparer.OrdinalIgnoreCase).ToList();
}
