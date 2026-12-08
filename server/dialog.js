// Abre a janela normal do Explorador de Arquivos do Windows para escolher a planilha ou a pasta.
// O navegador não revela o caminho de um arquivo, então quem abre a janela é o servidor,
// que roda no mesmo computador. Funciona com OneDrive, Google Drive, Dropbox, nuvens
// próprias montadas como pasta ou disco, pendrives e pastas de rede.
import { spawn } from 'node:child_process';

const CSHARP = String.raw`
using System;
using System.Runtime.InteropServices;
public static class AchePick {
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialogRCW {}
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct FilterSpec { [MarshalAs(UnmanagedType.LPWStr)] public string Name; [MarshalAs(UnmanagedType.LPWStr)] public string Spec; }
  [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
    void GetParent(out IShellItem si);
    void GetDisplayName(uint sigdn, [MarshalAs(UnmanagedType.LPWStr)] out string name);
    void GetAttributes(uint mask, out uint attrs);
    void Compare(IShellItem si, uint hint, out int order);
  }
  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileDialog {
    [PreserveSig] int Show(IntPtr parent);
    void SetFileTypes(uint count, [MarshalAs(UnmanagedType.LPArray)] FilterSpec[] specs);
    void SetFileTypeIndex(uint i);
    void GetFileTypeIndex(out uint i);
    void Advise(IntPtr sink, out uint cookie);
    void Unadvise(uint cookie);
    void SetOptions(uint fos);
    void GetOptions(out uint fos);
    void SetDefaultFolder(IShellItem si);
    void SetFolder(IShellItem si);
    void GetFolder(out IShellItem si);
    void GetCurrentSelection(out IShellItem si);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void GetResult(out IShellItem si);
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, ref Guid riid, out IShellItem item);

  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr SetActiveWindow(IntPtr h);

  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();

  // O Windows não deixa um programa de fundo tomar a frente do navegador. Antes de abrir a janela,
  // a janelinha dona (invisível) se junta por um instante à fila de teclado de quem está na frente,
  // vai para a frente e fica por cima de tudo. A janela de escolher nasce dela, já na frente.
  public static void Frente(IntPtr owner) {
    IntPtr fg = GetForegroundWindow();
    uint fgThread = GetWindowThreadProcessId(fg, IntPtr.Zero);
    uint me = GetCurrentThreadId();
    bool attached = fgThread != 0 && fgThread != me && AttachThreadInput(me, fgThread, true);
    SetWindowPos(owner, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002);
    BringWindowToTop(owner);
    SetForegroundWindow(owner);
    SetActiveWindow(owner);
    if (attached) AttachThreadInput(me, fgThread, false);
  }

  public static string Pick(bool folder, string title, string ok, string start, IntPtr owner) {
    Frente(owner);
    IFileDialog d = (IFileDialog)new FileOpenDialogRCW();
    uint opts; d.GetOptions(out opts);
    // FORCEFILESYSTEM | PATHMUSTEXIST | NOCHANGEDIR, e PICKFOLDERS ou FILEMUSTEXIST
    opts |= folder ? (0x20u | 0x40u) : (0x40u | 0x800u | 0x8u | 0x1000u);
    d.SetOptions(opts);
    d.SetTitle(title);
    if (!String.IsNullOrEmpty(ok)) d.SetOkButtonLabel(ok);
    if (!folder) {
      d.SetFileTypes(2, new FilterSpec[] {
        new FilterSpec { Name = "Planilhas (Excel ou CSV)", Spec = "*.xlsx;*.csv" },
        new FilterSpec { Name = "Todos os arquivos", Spec = "*.*" } });
      d.SetFileTypeIndex(1);
    }
    if (!String.IsNullOrEmpty(start)) {
      try { Guid g = typeof(IShellItem).GUID; IShellItem si; SHCreateItemFromParsingName(start, IntPtr.Zero, ref g, out si); d.SetFolder(si); } catch {}
    }
    int hr = d.Show(owner);
    if (hr == unchecked((int)0x800704C7)) return "";
    if (hr != 0) Marshal.ThrowExceptionForHR(hr);
    IShellItem res; d.GetResult(out res);
    string p; res.GetDisplayName(0x80058000, out p);
    return p;
  }
}`;

const SCRIPT = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
${CSHARP}
'@
Add-Type -AssemblyName System.Windows.Forms
$f = New-Object System.Windows.Forms.Form
$f.ShowInTaskbar = $false; $f.TopMost = $true; $f.FormBorderStyle = 'None'
$a = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$f.Opacity = 0; $f.StartPosition = 'Manual'; $f.Size = New-Object System.Drawing.Size(1, 1)
$f.Location = New-Object System.Drawing.Point([int][Math]::Max($a.Left, $a.Left + ($a.Width - 960) / 2), [int][Math]::Max($a.Top, $a.Top + ($a.Height - 600) / 2))
$f.Show(); $f.Activate()
try {
  $p = [AchePick]::Pick($env:ACHE_PICK_KIND -eq 'folder', $env:ACHE_PICK_TITLE, $env:ACHE_PICK_OK, $env:ACHE_PICK_START, $f.Handle)
  [Console]::Out.Write('OK:' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($p)))
} finally { $f.Close() }
`;

let busy = null;

export function canPickNative() {
  return process.platform === 'win32';
}

// kind: 'sheet' | 'folder'. Devolve o caminho escolhido, ou '' se a pessoa cancelar.
export function pickNative(kind, { start = '' } = {}) {
  if (!canPickNative()) return Promise.reject(Object.assign(new Error('A janela de escolher só existe no Windows.'), { status: 501 }));
  if (busy) return busy; // um segundo clique não abre outra janela
  const folder = kind === 'folder';
  const env = {
    ...process.env,
    ACHE_PICK_KIND: folder ? 'folder' : 'sheet',
    ACHE_PICK_TITLE: folder ? 'Escolha a pasta dos livros digitais' : 'Escolha a planilha dos livros de papel',
    ACHE_PICK_OK: folder ? '&Usar esta pasta' : '&Usar esta planilha',
    ACHE_PICK_START: start || '',
  };
  const encoded = Buffer.from(SCRIPT, 'utf16le').toString('base64');
  busy = new Promise((resolve, reject) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { env, windowsHide: true });
    let out = '';
    let err = '';
    ps.stdout.on('data', (d) => { out += d; });
    ps.stderr.on('data', (d) => { err += d; });
    ps.on('error', (e) => reject(new Error(`Não consegui abrir a janela do Windows (${e.message}).`)));
    ps.on('close', () => {
      const m = out.match(/OK:([A-Za-z0-9+/=]*)/);
      if (m) return resolve(Buffer.from(m[1], 'base64').toString('utf8'));
      reject(new Error(`Não consegui abrir a janela do Windows. ${err.replace(/\s+/g, ' ').trim().slice(0, 200)}`));
    });
  }).finally(() => { busy = null; });
  return busy;
}
