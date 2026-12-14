namespace KJLBridge;

/// <summary>
/// Typed error surfaced to the HTTP layer. StatusCode maps to the
/// response status; Message is returned as { "error": ... }.
/// </summary>
public sealed class ApiException : Exception
{
    public int StatusCode { get; }

    public ApiException(int statusCode, string message) : base(message)
    {
        StatusCode = statusCode;
    }
}
