'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { app, ipcMain, net, session, shell } = require('electron');
const { elegirPerfil } = require('./perfiles');
const { destinoDe, mismoOrigen, permisoConcedido } = require('./navegacion');
const { crearPreferencias } = require('./preferencias');
const { prepararRecibo, reciboDePrueba } = require('./recibo');
const { imprimirDirecto } = require('./impresora');
const { cuidarConexion } = require('./conexion');
const { cuidarActualizaciones } = require('./actualizaciones');
const { crearAvisos } = require('./avisos');
const { vestirPuerta } = require('./acceso');
const { crearVentana, crearArranque } = require('./ventana');

const perfil = elegirPerfil(process.argv, require('../package.json').perfil);
// Otra dirección solo en desarrollo; el programa instalado siempre abre la de su perfil.
const url = (!app.isPackaged && process.env.BT_URL) || perfil.url;
const ESPERA_ARRANQUE_MS = 12000;
const ESPERA_TURNO_MS = 1500;

app.setName(perfil.nombre);
app.setAppUserModelId(perfil.appId);
app.setPath(
  'userData',
  (!app.isPackaged && process.env.BT_DATOS) || path.join(app.getPath('appData'), perfil.nombre)
);

let ventana = null;

function protegerSesion() {
  session.defaultSession.setPermissionRequestHandler((contenido, permiso, responder, detalles) =>
    responder(permisoConcedido(permiso, detalles.requestingUrl || contenido.getURL(), url))
  );
  session.defaultSession.setPermissionCheckHandler((_contenido, permiso, origen) =>
    permisoConcedido(permiso, origen, url)
  );
}

function protegerNavegacion(contenido) {
  const cuidar = (evento, destino) => {
    const tipo = destinoDe(destino, url);
    if (tipo === 'dentro') return;
    evento.preventDefault();
    if (tipo === 'fuera') void shell.openExternal(destino);
  };
  contenido.on('will-navigate', (evento) => cuidar(evento, evento.url));
  contenido.on('will-redirect', (evento) => evento.isMainFrame && cuidar(evento, evento.url));
  contenido.setWindowOpenHandler(({ url: destino }) => {
    const tipo = destinoDe(destino, url);
    if (tipo === 'papel') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { parent: ventana, autoHideMenuBar: true },
      };
    }
    if (tipo === 'dentro') void contenido.loadURL(destino);
    if (tipo === 'fuera') void shell.openExternal(destino);
    return { action: 'deny' };
  });
}

/** Las pantallas propias son archivos del programa: ni navegan ni abren ventanas. */
function encerrar(contenido) {
  contenido.on('will-navigate', (evento) => evento.preventDefault());
  contenido.setWindowOpenHandler(() => ({ action: 'deny' }));
}

