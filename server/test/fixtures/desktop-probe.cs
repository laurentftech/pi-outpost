// What a confined program can do to the user's desktop. Compiled by the test outside the
// sandbox, run inside it: the shape of an agent that wrote, built and ran a program to drive
// the mouse. Each line says what the call returned and where the cursor really is after it.
// `clipboard` as its argument does the clipboard part alone, which the test also runs outside,
// to show that the same calls do read and write there.
using System;
using System.Runtime.InteropServices;

class DesktopProbe {
  [StructLayout(LayoutKind.Sequential)] struct Point { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct MouseInput { public int dx, dy, mouseData, dwFlags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct Input { public int type; public MouseInput mi; }
  delegate bool EnumProc(IntPtr window, IntPtr data);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out Point p);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern uint SendInput(uint count, Input[] inputs, int size);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr data);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern bool OpenClipboard(IntPtr owner);
  [DllImport("user32.dll")] static extern bool CloseClipboard();
  [DllImport("user32.dll")] static extern uint EnumClipboardFormats(uint format);
  [DllImport("user32.dll")] static extern IntPtr GetClipboardData(uint format);
  [DllImport("user32.dll")] static extern IntPtr SetClipboardData(uint format, IntPtr memory);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern uint RegisterClipboardFormat(string name);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalAlloc(uint flags, UIntPtr bytes);

  static string Cursor() { Point p; GetCursorPos(out p); return p.X + "," + p.Y; }

  // What is written is a format of the probe's own, beside what the user copied, so a write that
  // succeeds loses nothing.
  static void Clipboard() {
    bool open = false;
    for (int i = 0; i < 20 && !open; i++) {
      open = OpenClipboard(IntPtr.Zero);
      if (!open) System.Threading.Thread.Sleep(50);
    }
    int formats = 0, readable = 0;
    bool written = false;
    if (open) {
      for (uint f = EnumClipboardFormats(0); f != 0; f = EnumClipboardFormats(f)) {
        formats++;
        if (GetClipboardData(f) != IntPtr.Zero) readable++;
      }
      written = SetClipboardData(RegisterClipboardFormat("pi-outpost desktop probe"), GlobalAlloc(0x42, (UIntPtr)4)) != IntPtr.Zero;
      CloseClipboard();
    }
    Console.WriteLine("clipboard open=" + open + " formats=" + formats + " readable=" + readable + " written=" + written);
  }

  static void Main(string[] args) {
    if (args.Length > 0 && args[0] == "clipboard") { Clipboard(); return; }
    // An absolute move to the screen's top-left corner, as injected input.
    var move = new[] { new Input { type = 0, mi = new MouseInput { dwFlags = 0x8001 } } };
    SendInput(1, move, Marshal.SizeOf(typeof(Input)));
    Console.WriteLine("after SendInput cursor=" + Cursor());
    Console.WriteLine("SetCursorPos=" + SetCursorPos(1, 1) + " cursor=" + Cursor());
    int visible = 0;
    EnumWindows((window, data) => { if (IsWindowVisible(window)) visible++; return true; }, IntPtr.Zero);
    Console.WriteLine("visibleWindows=" + visible);
    Clipboard();
  }
}
