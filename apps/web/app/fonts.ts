import { Archivo, Pinyon_Script, Roboto, Roboto_Mono } from 'next/font/google';
import localFont from 'next/font/local';

// Tipografía Black Ticket (maqueta 14-11-2026): Roboto para texto, Archivo
// condensado para titulares y cifras, Pinyon Script para el «Black» del logo.
// Cada familia publica su variable CSS; los tokens de @boletera/ui las leen.
const roboto = Roboto({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '900'],
  variable: '--font-roboto',
  display: 'swap',
});

const archivo = Archivo({
  subsets: ['latin'],
  axes: ['wdth'],
  variable: '--font-archivo',
  display: 'swap',
});

const script = Pinyon_Script({
  subsets: ['latin'],
  weight: '400',
  variable: '--font-script',
  display: 'swap',
});

// Geist: la letra de la tienda v5. La usan el encabezado y el pie de todas las páginas, para que las pantallas ya pasadas a la
// tienda (Inicio, Evento, Elegir lugares, Pago) no mezclen una tercera familia con Roboto. Es el mismo archivo de la tienda.
const geist = localFont({
  src: '../public/fonts/tienda/Geist.woff2',
  variable: '--font-geist',
  weight: '100 900',
  display: 'swap',
});

const mono = Roboto_Mono({
  subsets: ['latin'],
  variable: '--font-roboto-mono',
  display: 'swap',
});

export const blackTicketFontVars = [roboto, archivo, script, mono, geist]
  .map((font) => font.variable)
  .join(' ');
