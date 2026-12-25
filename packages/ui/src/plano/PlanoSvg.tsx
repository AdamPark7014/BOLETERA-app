'use client';

import {
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { EstadoLugar, Lugar } from './estado';
import type { GeometriaPlano } from './tipos';
import s from './plano.module.scss';

const NOMBRE_ESTADO: Record<EstadoLugar, string> = {
  libre: 'libre',
  vendido: 'vendido',
  linea: 'apartado en línea',
  taquilla: 'apartado por el personal',
  bloqueo: 'bloqueado',
  proceso: 'en proceso de compra',
  fuera: 'fuera de la venta',
};

/** Tope del paso entre butacas en pantalla con la zona abierta; el mínimo sale de `butacaMin`. */
const PASO_MAX = 64;
/** Franja a cada lado para las letras de fila. */
const CANAL = 28;

/** Separación típica entre butacas vecinas de la misma sección, en unidades del plano. */
function pasoDe(lugares: Lugar[]): number {
  const porSeccion = new Map<string, Lugar[]>();
  for (const l of lugares) {
    const suyas = porSeccion.get(l.seccionId);
    if (suyas) suyas.push(l);
    else porSeccion.set(l.seccionId, [l]);
  }
  const salto = Math.max(1, Math.floor(lugares.length / 160));
  const pasos: number[] = [];
  for (let i = 0; i < lugares.length; i += salto) {
    const a = lugares[i]!;
    let cerca = Infinity;
    for (const b of porSeccion.get(a.seccionId)!) {
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d > 0 && d < cerca) cerca = d;
    }
    if (Number.isFinite(cerca)) pasos.push(cerca);
  }
  pasos.sort((a, b) => a - b);
  return pasos[Math.floor(pasos.length / 2)] || 22;
}

function limitesDe(lugares: Lugar[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const l of lugares) {
    minX = Math.min(minX, l.x);
    maxX = Math.max(maxX, l.x);
    minY = Math.min(minY, l.y);
    maxY = Math.max(maxY, l.y);
  }
  return Number.isFinite(minX)
    ? { minX, minY, maxX, maxY }
    : { minX: 0, minY: 0, maxX: 1, maxY: 1 };
}

const numerosDe = (lugares: Lugar[]) =>
  lugares.map((l) => Number.parseInt(l.numero, 10)).filter((n) => Number.isFinite(n));
const rango = (lugares: Lugar[]) => {
  const n = numerosDe(lugares);
  return n.length ? `${Math.min(...n)}–${Math.max(...n)}` : '';
};
const libresDe = (lugares: Lugar[]) => {
  const n = lugares.filter((l) => l.estado === 'libre').length;
  return `${n} ${n === 1 ? 'libre' : 'libres'}`;
};

/** Las butacas. Va en `memo`: moverse solo cambia el `transform` del grupo. */
const Butacas = memo(function Butacas({
  lugares,
  paso,
  seleccion,
  tocables,
  filtro,
  parada,
  recortadas,
}: {
  lugares: Lugar[];
  paso: number;
  seleccion: Set<string>;
  /** Zona abierta: con número, forma y botón. Vista completa: solo color, para orientarse. */
  tocables: boolean;
  filtro: EstadoLugar | null;
  /** La única butaca que toma el tabulador; entre ellas se anda con las flechas. */
  parada: string | undefined;
  /** Las que el recorte de columnas deja enteras fuera: no se ven. */
  recortadas: Set<string>;
}) {
  const r = paso * 0.42;
  return (
    <>
      {lugares.map((l) => {
        const apagado = filtro && l.estado !== filtro;
        const elegido = seleccion.has(l.id);
        const boton = tocables && l.estado !== 'fuera';
        const conTexto =
          tocables && (l.estado === 'libre' || l.estado === 'linea' || l.estado === 'taquilla');
        return (
          <g
            key={l.id}
            transform={`translate(${l.x} ${l.y})`}
            className={`${s.butaca} ${s[l.estado]} ${apagado ? s.apagada : ''} ${recortadas.has(l.id) ? s.recortada : ''}`}
            data-lugar={l.id}
            data-estado={l.estado}
            data-elegido={elegido || undefined}
            data-pagando={l.apartado?.paying || undefined}
            role={boton ? 'button' : undefined}
            aria-label={
              boton
                ? `${l.zona} fila ${l.fila} asiento ${l.numero}, ${NOMBRE_ESTADO[l.estado]}`
                : undefined
            }
            aria-pressed={boton ? elegido : undefined}
            tabIndex={boton ? (l.id === parada ? 0 : -1) : undefined}
          >
            {l.estado === 'taquilla' ? (
              <rect x={-r} y={-r} width={r * 2} height={r * 2} rx={r * 0.42} />
            ) : (
              <circle r={r} />
            )}
            {tocables && (l.estado === 'vendido' || l.estado === 'proceso') ? (
              <path
                className={s.marca}
                d={`M${-r * 0.38} ${-r * 0.38}L${r * 0.38} ${r * 0.38}M${r * 0.38} ${-r * 0.38}L${-r * 0.38} ${r * 0.38}`}
                strokeWidth={r * 0.22}
              />
            ) : null}
            {tocables && l.estado === 'bloqueo' ? (
              <path className={s.marca} d={`M${-r * 0.5} 0H${r * 0.5}`} strokeWidth={r * 0.26} />
            ) : null}
            {conTexto ? (
              <text dy="0.36em" className={l.numero.length > 3 ? s.numeroLargo : undefined}>
                {l.numero}
              </text>
            ) : null}
            {elegido ? <circle className={s.aro} r={r * 1.14} strokeWidth={r * 0.16} /> : null}
          </g>
        );
      })}
    </>
  );
});

