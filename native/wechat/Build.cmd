@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "CSC=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" (
  echo Requires x64 Windows with .NET Framework 4.8.
  exit /b 1
)
if not exist out mkdir out
pushd out || exit /b 1
"%CSC%" /nologo /platform:x64 /target:exe /out:Interop.exe ..\Interop.cs || exit /b 1
Interop.exe || exit /b 1
"%CSC%" /nologo /codepage:65001 /platform:x64 /target:winexe /out:ShibanWechat.exe /r:ShibanUIA.dll /r:System.Web.Extensions.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll ..\Host.cs ..\Search.cs ..\History.cs || exit /b 1
popd
echo Built out\ShibanWechat.exe and out\ShibanUIA.dll
