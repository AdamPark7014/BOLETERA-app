'use strict';
const $ = (id) => document.getElementById(id);
const nombrar = (pieza, texto) => {
  pieza.title = texto;
  pieza.setAttribute('aria-label', texto);
};

let ultimo = null;
function pintar(estado) {
  ultimo = estado;
  $('nombre').textContent = estado.corto;
  $('version').hidden = !estado.versionLista;
  $('normal').hidden = !estado.completa;
  document.body.classList.toggle('completa', estado.completa);

  const enLinea = estado.conectado && navigator.onLine;
  $('red').classList.toggle('falla', !enLinea);
  nombrar($('red'), enLinea ? 'Con conexión' : 'Sin conexión');

  const { impresora } = estado.preferencias;
  $('impresora').hidden = !estado.imprime;
  $('impresora').classList.toggle('falla', estado.fallaImpresora || !impresora);
  nombrar(
    $('impresora'),
    !impresora
      ? 'Elegir impresora'
      : estado.fallaImpresora
        ? `${impresora} no responde`
        : `Impresora: ${impresora}`
  );
}

window.programa.alCambiar(pintar);
for (const cambio of ['online', 'offline'])
  addEventListener(cambio, () => ultimo && pintar(ultimo));
$('version').onclick = () => window.programa.hacer('version');
$('normal').onclick = () => window.programa.hacer('ventanaNormal');
$('impresora').onclick = () => window.programa.hacer('preparar');
