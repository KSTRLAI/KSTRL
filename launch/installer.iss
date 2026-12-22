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
DisableDirPage=yes
; Always the Kestrel Server folder: copies still in an older folder (Programs\Launch, Programs\Command Server) move
; here, and close-servers.ps1 removes the old folder.
UsePreviousAppDir=no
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
Source: "close-servers.ps1"; Flags: dontcopy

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
// Before installing: close every Kestrel Server on this PC (under any of its names, wherever it runs from) and remove
// the other copies, so the one being installed is the only one (close-servers.ps1; models, accounts and keys stay).
// Then, as before, wait for the old exe to be gone: it stays locked until its launcher has exited and cleaned up,
// and an install that finds it locked gives up silently during an in-app update.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Names: array[0..2] of String;
  I, N, Code: Integer;
  F: String;
begin
  Result := '';
  ExtractTemporaryFile('close-servers.ps1');
  if Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
          '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + ExpandConstant('{tmp}\close-servers.ps1') + '" -AppDir "' + ExpandConstant('{app}') + '"',
          '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0) then
    Log('close-servers.ps1 finished; details in %LOCALAPPDATA%\Launch\install-cleanup.log')
  else
  begin
    // PowerShell blocked or missing: at least close the servers by name. Not with /T: during an update from 0.12.0
    // this installer is a child of the copy being closed.
    Log(Format('close-servers.ps1 did not finish (%d); closing the servers by name', [Code]));
    Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM Kestrel-Server.exe /IM Command-Server.exe /IM Launch.exe', '', SW_HIDE, ewWaitUntilTerminated, Code);
  end;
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
