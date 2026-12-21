import localFont from 'next/font/local';

// Letra del Inicio nuevo. Geist para el texto, Geist Mono para el «TICKET» del logo y Archivo (ancho 62 a 125) para
// los títulos y las cifras. Pinyon Script (el «Black» del logo) ya la trae el layout. Se cargan solo en esta página.
const geist = localFont({
  src: '../../public/fonts/v4/Geist.woff2',
  variable: '--bt-f-geist',
  weight: '100 900',
  display: 'swap',
});

const geistMono = localFont({
  src: '../../public/fonts/v4/GeistMono.woff2',
  variable: '--bt-f-mono',
  weight: '100 900',
  display: 'swap',
});

const archivo = localFont({
  src: '../../public/fonts/v4/Archivo.woff2',
  variable: '--bt-f-archivo',
  weight: '100 900',
  display: 'swap',
  // Sin esto `font-stretch: 112%` no encuentra el eje de ancho y los títulos salen angostos.
  declarations: [{ prop: 'font-stretch', value: '62% 125%' }],
});

export const fuentesInicio = [geist, geistMono, archivo].map((f) => f.variable).join(' ');
