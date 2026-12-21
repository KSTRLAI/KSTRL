; Command Server installer (Inno Setup). Built by the "Build Command Server" workflow:  iscc /DMyVersion=<version> installer.iss
; Per-user install (no admin): %LOCALAPPDATA%\Programs\Command Server (an update keeps an older Launch folder), Start menu + desktop shortcuts, listed in Settings → Apps.

#ifndef MyVersion
  #define MyVersion "0.0.0"
#endif

[Setup]
AppId={{8C6F7E2A-4B1D-4E5C-9A7B-1D2E3F4A5B6C}
; Same AppId as when it was called Launch and then Kestrel Server, so an update replaces it in place.
AppName=Command Server
AppVersion={#MyVersion}
AppVerName=Command Server {#MyVersion}
AppPublisher=KSTRL
AppPublisherURL=https://github.com/KSTRLAI/KSTRL
DefaultDirName={localappdata}\Programs\Command Server
DefaultGroupName=Command Server
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
OutputDir=dist
OutputBaseFilename=Command-Server-Setup
SetupIconFile=assets\icon.ico
UninstallDisplayIcon={app}\Command-Server.exe
UninstallDisplayName=Command Server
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
Source: "dist\Command-Server.exe"; DestDir: "{app}"; Flags: ignoreversion

[InstallDelete]
; Updating from Launch or Kestrel Server (its earlier names): remove the old exe and its shortcuts.
Type: files; Name: "{app}\Launch.exe"
Type: files; Name: "{autoprograms}\Launch.lnk"
Type: files; Name: "{autodesktop}\Launch.lnk"
Type: files; Name: "{app}\Kestrel-Server.exe"
Type: files; Name: "{autoprograms}\Kestrel Server.lnk"
Type: files; Name: "{autodesktop}\Kestrel Server.lnk"

[Icons]
Name: "{autoprograms}\Command Server"; Filename: "{app}\Command-Server.exe"
Name: "{autodesktop}\Command Server"; Filename: "{app}\Command-Server.exe"; Tasks: desktopicon

[Run]
; normal install: a checkbox on the last page
Filename: "{app}\Command-Server.exe"; Description: "Open Command Server"; Flags: nowait postinstall skipifsilent
; silent install (an in-app update): reopen it by itself
Filename: "{app}\Command-Server.exe"; Flags: nowait; Check: WizardSilent

[UninstallDelete]
; The runtime (Python + PyTorch) and window profile (still in the Launch data folder, which keeps accounts and keys). Your downloaded models and API keys in %USERPROFILE%\.launch are kept.
Type: filesandordirs; Name: "{localappdata}\Launch\runtime"
Type: filesandordirs; Name: "{localappdata}\Launch\app"
Type: filesandordirs; Name: "{localappdata}\Launch\ui-profile"
Type: files; Name: "{app}\Command-Server.old*.exe"
Type: files; Name: "{app}\Command-Server.new.exe"
Type: files; Name: "{app}\Launch.old*.exe"
Type: files; Name: "{app}\Kestrel-Server.old*.exe"
