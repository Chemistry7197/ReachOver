# Zeigt, welches Fenster vorne ist, und macht ein Bildschirmfoto
param($bild)
Add-Type 'using System;using System.Text;using System.Runtime.InteropServices;public class W{[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern int GetWindowText(IntPtr h,StringBuilder s,int n);[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();}'
$h=[W]::GetForegroundWindow();$s=New-Object Text.StringBuilder 200;[void][W]::GetWindowText($h,$s,200);"vorne: $h '$s'"
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$b=[Windows.Forms.Screen]::PrimaryScreen.Bounds;$m=New-Object Drawing.Bitmap $b.Width,$b.Height;[Drawing.Graphics]::FromImage($m).CopyFromScreen(0,0,0,0,$m.Size);$m.Save($bild)
