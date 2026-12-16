; GoSeek Offline Maps: Windows installer.
; Built by tools/build-installer.mjs, which passes VERSION, SRC (the packaged app folder), OUT and ICON.
;
; What it does, following the usual Windows rules for a per-user app:
;  - installs for the current user, with no administrator prompt
;  - asks where to put the app and, separately, where to keep maps and data
;  - adds Start menu shortcuts (app, how-to guide, uninstall) and optional desktop shortcuts
;  - registers an uninstaller under Settings > Apps
;  - on uninstall, keeps the user's maps and data unless they tick the box to delete them

Unicode true
!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"

!define APP "GoSeek Offline Maps"
!define EXE "GoSeek Offline Maps.exe"
!define COMPANY "JTG Ventures"
!define GUIDE "GoSeek Map Guide.html"
; the guide had another name up to 0.3.13: its file and shortcuts are removed on install and uninstall
!define OLDGUIDE "How to use GoSeek Offline Maps"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\GoSeekOfflineMaps"

Name "${APP}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\${APP}"
InstallDirRegKey HKCU "${UNKEY}" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
ManifestDPIAware true
BrandingText "${APP} ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "CompanyName" "${COMPANY}"
VIAddVersionKey "FileDescription" "${APP} Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Map data (c) OpenStreetMap contributors"

Var DataDir
Var DataDirBox
Var WipeBox
Var WipeData

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Set up ${APP}"
!define MUI_WELCOMEPAGE_TEXT "Maps of the United States that keep working with no internet.$\r$\n$\r$\nThis setup installs the app for your Windows account. It does not need administrator rights, and it does not download any maps: you choose those inside the app.$\r$\n$\r$\nPress Next to continue."
!insertmacro MUI_PAGE_WELCOME
!define MUI_DIRECTORYPAGE_TEXT_TOP "The app is installed in the folder below. Your maps and data go in a separate folder that you choose on the next page."
!insertmacro MUI_PAGE_DIRECTORY
Page custom DataPage DataPageLeave
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Open ${APP}"
!define MUI_FINISHPAGE_SHOWREADME "$INSTDIR\${GUIDE}"
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Open the GoSeek Map Guide"
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
UninstPage custom un.DataPage un.DataPageLeave
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; Reads the data folder remembered by an earlier install or by the app itself.
!macro ReadDataDir
  StrCpy $DataDir "$DOCUMENTS\${APP}"
  ${If} ${FileExists} "$APPDATA\${APP}\datadir.txt"
    ClearErrors
    FileOpen $0 "$APPDATA\${APP}\datadir.txt" r
    ${IfNot} ${Errors}
      FileReadUTF16LE $0 $1
      FileClose $0
      ; skip the byte-order mark at the start of the file, if it came through
      StrCpy $2 $1 1
      ${If} $2 == "${U+FEFF}"
        StrCpy $1 $1 "" 1
      ${EndIf}
      ${If} $1 != ""
        StrCpy $DataDir $1
      ${EndIf}
    ${EndIf}
  ${ElseIf} ${FileExists} "$DOCUMENTS\Offline Maps\places.db"
    ; a folder from an early test build
    StrCpy $DataDir "$DOCUMENTS\Offline Maps"
  ${EndIf}
!macroend

; Stops with a message while the app is running, because Windows cannot replace files that are in use.
!macro RequireClosed
  ${Do}
    ${IfNot} ${FileExists} "$INSTDIR\${EXE}"
      ${ExitDo}
    ${EndIf}
    ClearErrors
    FileOpen $0 "$INSTDIR\${EXE}" a
    ${IfNot} ${Errors}
      FileClose $0
      ${ExitDo}
    ${EndIf}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "${APP} is open. Close it, then press Retry." /SD IDCANCEL IDRETRY +2
    Abort
  ${Loop}
!macroend

Function .onInit
  !insertmacro ReadDataDir
FunctionEnd

Function DataPage
  !insertmacro MUI_HEADER_TEXT "Where to keep your maps and data" "Pins, routes, photos and downloaded maps go in this folder."
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 0 100% 34u "Street-level maps are large: about 1 GB for a few states, and roughly 15 to 20 GB for the whole country. Pick a drive with room to spare. You can move this folder later in the app under Settings, Your data."
  Pop $0
  ${NSD_CreateDirRequest} 0 42u 76% 13u "$DataDir"
  Pop $DataDirBox
  ${NSD_CreateBrowseButton} 78% 41u 22% 15u "Browse..."
  Pop $1
  ${NSD_OnClick} $1 DataBrowse
  ${If} ${FileExists} "$DataDir\places.db"
    ${NSD_CreateLabel} 0 66u 100% 36u "This folder already has maps and data from an earlier install. Keep it to carry them over, or choose another folder to start fresh. The app will walk you through setup either way."
  ${Else}
    ${NSD_CreateLabel} 0 66u 100% 24u "Updating or reinstalling the app leaves this folder alone. Everything you save is written here right away."
  ${EndIf}
  Pop $0
  nsDialogs::Show
