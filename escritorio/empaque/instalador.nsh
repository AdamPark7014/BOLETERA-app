; Ventana del instalador: una sola imagen de orilla a orilla en vez del asistente gris de NSIS.
; Las imágenes salen de empaque/fondos.cjs. Las medidas de aquí son las de ese dibujo, en puntos de 900 x 558.
!include LogicLib.nsh
!include WinMessages.nsh
!include FileFunc.nsh
!include nsDialogs.nsh

!macro customHeader
  ManifestDPIAware true
!macroend

; Siempre para la persona que lo instala: así no pide administrador y las versiones nuevas entran solas.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
    ; Copia del instalador que guarda el actualizador. Los datos de la caja se quedan: ahí viven las ventas hechas sin
    ; internet que aún no suben.
    RMDir /r "$LOCALAPPDATA\${APP_PACKAGE_NAME}-updater"
  ${endIf}
!macroend

!define FONDOS "${PROJECT_DIR}\salida\fondos"

Var btEscala
Var btAncho
Var btAlto
Var btFondo
Var btImagen

!macro btPuntos SALIDA PUNTOS
  IntOp ${SALIDA} ${PUNTOS} * $btEscala
  IntOp ${SALIDA} ${SALIDA} / 100
!macroend
!define btPuntos "!insertmacro btPuntos"

!macro btSacar NOMBRE
  InitPluginsDir
  ${Switch} $btEscala
    ${Case} 100
      File "/oname=$PLUGINSDIR\${NOMBRE}.bmp" "${FONDOS}\${NOMBRE}-100.bmp"
      ${Break}
    ${Case} 125
      File "/oname=$PLUGINSDIR\${NOMBRE}.bmp" "${FONDOS}\${NOMBRE}-125.bmp"
      ${Break}
    ${Case} 150
      File "/oname=$PLUGINSDIR\${NOMBRE}.bmp" "${FONDOS}\${NOMBRE}-150.bmp"
      ${Break}
    ${Case} 175
      File "/oname=$PLUGINSDIR\${NOMBRE}.bmp" "${FONDOS}\${NOMBRE}-175.bmp"
      ${Break}
    ${Default}
      File "/oname=$PLUGINSDIR\${NOMBRE}.bmp" "${FONDOS}\${NOMBRE}-200.bmp"
      ${Break}
  ${EndSwitch}
!macroend

!macro btEsconder ID
  GetDlgItem $0 $HWNDPARENT ${ID}
  ShowWindow $0 ${SW_HIDE}
!macroend

!macro btAfuera ID
  GetDlgItem $0 $HWNDPARENT ${ID}
  System::Call 'user32::SetWindowPos(p r0, p 0, i -2000, i -2000, i 0, i 0, i 0x15)'
!macroend

; Pone la imagen de orilla a orilla. WS_CLIPSIBLINGS: lo creado antes queda encima y no se borra.
!macro btPintar NOMBRE ALHACERCLIC
  !insertmacro btSacar ${NOMBRE}
  nsDialogs::CreateControl STATIC ${WS_VISIBLE}|${WS_CHILD}|${WS_CLIPSIBLINGS}|${SS_BITMAP}|${SS_NOTIFY} 0 0 0 $btAncho $btAlto ""
  Pop $btFondo
  ${NSD_SetImage} $btFondo "$PLUGINSDIR\${NOMBRE}.bmp" $btImagen
  ${NSD_OnClick} $btFondo ${ALHACERCLIC}
!macroend

!macro btCambiar NOMBRE
  !insertmacro btSacar ${NOMBRE}
  ${NSD_FreeImage} $btImagen
  ${NSD_SetImage} $btFondo "$PLUGINSDIR\${NOMBRE}.bmp" $btImagen
!macroend

