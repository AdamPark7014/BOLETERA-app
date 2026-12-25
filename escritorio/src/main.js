'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, dialog, ipcMain, session, shell } = require('electron');
const { elegirPerfil } = require('./perfiles');
const { destinoDe, mismoOrigen, permisoConcedido } = require('./navegacion');
const { crearPreferencias } = require('./preferencias');
const { prepararRecibo } = require('./recibo');
const { imprimirDirecto } = require('./impresora');
const { cuidarConexion } = require('./conexion');
const { cuidarActualizaciones } = require('./actualizaciones');

const perfil = elegirPerfil(process.argv, require('../package.json').perfil);
// Otra dirección solo en desarrollo; el programa instalado siempre abre la de su perfil.
const url = (!app.isPackaged && process.env.BT_URL) || perfil.url;

app.setName(perfil.nombre);
app.setAppUserModelId(perfil.appId);
app.setPath(
  'userData',
  (!app.isPackaged && process.env.BT_DATOS) || path.join(app.getPath('appData'), perfil.nombre)
);

let ventana = null;

function impresoraLista(preferencias) {
  const { impresora, esTermica } = preferencias.leer();
  return Boolean(perfil.imprime && impresora && esTermica);
}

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

function atenderImpresion(preferencias) {
  const vieneDelSitio = (evento) =>
    evento.senderFrame === ventana?.webContents.mainFrame &&
    mismoOrigen(evento.senderFrame.url, url);

  const avisarYReintentar = async (imprimir) => {
    for (;;) {
      try {
        await imprimir();
        return;
      } catch (error) {
        console.error('impresión:', error.message);
        const { response } = await dialog.showMessageBox(ventana, {
          type: 'warning',
          title: perfil.nombre,
          message: 'La impresora no responde',
          detail:
            'Revisa que esté encendida y con papel. No repitas la venta: solo falta el papel.',
          buttons: ['Reintentar', 'Ahora no'],
          defaultId: 0,
          cancelId: 1,
        });
        if (response !== 0) return;
      }
    }
  };

  // Siempre se contesta «hecho» a la web: el aviso y el reintento son de este programa. Si se rechazara, la taquilla
  // abriría además su ventana de impresión de respaldo.
  ipcMain.handle('bt:imprimir-recibo', async (evento, datos) => {
    if (!vieneDelSitio(evento) || !(datos instanceof Uint8Array)) throw new Error('No permitido');
    if (!impresoraLista(preferencias)) throw new Error('Sin impresora elegida');
    const { impresora, abrirCajon } = preferencias.leer();
    const recibo = prepararRecibo(datos, { abrirCajon });
    void avisarYReintentar(async () => imprimirDirecto(impresora, recibo, 'Recibo Black Ticket'));
  });

  ipcMain.handle('bt:imprimir-pagina', (evento) => {
    if (!vieneDelSitio(evento)) throw new Error('No permitido');
    const { impresora } = preferencias.leer();
    void avisarYReintentar(
      () =>
        new Promise((listo, fallo) => {
          ventana.webContents.print(
            { silent: true, deviceName: impresora, usePrinterDefaultPageSize: true },
            (bien, motivo) => (bien ? listo() : fallo(new Error(motivo)))
          );
        })
    );
  });
}

function abrirVentana(preferencias) {
  ventana = new BrowserWindow({
    title: perfil.nombre,
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    autoHideMenuBar: true,
    fullscreen: preferencias.leer().pantallaCompleta,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  protegerNavegacion(ventana.webContents);
  ventana.on('page-title-updated', (evento) => evento.preventDefault());
  ventana.once('ready-to-show', () => ventana.show());
  ventana.on('closed', () => {
    ventana = null;
  });
  ventana.webContents.on('did-finish-load', () =>
    ventana.webContents.send('bt:impresora-lista', impresoraLista(preferencias))
  );
  cuidarConexion(ventana.webContents, url);
  ventana.loadURL(url).catch((error) => console.error('carga:', error.message));
}

// El empaquetado escribe este archivo solo cuando se le da la dirección de las versiones. Sin él no se busca nada.
function buscarActualizaciones() {
  if (!app.isPackaged) return;
  if (!fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) return;
  cuidarActualizaciones(require('electron-updater').autoUpdater);
}

// Una sola ventana por programa: dos taquillas abiertas en la misma caja compartirían turno.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!ventana) return;
    if (ventana.isMinimized()) ventana.restore();
    ventana.focus();
  });
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(() => {
    const preferencias = crearPreferencias(app.getPath('userData'));
    protegerSesion();
    atenderImpresion(preferencias);
    abrirVentana(preferencias);
    buscarActualizaciones();
  });
}
