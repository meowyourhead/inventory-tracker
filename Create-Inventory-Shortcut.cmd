@echo off
rem Creates Inventory.lnk in the folder directly above this one.
rem Put this file beside Inventory.exe and double-click it, for example:
rem   E:\Inventory\Inventory.exe  ->  E:\Inventory.lnk
rem The shortcut targets Inventory.exe itself and takes its icon from the exe,
rem so Explorer, the Start menu and a pinned taskbar button all show the
rem Inventory icon. Run it again if the folder moves or the drive letter changes.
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
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; try { $s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:INV_LNK); $s.TargetPath=$env:INV_EXE; $s.WorkingDirectory=$env:INV_DIR; $s.IconLocation=$env:INV_EXE+',0'; $s.Description='Inventory'; $s.Save() } catch { Write-Host $_.Exception.Message; exit 1 }"
if not errorlevel 1 goto :created

rem Fallback where PowerShell is restricted: the same shortcut through VBScript.
set "VBS=%TEMP%\inventory-shortcut-%RANDOM%.vbs"
> "%VBS%" echo Set e = CreateObject("WScript.Shell").Environment("Process")
>> "%VBS%" echo Set s = CreateObject("WScript.Shell").CreateShortcut(e("INV_LNK"))
>> "%VBS%" echo s.TargetPath = e("INV_EXE")
>> "%VBS%" echo s.WorkingDirectory = e("INV_DIR")
>> "%VBS%" echo s.IconLocation = e("INV_EXE") ^& ",0"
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
