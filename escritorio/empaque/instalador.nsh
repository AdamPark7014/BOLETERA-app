; Ventana del instalador: una sola imagen de orilla a orilla en vez del asistente gris de NSIS.
; Las imágenes salen de empaque/fondos.cjs. Las medidas de aquí son las de ese dibujo, en puntos de 960 x 600: siempre múltiplos
; de 4, para que caigan en pixeles enteros en todas las escalas.
; El boleto en movimiento es un video de Windows (MCI) puesto encima; si la computadora no puede tocarlo, queda la foto.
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
Var btEncimaDe
!macro btVariables CUAL
  Var bt${CUAL}
  Var bt${CUAL}0
  Var bt${CUAL}1
!macroend
!insertmacro btVariables Principal
!insertmacro btVariables Otro
!insertmacro btVariables Cerrar
!insertmacro btVariables Chico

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
!macro btPintar NOMBRE
  !insertmacro btSacar ${NOMBRE}
  nsDialogs::CreateControl STATIC ${WS_VISIBLE}|${WS_CHILD}|${WS_CLIPSIBLINGS}|${SS_BITMAP}|${SS_NOTIFY} 0 0 0 $btAncho $btAlto ""
  Pop $btFondo
  ${NSD_SetImage} $btFondo "$PLUGINSDIR\${NOMBRE}.bmp" $btImagen
!macroend

!macro btCambiar NOMBRE
  !insertmacro btSacar ${NOMBRE}
  ${NSD_FreeImage} $btImagen
  ${NSD_SetImage} $btFondo "$PLUGINSDIR\${NOMBRE}.bmp" $btImagen
!macroend

; Un botón son dos recortes del mismo dibujo: en reposo y con el cursor encima. Se crean antes que el fondo.
!macro btBoton CUAL NOMBRE X Y ANCHO ALTO ALHACERCLIC
  !insertmacro btSacar ${NOMBRE}-0
  !insertmacro btSacar ${NOMBRE}-1
  ${btPuntos} $1 ${X}
  ${btPuntos} $2 ${Y}
  ${btPuntos} $3 ${ANCHO}
  ${btPuntos} $4 ${ALTO}
  nsDialogs::CreateControl STATIC ${WS_VISIBLE}|${WS_CHILD}|${WS_CLIPSIBLINGS}|${SS_BITMAP}|${SS_NOTIFY} 0 $1 $2 $3 $4 ""
  Pop $bt${CUAL}
  System::Call 'user32::LoadImage(p 0, t "$PLUGINSDIR\${NOMBRE}-0.bmp", i 0, i 0, i 0, i 0x10) p .s'
  Pop $bt${CUAL}0
  System::Call 'user32::LoadImage(p 0, t "$PLUGINSDIR\${NOMBRE}-1.bmp", i 0, i 0, i 0, i 0x10) p .s'
  Pop $bt${CUAL}1
  SendMessage $bt${CUAL} 0x172 0 $bt${CUAL}0
  ${NSD_OnClick} $bt${CUAL} ${ALHACERCLIC}
!macroend

!macro btIluminar CUAL
  ${If} $bt${CUAL} != 0
    ${If} $btEncimaDe == $bt${CUAL}
      SendMessage $bt${CUAL} 0x172 0 $bt${CUAL}0
    ${EndIf}
    ${If} $0 == $bt${CUAL}
      SendMessage $bt${CUAL} 0x172 0 $bt${CUAL}1
    ${EndIf}
  ${EndIf}
!macroend

!macro btSoltar CUAL
  ${If} $bt${CUAL} != 0
    System::Call 'gdi32::DeleteObject(p $bt${CUAL}0)'
    System::Call 'gdi32::DeleteObject(p $bt${CUAL}1)'
    StrCpy $bt${CUAL} 0
  ${EndIf}
!macroend

