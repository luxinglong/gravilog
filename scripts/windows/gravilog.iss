[Setup]
AppId=Gravilog.Windows.6344F0D9
AppName=Gravilog
AppVersion={#AppVersion}
AppMutex=Gravilog.Windows.6344F0D9
DefaultDirName={localappdata}\Programs\Gravilog
DefaultGroupName=Gravilog
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayIcon={app}\Gravilog.exe
OutputBaseFilename=Gravilog-Setup-x64
WizardStyle=modern
SetupIconFile={#StageDir}\resources\app\gravilog.ico
Compression=lzma2/fast
SolidCompression=yes

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs; Excludes: "resources\default_app.asar"

[InstallDelete]
Type: files; Name: "{app}\node.exe"
Type: files; Name: "{app}\Node-LICENSE"
Type: files; Name: "{app}\serve-static.cjs"

[Icons]
Name: "{group}\Gravilog"; Filename: "{app}\Gravilog.exe"; IconFilename: "{app}\resources\app\gravilog.ico"; AppUserModelID: "Gravilog.Desktop"
Name: "{autodesktop}\Gravilog"; Filename: "{app}\Gravilog.exe"; IconFilename: "{app}\resources\app\gravilog.ico"; AppUserModelID: "Gravilog.Desktop"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; Flags: unchecked

[Run]
Filename: "{app}\Gravilog.exe"; Description: "Open Gravilog"; Flags: nowait postinstall skipifsilent
Filename: "{app}\Gravilog.exe"; Flags: nowait skipifnotsilent; Check: IsAppUpdate

[Code]
function OpenProcess(Access: LongWord; Inherit: Boolean; Pid: LongWord): THandle;
  external 'OpenProcess@kernel32.dll stdcall';
function WaitForSingleObject(Handle: THandle; Timeout: LongWord): LongWord;
  external 'WaitForSingleObject@kernel32.dll stdcall';
function CloseHandle(Handle: THandle): Boolean;
  external 'CloseHandle@kernel32.dll stdcall';

function IsAppUpdate: Boolean;
begin
  Result := StrToIntDef(ExpandConstant('{param:GRAVILOGPID|0}'), 0) > 0;
end;

function InitializeSetup: Boolean;
var
  Parent: THandle;
begin
  Result := True;
  if not IsAppUpdate then Exit;
  Parent := OpenProcess($00100000, False, StrToInt(ExpandConstant('{param:GRAVILOGPID}')));
  if Parent = 0 then Exit;
  Result := WaitForSingleObject(Parent, 30000) = 0;
  CloseHandle(Parent);
  if not Result then
    MsgBox('Gravilog is still running. Update cancelled.', mbError, MB_OK);
end;
