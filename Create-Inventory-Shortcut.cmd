@echo off
rem Creates Inventory.lnk in the folder directly above this one.
rem Put this file beside Inventory.exe and double-click it, for example:
rem   E:\Inventory\Inventory.exe  ->  E:\Inventory.lnk
rem The shortcut targets Inventory.exe itself. Windows 11 will not draw a
rem shortcut's icon from an exe on a network share, so the icon comes from a
rem local copy, %LOCALAPPDATA%\Inventory\Inventory.ico, that Inventory 1.0.11+
rem writes on every PC it runs on. One shortcut on a shared folder therefore
rem shows the icon in Explorer and on the taskbar for every user and PC.
rem Run it again if the folder moves or the drive letter changes.
rem No parenthesised blocks: paths such as "Inventory (Lab)" contain ")".
setlocal EnableExtensions DisableDelayedExpansion

set "APPDIR=%~dp0"
set "EXE=%APPDIR%Inventory.exe"
if not exist "%EXE%" goto :noexe

set "WORKDIR=%APPDIR:~0,-1%"
for %%I in ("%WORKDIR%\..") do set "PARENT=%%~fI"
if /i "%PARENT%"=="%APPDIR%" goto :atroot
if "%PARENT:~-1%"=="\" set "PARENT=%PARENT:~0,-1%"
set "LNK=%PARENT%\Inventory.lnk"

rem Paths go to PowerShell through environment variables, so quotes,
rem apostrophes and brackets in folder names cannot break the command.
set "INV_EXE=%EXE%"
set "INV_DIR=%WORKDIR%"
set "INV_LNK=%LNK%"
set "INV_ICON=%EXE%"
set "LOCALICO=%LOCALAPPDATA%\Inventory\Inventory.ico"

rem Only 1.0.11+ knows --install-icon; an older exe would just open the app.
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { if ([version](Get-Item -LiteralPath $env:INV_EXE).VersionInfo.FileVersion -ge [version]'1.0.11') { exit 0 } } catch {}; exit 1"
if errorlevel 1 goto :oldexe
start "" /wait "%EXE%" --install-icon
if not exist "%LOCALICO%" goto :noicon
rem %% keeps %LOCALAPPDATA% unexpanded, so each user's own folder is used.
set "INV_ICON=%%LOCALAPPDATA%%\Inventory\Inventory.ico"
goto :make

:oldexe
echo Note: this Inventory.exe is older than 1.0.11. On a network share the
echo shortcut may show a blank icon. Update Inventory, then run this again.
echo.
goto :make

:noicon
echo Note: the icon could not be saved to:
echo   "%LOCALICO%"
echo The shortcut will use the icon inside Inventory.exe instead.
echo.

:make
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; try { $s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:INV_LNK); $s.TargetPath=$env:INV_EXE; $s.WorkingDirectory=$env:INV_DIR; $s.IconLocation=$env:INV_ICON+',0'; $s.Description='Inventory'; $s.Save() } catch { Write-Host $_.Exception.Message; exit 1 }"
if not errorlevel 1 goto :created

rem Fallback where PowerShell is restricted: the same shortcut through VBScript.
set "VBS=%TEMP%\inventory-shortcut-%RANDOM%.vbs"
> "%VBS%" echo Set e = CreateObject("WScript.Shell").Environment("Process")
>> "%VBS%" echo Set s = CreateObject("WScript.Shell").CreateShortcut(e("INV_LNK"))
>> "%VBS%" echo s.TargetPath = e("INV_EXE")
>> "%VBS%" echo s.WorkingDirectory = e("INV_DIR")
>> "%VBS%" echo s.IconLocation = e("INV_ICON") ^& ",0"
>> "%VBS%" echo s.Description = "Inventory"
>> "%VBS%" echo s.Save
cscript //nologo //B "%VBS%"
set "VBSERR=%ERRORLEVEL%"
del "%VBS%" >nul 2>&1
if not "%VBSERR%"=="0" goto :failed
if not exist "%LNK%" goto :failed

:created

rem Ask Explorer to refresh its icon cache so the new shortcut shows the icon at once.
if exist "%SystemRoot%\System32\ie4uinit.exe" "%SystemRoot%\System32\ie4uinit.exe" -show >nul 2>&1

echo Shortcut created:
echo   "%LNK%"
echo Target:
echo   "%EXE%"
echo Icon:
echo   "%INV_ICON%"
echo.
pause
exit /b 0

:noexe
echo Inventory.exe was not found in:
echo   "%APPDIR%"
echo Put this script in the same folder as Inventory.exe and run it again.
echo.
pause
exit /b 1

:atroot
echo Inventory.exe is at the top of the drive:
echo   "%APPDIR%"
echo There is no folder above it. Move Inventory.exe into a folder first.
echo.
pause
exit /b 1

:failed
echo The shortcut could not be created in:
echo   "%PARENT%"
echo Check that the folder is writable. A drive root such as C:\ may need administrator rights.
echo.
pause
exit /b 1
