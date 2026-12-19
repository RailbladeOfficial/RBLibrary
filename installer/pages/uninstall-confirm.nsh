; Functions used to add a `Delete app data` checkbox
; to the uninstaller confirmation page.
;
; The page itself is declared in `installer.nsi` with
; `!insertmacro MUI_UNPAGE_CONFIRM`.

!define /ifndef WS_EX_LAYOUTRTL 0x00400000

; Window handle of the `Delete app data` checkbox and whether it was checked,
; the state is read by `Section Uninstall`
Var DeleteAppDataCheckbox
Var DeleteAppDataCheckboxState

; Window handle of the inner dialog of the confirmation page and its DPI
Var ConfirmPageDialog
Var ConfirmPageDpi

; Extended style and DPI scaled bounds of the checkbox
Var CheckboxExStyle
Var CheckboxX
Var CheckboxY
Var CheckboxWidth
Var CheckboxHeight

; Font of the uninstaller window, applied to the checkbox
Var ConfirmPageFont

Function un.ConfirmShow ; Add a `Delete app data` check box
  FindWindow $ConfirmPageDialog "#32770" "" $HWNDPARENT ; Find inner dialog
  System::Call "user32::GetDpiForWindow(p $ConfirmPageDialog) i .s"
  Pop $ConfirmPageDpi

  ${If} $(^RTL) = 1
    StrCpy $CheckboxExStyle "${__NSD_CheckBox_EXSTYLE} | ${WS_EX_LAYOUTRTL}"
    ${ScaleToDpi} 50 $ConfirmPageDpi $CheckboxX
  ${Else}
    StrCpy $CheckboxExStyle "${__NSD_CheckBox_EXSTYLE}"
    StrCpy $CheckboxX 0
  ${EndIf}
  ${ScaleToDpi} 100 $ConfirmPageDpi $CheckboxY
  ${ScaleToDpi} 400 $ConfirmPageDpi $CheckboxWidth
  ${ScaleToDpi} 25 $ConfirmPageDpi $CheckboxHeight

  System::Call 'user32::CreateWindowExW(i $CheckboxExStyle, w "${__NSD_CheckBox_CLASS}", w "$(deleteAppData)", i ${__NSD_CheckBox_STYLE}, i $CheckboxX, i $CheckboxY, i $CheckboxWidth, i $CheckboxHeight, p $ConfirmPageDialog, p0, p0, p0) p .s'
  Pop $DeleteAppDataCheckbox

  SendMessage $HWNDPARENT ${WM_GETFONT} 0 0 $ConfirmPageFont
  SendMessage $DeleteAppDataCheckbox ${WM_SETFONT} $ConfirmPageFont 1
  ${If} $DeleteAppDataCheckboxState = 1 ; Pre-checked by `/DELETEAPPDATA`
    SendMessage $DeleteAppDataCheckbox ${BM_SETCHECK} ${BST_CHECKED} 0
  ${EndIf}
  ; >>> RBLibrary
  ; RBLibrary's copy of Tauri's page, with its changes in marked blocks like
  ; this one (see the top of installer.nsi).
  ;
  ; This check box is made by hand just above, with a null menu handle, so its
  ; control id is 0 and the walk in un.ThemeInner never reaches it. Colored
  ; here instead, the same way that walk would have. This function is the
  ; page's SHOW callback already, so the painter is called from here too.
  System::Call 'uxtheme::SetWindowTheme(p $DeleteAppDataCheckbox, w " ", w " ")'
  SetCtlColors $DeleteAppDataCheckbox "${THEME_TEXT}" "${THEME_BG}"
  Call un.ThemeInner
  ; <<< RBLibrary
FunctionEnd

Function un.ConfirmLeave
  SendMessage $DeleteAppDataCheckbox ${BM_GETCHECK} 0 0 $DeleteAppDataCheckboxState
  ; >>> RBLibrary
  ; The app's own warning, when it sets one (RB_DELETE_DATA_WARNING, in its
  ; hooks file): that box can delete everything the app has saved, and one
  ; stray click should not be enough. No is the default button, and No stays
  ; on this page with the box as it was.
  !ifdef RB_DELETE_DATA_WARNING
    ${If} $DeleteAppDataCheckboxState = 1
      MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "${RB_DELETE_DATA_WARNING}" IDYES +2
      Abort
    ${EndIf}
  !endif
  ; <<< RBLibrary
FunctionEnd
