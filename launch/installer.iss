; Kestrel Server installer (Inno Setup). Built by the "Build Kestrel Server" workflow:  iscc /DMyVersion=<version> installer.iss
; Per-user install (no admin): %LOCALAPPDATA%\Programs\Kestrel Server (an update keeps an older Launch folder), Start menu + desktop shortcuts, listed in Settings → Apps.

#ifndef MyVersion
  #define MyVersion "0.0.0"
#endif

[Setup]
AppId={{8C6F7E2A-4B1D-4E5C-9A7B-1D2E3F4A5B6C}
; Same AppId as when it was called Launch, Kestrel Server and Command Server, so an update replaces it in place.
AppName=Kestrel Server
AppVersion={#MyVersion}
AppVerName=Kestrel Server {#MyVersion}
AppPublisher=KSTRL
AppPublisherURL=https://github.com/KSTRLAI/KSTRL
DefaultDirName={localappdata}\Programs\Kestrel Server
DefaultGroupName=Kestrel Server
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
OutputDir=dist
OutputBaseFilename=Kestrel-Server-Setup
SetupIconFile=assets\icon.ico
UninstallDisplayIcon={app}\Kestrel-Server.exe
UninstallDisplayName=Kestrel Server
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
Source: "dist\Kestrel-Server.exe"; DestDir: "{app}"; Flags: ignoreversion

[InstallDelete]
; Updating from Launch or Command Server (its earlier names): remove the old exe and its shortcuts.
Type: files; Name: "{app}\Launch.exe"
Type: files; Name: "{autoprograms}\Launch.lnk"
Type: files; Name: "{autodesktop}\Launch.lnk"
Type: files; Name: "{app}\Command-Server.exe"
Type: files; Name: "{autoprograms}\Command Server.lnk"
Type: files; Name: "{autodesktop}\Command Server.lnk"

[Icons]
Name: "{autoprograms}\Kestrel Server"; Filename: "{app}\Kestrel-Server.exe"
Name: "{autodesktop}\Kestrel Server"; Filename: "{app}\Kestrel-Server.exe"; Tasks: desktopicon

[Run]
; normal install: a checkbox on the last page
Filename: "{app}\Kestrel-Server.exe"; Description: "Open Kestrel Server"; Flags: nowait postinstall skipifsilent
; silent install (an in-app update): reopen it by itself
Filename: "{app}\Kestrel-Server.exe"; Flags: nowait; Check: WizardSilent

[UninstallDelete]
; The runtime (Python + PyTorch) and window profile (still in the Launch data folder, which keeps accounts and keys). Your downloaded models and API keys in %USERPROFILE%\.launch are kept.
Type: filesandordirs; Name: "{localappdata}\Launch\runtime"
Type: filesandordirs; Name: "{localappdata}\Launch\app"
Type: filesandordirs; Name: "{localappdata}\Launch\ui-profile"
Type: files; Name: "{app}\Kestrel-Server.old*.exe"
Type: files; Name: "{app}\Kestrel-Server.new.exe"
Type: files; Name: "{app}\Launch.old*.exe"
Type: files; Name: "{app}\Command-Server.old*.exe"

[Code]
// An in-app update runs this installer silently. Wait for the running copy to finish closing before replacing its
// files: the exe stays locked until its launcher has exited and cleaned up, and a silent install that finds it
// locked gives up without a word, which left nothing running after an update. The exe is about to be replaced
// anyway, so once it can be deleted the old copy is gone.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Names: array[0..2] of String;
  I, N: Integer;
  F: String;
begin
  Result := '';
  if not WizardSilent then
    exit;
  Names[0] := 'Kestrel-Server.exe';
  Names[1] := 'Command-Server.exe';
  Names[2] := 'Launch.exe';
  for I := 0 to 2 do
  begin
    F := ExpandConstant('{app}\') + Names[I];
    N := 0;
    while FileExists(F) and (not DeleteFile(F)) and (N < 120) do
    begin
      Sleep(500);
      N := N + 1;
    end;
    if N > 0 then
      Log(Format('Waited %d ms for %s to close', [N * 500, Names[I]]));
  end;
end;
