$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$tools = (Resolve-Path '../node_modules/.lingua-build').Path
$env:JAVA_HOME = (Get-ChildItem "$tools/jdk-21*" -Directory | Select-Object -First 1).FullName
$env:GRADLE_USER_HOME = "$tools/home"
$env:ANDROID_HOME = "$tools/sdk"
$folder = "$env:USERPROFILE\.android\lingua-scripter"
New-Item -ItemType Directory -Force $folder | Out-Null
$env:LINGUA_STORE = "$folder\release.p12"
$passwordFile = "$folder\password.dpapi"
try {
    if (!(Test-Path $passwordFile)) {
        if (Test-Path $env:LINGUA_STORE) { throw 'Restore the original signing password.' }
        $bytes = New-Object byte[] 32
        [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
        ConvertTo-SecureString ([Convert]::ToBase64String($bytes)) -AsPlainText -Force | ConvertFrom-SecureString | Set-Content $passwordFile
    }
    $secure = Get-Content $passwordFile | ConvertTo-SecureString
    $env:LINGUA_PASSWORD = [Net.NetworkCredential]::new('', $secure).Password
    if (!(Test-Path $env:LINGUA_STORE)) {
        & "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -alias lingua -keystore $env:LINGUA_STORE -storetype PKCS12 -storepass:env LINGUA_PASSWORD -keypass:env LINGUA_PASSWORD -keyalg RSA -keysize 3072 -validity 12000 -dname 'CN=Lingua Scripter'
        if ($LASTEXITCODE) { throw 'Signing key generation failed' }
    }
    & "$tools\gradle-8.11.1\bin\gradle.bat" --no-daemon --max-workers=3 --console=plain -q :app:assembleDebug :app:assembleRelease
    if ($LASTEXITCODE) { throw 'Build failed' }
    foreach ($kind in 'release','debug') {
        $apk = "app/build/outputs/apk/$kind/app-$kind.apk"
        & "$env:JAVA_HOME\bin\java.exe" -jar "$env:ANDROID_HOME/build-tools/34.0.0/lib/apksigner.jar" verify $apk
        if ($LASTEXITCODE) { throw 'Signature verification failed' }
        Copy-Item $apk "../Lingua-Scripter-1.1-$kind.apk" -Force
    }
} finally { Remove-Item Env:LINGUA_PASSWORD -ErrorAction SilentlyContinue }
