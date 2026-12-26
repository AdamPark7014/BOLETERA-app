import { Inter, Roboto, Roboto_Mono } from 'next/font/google';
import localFont from 'next/font/local';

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

const mono = Roboto_Mono({
  subsets: ['latin'],
  variable: '--font-roboto-mono',
  display: 'swap',
});

// Letras del repo (archivos de @fontsource con su licencia en ./fuentes/LICENCIAS.txt): Archivo, Geist, Geist Mono y
// Pinyon Script ya no se bajan de Google al compilar; esa descarga fallaba a ratos y tiraba la compilación.
const archivo = localFont({
  src: './fuentes/Archivo.woff2',
  variable: '--font-archivo',
  weight: '100 900',
  display: 'swap',
  // Sin el eje de ancho declarado, `font-stretch: 112%` no lo encuentra y los títulos salen angostos.
  declarations: [{ prop: 'font-stretch', value: '62% 125%' }],
  fallback: ['Arial Narrow', 'Arial', 'sans-serif'],
});

const script = localFont({
  src: './fuentes/PinyonScript.woff2',
  variable: '--font-script',
  weight: '400',
  display: 'swap',
  fallback: ['cursive'],
});

const geist = localFont({
  src: './fuentes/Geist.woff2',
  variable: '--font-geist',
  weight: '100 900',
  display: 'swap',
  // Sin familia genérica, una carga lenta o fallida pintaba en serif.
  fallback: ['system-ui', 'Segoe UI', 'Arial', 'sans-serif'],
});

const geistMono = localFont({
  src: './fuentes/GeistMono.woff2',
  variable: '--font-geist-mono',
  weight: '100 900',
  display: 'swap',
  fallback: ['ui-monospace', 'Consolas', 'monospace'],
});

export const blackTicketFontVars = [inter, roboto, archivo, script, mono, geist, geistMono]
  .map((font) => font.variable)
  .join(' ');
