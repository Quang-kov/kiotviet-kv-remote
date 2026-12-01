using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Win32;

internal static class Setup
{
    internal static readonly string InstallDirectory = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "KiotViet", "KVRemote");

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new SetupWindow());
    }

    internal static string FindInstalledEngine()
    {
        return Array.Find(new[] {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "RustDesk", "rustdesk.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "RustDesk", "rustdesk.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "RustDesk", "rustdesk.exe")
        }, KVRemoteConfig.IsAvailableEngine);
    }

    internal static string WriteSetupFiles(string directory, string engine)
    {
        if (!KVRemoteConfig.IsAvailableEngine(engine)) throw new IOException("Không tìm thấy tệp RustDesk.");
        Directory.CreateDirectory(directory);
        string hostFile = Path.Combine(directory, "KVRemoteHost.exe");
        using (var resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("KVRemoteHost.exe"))
        using (var contents = new MemoryStream())
        {
            if (resource == null) throw new IOException("Thiếu thành phần KV Remote cho Windows.");
            resource.CopyTo(contents);
            WriteFile(hostFile, contents.ToArray());
        }
        WriteFile(Path.Combine(directory, KVRemoteConfig.EnginePathFile), KVRemoteConfig.Utf8.GetBytes(engine));
        string manifestFile = Path.Combine(directory, KVRemoteConfig.NativeName + ".json");
        var manifest = new {
            name = KVRemoteConfig.NativeName,
            description = "KV Remote Windows connection launcher",
            path = hostFile,
            type = "stdio",
            allowed_origins = new[] { KVRemoteConfig.Origin }
        };
        WriteFile(manifestFile, KVRemoteConfig.Utf8.GetBytes(new JavaScriptSerializer().Serialize(manifest)));
        return manifestFile;
    }

    private static readonly string[] NativeMessagingRegistryPaths = {
        @"Software\Google\Chrome\NativeMessagingHosts\" + KVRemoteConfig.NativeName,
        @"Software\Microsoft\Edge\NativeMessagingHosts\" + KVRemoteConfig.NativeName,
        @"Software\CocCoc\Browser\NativeMessagingHosts\" + KVRemoteConfig.NativeName
    };

    internal static void Configure(string engine)
    {
        string manifest = WriteSetupFiles(InstallDirectory, engine);
        foreach (string registryPath in NativeMessagingRegistryPaths)
        {
            using (var key = Registry.CurrentUser.CreateSubKey(registryPath))
            {
                if (key == null) throw new IOException("Windows chưa cho đăng ký thành phần trình duyệt.");
                key.SetValue("", manifest, RegistryValueKind.String);
            }
        }
    }

    private static void WriteFile(string path, byte[] contents)
    {
        string temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllBytes(temporary, contents);
            if (File.Exists(path)) File.Replace(temporary, path, null);
            else File.Move(temporary, path);
        }
        finally
        {
            if (File.Exists(temporary)) File.Delete(temporary);
        }
    }
}

internal sealed class SetupWindow : Form
{
    private readonly string extensionDirectory = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "extension");
    private readonly Button installButton = new Button { Text = "Thiết lập Windows", Height = 36, Width = 180 };
    private readonly Button chooseButton = new Button { Text = "Chọn RustDesk có sẵn", Height = 36, Width = 180 };
    private readonly Button openFolder = new Button { Text = "Mở thư mục extension", Height = 36, Width = 180 };
    private readonly Label feedback = new Label { AutoSize = true, MaximumSize = new Size(490, 0) };
    private string selectedEngine;

    internal SetupWindow()
    {
        Text = "Thiết lập KV Remote";
        Font = new Font("Segoe UI", 10F);
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(540, 325);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;

        var layout = new TableLayoutPanel {
            Dock = DockStyle.Fill, ColumnCount = 1, Padding = new Padding(17), AutoScroll = true
        };
        var title = new Label {
            Text = "KV Remote cho Windows", AutoSize = true, Font = new Font("Segoe UI", 17F, FontStyle.Bold)
        };
        var description = new Label {
            Text = "Thiết lập trên cả máy khách và máy nhân viên. Sau đó nạp cùng thư mục extension vào Chrome.",
            AutoSize = true, MaximumSize = new Size(490, 0), Margin = new Padding(3, 8, 3, 12)
        };
        var actions = new FlowLayoutPanel { AutoSize = true, WrapContents = false };
        actions.Controls.Add(installButton);
        actions.Controls.Add(chooseButton);
        openFolder.Enabled = Directory.Exists(extensionDirectory);
        installButton.Click += Install;
        chooseButton.Click += ChooseEngine;
        openFolder.Click += (sender, args) => Process.Start(new ProcessStartInfo(extensionDirectory) { UseShellExecute = true });
        layout.Controls.Add(title);
        layout.Controls.Add(description);
        layout.Controls.Add(actions);
        layout.Controls.Add(feedback);
        layout.Controls.Add(openFolder);
        Controls.Add(layout);

        selectedEngine = Setup.FindInstalledEngine();
        feedback.Text = selectedEngine == null
            ? "Có thể chọn RustDesk đã tải hoặc để bộ thiết lập tải từ GitHub khi bạn xác nhận."
            : "Đã tìm thấy RustDesk trên máy.";
    }

    private void ChooseEngine(object sender, EventArgs args)
    {
        using (var picker = new OpenFileDialog {
            Title = "Chọn tệp RustDesk cho Windows",
            Filter = "RustDesk (*.exe)|rustdesk*.exe",
            CheckFileExists = true
        })
        {
            if (picker.ShowDialog(this) != DialogResult.OK) return;
            if (KVRemoteConfig.IsAvailableEngine(picker.FileName))
            {
                selectedEngine = picker.FileName;
                feedback.Text = "Đã chọn " + Path.GetFileName(selectedEngine) + ". Bấm Thiết lập Windows để tiếp tục.";
            }
            else
            {
                feedback.Text = "Hãy chọn tệp RustDesk .exe trên máy này.";
            }
        }
    }

    private async void Install(object sender, EventArgs args)
    {
        string engine = selectedEngine;
        if (!KVRemoteConfig.IsAvailableEngine(engine))
        {
            if (PortableEngine.AssetForThisComputer() == null)
            {
                feedback.Text = "Bấm Chọn RustDesk có sẵn để chọn đúng bản Windows trên máy.";
                return;
            }
            var approval = MessageBox.Show(this,
                "Thiết lập có thể tải RustDesk Portable 1.5.3 từ kho chính thức github.com/rustdesk/rustdesk. Bạn có đồng ý?",
                "Tải RustDesk Portable", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2);
            if (approval != DialogResult.Yes) return;
        }
        installButton.Enabled = chooseButton.Enabled = false;
        UseWaitCursor = true;
        feedback.Text = "Đang thiết lập Windows…";
        try
        {
            selectedEngine = await Task.Run(() => {
                string found = KVRemoteConfig.IsAvailableEngine(engine) ? engine : PortableEngine.Get();
                Setup.Configure(found);
                return found;
            });
            feedback.Text = "Windows đã sẵn sàng. Vào chrome://extensions, bật Developer mode và nạp thư mục extension.";
        }
        catch (Exception error)
        {
            feedback.Text = "Thiết lập chưa xong. " + error.Message;
        }
        finally
        {
            UseWaitCursor = false;
            installButton.Enabled = chooseButton.Enabled = true;
        }
    }
}