function abrirPrograma(preferencias) {
  const arranque = crearArranque(perfil);
  const piezas = crearVentana({
    perfil,
    pantallaCompleta: preferencias.leer().pantallaCompleta,
  });
  const { sitio, capa } = piezas;
  ventana = piezas.ventana;
  const barra = ventana.webContents;

  let preparando = perfil.imprime && !preferencias.leer().preparada;
  let impresoras = [];
  let conectado = true;
  let fallaImpresora = false;
  let versionLista = null;
  let actualizador = null;
  let salir = false;

  const impresoraLista = () => {
    const { impresora, esTermica } = preferencias.leer();
    return Boolean(perfil.imprime && impresora && esTermica);
  };

  function publicar() {
    if (!ventana || ventana.isDestroyed()) return;
    const aviso = avisos.actual();
    const fondo = preparando ? 'preparar' : conectado ? null : 'desconectado';
    const estado = {
      corto: perfil.corto,
      imprime: perfil.imprime,
      fondo,
      aviso,
      conectado,
      hayRed: net.isOnline(),
      preferencias: preferencias.leer(),
      impresoras,
      fallaImpresora,
      versionLista,
      completa: ventana.isFullScreen(),
    };
    for (const pantalla of [barra, capa]) {
      if (!pantalla.isDestroyed()) pantalla.send('bt:estado', estado);
    }
    piezas.mostrarCapa(Boolean(fondo || aviso));
  }
  const avisos = crearAvisos(publicar);

  async function buscarImpresoras() {
    try {
      const todas = await barra.getPrintersAsync();
      impresoras = todas.map(({ name, displayName }) => ({
        nombre: name,
        titulo: displayName || name,
      }));
    } catch (error) {
      console.error('impresoras:', error.message);
      impresoras = [];
    }
    publicar();
  }

  async function imprimirConAviso(imprimir, texto) {
    for (;;) {
      try {
        await imprimir();
        fallaImpresora = false;
        publicar();
        return;
      } catch (error) {
        console.error('impresión:', error.message);
        fallaImpresora = true;
        const otraVez = await avisos.preguntar({
          titulo: 'La impresora no responde',
          texto,
          si: 'Reintentar',
          no: 'Ahora no',
        });
        if (!otraVez) return;
      }
    }
  }
  const REVISAR = 'Revisa que esté encendida y con papel.';

  function mostrar() {
    if (!arranque.isDestroyed()) arranque.destroy();
    if (!ventana || ventana.isDestroyed() || ventana.isVisible()) return;
    ventana.show();
    (preparando || !conectado ? capa : sitio).focus();
  }

  /** Solo la taquilla guarda un turno. Si la página no contesta, no se le impide cerrar a nadie. */
  async function hayTurnoAbierto() {
    if (perfil.id !== 'taquilla' || !mismoOrigen(sitio.getURL(), url)) return false;
    const turno = sitio
      .executeJavaScript("Boolean(localStorage.getItem('boletera_pos_session'))")
      .catch(() => false);
    const limite = new Promise((r) => setTimeout(r, ESPERA_TURNO_MS, false));
    return Promise.race([turno, limite]);
  }

  let preguntandoCierre = false;
  async function cerrar() {
    if (preguntandoCierre) return;
    preguntandoCierre = true;
    const hacerCorte =
      (await hayTurnoAbierto()) &&
      (await avisos.preguntar({
        titulo: 'Tu turno sigue abierto',
        texto: 'Puedes cerrar y continuar después, o hacer el corte ahora.',
        si: 'Hacer corte',
        no: 'Cerrar Taquilla',
        volver: true,
      }));
    preguntandoCierre = false;
    if (hacerCorte === null) return;
    if (hacerCorte) {
      await sitio.loadURL(new URL('/corte', url).href).catch(() => {});
      return;
    }
    salir = true;
    ventana?.close();
  }

  const acciones = {
    listo: publicar,
    preparar() {
      preparando = perfil.imprime;
      void buscarImpresoras();
    },
    buscarImpresoras,
    guardar(cambios) {
      const { abrirConWindows, pantallaCompleta } = preferencias.guardar(cambios ?? {});
      if (app.isPackaged)
        app.setLoginItemSettings({ openAtLogin: abrirConWindows, name: perfil.appId });
      if ('pantallaCompleta' in (cambios ?? {})) ventana.setFullScreen(pantallaCompleta);
      sitio.send('bt:impresora-lista', impresoraLista());
      publicar();
    },
    prueba() {
      const { impresora, abrirCajon } = preferencias.leer();
      if (!impresoraLista()) return;
      const papel = reciboDePrueba({
        caja: perfil.nombre,
        impresora,
        cuando: new Date().toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }),
      });
      void imprimirConAviso(
        async () =>
          imprimirDirecto(impresora, prepararRecibo(papel, { abrirCajon }), 'Prueba Black Ticket'),
        REVISAR
      );
    },
    terminar() {
      preferencias.guardar({ preparada: true });
      preparando = false;
      publicar();
    },
    reintentar: () => void sitio.loadURL(url).catch(() => {}),
    ventanaNormal: () => ventana.setFullScreen(false),
    async version() {
      if (!versionLista) return;
      const ahora = await avisos.preguntar({
        foto: true,
        titulo: 'Nueva versión lista',
        texto: 'Se instala al cerrar el programa. Tarda menos de un minuto.',
        si: 'Instalar ahora',
        no: 'Al cerrar',
      });
      if (!ahora) return;
      salir = true;
      actualizador?.quitAndInstall(true, true);
    },
    responder: ({ id, acepta }) => avisos.responder(id, acepta),
  };
  ipcMain.on('bt:accion', (evento, nombre, datos) => {
    if (evento.sender !== barra && evento.sender !== capa) return;
    if (Object.hasOwn(acciones, nombre)) void acciones[nombre](datos);
  });

  const vieneDelSitio = (evento) =>
    evento.senderFrame === sitio.mainFrame && mismoOrigen(evento.senderFrame.url, url);
  // Siempre se contesta «hecho» a la web: el aviso y el reintento son de este programa. Si se rechazara, la taquilla
  // abriría además su ventana de impresión de respaldo.
  ipcMain.handle('bt:imprimir-recibo', async (evento, datos) => {
    if (!vieneDelSitio(evento) || !(datos instanceof Uint8Array)) throw new Error('No permitido');
    if (!impresoraLista()) throw new Error('Sin impresora elegida');
    const { impresora, abrirCajon } = preferencias.leer();
    const recibo = prepararRecibo(datos, { abrirCajon });
    void imprimirConAviso(
      async () => imprimirDirecto(impresora, recibo, 'Recibo Black Ticket'),
      `${REVISAR} No repitas la venta: solo falta el papel.`
    );
  });
  ipcMain.handle('bt:imprimir-pagina', (evento) => {
    if (!vieneDelSitio(evento)) throw new Error('No permitido');
    const { impresora } = preferencias.leer();
    void imprimirConAviso(
      () =>
        new Promise((listo, fallo) => {
          sitio.print(
            { silent: true, deviceName: impresora, usePrinterDefaultPageSize: true },
            (bien, motivo) => (bien ? listo() : fallo(new Error(motivo)))
          );
        }),
      REVISAR
    );
  });

  protegerNavegacion(sitio);
  vestirPuerta(sitio);
  encerrar(barra);
  encerrar(capa);
  encerrar(arranque.webContents);
  ventana.on('page-title-updated', (evento) => evento.preventDefault());
  ventana.on('enter-full-screen', publicar);
  ventana.on('leave-full-screen', publicar);
  // Al apagar Windows no se pregunta nada: el turno sigue guardado.
  ventana.on('query-session-end', () => {
    salir = true;
  });
  ventana.on('close', (evento) => {
    if (salir) return;
    evento.preventDefault();
    void cerrar();
  });
  ventana.on('closed', () => {
    ventana = null;
    if (!arranque.isDestroyed()) arranque.destroy();
  });
  sitio.on('did-finish-load', () => {
    sitio.send('bt:impresora-lista', impresoraLista());
    mostrar();
  });
  cuidarConexion(sitio, url, (hay) => {
    conectado = hay;
    publicar();
    if (!hay) mostrar();
  });
  sitio.loadURL(url).catch((error) => console.error('carga:', error.message));
  setTimeout(mostrar, ESPERA_ARRANQUE_MS);
  piezas.cargas.then(
    () => (preparando ? buscarImpresoras() : publicar()),
    (error) => console.error('pantallas:', error.message)
  );

  return {
    versionNueva(version, quien) {
      versionLista = version;
      actualizador = quien;
      publicar();
    },
  };
}

// El empaquetado escribe este archivo solo cuando se le da la dirección de las versiones. Sin él no se busca nada.
function buscarActualizaciones(programa) {
  if (!app.isPackaged) return;
  if (!fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) return;
  const { autoUpdater } = require('electron-updater');
  cuidarActualizaciones(autoUpdater, (version) => programa.versionNueva(version, autoUpdater));
}

// Una sola ventana por programa: dos taquillas abiertas en la misma caja compartirían turno.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!ventana?.isVisible()) return;
    if (ventana.isMinimized()) ventana.restore();
    ventana.focus();
  });
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(() => {
    const preferencias = crearPreferencias(app.getPath('userData'));
    protegerSesion();
    buscarActualizaciones(abrirPrograma(preferencias));
  });
}
