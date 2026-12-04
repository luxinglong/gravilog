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