; Boleto en movimiento sobre la mitad derecha. MODO: "repeat" o vacío para una sola vez. DONDE: ventana que lo contiene.
; AVI con MJPEG: el instalador es de 32 bits y ahí Windows no abre mp4 por MCI; con WMV el negro salía más claro.
; Deja libres los botones de la ventana (32 puntos arriba) y el título (hasta el punto 416).
!macro btMover NOMBRE MODO DONDE
  InitPluginsDir
  File "/oname=$PLUGINSDIR\${NOMBRE}.avi" "${PROJECT_DIR}\empaque\escenas\${NOMBRE}.avi"
  ${btPuntos} $1 416
  ${btPuntos} $2 544
  ${btPuntos} $3 32
  ${btPuntos} $4 568
  ; La orden va en una variable: lleva comillas por si la ruta tiene espacios, y System no las admite adentro.
  StrCpy $R9 'open "$PLUGINSDIR\${NOMBRE}.avi" type mpegvideo alias bt parent ${DONDE} style 1073741824'
  System::Call 'winmm::mciSendString(t R9, p 0, i 0, p 0) i .r0'
  ${If} $0 == 0
    System::Call 'winmm::mciSendString(t "put bt window at $1 $3 $2 $4", p 0, i 0, p 0)'
    System::Call 'winmm::mciSendString(t "play bt ${MODO}", p 0, i 0, p 0)'
  ${EndIf}
!macroend
!macro btParar
  System::Call 'winmm::mciSendString(t "close bt", p 0, i 0, p 0)'
!macroend

; NSIS exige que las funciones del desinstalador empiecen con «un.»; por eso las comunes se escriben una vez y salen dos.
!macro btComunes UN
Function ${UN}btVentana
  System::Call 'user32::GetDpiForSystem() i .r0'
  IntOp $0 $0 * 100
  IntOp $0 $0 / 96
  ; Para ver otras escalas sin cambiar la de Windows: BT_ESCALA=150.
  ReadEnvStr $1 BT_ESCALA
  ${If} $1 != ""
    StrCpy $0 $1
  ${EndIf}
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

  ; Área libre de la pantalla: x en $1, y en $2, derecha en $5, abajo en $6.
  System::Call '*(i, i, i, i) p .r9'
  System::Call 'user32::SystemParametersInfo(i 0x30, i 0, p r9, i 0)'
  System::Call '*$9(i .r1, i .r2, i .r5, i .r6)'
  System::Free $9
  ; En una pantalla chica con escala grande (1366 x 768 al 125 %) la ventana no cabría: baja de escala hasta que quepa.
  ${Do}
    ${btPuntos} $btAncho 960
    ${btPuntos} $btAlto 600
    IntOp $3 $5 - $1
    IntOp $4 $6 - $2
    ${If} $btEscala <= 100
      ${ExitDo}
    ${EndIf}
    ${If} $btAncho <= $3
    ${AndIf} $btAlto <= $4
      ${ExitDo}
    ${EndIf}
    IntOp $btEscala $btEscala - 25
  ${Loop}

  ; Sin marco de Windows: la ventana es la imagen. Conserva el menú y minimizar para la barra de tareas.
  System::Call 'user32::GetWindowLong(p $HWNDPARENT, i -16) i .r0'
  IntOp $0 $0 & 0xFF3FFFFF
  IntOp $0 $0 | 0x000A0000
  System::Call 'user32::SetWindowLong(p $HWNDPARENT, i -16, i r0)'
  System::Call 'user32::GetWindowLong(p $HWNDPARENT, i -20) i .r0'
  IntOp $0 $0 & 0xFFFDFCFE
  System::Call 'user32::SetWindowLong(p $HWNDPARENT, i -20, i r0)'
  ; Esquinas redondas y orilla tenue en Windows 11; en Windows 10 queda recta.
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 33, *i 2, i 4)'
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 34, *i 0x2A3138, i 4)'
  SendMessage $HWNDPARENT ${WM_SETTEXT} 0 "STR:${PRODUCT_NAME}"
  SetCtlColors $HWNDPARENT 0xFFFFFF 0x050505

  IntOp $1 $1 + $5
  IntOp $1 $1 - $btAncho
  IntOp $1 $1 / 2
  IntOp $2 $2 + $6
  IntOp $2 $2 - $btAlto
  IntOp $2 $2 / 2
  System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i r1, i r2, i $btAncho, i $btAlto, i 0x34)'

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

