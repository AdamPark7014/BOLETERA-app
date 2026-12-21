import localFont from 'next/font/local';

// Letra de la tienda v5 (Evento, Elegir lugares y Pago): Geist para el texto, Archivo ancho 112 para títulos y
// cifras, Geist Mono solo para el reloj del apartado. Los archivos son los de la maqueta (`public/fonts/tienda`).
const geist = localFont({
  src: '../../public/fonts/tienda/Geist.woff2',
  variable: '--tv-f-geist',
  weight: '100 900',
  display: 'swap',
});

const geistMono = localFont({
  src: '../../public/fonts/tienda/GeistMono.woff2',
  variable: '--tv-f-mono',
  weight: '100 900',
  display: 'swap',
});

const archivo = localFont({
  src: '../../public/fonts/tienda/Archivo.woff2',
  variable: '--tv-f-archivo',
  weight: '100 900',
  display: 'swap',
  // Sin esto `font-stretch: 112%` no encuentra el eje de ancho y los títulos salen angostos.
  declarations: [{ prop: 'font-stretch', value: '62% 125%' }],
});

export const fuentesTienda = [geist, geistMono, archivo].map((f) => f.variable).join(' ');
