; =============================================================================
; THE INSTALLER'S THEME
; -----------------------------------------------------------------------------
; Left alone, the wizard Tauri builds is the stock Modern UI one: a gray window,
; NSIS's own 1990s artwork, and nothing to say which app it installs. This makes
; it wear the app's colors on every page, the installer's and the uninstaller's.
;
; installer.nsi includes this before its first MUI_PAGE_* macro, because that is
; what expands MUI's interface and reads the defines below. The palette comes
; from the app: its hooks file includes the palette.nsh that
; generate-installer-art.py writes, the same palette the two bitmaps are drawn
; from. See docs/installer.md.
; =============================================================================

!macro RB_NEEDS_DEFINE NAME
  !ifndef ${NAME}
    !error "RBLibrary's installer theme needs ${NAME}. The app's hooks file should include the palette.nsh that generate-installer-art.py writes."
  !endif
!macroend
!insertmacro RB_NEEDS_DEFINE THEME_BG
!insertmacro RB_NEEDS_DEFINE THEME_TEXT
!insertmacro RB_NEEDS_DEFINE THEME_DIM
!insertmacro RB_NEEDS_DEFINE THEME_LOG
; The same colors again as COLORREFs, which are byte-reversed: 0A0714 written
; the CSS way is 0x14070A. Only the progress bar needs this form, because it is
; colored through a window message rather than through SetCtlColors.
!insertmacro RB_NEEDS_DEFINE THEME_BAR_REF
!insertmacro RB_NEEDS_DEFINE THEME_BG_REF
; PBM_SETBARCOLOR and PBM_SETBKCOLOR are not defined here: they come from the
; Windows headers NSIS already includes, and a second define is a build error.

; The header bitmap on the RIGHT end of the strip, with the page title in the
; space to its left. The usual arrangement puts it left, under the title, which
; forces the artwork to stay pale enough for dark text to sit on top of it.
; Moved right, nothing is ever drawn over it, so it can be as dark as the app.
!define MUI_HEADERIMAGE_RIGHT

; The Welcome and Finish pages, which are the two the sidebar art appears on.
; This is as far as MUI's own color settings reach; every page in between is
; drawn by Windows and is painted by ThemeInner, further down.
!define MUI_BGCOLOR "${THEME_BG}"
!define MUI_TEXTCOLOR "${THEME_TEXT}"

; Accept or decline, rather than a bare I Agree button. The apps are AGPL-3.0
; and the difference matters: a button you press to continue is not a choice,
; and a pair of radio buttons is what people recognize as one. The page only
; appears when the app's bundle names a license file.
!define MUI_LICENSEPAGE_RADIOBUTTONS

; The install log. "smooth" is one solid bar rather than the old row of blocks;
; the bar's color is set on the control itself further down, because "colored"
; here is ignored while the bar is drawn by the visual style.
!define MUI_INSTFILESPAGE_COLORS "${THEME_LOG} ${THEME_BG}"
!define MUI_INSTFILESPAGE_PROGRESSBAR "smooth"

; Closing the window mid-install asks first.
!define MUI_ABORTWARNING

; The frame around every page: the strip holding the buttons, and the branding
; line. MUI_BGCOLOR reaches neither, so both are painted by hand in
; ThemeGuiInit. Without this the wizard is a dark page in a light window.
;
; Both hooks, not just the first. The uninstaller is a separate program with
; its own startup, and with only the installer's hook defined it came up with
; every page sitting in a band of system gray.
!define MUI_CUSTOMFUNCTION_GUIINIT ThemeGuiInit
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.ThemeGuiInit

; -----------------------------------------------------------------------------
; The pages in between
;
; MUI_BGCOLOR paints the Welcome and Finish pages and nothing else. Every page
; between them is a plain Windows dialog, and the only way to color one is to
; answer WM_CTLCOLOR* for each control, which is what SetCtlColors registers.
;
; The controls are found by walking dialog ids rather than by name, because the
; ids are MUI's and this file should not have to know which page it is looking
; at. Anything that is not there returns a null handle and is skipped, so the
; same walk covers every page, including ones added later.
;
; The range has to reach 1400. MUI's own pages number their controls from 1000,
; but a page built with nsDialogs, like the Already Installed one, starts at
; 1200; a walk that stopped at 1100 left that page as a light panel with a dark
; heading over it and nothing to say why.
;
; Only Static and Button controls are repainted. Edit boxes, the license box
; and the file list are deliberately left as light paper: they hold a legal
; document and a path you are meant to read and change, and inverting those
; costs legibility for no gain. The install log is dark already, from
; MUI_INSTFILESPAGE_COLORS above.
; -----------------------------------------------------------------------------

