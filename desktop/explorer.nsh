!macro WokVerb key title action
  WriteRegStr SHCTX "Software\Classes\${key}" "" "${title}"
  WriteRegStr SHCTX "Software\Classes\${key}" "Icon" '"$INSTDIR\Wok.exe",0'
  WriteRegStr SHCTX "Software\Classes\${key}" "MultiSelectModel" "Single"
  WriteRegStr SHCTX "Software\Classes\${key}\command" "" '"$INSTDIR\Wok.exe" ${action} "%1"'
!macroend

!macro customInstall
  !insertmacro WokVerb "*\shell\Wok.CreateZip" "Create ZIP with Wok" "--wok-create-zip"
  !insertmacro WokVerb "Directory\shell\Wok.CreateZip" "Create ZIP with Wok" "--wok-create-zip"
  !insertmacro WokVerb "SystemFileAssociations\.zip\shell\Wok.ExtractHere" "Extract Here with Wok" "--wok-extract-here"
  System::Call 'Shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  DeleteRegKey SHCTX "Software\Classes\*\shell\Wok.CreateZip"
  DeleteRegKey SHCTX "Software\Classes\Directory\shell\Wok.CreateZip"
  DeleteRegKey SHCTX "Software\Classes\SystemFileAssociations\.zip\shell\Wok.ExtractHere"
!macroend
