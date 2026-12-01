@echo off
setlocal
pushd "%~dp0" || exit /b 1

set "KVREMOTE_CSC=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%KVREMOTE_CSC%" set "KVREMOTE_CSC=%SystemRoot%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%KVREMOTE_CSC%" (
    echo The Windows .NET Framework C# compiler was not found.
    goto failed
)

if not exist "build" mkdir "build"
"%KVREMOTE_CSC%" /nologo /codepage:65001 /target:winexe /optimize+ /platform:anycpu /out:build\KVRemoteHost.exe /reference:System.Web.Extensions.dll source\KVRemoteConfig.cs source\NativeHost.cs
if errorlevel 1 goto failed

"%KVREMOTE_CSC%" /nologo /codepage:65001 /target:winexe /optimize+ /platform:anycpu /out:KVRemoteSetup.exe /reference:System.Web.Extensions.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /resource:build\KVRemoteHost.exe,KVRemoteHost.exe source\KVRemoteConfig.cs source\Setup.cs
if errorlevel 1 goto failed

echo Built KVRemoteSetup.exe. Use it next to the extension folder.
popd
exit /b 0

:failed
popd
exit /b 1
