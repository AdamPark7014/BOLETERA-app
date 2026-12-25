/** JSON-LD para un <script>: sin «<» literal, así un nombre o una bio no puede cerrar la etiqueta. */
export const jsonLdSeguro = (datos: unknown): string =>
  JSON.stringify(datos).replace(/</g, '\\u003c');
