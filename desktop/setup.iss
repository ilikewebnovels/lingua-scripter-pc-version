#ifndef AppVersion
  #error Pass /DAppVersion=X.Y.Z to ISCC
#endif

[Setup]
AppId=LinguaScripter.Windows.x64
AppName=Lingua Scripter
AppVersion={#AppVersion}
VersionInfoVersion={#AppVersion}.0
AppPublisher=ilikewebnovels
AppUpdatesURL=https://github.com/ilikewebnovels/lingua-scripter-pc-version/releases/latest
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DefaultDirName={localappdata}\Programs\Lingua Scripter
DisableDirPage=no
AppendDefaultDirName=no
DisableProgramGroupPage=yes
UninstallDisplayIcon={app}\Lingua Scripter.exe
OutputDir=..
OutputBaseFilename=Lingua-Scripter-Setup-x64
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
RestartApplications=no

[Messages]
SelectDirDesc=For an existing portable library, select the folder containing Lingua Scripter.exe.

[Tasks]
Name: desktopicon; Description: "Create a desktop shortcut"

[Files]
Source: "..\Windows\Lingua Scripter.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\Windows\WebView2Loader.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\Windows\runtime\node.exe"; DestDir: "{app}\runtime"; Flags: ignoreversion
Source: "..\Windows\runtime\Node-LICENSE.txt"; DestDir: "{app}\runtime"; Flags: ignoreversion
Source: "..\Windows\runtime\library.exe"; DestDir: "{app}\runtime"; Flags: ignoreversion
Source: "..\Windows\runtime\worker.cjs"; DestDir: "{app}\runtime"; Flags: ignoreversion
Source: "..\Windows\runtime\install.cjs"; DestDir: "{app}\runtime"; Flags: ignoreversion
Source: "..\Windows\runtime\dist\*"; DestDir: "{app}\runtime\dist"; Flags: ignoreversion recursesubdirs

[Icons]
Name: "{userprograms}\Lingua Scripter"; Filename: "{app}\Lingua Scripter.exe"; WorkingDir: "{app}"
Name: "{userdesktop}\Lingua Scripter"; Filename: "{app}\Lingua Scripter.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\Lingua Scripter.exe"; WorkingDir: "{app}"; Description: "Launch Lingua Scripter"; Flags: postinstall nowait skipifsilent
