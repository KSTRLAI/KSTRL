; Launch installer (Inno Setup). Built by the "Build Launch" workflow:  iscc /DMyVersion=<version> installer.iss
; Per-user install (no admin): %LOCALAPPDATA%\Programs\Launch, Start menu + desktop shortcuts, listed in Settings → Apps.

#ifndef MyVersion
  #define MyVersion "0.0.0"
#endif

[Setup]
AppId={{8C6F7E2A-4B1D-4E5C-9A7B-1D2E3F4A5B6C}
AppName=Launch
AppVersion={#MyVersion}
AppVerName=Launch {#MyVersion}
AppPublisher=KSTRL
AppPublisherURL=https://github.com/KSTRLAI/KSTRL
DefaultDirName={localappdata}\Programs\Launch
DefaultGroupName=Launch
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
OutputDir=dist
OutputBaseFilename=Launch-Setup
SetupIconFile=assets\icon.ico
UninstallDisplayIcon={app}\Launch.exe
UninstallDisplayName=Launch
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes
RestartApplications=no

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"

[Files]
Source: "dist\Launch.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Launch"; Filename: "{app}\Launch.exe"
Name: "{autodesktop}\Launch"; Filename: "{app}\Launch.exe"; Tasks: desktopicon

[Run]
; normal install: a checkbox on the last page
Filename: "{app}\Launch.exe"; Description: "Open Launch"; Flags: nowait postinstall skipifsilent
; silent install (an in-app update): reopen Launch by itself
Filename: "{app}\Launch.exe"; Flags: nowait; Check: WizardSilent

[UninstallDelete]
; Launch's runtime (Python + PyTorch) and window profile. Your downloaded models and API keys in %USERPROFILE%\.launch are kept.
Type: filesandordirs; Name: "{localappdata}\Launch\runtime"
Type: filesandordirs; Name: "{localappdata}\Launch\app"
Type: filesandordirs; Name: "{localappdata}\Launch\ui-profile"
Type: files; Name: "{app}\Launch.old*.exe"
Type: files; Name: "{app}\Launch.new.exe"
