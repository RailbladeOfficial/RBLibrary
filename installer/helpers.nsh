; =============================================================================
; HELPERS SOMETHING ELSE KEEPS RUNNING
; -----------------------------------------------------------------------------
; An app's extra programs (Tauri's externalBin, such as SRBK's srbk-agent.exe)
; can be started by something other than the app and stay running through an
; install: an AI agent starts SRBK's helper and keeps it for its whole session.
; CheckIfAppIsRunning closes only the app, so the helper is still locked when
; the new one is copied in, and the install stopped there (SRBK card #337).
;
; Windows will not overwrite or delete a running exe, but it will rename one.
; The running copy steps aside, whatever started it carries on with it, and the
; next start gets the new one. The copy set aside is deleted by the next
; install or uninstall that finds it free, or at the next restart.
;
; tests/installer.test.mjs compiles RbFreeHelper with the NSIS Tauri builds
; with and runs it against a program that really is running, so its first and
; last lines are markers the test reads. RbDeleteAtRestart is apart from it so
; that the test can leave Windows' restart list alone.
; =============================================================================

!macro RbDeleteAtRestart PATH
  ; 4 is MOVEFILE_DELAY_UNTIL_REBOOT. Not Delete /REBOOTOK, which would also make
  ; the last page ask for a restart nobody needs. A folder goes only if empty.
  System::Call 'kernel32::MoveFileEx(w "${PATH}", p 0, i 4)'
!macroend

!macro RbFreeHelper DIR EXE
  Push $R7
  Push $R8
  ; Copies set aside by earlier installs. One still running stays for next time.
  FindFirst $R7 $R8 "${DIR}\${EXE}.old-*"
  ${DoWhile} $R8 != ""
    Delete "${DIR}\$R8"
    FindNext $R7 $R8
  ${Loop}
  FindClose $R7

  ClearErrors
  Delete "${DIR}\${EXE}"
  ${If} ${Errors}
    StrCpy $R8 1
    ${DoWhile} ${FileExists} "${DIR}\${EXE}.old-$R8"
      IntOp $R8 $R8 + 1
    ${Loop}
    Rename "${DIR}\${EXE}" "${DIR}\${EXE}.old-$R8"
    !insertmacro RbDeleteAtRestart "${DIR}\${EXE}.old-$R8"
  ${EndIf}
  ClearErrors
  Pop $R8
  Pop $R7
!macroend
; End of RbFreeHelper.
