'use strict';
/**
 * `node empaque/armar.cjs taquilla|administracion`: deja el instalador en `salida/<perfil>`. No publica ni firma nada.
 * BT_VERSIONES: dirección donde el programa buscará versiones nuevas. Sin ella, no busca.
 * BT_VERSION: otro número de versión, para probar una actualización.
 */
const path = require('node:path');
const { build, Platform, Arch } = require('electron-builder');
const { elegirPerfil } = require('../src/perfiles');
const { dibujarFondos } = require('./fondos.cjs');

const version = process.env.BT_VERSION || require('../package.json').version;
const versiones = process.env.BT_VERSIONES;
const RAIZ = path.join(__dirname, '..');

async function armar(id) {
  const perfil = elegirPerfil([], id);
  await dibujarFondos(perfil.id, version);
  const sinAcentos = perfil.nombre.normalize('NFD').replace(/\p{M}/gu, '');
  const archivos = await build({
    projectDir: RAIZ,
    targets: Platform.WINDOWS.createTarget('nsis', Arch.x64),
    publish: 'never',
    config: {
      appId: perfil.appId,
      productName: perfil.nombre,
      copyright: 'Black Ticket',
      directories: { output: `salida/${perfil.id}`, buildResources: 'recursos' },
      files: ['src/**/*', 'package.json'],
      asarUnpack: ['**/*.node'],
      extraMetadata: { name: `black-ticket-${perfil.id}`, perfil: perfil.id, version },
      electronLanguages: ['es', 'es-419', 'en-US'],
      npmRebuild: false,
      publish: versiones ? { provider: 'generic', url: versiones } : null,
      electronFuses: {
        runAsNode: false,
        enableNodeOptionsEnvironmentVariable: false,
        enableNodeCliInspectArguments: false,
        enableCookieEncryption: true,
        onlyLoadAppFromAsar: true,
      },
      win: { icon: 'recursos/icono.ico', executableName: sinAcentos },
      nsis: {
        oneClick: false,
        perMachine: false,
        allowElevation: false,
        packElevateHelper: false,
        allowToChangeInstallationDirectory: false,
        installerLanguages: ['es_ES'],
        language: '3082',
        shortcutName: perfil.nombre,
        uninstallDisplayName: perfil.nombre,
        artifactName: `Black-Ticket-${perfil.id === 'taquilla' ? 'Taquilla' : 'Administracion'}-\${version}.\${ext}`,
        include: 'empaque/instalador.nsh',
        differentialPackage: true,
      },
    },
  });
  console.log(archivos.join('\n'));
}

armar(process.argv[2]).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
