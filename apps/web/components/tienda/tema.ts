// Tema claro/oscuro de la tienda v5. Claro por omisión; «oscuro» (o «sistema» con el aparato en oscuro) lo pone
// `html[data-bt-tema='oscuro']`, el mismo atributo y la misma clave de almacenamiento que usa el resto de la tienda.
export const CLAVE_TEMA = 'bt-tema';
export const ATRIBUTO_TEMA = 'data-bt-tema';

/** Corre antes de pintar (en el servidor): sin esto el tema parpadearía de claro a oscuro. */
export const SCRIPT_TEMA = `(function(){var d=document.documentElement;try{var t=localStorage.getItem('${CLAVE_TEMA}');if(t==='oscuro'||(t==='sistema'&&matchMedia('(prefers-color-scheme: dark)').matches))d.setAttribute('${ATRIBUTO_TEMA}','oscuro')}catch(e){}})()`;
