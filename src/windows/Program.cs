// Générateur de codes-barres — application Windows.
// Affiche l'interface web (app.html, intégrée dans l'exe) dans une fenêtre WebView2.
// Tout fonctionne hors ligne : aucune connexion réseau n'est utilisée.
// Compilation : powershell -ExecutionPolicy Bypass -File build.ps1   (C# 5, compilateur intégré à Windows)

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: AssemblyTitle("Générateur de codes-barres")]
[assembly: AssemblyProduct("Générateur de codes-barres")]
[assembly: AssemblyDescription("Codes-barres, QR codes et étiquettes, hors ligne")]
[assembly: AssemblyVersion("2.0.0.0")]
[assembly: AssemblyFileVersion("2.0.0.0")]

namespace GenerateurCodeBarre
{
    static class Program
    {
        public const string AppVersion = "2.0.0";

        [STAThread]
        static void Main()
        {
            // Les DLL WebView2 sont intégrées dans l'exe : on les fournit à la demande.
            AppDomain.CurrentDomain.AssemblyResolve += ResolveEmbeddedAssembly;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            string baseDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "GenerateurCodeBarre");
            string appDir = Path.Combine(baseDir, "app-" + AppVersion);
            string htmlPath;
            try
            {
                Directory.CreateDirectory(appDir);
                htmlPath = Path.Combine(appDir, "index.html");
                WriteIfChanged(htmlPath, ReadResource("GenerateurCodeBarre.app.html"));
                WriteIfChanged(Path.Combine(appDir, "WebView2Loader.dll"), ReadResource("GenerateurCodeBarre.WebView2Loader." + NativeArch() + ".dll"));
            }
            catch (Exception ex)
            {
                MessageBox.Show("Impossible de préparer l'application :\n" + ex.Message, "Générateur de codes-barres",
                    MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }

            string runtimeVersion = DetectWebView2(appDir);
            if (runtimeVersion == null)
            {
                // Sans WebView2 (très rare : il est inclus dans Windows 10 et 11), on ouvre la même appli dans le navigateur.
                MessageBox.Show(
                    "Le composant Microsoft Edge WebView2 n'est pas installé sur ce PC.\n\n" +
                    "L'application va s'ouvrir dans votre navigateur internet à la place : elle fonctionne de la même façon, " +
                    "toujours sans connexion.",
                    "Générateur de codes-barres", MessageBoxButtons.OK, MessageBoxIcon.Information);
                try { Process.Start(htmlPath); } catch { }
                return;
            }

            RunMainForm(appDir, Path.Combine(baseDir, "WebView2Data"));
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        static string DetectWebView2(string loaderDir)
        {
            try
            {
                Microsoft.Web.WebView2.Core.CoreWebView2Environment.SetLoaderDllFolderPath(loaderDir);
                return Microsoft.Web.WebView2.Core.CoreWebView2Environment.GetAvailableBrowserVersionString();
            }
            catch
            {
                return null;
            }
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        static void RunMainForm(string appDir, string dataDir)
        {
            Application.Run(new MainForm(appDir, dataDir));
        }

        static string NativeArch()
        {
            string arch = (Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE") ?? "").ToUpperInvariant();
            if (arch == "ARM64") return "arm64";
            return Environment.Is64BitProcess ? "x64" : "x86";
        }

        static Assembly ResolveEmbeddedAssembly(object sender, ResolveEventArgs args)
        {
            string name = new AssemblyName(args.Name).Name;
            if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms") return null;
            byte[] data = ReadResource("GenerateurCodeBarre." + name + ".dll");
            return data == null ? null : Assembly.Load(data);
        }

        public static byte[] ReadResource(string name)
        {
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            {
                if (s == null) throw new FileNotFoundException("Ressource manquante : " + name);
                using (MemoryStream ms = new MemoryStream())
                {
                    s.CopyTo(ms);
                    return ms.ToArray();
                }
            }
        }

        static void WriteIfChanged(string path, byte[] data)
        {
            if (File.Exists(path))
            {
                FileInfo fi = new FileInfo(path);
                if (fi.Length == data.Length)
                {
                    byte[] cur = File.ReadAllBytes(path);
                    bool same = true;
                    for (int i = 0; i < cur.Length; i++) { if (cur[i] != data[i]) { same = false; break; } }
                    if (same) return;
                }
            }
            File.WriteAllBytes(path, data);
        }
    }

    class MainForm : Form
    {
        readonly string appDir;
        readonly string dataDir;
        readonly Microsoft.Web.WebView2.WinForms.WebView2 web;
        readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        string lastSaveDir;

        public MainForm(string appDir, string dataDir)
        {
            this.appDir = appDir;
            this.dataDir = dataDir;
            Text = "Générateur de codes-barres";
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            StartPosition = FormStartPosition.CenterScreen;
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            Size = new Size(Math.Min(1320, wa.Width - 40), Math.Min(900, wa.Height - 40));
            MinimumSize = new Size(760, 560);
            BackColor = Color.FromArgb(13, 43, 78);
            lastSaveDir = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);

            web = new Microsoft.Web.WebView2.WinForms.WebView2();
            web.Dock = DockStyle.Fill;
            web.DefaultBackgroundColor = Color.FromArgb(238, 242, 247);
            Controls.Add(web);
            Load += OnLoad;
        }

        async void OnLoad(object sender, EventArgs e)
        {
            try
            {
                var env = await Microsoft.Web.WebView2.Core.CoreWebView2Environment.CreateAsync(null, dataDir);
                await web.EnsureCoreWebView2Async(env);
                var core = web.CoreWebView2;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = true;
                core.SetVirtualHostNameToFolderMapping("app.local", appDir,
                    Microsoft.Web.WebView2.Core.CoreWebView2HostResourceAccessKind.Allow);
                core.WebMessageReceived += OnWebMessage;
                core.NewWindowRequested += delegate (object s, Microsoft.Web.WebView2.Core.CoreWebView2NewWindowRequestedEventArgs a)
                {
                    a.Handled = true;
                    OpenExternal(a.Uri);
                };
                core.NavigationStarting += delegate (object s, Microsoft.Web.WebView2.Core.CoreWebView2NavigationStartingEventArgs a)
                {
                    // Les liens externes s'ouvrent dans le navigateur, jamais dans l'application.
                    if (!a.Uri.StartsWith("https://app.local/", StringComparison.OrdinalIgnoreCase) && !a.Uri.StartsWith("data:"))
                    {
                        a.Cancel = true;
                        OpenExternal(a.Uri);
                    }
                };
                core.Navigate("https://app.local/index.html");
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, "Erreur au démarrage de l'affichage :\n" + ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            }
        }

        static void OpenExternal(string uri)
        {
            if (string.IsNullOrEmpty(uri)) return;
            if (!uri.StartsWith("http://") && !uri.StartsWith("https://") && !uri.StartsWith("mailto:")) return;
            try { Process.Start(uri); } catch { }
        }

        void OnWebMessage(object sender, Microsoft.Web.WebView2.Core.CoreWebView2WebMessageReceivedEventArgs e)
        {
            Dictionary<string, object> msg;
            try { msg = json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson); }
            catch { return; }
            if (msg == null || !msg.ContainsKey("type")) return;
            if ((string)msg["type"] == "save") SaveFile(msg);
        }

        void SaveFile(Dictionary<string, object> msg)
        {
            object id = msg.ContainsKey("id") ? msg["id"] : 0;
            var reply = new Dictionary<string, object>();
            reply["type"] = "saveResult";
            reply["id"] = id;
            try
            {
                string name = Convert.ToString(msg["name"]);
                foreach (char c in Path.GetInvalidFileNameChars()) name = name.Replace(c, '_');
                string ext = Path.GetExtension(name).TrimStart('.').ToLowerInvariant();
                using (var dlg = new SaveFileDialog())
                {
                    dlg.FileName = name;
                    dlg.InitialDirectory = lastSaveDir;
                    dlg.Filter = FilterFor(ext);
                    dlg.DefaultExt = ext;
                    dlg.AddExtension = true;
                    dlg.OverwritePrompt = true;
                    dlg.Title = "Enregistrer";
                    if (dlg.ShowDialog(this) != DialogResult.OK)
                    {
                        reply["ok"] = false;
                        reply["cancelled"] = true;
                    }
                    else
                    {
                        File.WriteAllBytes(dlg.FileName, Convert.FromBase64String(Convert.ToString(msg["data"])));
                        lastSaveDir = Path.GetDirectoryName(dlg.FileName);
                        reply["ok"] = true;
                        reply["path"] = dlg.FileName;
                    }
                }
            }
            catch (Exception ex)
            {
                reply["ok"] = false;
                reply["error"] = ex.Message;
            }
            web.CoreWebView2.PostWebMessageAsJson(json.Serialize(reply));
        }

        static string FilterFor(string ext)
        {
            switch (ext)
            {
                case "png": return "Image PNG (*.png)|*.png|Tous les fichiers (*.*)|*.*";
                case "svg": return "Image vectorielle SVG (*.svg)|*.svg|Tous les fichiers (*.*)|*.*";
                case "pdf": return "Document PDF (*.pdf)|*.pdf|Tous les fichiers (*.*)|*.*";
                case "zip": return "Archive ZIP (*.zip)|*.zip|Tous les fichiers (*.*)|*.*";
                case "json": return "Fichier JSON (*.json)|*.json|Tous les fichiers (*.*)|*.*";
                default: return "Tous les fichiers (*.*)|*.*";
            }
        }
    }
}