; NSIS exige que las funciones del desinstalador empiecen con «un.»; por eso las comunes se escriben una vez y salen dos.
!macro btComunes UN
Function ${UN}btVentana
  System::Call 'user32::GetDpiForSystem() i .r0'
  IntOp $0 $0 * 100
  IntOp $0 $0 / 96
  ${If} $0 < 113
    StrCpy $btEscala 100
  ${ElseIf} $0 < 138
    StrCpy $btEscala 125
  ${ElseIf} $0 < 163
    StrCpy $btEscala 150
  ${ElseIf} $0 < 188
    StrCpy $btEscala 175
  ${Else}
    StrCpy $btEscala 200
  ${EndIf}
  ${btPuntos} $btAncho 900
  ${btPuntos} $btAlto 558

  ; Barra de título del mismo negro (Windows 11; en Windows 10 queda la oscura del sistema).
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)'
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 35, *i 0x050505, i 4)'
  SendMessage $HWNDPARENT ${WM_SETTEXT} 0 "STR:${PRODUCT_NAME}"

  ; Marco = ventana menos su interior; con eso el interior mide justo lo que la imagen.
  System::Call '*(i, i, i, i) p .r9'
  System::Call 'user32::GetWindowRect(p $HWNDPARENT, p r9)'
  System::Call '*$9(i .r1, i .r2, i .r3, i .r4)'
  System::Call 'user32::GetClientRect(p $HWNDPARENT, p r9)'
  System::Call '*$9(i, i, i .r5, i .r6)'
  IntOp $3 $3 - $1
  IntOp $3 $3 - $5
  IntOp $3 $3 + $btAncho
  IntOp $4 $4 - $2
  IntOp $4 $4 - $6
  IntOp $4 $4 + $btAlto
  System::Call 'user32::SystemParametersInfo(i 0x30, i 0, p r9, i 0)'
  System::Call '*$9(i .r1, i .r2, i .r5, i .r6)'
  System::Free $9
  IntOp $1 $1 + $5
  IntOp $1 $1 - $3
  IntOp $1 $1 / 2
  IntOp $2 $2 + $6
  IntOp $2 $2 - $4
  IntOp $2 $2 / 2
  System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i r1, i r2, i r3, i r4, i 0x14)'

  !insertmacro btEsconder 1028
  !insertmacro btEsconder 1034
  !insertmacro btEsconder 1035
  !insertmacro btEsconder 1036
  !insertmacro btEsconder 1037
  !insertmacro btEsconder 1038
  !insertmacro btEsconder 1039
  !insertmacro btEsconder 1045
  !insertmacro btEsconder 1046
  !insertmacro btEsconder 1256

  ; Los botones de NSIS siguen vivos fuera de la vista: con ellos funcionan Enter, Esc y los lectores de pantalla.
  !insertmacro btAfuera 1
  !insertmacro btAfuera 2
  !insertmacro btAfuera 3

  GetDlgItem $0 $HWNDPARENT 1018
  System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i $btAncho, i $btAlto, i 0x14)'
FunctionEnd

; Deja en $0 y $1 el punto del clic, en las medidas del dibujo.
Function ${UN}btPuntoDelClic
  System::Call '*(i, i) p .r9'
  System::Call 'user32::GetCursorPos(p r9)'
  System::Call 'user32::ScreenToClient(p $btFondo, p r9)'
  System::Call '*$9(i .r0, i .r1)'
  System::Free $9
  IntOp $0 $0 * 100
  IntOp $0 $0 / $btEscala
  IntOp $1 $1 * 100
  IntOp $1 $1 / $btEscala
FunctionEnd

Function ${UN}btSeguir
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $HWNDPARENT ${WM_COMMAND} 1 $0
FunctionEnd
!macroend
!ifdef BUILD_UNINSTALLER
  !define MUI_CUSTOMFUNCTION_UNGUIINIT un.btVentana
  !insertmacro btComunes "un."
!else
  !define MUI_CUSTOMFUNCTION_GUIINIT btVentana
  !insertmacro btComunes ""
!endif

!ifdef BUILD_UNINSTALLER
; ---- Desinstalar: una sola ventana. Quien borra es este mismo programa en silencio, y aquí se espera a que termine.
Var btPaso
Var btVueltas

Function un.btQuitar
  nsDialogs::Create 1018
  Pop $0
  SetCtlColors $0 0xFFFFFF 0x050505
  StrCpy $btPaso "preguntar"
  !insertmacro btPintar quitar un.btClicQuitar
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:Desinstalar"
  nsDialogs::Show
  ${NSD_FreeImage} $btImagen
FunctionEnd

