$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'Run installer tests on a disposable GitHub runner only.' }
$dir = Join-Path $env:RUNNER_TEMP 'Lingua Setup Test'
$setup = (Resolve-Path '.\Lingua-Scripter-Setup-x64.exe').Path
function Install-App {
    $result = Start-Process $setup -ArgumentList "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /DIR=`"$dir`"" -Wait -PassThru
    if ($result.ExitCode) { throw "Setup failed: $($result.ExitCode)" }
}
Install-App
if ((Test-Path "$dir\data") -or (Test-Path "$dir\use-project-library.local")) { throw 'Unexpected private data' }
foreach ($file in 'Lingua Scripter.exe','WebView2Loader.dll','runtime\install.cjs','runtime\dist\index.html') {
    if ((Get-FileHash "$dir\$file").Hash -ne (Get-FileHash "Windows\$file").Hash) { throw "Mismatch: $file" }
}
node desktop/test-service.mjs "$dir\runtime"
if ($LASTEXITCODE) { throw 'Installed worker failed' }
New-Item -ItemType Directory "$dir\data" | Out-Null
Set-Content "$dir\data\library-test.txt" 'keep'
Install-App
if ((Get-Content "$dir\data\library-test.txt") -ne 'keep') { throw 'Upgrade changed library' }
$uninstall = Start-Process "$dir\unins000.exe" -ArgumentList '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -Wait -PassThru
if ($uninstall.ExitCode -or (Test-Path "$dir\Lingua Scripter.exe") -or (Get-Content "$dir\data\library-test.txt") -ne 'keep') { throw 'Uninstall failed or changed library' }
