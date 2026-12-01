using System;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

internal static class KVRemoteConfig
{
    internal const string NativeName = "com.kiotviet.kv_remote";
    internal const string Origin = "chrome-extension://iijkbmjnjgjcncoafmllmooekhpkcdcg/";
    internal const string EnginePathFile = "rustdesk-path.txt";
    internal static readonly Encoding Utf8 = new UTF8Encoding(false, true);

    internal static bool IsAvailableEngine(string path)
    {
        return !String.IsNullOrEmpty(path)
            && Regex.IsMatch(path, @"\A[A-Za-z]:\\")
            && Regex.IsMatch(Path.GetFileName(path), @"\Arustdesk(?:[-_][A-Za-z0-9._-]+)?\.exe\z", RegexOptions.IgnoreCase)
            && File.Exists(path);
    }
}
