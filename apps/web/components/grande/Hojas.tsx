import { HOJAS_GRANDE } from '@/lib/tienda/hojas-grande';

/**
 * Enlaza las hojas de la tienda en grande. Se pintan solo desde sus piezas, así que con la tienda apagada el navegador
 * no las pide. React las sube al `<head>`, no las repite y no muestra la pantalla hasta tenerlas.
 */
export function Hojas() {
  return (
    <>
      {HOJAS_GRANDE.map((hoja) => (
        // eslint-disable-next-line @next/next/no-css-tags -- importarlas desde el código las mandaría también con la tienda apagada
        <link
          key={hoja}
          rel="stylesheet"
          href={`/tienda-grande/${hoja}.css?v=${process.env.TIENDA_GRANDE_CSS_V}`}
          precedence="tienda-grande"
        />
      ))}
    </>
  );
}