!macro RB_THEME_INNER UN
Function ${UN}ThemeInner
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5

  ; Every child dialog of the frame, not just the first one found by class.
  ; MUI builds the Welcome, Finish and Already Installed pages with nsDialogs,
  ; and at the moment this runs the page being replaced is often still there
  ; and still in front, so asking for "the #32770 child" hands back the wrong
  ; one. Painting a hidden dialog that is about to be destroyed costs nothing;
  ; missing the live one leaves a page of black text on a black background.
  StrCpy $5 0
  ${Do}
    FindWindow $0 "#32770" "" $HWNDPARENT $5
    ${If} $0 == 0
      ${ExitDo}
    ${EndIf}
    StrCpy $5 $0

    SetCtlColors $0 "${THEME_TEXT}" "${THEME_BG}"
    StrCpy $1 1000
    ${Do}
      GetDlgItem $2 $0 $1
      ${If} $2 <> 0
        System::Call 'user32::GetClassName(p r2, t .r3, i 64)'
        ${If} $3 == "Static"
          ; Painted, not transparent. The install page rewrites its status line
          ; on every file, and a transparent label never erases what it said
          ; last: by the end of an install the line is a dozen paths printed on
          ; top of each other. The page headings do the same thing once per
          ; page, which read as a font bug rather than a repaint one.
          SetCtlColors $2 "${THEME_TEXT}" "${THEME_BG}"
        ${ElseIf} $3 == "msctls_progress32"
          ; A themed progress bar is green whatever it is asked for, and NSIS's
          ; own InstallColors cannot reach it. Dropping the theme lets the two
          ; messages below set the fill and the trough.
          System::Call 'uxtheme::SetWindowTheme(p r2, w " ", w " ")'
          SendMessage $2 ${PBM_SETBKCOLOR} 0 ${THEME_BG_REF}
          SendMessage $2 ${PBM_SETBARCOLOR} 0 ${THEME_BAR_REF}
        ${ElseIf} $3 == "Button"
          ; Not every Button is a label with a glyph. The low nibble of the
          ; style says which kind this is: 2-6 and 9 are the check boxes and
          ; radio buttons, 7 is a group box, and 0 or 1 is a real push button
          ; like Browse, which is left alone because the system draws it well
          ; and a recolored one looks broken rather than themed.
          System::Call 'user32::GetWindowLongW(p r2, i -16) i .r4'
          IntOp $4 $4 & 15
          ${If} $4 >= 2
          ${AndIf} $4 <= 9
            ; Visual styles draw a check box's label in the theme's own color
            ; and ignore anything SetCtlColors asks for, so on a dark page the
            ; label comes out near-black. Dropping the control's theme puts the
            ; classic renderer back, which does honor it.
            ;
            ; The modern glyph was tried and given up on. SetWindowTheme with
            ; "DarkMode_Explorer" does draw the dark-mode circle, and uxtheme's
            ; undocumented app-mode ordinals do not change what happens next:
            ; the theme still paints the LABEL near-black, and a page you
            ; cannot read is worse than one drawn in an older style. The
            ; classic glyph is plainer and legible, and it costs no
            ; undocumented calls in a shipped installer.
            System::Call 'uxtheme::SetWindowTheme(p r2, w " ", w " ")'
            SetCtlColors $2 "${THEME_TEXT}" "${THEME_BG}"
          ${EndIf}
        ${EndIf}
      ${EndIf}
      IntOp $1 $1 + 1
    ${LoopUntil} $1 > 1400
  ${Loop}

  ; Repaint everything, erasing as it goes. Two reasons. A heading that shrank
  ; between pages would otherwise leave the tail of the last one behind it. And
  ; a control that has already been painted once does not repaint just because
  ; the frame was invalidated, which is why the uninstaller's pages kept a band
  ; of system gray around their contents: those dialogs are shown before this
  ; runs, and only an explicit erase reaches them.
  ;
  ; RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN | RDW_UPDATENOW.
  System::Call 'user32::RedrawWindow(p $HWNDPARENT, p 0, p 0, i 0x185)'

  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd
!macroend
!insertmacro RB_THEME_INNER ""
!insertmacro RB_THEME_INNER "un."

; The wizard frame: the strip holding Back, Next and Cancel, and the branding
; line. Run once per program, because the frame outlives every page inside it.
!macro RB_THEME_GUI_INIT UN
Function ${UN}ThemeGuiInit
  Push $0
  Push $1
  Push $2
  Push $3

  SetCtlColors $HWNDPARENT "${THEME_TEXT}" "${THEME_BG}"
  StrCpy $1 1000
  ${Do}
    GetDlgItem $2 $HWNDPARENT $1
    ${If} $2 <> 0
      System::Call 'user32::GetClassName(p r2, t .r3, i 64)'
      ${If} $3 == "Static"
        ; 1028 and 1256 are the two overlapping copies of the branding line in
        ; the bottom corner, which is a footnote and reads as one. Everything
        ; else here is the page heading and its subtitle, which have to carry
        ; at full strength or the header looks disabled.
        ${If} $1 == 1028
        ${OrIf} $1 == 1256
          SetCtlColors $2 "${THEME_DIM}" "${THEME_BG}"
        ${Else}
          SetCtlColors $2 "${THEME_TEXT}" "${THEME_BG}"
        ${EndIf}
      ${EndIf}
    ${EndIf}
    IntOp $1 $1 + 1
  ${LoopUntil} $1 > 1300

  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd
!macroend
!insertmacro RB_THEME_GUI_INIT ""
!insertmacro RB_THEME_GUI_INIT "un."
