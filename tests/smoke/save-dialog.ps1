# Completes the application's real native Save dialog.
# UI Automation locates the controls; Win32 messages operate them, because the
# dialog's file box and buttons can be exposed as plain window handles only.
param(
  [Parameter(Mandatory)] [int] $AppProcessId,
  [Parameter(Mandatory)] [string] $Path,
  [switch] $Overwrite,
  [switch] $Cancel,
  [int] $TimeoutSec = 30
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class SmokeWin32 {
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageW")]
  public static extern IntPtr SendText(IntPtr hWnd, uint msg, IntPtr wParam, string lParam);
  [DllImport("user32.dll")]
  public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")]
  public static extern IntPtr SendMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")]
  public static extern IntPtr GetParent(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern int GetDlgCtrlID(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")]
  public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")]
  public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("kernel32.dll")]
  public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")]
  public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")]
  public static extern bool BringWindowToTop(IntPtr hWnd);
  public static bool ForceForeground(IntPtr hWnd) {
    IntPtr fg = GetForegroundWindow();
    if (fg == hWnd) return true;
    uint unused;
    uint fgThread = GetWindowThreadProcessId(fg, out unused);
    uint curThread = GetCurrentThreadId();
    if (fgThread != 0 && fgThread != curThread) {
      AttachThreadInput(curThread, fgThread, true);
    }
    BringWindowToTop(hWnd);
    ShowWindow(hWnd, 5); // SW_SHOW
    SetForegroundWindow(hWnd);
    if (fgThread != 0 && fgThread != curThread) {
      AttachThreadInput(curThread, fgThread, false);
    }
    return GetForegroundWindow() == hWnd;
  }
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageW")]
  public static extern IntPtr GetText(IntPtr hWnd, uint msg, IntPtr wParam, System.Text.StringBuilder lParam);
  public static string ReadText(IntPtr hWnd) {
    var sb = new System.Text.StringBuilder(2048);
    GetText(hWnd, 0x000D, (IntPtr)sb.Capacity, sb); // WM_GETTEXT
    return sb.ToString();
  }
}
'@
$WM_SETTEXT = 0x000C
$BM_CLICK = 0x00F5
$ua = [System.Windows.Automation.AutomationElement]
$tree = [System.Windows.Automation.TreeScope]
$cond = [System.Windows.Automation.PropertyCondition]
$anything = [System.Windows.Automation.Condition]::TrueCondition

function Find-Dialog([string] $name) {
  $byPid = New-Object $cond($ua::ProcessIdProperty, $AppProcessId)
  foreach ($w in $ua::RootElement.FindAll($tree::Children, $byPid)) {
    if ($w.Current.Name -eq $name) { return $w }
    foreach ($child in $w.FindAll($tree::Children, $anything)) {
      if ($child.Current.Name -eq $name -and $child.Current.ClassName -eq '#32770') { return $child }
    }
  }
  return $null
}

function Wait-For([scriptblock] $probe, [int] $seconds) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    $found = & $probe
    if ($found) { return $found }
    Start-Sleep -Milliseconds 150
  }
  return $null
}

function Click($element) {
  $pattern = $null
  if ($element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref] $pattern)) {
    $pattern.Invoke()
  } else {
    [void][SmokeWin32]::PostMessage([IntPtr]$element.Current.NativeWindowHandle, $BM_CLICK, [IntPtr]::Zero, [IntPtr]::Zero)
  }
}

$dialog = Wait-For { Find-Dialog 'Save As' } $TimeoutSec
if (-not $dialog) { throw 'Save As dialog did not appear' }

if ($Cancel) {
  Add-Type -AssemblyName System.Windows.Forms
  $dialogHwnd = [IntPtr]$dialog.Current.NativeWindowHandle
  [void][SmokeWin32]::ForceForeground($dialogHwnd)
  [System.Windows.Forms.SendKeys]::SendWait('{ESC}')
  $closed = Wait-For { if (-not [SmokeWin32]::IsWindow($dialogHwnd)) { $true } } 5
  if (-not $closed) { throw 'Save As dialog did not close after cancellation' }
  [Console]::Out.WriteLine('SAVE_CANCELLED')
  exit 0
}

$fileBox = Wait-For {
  $dialog.FindAll($tree::Descendants, (New-Object $cond($ua::AutomationIdProperty, '1001'))) |
    Where-Object { $_.Current.Name -notlike 'Address*' -and $_.Current.NativeWindowHandle -ne 0 } |
    Select-Object -First 1
} 15
if (-not $fileBox) { throw 'File name box not found' }

function Read-Value($element) {
  # The file name box is a plain Win32 Edit that UIA exposes as a Pane without ValuePattern; read its window text.
  $hwnd = $element.Current.NativeWindowHandle
  if ($hwnd -eq 0) { return $null }
  return [SmokeWin32]::ReadText([IntPtr]$hwnd)
}

