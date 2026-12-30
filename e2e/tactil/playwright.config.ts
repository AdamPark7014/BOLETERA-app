/**
 * Pruebas táctiles en WebKit (iPhone): vuelven en rojo los bugs que el dueño encontró en su teléfono.
 *
 * No levanta servidores: usa los que ya estén arriba (en CI los arranca `.github/workflows/tactil.yml`).
 *
 *   WEB_URL, ADMIN_URL, API_URL   tienda, panel y API (por omisión :3040, :3001 y :4055/api/v1)
 *   TAQUILLA_URL                  caja (por omisión :3002); la usa `apartados.spec.ts` con la cuenta `caja.TACTIL_EMAIL`
 *                                 y `caja-cobro.spec.ts` (en local: TACTIL_CAJA_CORREO, TACTIL_CAJA_CLAVE, TACTIL_EVENTO_CAJA)
 *   TACTIL_SESION                 sesión del panel: JSON [{name,value}] o la ruta de un archivo con ese JSON
 *   TACTIL_EVENTO                 (opcional) slug de un evento con plano
 *   TACTIL_EVENTO_RENDER          (opcional) slug de un evento de un recinto con vista 3D ya renderizada
 *   TACTIL_EXIGIR=1               lo que en local se salta por falta de datos aquí falla (así corre CI)
 *   TAQUILLA_SISTEMA_URL          (opcional) caja compilada con `SISTEMA_UNICO=1`; la usa `sistema-unico.spec.ts`
 *   TACTIL_TIENDA_GRANDE=1        exige la tienda «en grande»; sin esto, sus pruebas se saltan si está apagada
 *   TACTIL_WEB_GRANDE_URL         (opcional) tienda con el interruptor encendido, si es otra que `WEB_URL` (así corre CI)
 *   TACTIL_WEBKIT                 (opcional) ejecutable de WebKit cuando el que pide Playwright no está instalado
 *   TACTIL_SALIDA                 (opcional) carpeta de capturas de lo que falle (por omisión, la temporal)
 *
 * Uso: pnpm exec playwright test -c e2e/tactil/playwright.config.ts --trace off
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Motor WebKit, dedo (`hasTouch`), `isMobile` y la identidad de un iPhone; el tamaño lo pone cada proyecto.
const iphone = devices['iPhone 14'];
const ejecutable = process.env.TACTIL_WEBKIT;

export default defineConfig({
  testDir: '.',
  outputDir: process.env.TACTIL_SALIDA || join(tmpdir(), 'tactil-resultados'),
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  reporter: [['list']],
  use: {
    // Sin trazas: guardarían la sesión del panel.
    trace: 'off',
    screenshot: 'only-on-failure',
    actionTimeout: 30_000,
    // En `next dev` la primera visita compila la página.
    navigationTimeout: 120_000,
    launchOptions: ejecutable ? { executablePath: ejecutable } : {},
  },
  projects: [
    {
      name: 'tienda-440x956',
      testMatch: /tienda-plano\.spec\.ts/,
      use: { ...iphone, viewport: { width: 440, height: 956 } },
    },
    {
      name: 'tienda-390x844',
      testMatch: /tienda-plano\.spec\.ts/,
      use: { ...iphone, viewport: { width: 390, height: 844 } },
    },
    {
      name: 'panel-390x664',
      testMatch: /panel\.spec\.ts/,
      use: { ...iphone, viewport: { width: 390, height: 664 } },
    },
    {
      name: 'apartados-440x956',
      testMatch: /apartados\.spec\.ts/,
      use: { ...iphone, viewport: { width: 440, height: 956 } },
    },
    // La caja en teléfono, tablet parada y acostada, y laptop táctil: «Cobrar», cabecera, menú e «Imprimir».
    ...[
      { ancho: 440, alto: 956, isMobile: true },
      { ancho: 820, alto: 1180, isMobile: false },
      { ancho: 1180, alto: 820, isMobile: false },
      { ancho: 1536, alto: 864, isMobile: false },
    ].map(({ ancho, alto, isMobile }) => ({
      name: `caja-${ancho}x${alto}`,
      testMatch: /caja-cobro\.spec\.ts/,
      use: { ...iphone, isMobile, viewport: { width: ancho, height: alto } },
    })),
    {
      name: 'portada-440x956',
      testMatch: /portada\.spec\.ts/,
      use: { ...iphone, viewport: { width: 440, height: 956 } },
    },
    {
      name: 'tienda-grande-440x956',
      testMatch: /tienda-grande\.spec\.ts/,
      use: { ...iphone, viewport: { width: 440, height: 956 } },
    },
    // La caja con el sistema único encendido, en claro y oscuro: solo cuando hay una compilada así.
    ...(process.env.TAQUILLA_SISTEMA_URL
      ? [
          { ancho: 390, alto: 844, isMobile: true },
          { ancho: 844, alto: 390, isMobile: true },
          { ancho: 820, alto: 1180, isMobile: false },
          { ancho: 1180, alto: 820, isMobile: false },
          { ancho: 1536, alto: 864, isMobile: false },
        ]
      : []
    ).map(({ ancho, alto, isMobile }) => ({
      name: `sistema-${ancho}x${alto}`,
      testMatch: /sistema-unico\.spec\.ts/,
      use: { ...iphone, isMobile, viewport: { width: ancho, height: alto } },
    })),
    // Antes de publicar: fotos de tienda y panel con los interruptores apagados. Solo a pedido (TACTIL_HOY=1).
    ...(process.env.TACTIL_HOY === '1'
      ? [
          { ancho: 390, alto: 844, isMobile: true },
          { ancho: 820, alto: 1180, isMobile: false },
          { ancho: 1536, alto: 864, isMobile: false },
        ]
      : []
    ).map(({ ancho, alto, isMobile }) => ({
      name: `hoy-${ancho}`,
      testMatch: /pantallas-de-hoy\.spec\.ts/,
      use: { ...iphone, isMobile, deviceScaleFactor: 1, viewport: { width: ancho, height: alto } },
    })),
    // Copia de la tienda de prueba para medir su diseño en otra máquina. Solo a pedido, con ese filtro.
    ...(process.env.FILTRO === 'espejo de la tienda'
      ? [
          // El Chrome que ya trae el runner: la copia se mide en Chrome y así pide los mismos formatos de foto.
          { name: 'espejo', testMatch: /espejo-tienda\.spec\.ts/, use: { channel: 'chrome' } },
        ]
      : []),
    // Pago, cuenta, pedidos, membresías y reventa con una compra de prueba: después de las que miran la cartelera.
    {
      name: 'tienda-cuenta-390x844',
      testMatch: /tienda-cuenta\.spec\.ts/,
      use: { ...iphone, viewport: { width: 390, height: 844 } },
    },
    // La caja sin red (venta en cola, corte con gerente) y el apartado renovable, en tablet acostada: ahí la caja
    // aparta antes de cobrar. Al final: cierra turnos.
    {
      name: 'sin-red-1180x820',
      testMatch: /caja-(sin-red|apartado-en-pago)\.spec\.ts/,
      use: { ...iphone, isMobile: false, viewport: { width: 1180, height: 820 } },
    },
  ],
});
