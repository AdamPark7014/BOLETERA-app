import {
  Archivo,
  Geist,
  Geist_Mono,
  Inter,
  Pinyon_Script,
  Roboto,
  Roboto_Mono,
} from 'next/font/google';

// Hiperpulida 19-12-2026 (Adam: «premium… limpio como tipo Apple»): el panel usa
// Inter para texto, títulos y cifras; Roboto/Archivo quedan para lo que aún los lea.
const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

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
  // Si la fuente tarda o no llega, el texto cae a una sans del sistema y nunca a la serif del navegador.
  fallback: ['Arial Narrow', 'Arial', 'sans-serif'],
});

const script = Pinyon_Script({
  subsets: ['latin'],
  weight: '400',
  variable: '--font-script',
  display: 'swap',
  fallback: ['cursive'],
});

const mono = Roboto_Mono({
  subsets: ['latin'],
  variable: '--font-roboto-mono',
  display: 'swap',
});

// Sistema v4/v5 (21-12-2026): Geist para texto y Geist Mono para folios y teclas; Archivo (arriba, con eje de ancho)
// sirve a los títulos y cifras a font-stretch 112 %. Solo las leen las pantallas con alcance `[data-v4]`.
const geist = Geist({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-geist',
  display: 'swap',
  // Sin esto, una carga lenta o fallida dejaba la pila sin familia genérica y el navegador pintaba en serif.
  fallback: ['system-ui', 'Segoe UI', 'Arial', 'sans-serif'],
});

const geistMono = Geist_Mono({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-geist-mono',
  display: 'swap',
  fallback: ['ui-monospace', 'Consolas', 'monospace'],
});

export const blackTicketFontVars = [inter, roboto, archivo, script, mono, geist, geistMono]
  .map((font) => font.variable)
  .join(' ');
