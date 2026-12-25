'use strict';
const $ = (id) => document.getElementById(id);
const { hacer, alCambiar } = window.programa;

function crear(tipo, clase, texto) {
  const pieza = document.createElement(tipo);
  if (clase) pieza.className = clase;
  if (texto) pieza.textContent = texto;
  return pieza;
}

/** Los programas que «imprimen» a un archivo no sirven en una caja y solo estorban en la lista. */
const NO_ES_PAPEL =
  /^(microsoft print to pdf|microsoft xps|onenote|enviar a onenote|send to onenote|fax|anydesk)/i;
const PARECE_DE_ROLLO =
  /tm-|tsp|pos|xp-|receipt|recibo|ticket|t[eé]rmic|thermal|58|80|star|bixolon|citizen|sam4s/i;

function pintarImpresoras({ impresoras, preferencias }) {
  const lista = impresoras.filter((i) => !NO_ES_PAPEL.test(i.nombre));
  const elegida = preferencias.impresora;
  if (elegida && !lista.some((i) => i.nombre === elegida))
    lista.unshift({ nombre: elegida, titulo: elegida, falta: true });
  if (!lista.length) {
    const vacio = crear('div', 'renglon', 'No hay ninguna impresora instalada');
    const buscar = crear('button', 'liga', 'Buscar de nuevo');
    buscar.onclick = () => hacer('buscarImpresoras');
    vacio.append(buscar);
    return [vacio];
  }
  const activa = Math.max(
    0,
    lista.findIndex((i) => i.nombre === elegida)
  );
  return lista.map(({ nombre, titulo, falta }, i) => {
    const renglon = crear('button', 'renglon');
    renglon.setAttribute('role', 'radio');
    renglon.setAttribute('aria-checked', String(nombre === elegida));
    renglon.tabIndex = i === activa ? 0 : -1;
    renglon.dataset.clave = `impresora:${nombre}`;
    renglon.append(crear('b', '', titulo), crear('small', '', falta ? 'No está conectada' : ''));
    renglon.append(crear('i', 'palomita'));
    renglon.onclick = () =>
      nombre !== elegida &&
      hacer('guardar', { impresora: nombre, esTermica: PARECE_DE_ROLLO.test(nombre) });
    renglon.onkeydown = (evento) => {
      const paso = { ArrowDown: 1, ArrowUp: -1 }[evento.key];
      if (!paso) return;
      evento.preventDefault();
      const otro = renglon.parentElement.children[(i + paso + lista.length) % lista.length];
      otro.focus();
      otro.click();
    };
    return renglon;
  });
}

function pintarOpciones({ corto, preferencias }) {
  const opciones = [
    ['esTermica', 'Impresora de rollo para recibos', !preferencias.impresora],
    ['abrirCajon', 'Abrir el cajón al cobrar', !preferencias.impresora || !preferencias.esTermica],
    ['abrirConWindows', `Abrir ${corto} al encender la computadora`],
    ['pantallaCompleta', 'Pantalla completa'],
  ];
  return opciones.map(([clave, texto, apagada]) => {
    const renglon = crear('button', 'renglon');
    renglon.setAttribute('role', 'switch');
    renglon.setAttribute('aria-checked', String(!apagada && preferencias[clave]));
    renglon.disabled = Boolean(apagada);
    renglon.dataset.clave = clave;
    renglon.append(crear('b', '', texto), crear('i', 'interruptor'));
    renglon.onclick = () => hacer('guardar', { [clave]: !preferencias[clave] });
    return renglon;
  });
}

let avisoVisto = null;
let fondoVisto = null;
function pintar(estado) {
  const { fondo, aviso, preferencias, corto, hayRed } = estado;
  const clave = document.activeElement?.dataset?.clave;

  $('preparar').hidden = fondo !== 'preparar';
  if (fondo === 'preparar') {
    $('impresoras').replaceChildren(...pintarImpresoras(estado));
    $('opciones').replaceChildren(...pintarOpciones(estado));
    $('prueba').disabled = !preferencias.impresora || !preferencias.esTermica;
    if (clave)
      document.querySelector(`[data-clave="${CSS.escape(clave)}"]`)?.focus({ focusVisible: false });
  }

  $('desconectado').hidden = fondo !== 'desconectado';
  $('desconectado').querySelector('h1').textContent = hayRed
    ? 'Black Ticket no responde'
    : 'Sin conexión a internet';
  $('desconectado').querySelector('p').textContent = hayRed
    ? `${corto} se abre sola en cuanto responda.`
    : `${corto} se abre sola en cuanto regrese.`;

  $('velo').hidden = !aviso;
  for (const pantalla of ['preparar', 'desconectado']) $(pantalla).inert = Boolean(aviso);
  if (aviso) {
    $('a-titulo').textContent = aviso.titulo;
    $('a-texto').textContent = aviso.texto;
    $('si').textContent = aviso.si;
    $('no').textContent = aviso.no;
    $('si').onclick = () => hacer('responder', { id: aviso.id, acepta: true });
    $('no').onclick = () => hacer('responder', { id: aviso.id, acepta: false });
    document.onkeydown = (evento) => {
      if (evento.key === 'Escape')
        hacer('responder', { id: aviso.id, acepta: aviso.volver ? null : false });
    };
    if (avisoVisto !== aviso.id) $('si').focus({ focusVisible: false });
  } else {
    document.onkeydown = null;
    if (fondo !== fondoVisto || avisoVisto) {
      if (fondo === 'preparar') $('continuar').focus({ focusVisible: false });
      if (fondo === 'desconectado') $('reintentar').focus({ focusVisible: false });
    }
  }
  avisoVisto = aviso?.id ?? null;
  fondoVisto = fondo;
}

alCambiar(pintar);
$('prueba').onclick = () => hacer('prueba');
$('continuar').onclick = () => hacer('terminar');
$('reintentar').onclick = () => hacer('reintentar');