internal sealed class PortableEngine
{
    private const string Release = "1.5.3";
    private const string ReleaseUrl = "https://github.com/rustdesk/rustdesk/releases/download/" + Release + "/";
    private const int MaximumBytes = 64 * 1024 * 1024;
    private readonly string filename;
    private readonly string expectedHash;

    private PortableEngine(string arch, string sha256)
    {
        filename = "rustdesk-" + Release + "-" + arch + ".exe";
        expectedHash = sha256;
    }

    internal static PortableEngine AssetForThisComputer()
    {
        string architecture = Environment.GetEnvironmentVariable("PROCESSOR_ARCHITEW6432")
            ?? Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE");
        if (String.Equals(architecture, "AMD64", StringComparison.OrdinalIgnoreCase))
            return new PortableEngine("x86_64", "523ba0efbf62a21739961b62c7daaffb44d3da86139c546b364fd4e1333ed249");
        if (String.Equals(architecture, "ARM64", StringComparison.OrdinalIgnoreCase))
            return new PortableEngine("aarch64", "4152a661be3ddb0e4d241ba3f3a99051f22ce33d348e7a1ccfaca052c832410e");
        return null;
    }

    internal static string Get()
    {
        var asset = AssetForThisComputer();
        if (asset == null) throw new IOException("Hãy chọn tệp RustDesk đúng kiến trúc của máy.");
        string directory = Path.Combine(Setup.InstallDirectory, "RustDesk", Release);
        Directory.CreateDirectory(directory);
        string target = Path.Combine(directory, asset.filename);
        if (File.Exists(target) && MatchesHash(target, asset.expectedHash)) return target;
        string temporary = target + "." + Guid.NewGuid().ToString("N") + ".part";
        try
        {
            string url = ReleaseUrl + asset.filename;
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            var request = (HttpWebRequest)WebRequest.Create(url);
            request.Timeout = 20000;
            request.ReadWriteTimeout = 15000;
            using (var response = (HttpWebResponse)request.GetResponse())
            {
                Uri finalAddress = response.ResponseUri;
                if (finalAddress.Scheme != Uri.UriSchemeHttps ||
                    (finalAddress.Host != "github.com" &&
                     !finalAddress.Host.EndsWith(".githubusercontent.com", StringComparison.OrdinalIgnoreCase)))
                    throw new IOException("Địa chỉ tải xuống không thuộc kho phát hành GitHub.");
                if (response.ContentLength > MaximumBytes) throw new IOException("Tệp tải vượt giới hạn.");
                using (Stream body = response.GetResponseStream())
                using (var file = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    byte[] buffer = new byte[65536];
                    int received = 0;
                    int read;
                    while ((read = body.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        received += read;
                        if (received > MaximumBytes) throw new IOException("Tệp tải vượt giới hạn.");
                        file.Write(buffer, 0, read);
                    }
                }
            }
            if (!MatchesHash(temporary, asset.expectedHash))
                throw new IOException("Tệp tải không khớp SHA-256. Hãy tải lại từ trang RustDesk chính thức.");
            File.WriteAllText(temporary + ":Zone.Identifier",
                "[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=" + url + "\r\n", KVRemoteConfig.Utf8);
            if (File.Exists(target)) File.Replace(temporary, target, null);
            else File.Move(temporary, target);
            return target;
        }
        finally
        {
            if (File.Exists(temporary)) File.Delete(temporary);
        }
    }

    private static bool MatchesHash(string path, string expected)
    {
        using (var sha256 = SHA256.Create())
        using (var file = File.OpenRead(path))
        {
            string actual = BitConverter.ToString(sha256.ComputeHash(file)).Replace("-", "");
            return String.Equals(actual, expected, StringComparison.OrdinalIgnoreCase);
        }
    }
}
