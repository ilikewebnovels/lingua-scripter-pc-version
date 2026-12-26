$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$dir = Join-Path $PSScriptRoot ('target\smoke-' + [guid]::NewGuid())
New-Item -Type Directory -Path $dir | Out-Null
tar.exe -xf "$PSScriptRoot\..\Lingua-Scripter-Windows-x64.zip" -C $dir
if ($LASTEXITCODE -or (Test-Path "$dir\use-project-library.local") -or (Test-Path "$dir\data")) { throw 'Invalid portable archive' }
New-Item -Type Directory -Path "$dir\data" | Out-Null
Set-Content -Encoding Ascii -Path "$dir\data\projects.json" -Value '[{"id":"sample","name":"SQLite sample","createdAt":1,"updatedAt":2}]'
$app = Start-Process "$dir\Lingua Scripter.exe" -PassThru
try {
    $limit = [DateTime]::Now.AddSeconds(35)
    do {
        Start-Sleep -Milliseconds 500
        $app.Refresh()
        if ($app.HasExited) { throw "Startup failed: $($app.ExitCode)" }
        if ($app.MainWindowHandle -eq 0) { continue }
        $window = [Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
        $buttons = $window.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Button))
        $names = @($buttons | ForEach-Object { $_.Current.Name })
        $labels = $window.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.Name }
    } until (($labels -match 'SQLite sample') -or [DateTime]::Now -gt $limit)
    Write-Output $names
    if (!($names -match 'Project|Book|Create|Import|Settings')) { throw 'Could not confirm WebView controls' }
    if (!(Test-Path "$dir\data\lingua.sqlite3")) { throw 'Portable storage missing' }
    if (!($labels -match 'SQLite sample')) { throw 'Missing migrated sample' }
} finally {
    if (!$app.HasExited) {
        $null = $app.CloseMainWindow()
        if (!$app.WaitForExit(15000)) { $app.Kill(); throw 'Window did not close cleanly' }
    }
    Get-Content "$dir\startup.log" -ErrorAction SilentlyContinue
}
 # WebView2 can keep its profile locked briefly after the host exits.
for ($attempt=0; $attempt -lt 30; $attempt++) {
    try { [System.IO.Directory]::Delete($dir, $true); break }
    catch {
        if ($attempt -eq 29) { throw }
        Start-Sleep -Milliseconds 500
    }
}
Write-Output 'Desktop launch and shutdown passed.'
