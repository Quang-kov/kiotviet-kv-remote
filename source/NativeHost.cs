using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

internal static class NativeHost
{
    private static readonly JavaScriptSerializer Json = new JavaScriptSerializer {
        MaxJsonLength = 4096,
        RecursionLimit = 8
    };
    private static readonly Regex NumericId = new Regex(@"\A[0-9]{1,16}\z");

    private static void Main(string[] args)
    {
        string origin = args.Length > 0 ? args[0] : "";
        string code;
        try
        {
            code = origin == KVRemoteConfig.Origin
                ? Handle(Console.OpenStandardInput())
                : "FORBIDDEN_ORIGIN";
        }
        catch (Exception)
        {
            code = "INVALID_REQUEST";
        }
        Stream output = Console.OpenStandardOutput();
        byte[] body = KVRemoteConfig.Utf8.GetBytes(Json.Serialize(new { ok = code == "LAUNCHED" || code == "READY", code }));
        byte[] header = BitConverter.GetBytes(body.Length);
        output.Write(header, 0, header.Length);
        output.Write(body, 0, body.Length);
        output.Flush();
    }

    private static string Handle(Stream input)
    {
        int length = BitConverter.ToInt32(ReadExactly(input, sizeof(int)), 0);
        if (length < 2 || length > 4096) return "INVALID_REQUEST";
        var request = Json.Deserialize<Dictionary<string, object>>(KVRemoteConfig.Utf8.GetString(ReadExactly(input, length)));
        object action;
        if (request == null || !request.TryGetValue("action", out action)) return "INVALID_REQUEST";

        string mode = action as string;
        string launchArgs = "";
        if (mode == "connect")
        {
            object value;
            if (request.Count != 2 || !request.TryGetValue("id", out value)) return "INVALID_REQUEST";
            string id = value as string;
            if (id == null || !NumericId.IsMatch(id)) return "INVALID_ID";
            launchArgs = "--connect " + id;
        }
        else if (request.Count != 1 || (mode != "open" && mode != "status"))
        {
            return "INVALID_REQUEST";
        }

        string config = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, KVRemoteConfig.EnginePathFile);
        if (!File.Exists(config)) return "NOT_CONFIGURED";
        string engine = File.ReadAllText(config, KVRemoteConfig.Utf8).Trim();
        if (!KVRemoteConfig.IsAvailableEngine(engine)) return "ENGINE_NOT_PRESENT";
        if (mode == "status") return "READY";

        var launch = new ProcessStartInfo(engine, launchArgs) {
            WorkingDirectory = Path.GetDirectoryName(engine),
            UseShellExecute = true
        };
        try
        {
            using (Process process = Process.Start(launch))
            {
                return "LAUNCHED";
            }
        }
        catch (Exception)
        {
            return "LAUNCH_FAILED";
        }
    }

    private static byte[] ReadExactly(Stream input, int length)
    {
        byte[] result = new byte[length];
        int offset = 0;
        while (offset < length)
        {
            int count = input.Read(result, offset, length - offset);
            if (count == 0) throw new EndOfStreamException();
            offset += count;
        }
        return result;
    }
}
