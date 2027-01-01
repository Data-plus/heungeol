Unicode true
Target amd64-unicode
SetCompressor /SOLID lzma
SetCompressorDictSize 64
!include MUI2.nsh
!include LogicLib.nsh
Name "흥얼"
OutFile "${OUT}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\heungeol"
BrandingText " "
AutoCloseWindow true
ShowInstDetails nevershow
ShowUninstDetails nevershow
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_INSTFILESPAGE_COLORS "FFFFFF 1D1628"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Korean"
VIProductVersion "${VER}.0"
VIAddVersionKey /LANG=1042 "ProductName" "흥얼"
VIAddVersionKey /LANG=1042 "FileDescription" "흥얼 설치"
VIAddVersionKey /LANG=1042 "FileVersion" "${VER}"
VIAddVersionKey /LANG=1042 "LegalCopyright" ""
!define UN "Software\Microsoft\Windows\CurrentVersion\Uninstall\heungeol"

!macro CloseApp
  nsExec::Exec 'taskkill /F /IM heungeol.exe'
  Pop $0
  Sleep 600
!macroend

Section
  SetShellVarContext current
  DetailPrint "설치하고 있습니다"
  !insertmacro CloseApp
  ${If} ${FileExists} "$INSTDIR\heungeol.exe"
    RMDir /r "$INSTDIR\resources\app"
  ${EndIf}
  SetOutPath "$INSTDIR"
  File /r "${SRC}/*.*"
  WriteUninstaller "$INSTDIR\uninstall.exe"
  CreateShortCut "$DESKTOP\흥얼.lnk" "$INSTDIR\heungeol.exe" "" "$INSTDIR\heungeol.ico"
  CreateShortCut "$SMPROGRAMS\흥얼.lnk" "$INSTDIR\heungeol.exe" "" "$INSTDIR\heungeol.ico"
  WriteRegStr HKCU "${UN}" "DisplayName" "흥얼"
  WriteRegStr HKCU "${UN}" "DisplayVersion" "${VER}"
  WriteRegStr HKCU "${UN}" "DisplayIcon" "$INSTDIR\heungeol.ico"
  WriteRegStr HKCU "${UN}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegDWORD HKCU "${UN}" "NoModify" 1
  WriteRegDWORD HKCU "${UN}" "NoRepair" 1
SectionEnd

Function .onInstSuccess
  ${IfNot} ${Silent}
    Exec '"$INSTDIR\heungeol.exe"'
  ${EndIf}
FunctionEnd

Section "Uninstall"
  SetShellVarContext current
  !insertmacro CloseApp
  Delete "$DESKTOP\흥얼.lnk"
  Delete "$SMPROGRAMS\흥얼.lnk"
  ${If} ${FileExists} "$INSTDIR\heungeol.exe"
    RMDir /r "$INSTDIR\locales"
    RMDir /r "$INSTDIR\resources"
    Delete "$INSTDIR\*.*"
    RMDir "$INSTDIR"
  ${EndIf}
  RMDir /r "$APPDATA\heungeol\models"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "heungeol.overlay"
  DeleteRegKey HKCU "${UN}"
SectionEnd
