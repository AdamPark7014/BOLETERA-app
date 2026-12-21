// Tema claro/oscuro del Inicio. Claro por omisión (Adam); «sistema» sigue al aparato. El atributo va en <html> y lo
// pone antes de pintar el script de `ScriptTema`; aquí se lee y se cambia desde el navegador.

export const CLAVE_TEMA = 'bt-tema';
export const ATRIBUTO_TEMA = 'data-bt-tema';

export type Tema = 'claro' | 'oscuro';

export function temaGuardado(): Tema {
  try {
    const t = localStorage.getItem(CLAVE_TEMA);
    if (t === 'oscuro') return 'oscuro';
    if (t === 'sistema' && matchMedia('(prefers-color-scheme: dark)').matches) return 'oscuro';
  } catch {
    /* sin almacenamiento: claro */
  }
  return 'claro';
}

export function aplicarTema(tema: Tema): void {
  const html = document.documentElement;
  if (tema === 'oscuro') html.setAttribute(ATRIBUTO_TEMA, 'oscuro');
  else html.removeAttribute(ATRIBUTO_TEMA);
}

export function temaActual(): Tema {
  return document.documentElement.getAttribute(ATRIBUTO_TEMA) === 'oscuro' ? 'oscuro' : 'claro';
}

export function guardarTema(tema: Tema): void {
  aplicarTema(tema);
  try {
    localStorage.setItem(CLAVE_TEMA, tema);
  } catch {
    /* sin almacenamiento: vale solo esta visita */
  }
}

/** Texto del script que corre antes de pintar: tema y marca de que hay JavaScript (los `.rv` se revelan solo con ella). */
export const SCRIPT_TEMA = `(function(){var d=document.documentElement;try{var t=localStorage.getItem('${CLAVE_TEMA}');if(t==='oscuro'||(t==='sistema'&&matchMedia('(prefers-color-scheme: dark)').matches))d.setAttribute('${ATRIBUTO_TEMA}','oscuro')}catch(e){}d.classList.add('bt-js')})()`;
