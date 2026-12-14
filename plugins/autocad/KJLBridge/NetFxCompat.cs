#if NETFRAMEWORK
// Minimal polyfills so records (init-only setters) and module initializers
// compile on .NET Framework 4.5/4.8.
namespace System.Runtime.CompilerServices
{
    internal static class IsExternalInit
    {
    }

    [AttributeUsage(AttributeTargets.Method, Inherited = false)]
    internal sealed class ModuleInitializerAttribute : Attribute
    {
    }
}
#endif