; Botón principal, también con Enter. Nunca deja pasar a las páginas grises de NSIS.
Function un.btAvanzar
  ${If} $btPaso == "listo"
    SetErrorLevel 0
    Quit
  ${ElseIf} $btPaso == "preguntar"
    StrCpy $btPaso "quitando"
    StrCpy $btVueltas 0
    !insertmacro btCambiar quitando
    GetDlgItem $0 $HWNDPARENT 2
    EnableWindow $0 0
    ; Windows no borra la carpeta donde está parado un programa, y este arrancó en la que se va a quitar.
    SetOutPath $TEMP
    Exec '"$INSTDIR\Uninstall ${PRODUCT_FILENAME}.exe" /currentuser /S'
    ${NSD_CreateTimer} un.btEsperar 400
  ${EndIf}
  Abort
FunctionEnd

Function un.btEsperar
  IntOp $btVueltas $btVueltas + 1
  ${If} ${FileExists} "$INSTDIR\${PRODUCT_FILENAME}.exe"
  ${OrIf} ${FileExists} "$INSTDIR\Uninstall ${PRODUCT_FILENAME}.exe"
    ${If} $btVueltas > 150
      ${NSD_KillTimer} un.btEsperar
      MessageBox MB_OK|MB_ICONEXCLAMATION "No se pudo desinstalar. Cierra ${PRODUCT_NAME} y vuelve a intentarlo."
      Quit
    ${EndIf}
    Return
  ${EndIf}
  ${NSD_KillTimer} un.btEsperar
  StrCpy $btPaso "listo"
  RMDir "$INSTDIR" ; solo si quedó vacía
  !insertmacro btCambiar quitado
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:Cerrar"
  GetDlgItem $0 $HWNDPARENT 2
  EnableWindow $0 1
FunctionEnd

Function un.btClicQuitar
  Pop $0
  Call un.btPuntoDelClic
  ${If} $1 < 468
  ${OrIf} $1 > 514
  ${OrIf} $0 < 52
    Return
  ${EndIf}
  ${If} $0 <= 192
    Call un.btSeguir
  ${ElseIf} $0 <= 352
  ${AndIf} $btPaso == "preguntar"
    Quit
  ${EndIf}
FunctionEnd

!macro customUnWelcomePage
  UninstPage custom un.btQuitar un.btAvanzar
!macroend
!else
Var btCarpeta
Var btRuta

; ---- Inicio
Function btInicio
  nsDialogs::Create 1018
  Pop $0
  SetCtlColors $0 0xFFFFFF 0x050505
  ${btPuntos} $1 52
  ${btPuntos} $2 524
  ${btPuntos} $3 520
  ${btPuntos} $4 22
  nsDialogs::CreateControl STATIC ${WS_CHILD}|${WS_CLIPSIBLINGS}|${SS_PATHELLIPSIS}|${SS_NOPREFIX} 0 $1 $2 $3 $4 ""
  Pop $btRuta
  SetCtlColors $btRuta 0xA9A9B3 0x050505
  CreateFont $5 "Segoe UI" 9 400
  SendMessage $btRuta ${WM_SETFONT} $5 1
  !insertmacro btPintar inicio btClicInicio
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:Instalar"
  nsDialogs::Show
  ${NSD_FreeImage} $btImagen
FunctionEnd

Function btClicInicio
  Pop $0
  Call btPuntoDelClic
  ${If} $1 < 468
  ${OrIf} $1 > 514
    Return
  ${EndIf}
  ${If} $0 >= 52
  ${AndIf} $0 <= 192
    Call btSeguir
  ${ElseIf} $0 > 192
  ${AndIf} $0 <= 352
    Call btElegirCarpeta
  ${EndIf}
FunctionEnd

Function btElegirCarpeta
  nsDialogs::SelectFolderDialog "Carpeta de ${PRODUCT_NAME}" "$LOCALAPPDATA\Programs"
  Pop $0
  ${If} $0 == error
    Return
  ${EndIf}
  ; Siempre en una carpeta propia: al desinstalar se borra completa y no debe llevarse nada ajeno.
  ${GetFileName} "$0" $1
  ${If} $1 != "${APP_FILENAME}"
    StrCpy $0 "$0\${APP_FILENAME}"
  ${EndIf}
  ClearErrors
  CreateDirectory "$0"
  FileOpen $2 "$0\prueba.tmp" w
  ${If} ${Errors}
    MessageBox MB_OK|MB_ICONEXCLAMATION "No se puede instalar en esa carpeta. Elige otra."
    Return
  ${EndIf}
  FileClose $2
  Delete "$0\prueba.tmp"
  RMDir "$0"
  StrCpy $btCarpeta $0
  SendMessage $btRuta ${WM_SETTEXT} 0 "STR:$btCarpeta"
  ShowWindow $btRuta ${SW_SHOW}