FunctionEnd

Function DataBrowse
  ${NSD_GetText} $DataDirBox $0
  nsDialogs::SelectFolderDialog "Choose a folder for your maps and data" "$0"
  Pop $0
  ${If} $0 != error
    ; drop a trailing backslash (a drive root such as D:\)
    StrCpy $2 $0 1 -1
    ${If} $2 == "\"
      StrCpy $0 $0 -1
    ${EndIf}
    ${GetFileName} "$0" $1
    ${If} $1 != "${APP}"
      StrCpy $0 "$0\${APP}"
    ${EndIf}
    ${NSD_SetText} $DataDirBox "$0"
  ${EndIf}
FunctionEnd

Function DataPageLeave
  ${NSD_GetText} $DataDirBox $DataDir
  ${If} $DataDir == ""
    MessageBox MB_ICONEXCLAMATION "Choose a folder for your maps and data."
    Abort
  ${EndIf}
FunctionEnd

Section "${APP}" SecApp
  SectionIn RO
  !insertmacro RequireClosed
  ; clear the old program files so nothing stale is left behind (maps and data live elsewhere)
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  ; remember where maps and data go; the app reads this file when it starts
  CreateDirectory "$DataDir"
  CreateDirectory "$APPDATA\${APP}"
  FileOpen $0 "$APPDATA\${APP}\datadir.txt" w
  FileWriteUTF16LE /BOM $0 "$DataDir"
  FileClose $0

  CreateDirectory "$SMPROGRAMS\${APP}"
  CreateShortcut "$SMPROGRAMS\${APP}\${APP}.lnk" "$INSTDIR\${EXE}"
  Delete "$SMPROGRAMS\${APP}\${OLDGUIDE}.lnk"
  Delete "$DESKTOP\${OLDGUIDE}.lnk"
  Delete "$INSTDIR\${OLDGUIDE}.html"
  CreateShortcut "$SMPROGRAMS\${APP}\GoSeek Map Guide.lnk" "$INSTDIR\${GUIDE}"
  CreateShortcut "$SMPROGRAMS\${APP}\Uninstall ${APP}.lnk" "$INSTDIR\Uninstall.exe"

  WriteRegStr HKCU "${UNKEY}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "${COMPANY}"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" "$0"
SectionEnd

Section "Desktop shortcut" SecDesk
  CreateShortcut "$DESKTOP\${APP}.lnk" "$INSTDIR\${EXE}"
SectionEnd

Section "GoSeek Map Guide on the desktop" SecGuide
  CreateShortcut "$DESKTOP\GoSeek Map Guide.lnk" "$INSTDIR\${GUIDE}"
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecApp} "The app, with Start menu shortcuts and an uninstaller."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesk} "An icon on the desktop that opens the app."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecGuide} "An icon on the desktop that opens the GoSeek Map Guide. The guide works with no internet."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

; ---- uninstall ----
Function un.onInit
  !insertmacro ReadDataDir
  StrCpy $WipeData 0
FunctionEnd

Function un.DataPage
  !insertmacro MUI_HEADER_TEXT "Your maps and data" "Choose whether to keep them."
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 0 100% 30u "Your pins, routes, photos and downloaded maps are in:$\r$\n$DataDir"
  Pop $0
  ${NSD_CreateCheckbox} 0 38u 100% 12u "Also delete my pins, routes, photos and downloaded maps"
  Pop $WipeBox
  ${NSD_CreateLabel} 0 56u 100% 30u "Leave the box empty to keep them. If you install the app again later, it will find them. Deleting cannot be undone."
  Pop $0
  nsDialogs::Show
FunctionEnd

Function un.DataPageLeave
  ${NSD_GetState} $WipeBox $WipeData
FunctionEnd

Section "Uninstall"
  !insertmacro RequireClosed
  ; only what the installer put there: the app's two folders and the files beside them
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  Delete "$INSTDIR\*.*"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\${APP}\*.lnk"
  RMDir "$SMPROGRAMS\${APP}"
  Delete "$DESKTOP\${APP}.lnk"
  Delete "$DESKTOP\GoSeek Map Guide.lnk"
  Delete "$DESKTOP\${OLDGUIDE}.lnk"
  DeleteRegKey HKCU "${UNKEY}"
  ${If} $WipeData == ${BST_CHECKED}
    ; only what the app made inside the data folder
    Delete "$DataDir\places.db"
    Delete "$DataDir\places.db-wal"
    Delete "$DataDir\places.db-shm"
    Delete "$DataDir\address-cache.db"
    Delete "$DataDir\address-cache.db-wal"
    Delete "$DataDir\address-cache.db-shm"
    Delete "$DataDir\error-log.txt"
    RMDir /r "$DataDir\photos"
    RMDir /r "$DataDir\maps"
    RMDir "$DataDir"
    Delete "$DESKTOP\${GUIDE}"
    Delete "$DESKTOP\${OLDGUIDE}.html"
    RMDir /r "$APPDATA\${APP}"
  ${EndIf}
SectionEnd
