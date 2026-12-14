using Newtonsoft.Json.Linq;

namespace KJLBridge;

/// <summary>
/// Thin read wrapper over a JSON request body (Newtonsoft JObject).
/// Single code path for every target framework — net45 through net10.
/// </summary>
public sealed class JsonBody
{
    private readonly JToken? _root;

    private JsonBody(JToken? root) => _root = root;

    public static JsonBody Parse(string raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return new JsonBody(null);
        try
        {
            return new JsonBody(JToken.Parse(raw));
        }
        catch
        {
            return new JsonBody(null);
        }
    }

    public bool IsObject => _root is JObject;
    public bool IsArray => _root is JArray;

    public bool TryGet(string key, out JsonBody value)
    {
        value = default!;
        if (_root is not JObject obj || !obj.TryGetValue(key, StringComparison.OrdinalIgnoreCase, out var token) || token == null)
            return false;
        value = new JsonBody(token);
        return true;
    }

    public bool Has(string key) => TryGet(key, out _);

    public string GetString(string key, string fallback = "")
    {
        if (!TryGet(key, out var v)) return fallback;
        return v._root?.Type switch
        {
            JTokenType.String => v._root.ToString(),
            JTokenType.Integer or JTokenType.Float => v._root.ToString(Newtonsoft.Json.Formatting.None),
            JTokenType.Boolean => v._root.ToString().ToLowerInvariant(),
            _ => fallback
        };
    }

    public double GetDouble(string key, double fallback = 0.0)
    {
        if (!TryGet(key, out var v) || v._root == null) return fallback;
        try
        {
            return v._root.Type switch
            {
                JTokenType.Float or JTokenType.Integer => v._root.Value<double>(),
                JTokenType.String when double.TryParse(v._root.ToString(),
                    System.Globalization.NumberStyles.Float,
                    System.Globalization.CultureInfo.InvariantCulture, out var d) => d,
                _ => fallback
            };
        }
        catch { return fallback; }
    }

    public int GetInt(string key, int fallback = 0)
    {
        if (!TryGet(key, out var v) || v._root == null) return fallback;
        try
        {
            return v._root.Type switch
            {
                JTokenType.Integer => v._root.Value<int>(),
                JTokenType.Float => (int)v._root.Value<double>(),
                JTokenType.String when int.TryParse(v._root.ToString(),
                    System.Globalization.NumberStyles.Integer,
                    System.Globalization.CultureInfo.InvariantCulture, out var i) => i,
                _ => fallback
            };
        }
        catch { return fallback; }
    }

    public bool GetBool(string key, bool fallback = false)
    {
        if (!TryGet(key, out var v) || v._root == null) return fallback;
        return v._root.Type switch
        {
            JTokenType.Boolean => v._root.Value<bool>(),
            JTokenType.String when bool.TryParse(v._root.ToString(), out var b) => b,
            JTokenType.Integer => v._root.Value<int>() != 0,
            _ => fallback
        };
    }

    /// <summary>Returns array elements as JsonBody list; empty when not an array.</summary>
    public List<JsonBody> GetArray(string key)
    {
        var list = new List<JsonBody>();
        if (!TryGet(key, out var v) || v._root is not JArray arr) return list;
        foreach (var item in arr)
            list.Add(new JsonBody(item));
        return list;
    }

    public IEnumerable<JsonBody> Enumerate()
    {
        if (_root is JArray arr)
            foreach (var item in arr)
                yield return new JsonBody(item);
    }

    /// <summary>Raw string value when this body wraps a scalar string.</summary>
    public string AsString() => _root?.Type == JTokenType.String ? _root.ToString() : "";

    /// <summary>Scalar numeric value (array elements, e.g. zone points).</summary>
    public double AsDouble(double fallback = 0.0)
    {
        if (_root == null) return fallback;
        try
        {
            return _root.Type switch
            {
                JTokenType.Float or JTokenType.Integer => _root.Value<double>(),
                JTokenType.String when double.TryParse(_root.ToString(),
                    System.Globalization.NumberStyles.Float,
                    System.Globalization.CultureInfo.InvariantCulture, out var d) => d,
                _ => fallback
            };
        }
        catch { return fallback; }
    }
}