FunctionEnd

!macro customWelcomePage
  Page custom btInicio
!macroend

; ---- Instalando
Function btAntesDeInstalar
  ${If} $btCarpeta != ""
    StrCpy $INSTDIR $btCarpeta
  ${EndIf}
FunctionEnd

Function btInstalando
  FindWindow $8 "#32770" "" $HWNDPARENT
  System::Call 'user32::SetWindowPos(p r8, p 0, i 0, i 0, i $btAncho, i $btAlto, i 0x14)'
  SetCtlColors $8 0xFFFFFF 0x050505
  !macro btQuitar ID
    GetDlgItem $0 $8 ${ID}
    ShowWindow $0 ${SW_HIDE}
  !macroend
  !insertmacro btQuitar 1006
  !insertmacro btQuitar 1016
  !insertmacro btQuitar 1027

  GetDlgItem $7 $8 1004
  System::Call 'uxtheme::SetWindowTheme(p r7, w "", w "")'
  System::Call 'user32::SetWindowLong(p r7, i -20, i 0)'
  System::Call 'user32::GetWindowLong(p r7, i -16) i .r0'
  IntOp $0 $0 & 0xFF7FFFFF
  IntOp $0 $0 | ${WS_CLIPSIBLINGS}
  System::Call 'user32::SetWindowLong(p r7, i -16, i r0)'
  SendMessage $7 ${PBM_SETBARCOLOR} 0 0x96B8D0
  SendMessage $7 ${PBM_SETBKCOLOR} 0 0x2C2C2C
  ${btPuntos} $1 52
  ${btPuntos} $2 489
  ${btPuntos} $3 320
  ${btPuntos} $4 4
  System::Call 'user32::SetWindowPos(p r7, p 0, i r1, i r2, i r3, i r4, i 0x30)'

  !insertmacro btSacar instalando
  IntOp $0 ${WS_CHILD} | ${WS_VISIBLE}
  IntOp $0 $0 | ${WS_CLIPSIBLINGS}
  IntOp $0 $0 | ${SS_BITMAP}
  System::Call 'user32::CreateWindowEx(i 0, t "STATIC", t "", i r0, i 0, i 0, i $btAncho, i $btAlto, p r8, p 0, p 0, p 0) p .s'
  Pop $btFondo
  ${NSD_SetImage} $btFondo "$PLUGINSDIR\instalando.bmp" $btImagen
  System::Call 'user32::SetWindowPos(p $btFondo, p 1, i 0, i 0, i 0, i 0, i 0x13)'
FunctionEnd

!macro customPageAfterChangeDir
  !define MUI_PAGE_CUSTOMFUNCTION_PRE btAntesDeInstalar
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW btInstalando
!macroend

!macro customInstall
  SetAutoClose true
!macroend

; ---- Listo
Function btListo
  nsDialogs::Create 1018
  Pop $0
  SetCtlColors $0 0xFFFFFF 0x050505
  !insertmacro btPintar listo btClicListo
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:Abrir"
  ; NSIS apaga la X al terminar. Aquí cerrar significa «ya quedó, ahora no lo abras».
  GetDlgItem $0 $HWNDPARENT 2
  EnableWindow $0 1
  System::Call 'user32::GetSystemMenu(p $HWNDPARENT, i 0) p .r0'
  System::Call 'user32::EnableMenuItem(p r0, i 0xF060, i 0)'
  nsDialogs::Show
  ${NSD_FreeImage} $btImagen
FunctionEnd

Function btClicListo
  Pop $0
  Call btPuntoDelClic
  ${If} $1 >= 468
  ${AndIf} $1 <= 514
  ${AndIf} $0 >= 52
  ${AndIf} $0 <= 192
    Call btSeguir
  ${EndIf}
FunctionEnd

!macro customFinishPage
  ; Aquí dentro porque $launchLink se declara después de leer este archivo.
  Function btAbrir
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
  FunctionEnd
  Page custom btListo btAbrir
!macroend
!endif
