# Diagnostic: dumps the editable elements of the app's open Save As dialog (no changes made).
param([Parameter(Mandatory)] [int] $AppProcessId)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$ua = [System.Windows.Automation.AutomationElement]
$tree = [System.Windows.Automation.TreeScope]
$byPid = New-Object System.Windows.Automation.PropertyCondition($ua::ProcessIdProperty, $AppProcessId)
$deadline = (Get-Date).AddSeconds(20)
$dialog = $null
while (-not $dialog -and (Get-Date) -lt $deadline) {
  foreach ($w in $ua::RootElement.FindAll($tree::Children, $byPid)) {
    if ($w.Current.Name -eq 'Save As') { $dialog = $w; break }
    foreach ($child in $w.FindAll($tree::Children, [System.Windows.Automation.Condition]::TrueCondition)) {
      if ($child.Current.Name -eq 'Save As' -and $child.Current.ClassName -eq '#32770') { $dialog = $child; break }
    }
  }
  Start-Sleep -Milliseconds 300
}
if (-not $dialog) { 'NO DIALOG'; foreach ($w in $ua::RootElement.FindAll($tree::Children, $byPid)) { "top: [$($w.Current.ClassName)] $($w.Current.Name)" }; exit 1 }
"dialog class=$($dialog.Current.ClassName) hwnd=$($dialog.Current.NativeWindowHandle)"
Start-Sleep -Milliseconds 800
foreach ($e in $dialog.FindAll($tree::Descendants, [System.Windows.Automation.Condition]::TrueCondition)) {
  $c = $e.Current
  if ($c.ControlType.ProgrammaticName -match 'Edit|ComboBox' -or $c.AutomationId -in '1001','1148','FileNameControlHost','1') {
    $v = $null; $p = $null
    if ($e.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref] $p)) { $v = $p.Current.Value }
    "{0} id='{1}' name='{2}' class='{3}' hwnd={4} focus={5} value='{6}'" -f $c.ControlType.ProgrammaticName, $c.AutomationId, $c.Name, $c.ClassName, $c.NativeWindowHandle, $c.HasKeyboardFocus, $v
  }
}
$f = $ua::FocusedElement
"FOCUSED: $($f.Current.ControlType.ProgrammaticName) id='$($f.Current.AutomationId)' pid=$($f.Current.ProcessId) name='$($f.Current.Name)'"