/**
 * El plano. Sin zona se ve el recinto entero para orientarse y elegir zona (ahí no se toca ninguna butaca). Con la
 * zona abierta las butacas miden `butacaMin` px o más: si no caben a lo ancho se recorren por columnas (arrastrando o con las
 * flechas) y a lo alto se baja con la página.
 */
export function PlanoSvg({
  lugares,
  geometria,
  precios,
  zona,
  filtro,
  seleccion,
  varios,
  butacaMin = 44,
  onTocar,
  onBarrer,
  onVarios,
  onZona,
}: {
  lugares: Lugar[];
  geometria: GeometriaPlano;
  /** «VIP» → «$1,200». */
  precios: Map<string, string>;
  zona: string | null;
  filtro: EstadoLugar | null;
  seleccion: Set<string>;
  varios: boolean;
  /** Lado mínimo de una butaca con la zona abierta, en px. */
  butacaMin?: number;
  onTocar: (id: string) => void;
  onBarrer: (ids: string[]) => void;
  onVarios: () => void;
  onZona: (zona: string) => void;
}) {
  const recorte = useId();
  const caja = useRef<HTMLDivElement>(null);
  const [tam, setTam] = useState({ w: 0, h: 0 });
  /** Primera columna a la vista, en pasos desde el extremo izquierdo de la zona. */
  const [col, setCol] = useState(0);
  const [marco, setMarco] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(
    null
  );
  const gesto = useRef<{ x: number; y: number; col: number; movido: boolean } | null>(null);
  /** Un toque sin arrastre, a la espera de su `click`. */
  const toque = useRef<{ x: number; y: number } | null>(null);
  const elegidas = useRef(seleccion);
  elegidas.current = seleccion;
  const previas = useRef(seleccion);
  /** Cuándo se puso el dedo o el ratón: el foco que viene de ahí no mueve el plano. */
  const puesto = useRef(0);
  const [enfocada, setEnfocada] = useState<string | null>(null);

  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const medir = () => setTam({ w: el.clientWidth, h: el.clientHeight });
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const enZona = zona !== null;
  const suyos = useMemo(
    () => (zona === null ? lugares : lugares.filter((l) => l.zona === zona)),
    [lugares, zona]
  );
  const paso = useMemo(() => pasoDe(suyos), [suyos]);
  const limites = useMemo(() => {
    const l = limitesDe(suyos);
    const e = zona === null ? geometria.escenario : null;
    return e ? { ...l, minY: Math.min(l.minY, e.y) } : l;
  }, [suyos, zona, geometria.escenario]);

  const ancho = limites.maxX - limites.minX;
  const alto = limites.maxY - limites.minY;
  const listo = tam.w > 0;

  // Zona abierta: butacas de `butacaMin` px o más (la butaca mide 0.84 del paso).
  const escalaZona = Math.max(
    Math.ceil(butacaMin / 0.84) / paso,
    Math.min(PASO_MAX / paso, (tam.w - CANAL * 2) / (ancho + paso))
  );
  const p = paso * escalaZona;
  const n = Math.max(1, Math.floor((tam.w - CANAL * 2) / p));
  const columnas = ancho / paso + 1;
  const cabe = columnas <= n + 0.01;
  const maxCol = cabe ? 0 : columnas - n;
  const primera = Math.min(maxCol, Math.max(0, col));
  const canal = cabe ? CANAL : (tam.w - n * p) / 2;
  const altoZona = Math.round(alto * escalaZona + p + 24);

  // Recinto entero: cabe completo en el recuadro.
  const arribaTodo = 8;
  const util = Math.max(1, tam.h - arribaTodo - 8);
  const escalaTodo =
    tam.w && tam.h ? Math.min(tam.w / (ancho + paso * 3), util / (alto + paso * 3)) : 1;

  const escala = enZona ? escalaZona : escalaTodo;
  const tx = !enZona
    ? tam.w / 2 - (limites.minX + ancho / 2) * escala
    : cabe
      ? tam.w / 2 - (limites.minX + ancho / 2) * escala
      : canal + p / 2 - limites.minX * escala - primera * p;
  const ty = enZona
    ? 12 + p / 2 - limites.minY * escala
    : arribaTodo + util / 2 - (limites.minY + alto / 2) * escala;

  const xDe = (l: Lugar) => l.x * escala + tx;
  const yDe = (l: Lugar) => l.y * escala + ty;
  const aLaVista = (l: Lugar) =>
    !enZona || cabe || (xDe(l) - p * 0.42 >= canal - 2 && xDe(l) + p * 0.42 <= tam.w - canal + 2);

  /** Columna que deja en medio a estas butacas. */
  const centrarEn = (lista: Lugar[]) => {
    const x = lista.reduce((suma, l) => suma + l.x, 0) / lista.length;
    setCol(Math.min(maxCol, Math.max(0, Math.round((x - limites.minX) / paso - (n - 1) / 2))));
  };

  // Al abrir la zona: lo elegido en medio; si no hay nada elegido, el centro.
  useEffect(() => {
    if (!enZona || !listo) return;
    const marcadas = suyos.filter((l) => elegidas.current.has(l.id));
    if (marcadas.length) centrarEn(marcadas);
    else setCol(Math.round(maxCol / 2));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al cambiar de zona o de tamaño.
  }, [zona, listo, n, columnas]);

  // Si algo recién elegido queda fuera de la vista (se tocó en la lista de apartados), el plano va hasta ahí.
  // Quitar una butaca no lo mueve.
  useEffect(() => {
    const nuevas = suyos.filter((l) => seleccion.has(l.id) && !previas.current.has(l.id));
    previas.current = seleccion;
    if (!enZona || !listo || !nuevas.length || nuevas.some(aLaVista)) return;
    centrarEn(nuevas);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al cambiar lo elegido.
  }, [seleccion]);

  /** Letras de fila de la zona abierta, en las franjas de los lados. */
  const filas = useMemo(() => {
    if (zona === null) return [];
    const mapa = new Map<
      string,
      { fila: string; y: number; min: number; max: number; n: number }
    >();
    for (const l of suyos) {
      const clave = `${l.seccionId}|${l.fila}`;
      const f = mapa.get(clave);
      if (!f) mapa.set(clave, { fila: l.fila, y: l.y, min: l.x, max: l.x, n: 1 });
      else {
        f.y += (l.y - f.y) / ++f.n;
        f.min = Math.min(f.min, l.x);
        f.max = Math.max(f.max, l.x);
      }
    }
    return [...mapa.entries()];
  }, [suyos, zona]);
  /**
   * Orden de lectura de la zona: fila por fila y, dentro de la fila, de izquierda a derecha (de arriba abajo si la fila
   * es vertical). Con él las flechas de los lados llegan a todas las butacas, sea cual sea la forma del recinto.
   */
  const orden = useMemo(() => {
    const porFila = new Map<string, Lugar[]>();
    for (const l of suyos) {
      if (l.estado === 'fuera') continue;
      const clave = `${l.seccionId}|${l.fila}`;
      const f = porFila.get(clave);
      if (f) f.push(l);
      else porFila.set(clave, [l]);
    }
    const medio = (f: Lugar[], eje: 'x' | 'y') => f.reduce((n, l) => n + l[eje], 0) / f.length;
    return [...porFila.values()]
      .map((f) => {
        const b = limitesDe(f);
        const eje = b.maxY - b.minY > b.maxX - b.minX ? ('y' as const) : ('x' as const);
        return {
          butacas: f.sort((a, c) => a[eje] - c[eje]),
          x: medio(f, 'x'),
          y: Math.round(medio(f, 'y') / paso),
        };
      })
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .flatMap((f) => f.butacas);
  }, [suyos, paso]);

  const rotulos = useMemo(
    () =>
      zona !== null
        ? []
        : geometria.secciones.flatMap((sec) => {
            const dentro = lugares.filter((l) => l.seccionId === sec.id);
            if (!dentro.length) return [];
            const l = limitesDe(dentro);
            return [
              {
                id: sec.id,
                nombre: sec.nombre,
                x: (l.minX + l.maxX) / 2,
                minY: l.minY,
                maxY: l.maxY,
              },
            ];
          }),
    [lugares, geometria.secciones, zona]
  );

  const antes = enZona && !cabe ? suyos.filter((l) => !aLaVista(l) && xDe(l) < tam.w / 2) : [];
  const despues = enZona && !cabe ? suyos.filter((l) => !aLaVista(l) && xDe(l) >= tam.w / 2) : [];
  const vistos = enZona && !cabe ? numerosDe(suyos.filter(aLaVista)) : [];
  const totalNumeros = Math.max(0, ...numerosDe(suyos));
  // Enteras fuera de la ventana de columnas: el recorte no las pinta y así tampoco cuentan como visibles (quedaban
  // debajo de las letras de fila). Siguen en el teclado: al recibir el foco, el plano va a ellas.
  const claveRecortadas = [...antes, ...despues]
    .filter((l) => xDe(l) + p * 0.42 <= canal - 2 || xDe(l) - p * 0.42 >= tam.w - canal + 2)
    .map((l) => l.id)
    .join(' ');
  // La misma lista mientras no cambie cuáles son: el arrastre no rehace el dibujo de las butacas en cada paso.
  const recortadas = useMemo(() => new Set(claveRecortadas.split(' ')), [claveRecortadas]);

  const pasar = (sentido: -1 | 1) =>
    setCol(Math.min(maxCol, Math.max(0, Math.round(primera + sentido * Math.max(1, n - 1)))));

  const enCaja = (e: ReactPointerEvent) => {
    const r = caja.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  function abajo(e: ReactPointerEvent) {
    if (!e.isPrimary) return;
    const pos = enCaja(e);
    puesto.current = Date.now();
    toque.current = null;
    gesto.current = { ...pos, col: primera, movido: false };
  }

  function mueve(e: ReactPointerEvent) {
    const g = gesto.current;
    if (!g || !e.isPrimary) return;
    // El botón se soltó fuera del plano: el gesto ya terminó.
    if (e.pointerType === 'mouse' && !(e.buttons & 1)) {
      gesto.current = null;
      setMarco(null);
      return;
    }
    const pos = enCaja(e);
    if (!g.movido) {
      if (Math.hypot(pos.x - g.x, pos.y - g.y) <= 8) return;
      g.movido = true;
      if (enZona) caja.current?.setPointerCapture(e.pointerId);
    }
    if (!enZona) return;
    if (varios) setMarco({ x0: g.x, y0: g.y, x1: pos.x, y1: pos.y });
    else if (!cabe) setCol(Math.min(maxCol, Math.max(0, g.col - (pos.x - g.x) / p)));
  }

  function suelta(e: ReactPointerEvent) {
    const g = gesto.current;
    if (!g || !e.isPrimary) return;
    gesto.current = null;
    if (g.movido && varios && enZona) {
      // El recuadro sale de donde empezó y donde se soltó: el pintado puede ir un cuadro atrás.
      const fin = enCaja(e);
      const [x0, x1] = [Math.min(g.x, fin.x), Math.max(g.x, fin.x)];
      const [y0, y1] = [Math.min(g.y, fin.y), Math.max(g.y, fin.y)];
      onBarrer(
        suyos
          .filter(
            (l) =>
              l.estado !== 'fuera' &&
              aLaVista(l) &&
              xDe(l) >= x0 &&
              xDe(l) <= x1 &&
              yDe(l) >= y0 &&
              yDe(l) <= y1
          )
          .map((l) => l.id)
      );
      setMarco(null);
      return;
    }
    if (g.movido) {
      // Al soltar, las columnas quedan enteras.
      if (enZona && !cabe) {
        setCol((c) => (maxCol - c < 0.5 ? maxCol : Math.max(0, Math.round(c))));
      }
      return;
    }
    toque.current = enCaja(e);
  }

  /**
   * El toque se atiende en `click`, lo último que manda el navegador: atenderlo al levantar el dedo subía la hoja
   * antes de ese clic, y el clic caía en un botón de la hoja (en el teléfono se abría «Bloquear» solo).
   */
  function pulsa() {
    const pos = toque.current;
    toque.current = null;
    if (!pos) return;
    let mejor: Lugar | null = null;
    let distancia = enZona ? p * 0.55 : 44;
    for (const l of suyos) {
      if (enZona && l.estado === 'fuera') continue;
      const d = Math.hypot(xDe(l) - pos.x, yDe(l) - pos.y);
      if (d < distancia) {
        distancia = d;
        mejor = l;
      }
    }
    if (!mejor) return;
    if (!enZona) onZona(mejor.zona);
    // Cortada en la orilla: primero se trae a la vista.
    else if (!aLaVista(mejor)) centrarEn([mejor]);
    else onTocar(mejor.id);
  }

  /** Con teclado, la butaca enfocada se trae a la vista. */
  function alEnfocar(e: ReactFocusEvent) {
    const id = (e.target as Element).getAttribute('data-lugar');
    const l = id ? suyos.find((x) => x.id === id) : undefined;
    if (!l) return;
    setEnfocada(l.id);
    if (Date.now() - puesto.current > 800 && !aLaVista(l)) centrarEn([l]);
  }

  /** Izquierda y derecha siguen el orden de lectura; arriba y abajo van a la butaca más cercana en esa dirección. */
  function vecina(id: string, tecla: string): Lugar | undefined {
    const i = orden.findIndex((l) => l.id === id);
    if (tecla === 'ArrowLeft') return orden[i - 1];
    if (tecla === 'ArrowRight') return orden[i + 1];
    const desde = orden[i];
    if (!desde) return undefined;
    const sentido = tecla === 'ArrowUp' ? -1 : 1;
    let mejor: Lugar | undefined;
    let menor = Infinity;
    for (const l of orden) {
      const avance = (l.y - desde.y) * sentido;
      if (avance < paso * 0.5) continue;
      const costo = avance * 2 + Math.abs(l.x - desde.x) * 3;
      if (costo < menor) {
        menor = costo;
        mejor = l;
      }
    }
    return mejor;
  }

  /** El nombre de la zona va arriba de ella (encima de las butacas taparía cómo está), salvo que caiga en el escenario. */
  const altoDeRotulo = (t: { x: number; minY: number; maxY: number }) => {
    const arriba = t.minY - paso * 0.42 - 10 / escala;
    const e = geometria.escenario;
    const choca =
      e &&
      arriba - 10 / escala < e.y + (e.depth ?? 40) &&
      arriba + 10 / escala > e.y &&
      t.x > e.x - 60 / escala &&
      t.x < e.x + (e.width ?? 200) + 60 / escala;
    return choca ? t.maxY + paso * 0.42 + 10 / escala : arriba;
  };

  function alTeclear(e: ReactKeyboardEvent) {
    const id = (e.target as Element).getAttribute('data-lugar');
    if (!id || !enZona) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onTocar(id);
      return;
    }
    if (!e.key.startsWith('Arrow')) return;
    e.preventDefault();
    const destino = vecina(id, e.key);
    if (destino) {
      puesto.current = 0;
      caja.current?.querySelector<SVGGElement>(`[data-lugar="${destino.id}"]`)?.focus();
    }
  }

  const parada = !enZona
    ? undefined
    : (
        suyos.find((l) => l.id === enfocada && l.estado !== 'fuera') ??
        suyos.find((l) => l.estado !== 'fuera' && aLaVista(l))
      )?.id;

  return (
    <>
      {enZona ? (
        <div className={s.barraZona}>
          {cabe ? (
            <span />
          ) : (
            <button
              type="button"
              className={s.pagina}
              disabled={!antes.length}
              onClick={() => pasar(-1)}
            >
              <span className={s.oculto}>Ver los asientos de la izquierda </span>
              <b>‹ {rango(antes)}</b>
              <small>{antes.length ? libresDe(antes) : 'Inicio'}</small>
            </button>
          )}
          <button
            type="button"
            className={`${s.flotante} ${s.modo} ${varios ? s.activo : ''}`}
            aria-pressed={varios}
            onClick={onVarios}
          >
            {varios ? 'Eligiendo varios' : 'Elegir varios'}
          </button>
          {cabe ? (
            <span />
          ) : (
            <button
              type="button"
              className={s.pagina}
              disabled={!despues.length}
              onClick={() => pasar(1)}
            >
              <span className={s.oculto}>Ver los asientos de la derecha </span>
              <b>{rango(despues)} ›</b>
              <small>{despues.length ? libresDe(despues) : 'Final'}</small>
            </button>
          )}
          <p>
            Escenario arriba · {zona}
            {vistos.length
              ? ` · viendo asientos ${Math.min(...vistos)} a ${Math.max(...vistos)} de ${totalNumeros}`
              : ''}
            {varios ? ' · para marcar varios, arrastra empezando de lado' : ''}
          </p>
        </div>
      ) : (
        <span className={s.pildoraEscena}>Toca una zona para ver sus lugares</span>
      )}
      <div
        ref={caja}
        className={`${s.lienzo} ${enZona ? s.lienzoZona : s.lienzoTodo}`}
        // Con el dedo, subir y bajar siempre mueve la página (la zona puede medir varias pantallas); de lado se recorren
        // las columnas o, eligiendo varios, se empieza el recuadro, que luego sigue hacia donde sea.
        style={enZona ? { height: altoZona, touchAction: 'pan-y' } : undefined}
        onPointerDown={abajo}
        onPointerMove={mueve}
        onPointerUp={suelta}
        onClick={pulsa}
        onPointerCancel={() => {
          gesto.current = null;
          setMarco(null);
        }}
        onFocus={alEnfocar}
        onKeyDown={alTeclear}
      >
        <svg className={s.svg} role="group" aria-label="Plano de butacas">
          {listo ? (
            <>
              <clipPath id={recorte}>
                <rect
                  x={enZona && !cabe ? canal - 2 : 0}
                  y={0}
                  width={Math.max(0, enZona && !cabe ? tam.w - canal * 2 + 4 : tam.w)}
                  height={enZona ? altoZona : tam.h}
                />
              </clipPath>
              <g clipPath={`url(#${recorte})`}>
                <g
                  transform={`translate(${tx} ${ty}) scale(${escala})`}
                  style={{ '--inv': 1 / escala } as CSSProperties}
                >
                  {!enZona && geometria.escenario ? (
                    <g className={s.escenario}>
                      <rect
                        x={geometria.escenario.x}
                        y={geometria.escenario.y}
                        width={geometria.escenario.width ?? 200}
                        height={geometria.escenario.depth ?? 40}
                        rx={(geometria.escenario.depth ?? 40) / 2}
                      />
                      <g
                        transform={`translate(${geometria.escenario.x + (geometria.escenario.width ?? 200) / 2} ${geometria.escenario.y + (geometria.escenario.depth ?? 40) / 2})`}
                      >
                        <text dy="0.35em">ESCENARIO</text>
                      </g>
                    </g>
                  ) : null}
                  <Butacas
                    lugares={suyos}
                    paso={paso}
                    seleccion={seleccion}
                    tocables={enZona}
                    filtro={filtro}
                    parada={parada}
                    recortadas={recortadas}
                  />
                  {rotulos.map((t) => (
                    <g key={t.id} transform={`translate(${t.x} ${altoDeRotulo(t)})`}>
                      <text className={s.rotulo} dy="0.35em">
                        {[t.nombre.toLocaleUpperCase('es-MX'), precios.get(t.nombre)]
                          .filter(Boolean)
                          .join(' · ')}
                      </text>
                    </g>
                  ))}
                </g>
              </g>
              {filas.map(([clave, f]) => {
                const y = f.y * escala + ty;
                const izq = cabe ? f.min * escala + tx - p * 0.78 : canal / 2;
                const der = cabe ? f.max * escala + tx + p * 0.78 : tam.w - canal / 2;
                return (
                  <g key={clave} className={s.fila} aria-hidden="true">
                    <text x={izq} y={y} dy="0.35em">
                      {f.fila}
                    </text>
                    <text x={der} y={y} dy="0.35em">
                      {f.fila}
                    </text>
                  </g>
                );
              })}
            </>
          ) : null}
          {marco ? (
            <rect
              className={s.marco}
              x={Math.min(marco.x0, marco.x1)}
              y={Math.min(marco.y0, marco.y1)}
              width={Math.abs(marco.x1 - marco.x0)}
              height={Math.abs(marco.y1 - marco.y0)}
            />
          ) : null}
        </svg>
      </div>
    </>
  );
}