; Cambia el dibujo del botón que tiene el cursor encima.
Function ${UN}btEncima
  Push $0
  Push $1
  System::Call '*(i, i) p .r1'
  System::Call 'user32::GetCursorPos(p r1)'
  System::Call '*$1(i .r0, i .s)'
  System::Free $1
  Pop $1
  System::Call 'user32::WindowFromPoint(i r0, i r1) p .r0'
  ${If} $0 != $btEncimaDe
    !insertmacro btIluminar Principal
    !insertmacro btIluminar Otro
    !insertmacro btIluminar Cerrar
    !insertmacro btIluminar Chico
    StrCpy $btEncimaDe $0
  ${EndIf}
  Pop $1
  Pop $0
FunctionEnd

; Sin barra de título, la ventana se mueve desde cualquier parte del fondo.
Function ${UN}btArrastrar
  Pop $0
  System::Call 'user32::ReleaseCapture()'
  SendMessage $HWNDPARENT 0xA1 2 0
FunctionEnd

Function ${UN}btClicChico
  Pop $0
  ShowWindow $HWNDPARENT 6
FunctionEnd

Function ${UN}btClicCerrar
  Pop $0
  SendMessage $HWNDPARENT ${WM_CLOSE} 0 0
FunctionEnd

Function ${UN}btClicSeguir
  Pop $0
  Call ${UN}btSeguir
FunctionEnd

; Lo que comparten todas las páginas propias, antes y después de enseñarlas.
Function ${UN}btEmpezar
  nsDialogs::Create 1018
  Pop $0
  SetCtlColors $0 0xFFFFFF 0x050505
  StrCpy $btPrincipal 0
  StrCpy $btOtro 0
  StrCpy $btCerrar 0
  StrCpy $btChico 0
  StrCpy $btEncimaDe 0
  !insertmacro btBoton Cerrar cerrar 912 0 48 40 ${UN}btClicCerrar
  !insertmacro btBoton Chico chico 864 0 48 40 ${UN}btClicChico
FunctionEnd

Function ${UN}btEnsenar
  ${NSD_OnClick} $btFondo ${UN}btArrastrar
  ${NSD_CreateTimer} ${UN}btEncima 40
  nsDialogs::Show
  ${NSD_KillTimer} ${UN}btEncima
  !insertmacro btParar
  !insertmacro btSoltar Principal
  !insertmacro btSoltar Otro
  !insertmacro btSoltar Cerrar
  !insertmacro btSoltar Chico
  ${NSD_FreeImage} $btImagen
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
  Call un.btEmpezar
  StrCpy $btPaso "preguntar"
  !insertmacro btBoton Principal quitar-principal 56 496 164 52 un.btClicSeguir
  !insertmacro btBoton Otro quitar-otro 228 496 132 52 un.btClicCerrar
  !insertmacro btPintar quitar
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:Desinstalar"
  Call un.btEnsenar
FunctionEnd

; Botón principal, también con Enter. Nunca deja pasar a las páginas grises de NSIS.
Function un.btAvanzar
  ${If} $btPaso == "listo"
    SetErrorLevel 0
    Quit
  ${ElseIf} $btPaso == "preguntar"
    StrCpy $btPaso "quitando"
    StrCpy $btVueltas 0
    ShowWindow $btPrincipal ${SW_HIDE}
    ShowWindow $btOtro ${SW_HIDE}
    ShowWindow $btCerrar ${SW_HIDE}
    ShowWindow $btChico ${SW_HIDE}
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
  !insertmacro btSacar quitado-principal-0
  !insertmacro btSacar quitado-principal-1
  System::Call 'user32::LoadImage(p 0, t "$PLUGINSDIR\quitado-principal-0.bmp", i 0, i 0, i 0, i 0x10) p .s'
  Pop $btPrincipal0
  System::Call 'user32::LoadImage(p 0, t "$PLUGINSDIR\quitado-principal-1.bmp", i 0, i 0, i 0, i 0x10) p .s'
  Pop $btPrincipal1
  SendMessage $btPrincipal 0x172 0 $btPrincipal0
  StrCpy $btEncimaDe 0
  ShowWindow $btPrincipal ${SW_SHOW}
  ShowWindow $btCerrar ${SW_SHOW}
  ShowWindow $btChico ${SW_SHOW}
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:Cerrar"
  GetDlgItem $0 $HWNDPARENT 2
  EnableWindow $0 1