function Describe-DialogControls {
  $controls = $dialog.FindAll($tree::Descendants, (New-Object $cond($ua::AutomationIdProperty, '1001')))
  return ($controls | ForEach-Object {
    "name='$($_.Current.Name)' class='$($_.Current.ClassName)' hwnd=$($_.Current.NativeWindowHandle) id=$([SmokeWin32]::GetDlgCtrlID([IntPtr]$_.Current.NativeWindowHandle)) focused=$($_.Current.HasKeyboardFocus)"
  }) -join '; '
}

function Abort([string] $why) {
  # Cancel the dialog so nothing is written anywhere, then fail loudly.
  if ([SmokeWin32]::GetForegroundWindow() -eq [IntPtr]$dialog.Current.NativeWindowHandle) {
    [System.Windows.Forms.SendKeys]::SendWait('{ESC}')
  }
  throw $why
}

# Only keyboard input updates the dialog's chosen file. (WM_SETTEXT changes the box text but the
# dialog still saves its own selection; that is how CP-013's first run overwrote a Downloads file.)
Add-Type -AssemblyName System.Windows.Forms
$dialogHwnd = [IntPtr]$dialog.Current.NativeWindowHandle
$fgReady = Wait-For {
  [void][SmokeWin32]::ForceForeground($dialogHwnd)
  if ([SmokeWin32]::GetForegroundWindow() -eq $dialogHwnd) { $true }
} 5
if (-not $fgReady) {
  # When running in a background/unfocused session where Windows disallows SetForegroundWindow,
  # drive the dialog via Win32 messages directly to its controls.
  $saveBtn = Wait-For {
    $dialog.FindAll($tree::Descendants, (New-Object $cond($ua::AutomationIdProperty, '1'))) |
      Where-Object { $_.Current.ClassName -eq 'Button' -and $_.Current.NativeWindowHandle -ne 0 } |
      Select-Object -First 1
  } 5
  if (-not $saveBtn) { Abort 'Save button not found' }

  $boxHwnd = [IntPtr]$fileBox.Current.NativeWindowHandle
  $btnHwnd = [IntPtr]$saveBtn.Current.NativeWindowHandle

  # Set full destination path into the file box
  [void][SmokeWin32]::SendText($boxHwnd, 0x000C, [IntPtr]::Zero, $Path)
  $parentHwnd = [SmokeWin32]::GetParent($boxHwnd)
  $ctrlId = [SmokeWin32]::GetDlgCtrlID($boxHwnd)
  $wParam = [IntPtr]((0x0300 -shl 16) -bor ($ctrlId -band 0xFFFF))
  [void][SmokeWin32]::SendMessage($parentHwnd, 0x0111, $wParam, $boxHwnd)
  Start-Sleep -Milliseconds 250

  $observedPath = Read-Value $fileBox
  if ($observedPath -ne $Path) { Abort "Save As path was not accepted. Expected '$Path'; dialog contains '$observedPath'. Controls: $(Describe-DialogControls)" }

  # Click Save button
  [void][SmokeWin32]::PostMessage($btnHwnd, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
} else {
  # The box normally has focus when the dialog opens; UIA cannot focus it directly, so only try.
  try { $fileBox.SetFocus() } catch { }
  Start-Sleep -Milliseconds 200
  $focused = $ua::FocusedElement
  if ($focused.Current.NativeWindowHandle -ne $fileBox.Current.NativeWindowHandle) { Abort 'File name box did not take keyboard focus.' }
  # SendKeys treats + ^ % ~ ( ) { } [ ] as commands, so escape them.
  $escaped = [regex]::Replace($Path, '[+^%~(){}\[\]]', { param($m) '{' + $m.Value + '}' })
  function Type-Box([string] $text) {
    $escapedText = [regex]::Replace($text, '[+^%~(){}\[\]]', { param($m) '{' + $m.Value + '}' })
    for ($attempt = 1; $attempt -le 5; $attempt++) {
      [void][SmokeWin32]::ForceForeground($dialogHwnd)
      if ([SmokeWin32]::GetForegroundWindow() -ne $dialogHwnd) { Abort 'Save As dialog lost the foreground; refusing to type.' }
      [System.Windows.Forms.SendKeys]::SendWait('^a')
      [System.Windows.Forms.SendKeys]::SendWait('{DEL}')
      Start-Sleep -Milliseconds 100
      [System.Windows.Forms.SendKeys]::SendWait($escapedText)
      if (Wait-For { if ((Read-Value $fileBox) -eq $text) { $true } } 3) { return }
      Start-Sleep -Milliseconds 200
    }
  }
  # Step 1: navigate the dialog into the destination folder (typing a folder + Enter changes folder),
  # so even a misread name can only land in the test folder, never in the user's last-used folder.
  $folder = Split-Path -Parent $Path
  Type-Box $folder
  if ((Read-Value $fileBox) -ne $folder) { Abort "Folder path was not accepted: '$folder'." }
  [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
  Start-Sleep -Milliseconds 900
  $addressBar = $dialog.FindAll($tree::Descendants, (New-Object $cond($ua::AutomationIdProperty, '1001'))) | Where-Object { $_.Current.Name -like 'Address*' } | Select-Object -First 1
  $leaf = Split-Path -Leaf $folder
  if (-not $addressBar -or $addressBar.Current.Name -notlike "*$leaf*") { Abort "Dialog did not move to the destination folder (address: '$($addressBar.Current.Name)')." }
  # Step 2: after navigation, focus the actual filename edit and enter only the leaf name.
  # Full paths typed here can be ignored by the common dialog after it has changed folders.
  [void][SmokeWin32]::ForceForeground($dialogHwnd)
  if ([SmokeWin32]::GetForegroundWindow() -ne $dialogHwnd) { Abort 'Save As dialog lost the foreground; refusing to type.' }
  try { $fileBox.SetFocus() } catch { }
  $boxHwnd = [IntPtr]$fileBox.Current.NativeWindowHandle
  $hasFocus = Wait-For { if ($ua::FocusedElement.Current.NativeWindowHandle -eq $boxHwnd) { $true } } 3
  if (-not $hasFocus) { Abort "File name box did not regain focus after folder navigation. Controls: $(Describe-DialogControls)" }
  $fileName = Split-Path -Leaf $Path
  Type-Box $fileName
  $observedName = Read-Value $fileBox
  if ($observedName -ne $fileName) { Abort "File name was not accepted in the verified destination folder. Expected '$fileName'; dialog contains '$observedName'. Controls: $(Describe-DialogControls)" }

  # Enter in the name box saves exactly the typed text; clicking Save could commit an autocomplete pick.
  [void][SmokeWin32]::ForceForeground($dialogHwnd)
  if ([SmokeWin32]::GetForegroundWindow() -ne $dialogHwnd) { Abort 'Save As dialog lost the foreground; refusing to save.' }
  [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
}

$confirm = Wait-For { Find-Dialog 'Confirm Save As' } ($(if ($Overwrite) { 10 } else { 3 }))
if ($confirm -and -not $Overwrite) {
  # Never replace an existing file unless the run asked for it.
  $no = $confirm.FindFirst($tree::Descendants, (New-Object $cond($ua::NameProperty, 'No')))
  if ($no) { Click $no }
  Start-Sleep -Milliseconds 300
  Abort "Destination already exists; overwrite was not requested: $Path"
}
if ($Overwrite -and $confirm) {
  # The dialog may skip its prompt (for example when the file is locked); answer it only if shown.
  $yes = $confirm.FindFirst($tree::Descendants, (New-Object $cond($ua::NameProperty, 'Yes')))
  if (-not $yes) { throw 'Yes button not found' }
  Click $yes
}

# Saving is only finished when the dialog has closed. Windows refuses some destinations itself
# (for example a file another program holds open) and keeps the dialog open behind a message box.
function Find-Message {
  $candidates = @()
  # Some common-dialog error prompts are hosted by a Windows shell process rather than the app PID.
  foreach ($w in $ua::RootElement.FindAll($tree::Children, $anything)) {
    $candidates += $w
    $candidates += @($w.FindAll($tree::Children, $anything))
  }
  # The message box is often titled "Save As" too, so tell it apart by window handle.
  return $candidates | Where-Object { $_.Current.ClassName -eq '#32770' -and [IntPtr]$_.Current.NativeWindowHandle -ne $dialogHwnd } | Select-Object -First 1
}
$closed = Wait-For { if (-not [SmokeWin32]::IsWindow($dialogHwnd)) { $true } } 10
if (-not $closed) {
  $message = Find-Message
  $text = 'no message box found'
  if ($message) {
    $parts = @($message.FindAll($tree::Descendants, (New-Object $cond($ua::ControlTypeProperty, [System.Windows.Automation.ControlType]::Text))) | ForEach-Object { $_.Current.Name } | Where-Object { $_ })
    $text = "message '$($message.Current.Name)': " + ($parts -join ' ')
    $ok = $message.FindFirst($tree::Descendants, (New-Object $cond($ua::NameProperty, 'OK')))
    if ($ok) { Click $ok } else { [void][SmokeWin32]::PostMessage([IntPtr]$message.Current.NativeWindowHandle, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) } # WM_CLOSE
    Start-Sleep -Milliseconds 500
  }
  # Cancel through the dialog's real button first. The Win32 owner command alone does not close
  # every modern common-dialog implementation when a filesystem error prompt was dismissed.
  $cancel = $dialog.FindFirst($tree::Descendants, (New-Object $cond($ua::NameProperty, 'Cancel')))
  if ($cancel) { Click $cancel }
  $gone = Wait-For { if (-not [SmokeWin32]::IsWindow($dialogHwnd)) { $true } } 3
  if (-not $gone) {
    [void][SmokeWin32]::ForceForeground($dialogHwnd)
    [System.Windows.Forms.SendKeys]::SendWait('{ESC}')
    $gone = Wait-For { if (-not [SmokeWin32]::IsWindow($dialogHwnd)) { $true } } 3
  }
  # One unwrapped stdout line (error records can be wrapped), then a distinct exit code.
  [Console]::Out.WriteLine("SAVE_REFUSED: Save As stayed open; $text; dialog cancelled=$([bool]$gone)")
  exit 3
}
