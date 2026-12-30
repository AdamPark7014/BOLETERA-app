import { Archivo, Pinyon_Script, Roboto_Mono } from 'next/font/google';
import localFont from 'next/font/local';

// Tipografía Black Ticket: Geist para texto, Archivo para titulares y cifras, Pinyon Script para el «Black» del logo.
// Cada familia publica su variable CSS; los tokens de @boletera/ui las leen.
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

// Geist: la letra de toda la tienda (con Roboto en los listados había tres familias por página; capataz 30-12-2026).
// Los estilos compartidos aún leen --font-roboto: globals.css la apunta a esta.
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

export const blackTicketFontVars = [archivo, script, mono, geist]
  .map((font) => font.variable)
  .join(' ');