FunctionEnd

!macro customUnWelcomePage
  UninstPage custom un.btQuitar un.btAvanzar
!macroend
!else
Var btCarpeta
Var btRuta

; ---- Inicio
Function btInicio
  Call btEmpezar
  ${btPuntos} $1 56
  ${btPuntos} $2 560
  ${btPuntos} $3 336
  ${btPuntos} $4 20
  nsDialogs::CreateControl STATIC ${WS_CHILD}|${WS_CLIPSIBLINGS}|${SS_PATHELLIPSIS}|${SS_NOPREFIX} 0 $1 $2 $3 $4 ""
  Pop $btRuta
  SetCtlColors $btRuta 0x8E8E98 0x050505
  CreateFont $5 "Segoe UI" 9 400
  SendMessage $btRuta ${WM_SETFONT} $5 1
  !insertmacro btBoton Principal inicio-principal 56 496 164 52 btClicSeguir
  !insertmacro btBoton Otro inicio-otro 228 496 160 52 btElegirCarpeta
  !insertmacro btPintar inicio
  !insertmacro btMover inicio "repeat" $HWNDPARENT
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:Instalar"
  Call btEnsenar
FunctionEnd

Function btElegirCarpeta
  Pop $0
  ; El selector actual de Windows (IFileOpenDialog); el de NSIS es el árbol de hace veinte años.
  StrCpy $0 ""
  System::Call 'ole32::CoCreateInstance(g "{DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7}", p 0, i 1, g "{D57C7288-D4AD-4768-BE02-9D969532D960}", *p .r1) i .r2'
  ${If} $2 != 0
    Return
  ${EndIf}
  System::Call '$1->9(i 0x68)'
  System::Call '$1->17(w "Elige dónde instalar")'
  System::Call '$1->18(w "Elegir")'
  System::Call '$1->3(p $HWNDPARENT) i .r2'
  ${If} $2 == 0
    System::Call '$1->20(*p .r3) i .r2'
    ${If} $2 == 0
      System::Call '$3->5(i 0x80058000, *w .r0)'
      System::Call '$3->2()'
    ${EndIf}
  ${EndIf}
  System::Call '$1->2()'
  ${If} $0 == ""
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
  ; El extractor no reporta avance parejo y la barra se quedaba detenida: mejor una luz que corre.
  IntOp $0 $0 | 8
  System::Call 'user32::SetWindowLong(p r7, i -16, i r0)'
  SendMessage $7 0x40A 1 30
  SendMessage $7 ${PBM_SETBARCOLOR} 0 0x96B8D0
  SendMessage $7 ${PBM_SETBKCOLOR} 0 0x2C2C2C
  ${btPuntos} $1 56
  ${btPuntos} $2 520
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
  !insertmacro btMover instalando "repeat" $8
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
  !insertmacro btParar
  Call btEmpezar
  !insertmacro btBoton Principal listo-principal 56 496 164 52 btClicSeguir
  !insertmacro btBoton Otro listo-otro 228 496 132 52 btClicCerrar
  !insertmacro btPintar listo
  !insertmacro btMover listo "" $HWNDPARENT
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:Abrir"
  ; NSIS apaga la X al terminar. Aquí cerrar significa «ya quedó, ahora no lo abras».
  GetDlgItem $0 $HWNDPARENT 2
  EnableWindow $0 1
  System::Call 'user32::GetSystemMenu(p $HWNDPARENT, i 0) p .r0'
  System::Call 'user32::EnableMenuItem(p r0, i 0xF060, i 0)'
  Call btEnsenar
FunctionEnd

!macro customFinishPage
  ; Aquí dentro porque $launchLink se declara después de leer este archivo.
  Function btAbrir
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
  FunctionEnd
  Page custom btListo btAbrir
!macroend
!endif
