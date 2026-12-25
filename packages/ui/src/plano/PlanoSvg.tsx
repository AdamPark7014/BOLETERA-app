'use client';

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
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

/** Paso típico entre butacas vecinas, en unidades del plano. */
function pasoDe(lugares: Lugar[]): number {
  const orden = [...lugares].sort(
    (a, b) => a.seccionId.localeCompare(b.seccionId) || a.fila.localeCompare(b.fila) || a.x - b.x
  );
  const pasos: number[] = [];
  for (let i = 1; i < orden.length && pasos.length < 400; i++) {
    const a = orden[i - 1]!;
    const b = orden[i]!;
    if (a.seccionId !== b.seccionId || a.fila !== b.fila) continue;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d > 0) pasos.push(d);
  }
  pasos.sort((a, b) => a - b);
  return pasos[Math.floor(pasos.length / 2)] || 22;
}

/** Las butacas. Va en `memo`: acercar o arrastrar solo cambia el `transform` del grupo. */
const Butacas = memo(function Butacas({
  lugares,
  paso,
  seleccion,
  conNumeros,
  zona,
  filtro,
}: {
  lugares: Lugar[];
  paso: number;
  seleccion: Set<string>;
  conNumeros: boolean;
  zona: string | null;
  filtro: EstadoLugar | null;
}) {
  const r = paso * 0.42;
  return (
    <>
      {lugares.map((l) => {
        const apagado = (zona && l.zona !== zona) || (filtro && l.estado !== filtro);
        const elegido = seleccion.has(l.id);
        const conTexto =
          conNumeros && (l.estado === 'libre' || l.estado === 'linea' || l.estado === 'taquilla');
        return (
          <g
            key={l.id}
            transform={`translate(${l.x} ${l.y})`}
            className={`${s.butaca} ${s[l.estado]} ${apagado ? s.apagada : ''}`}
            data-lugar={l.id}
            data-estado={l.estado}
            data-elegido={elegido || undefined}
            data-pagando={l.apartado?.paying || undefined}
            role={conNumeros ? 'button' : undefined}
            aria-label={
              conNumeros
                ? `${l.zona} fila ${l.fila} asiento ${l.numero}, ${NOMBRE_ESTADO[l.estado]}`
                : undefined
            }
            aria-pressed={conNumeros ? elegido : undefined}
            tabIndex={conNumeros ? 0 : undefined}
          >
            {l.estado === 'taquilla' ? (
              <rect x={-r} y={-r} width={r * 2} height={r * 2} rx={r * 0.42} />
            ) : (
              <circle r={r} />
            )}
            {conNumeros && (l.estado === 'vendido' || l.estado === 'proceso') ? (
              <path
                className={s.marca}
                d={`M${-r * 0.38} ${-r * 0.38}L${r * 0.38} ${r * 0.38}M${r * 0.38} ${-r * 0.38}L${-r * 0.38} ${r * 0.38}`}
                strokeWidth={r * 0.22}
              />
            ) : null}
            {conNumeros && l.estado === 'bloqueo' ? (
              <path className={s.marca} d={`M${-r * 0.5} 0H${r * 0.5}`} strokeWidth={r * 0.26} />
            ) : null}
            {conTexto ? (
              <text dy="0.36em" fontSize={r * (l.numero.length > 2 ? 0.82 : 0.98)}>
                {l.numero}
              </text>
            ) : null}
            {elegido ? <circle className={s.aro} r={r * 1.22} strokeWidth={r * 0.2} /> : null}
          </g>
        );
      })}
    </>
  );
});

type Vista = { k: number; dx: number; dy: number };
const INICIAL: Vista = { k: 1, dx: 0, dy: 0 };

export function PlanoSvg({
  lugares,
  geometria,
  precios,
  zona,
  filtro,
  seleccion,
  varios,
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
  onTocar: (id: string) => void;
  onBarrer: (ids: string[]) => void;
  onVarios: () => void;
  onZona: (zona: string) => void;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const [tam, setTam] = useState({ w: 0, h: 0 });
  const [vista, setVista] = useState<Vista>(INICIAL);
  const [marco, setMarco] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(
    null
  );
  const dedos = useRef(new Map<number, { x: number; y: number }>());
  const gesto = useRef({ inicio: { x: 0, y: 0 }, movido: false, pinza: 0 });

  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const medir = () => setTam({ w: el.clientWidth, h: el.clientHeight });
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => setVista(INICIAL), [zona]);

  const paso = useMemo(() => pasoDe(lugares), [lugares]);

  const limites = useMemo(() => {
    const dentro = zona ? lugares.filter((l) => l.zona === zona) : lugares;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const l of dentro) {
      minX = Math.min(minX, l.x);
      maxX = Math.max(maxX, l.x);
      minY = Math.min(minY, l.y);
      maxY = Math.max(maxY, l.y);
    }
    if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 1, h: 1 };
    const e = zona ? null : geometria.escenario;
    if (e) minY = Math.min(minY, e.y);
    // Margen para las letras de fila y los nombres de zona.
    const m = paso * 1.6;
    return { x: minX - m, y: minY - m * 1.4, w: maxX - minX + m * 2, h: maxY - minY + m * 2.4 };
  }, [lugares, zona, geometria.escenario, paso]);

  // Franjas propias para la píldora de arriba y los botones de abajo: ninguno se encima con butacas.
  const orilla = { arriba: zona ? 44 : 4, abajo: 68 };
  const util = Math.max(1, tam.h - orilla.arriba - orilla.abajo);
  const base = tam.w && tam.h ? Math.min(tam.w / limites.w, util / limites.h, 46 / paso) : 1;
  const escala = base * vista.k;
  const tx = tam.w / 2 - (limites.x + limites.w / 2) * escala + vista.dx;
  const ty = orilla.arriba + util / 2 - (limites.y + limites.h / 2) * escala + vista.dy;
  const conNumeros = paso * escala >= 19;

  const acercar = useCallback((factor: number) => {
    setVista((v) => {
      const k = Math.min(8, Math.max(1, v.k * factor));
      const f = k / v.k;
      return k === 1 ? INICIAL : { k, dx: v.dx * f, dy: v.dy * f };
    });
  }, []);

  /** Letras de fila a los lados de cada sección, cuando ya se leen. */
  const filas = useMemo(() => {
    const mapa = new Map<string, { fila: string; zona: string; min: Lugar; max: Lugar }>();
    for (const l of lugares) {
      const clave = `${l.seccionId}|${l.fila}`;
      const f = mapa.get(clave);
      if (!f) mapa.set(clave, { fila: l.fila, zona: l.zona, min: l, max: l });
      else {
        if (l.x < f.min.x) f.min = l;
        if (l.x > f.max.x) f.max = l;
      }
    }
    return [...mapa.entries()];
  }, [lugares]);
  const rotulos = useMemo(
    () =>
      geometria.secciones.flatMap((sec) => {
        const suyas = lugares.filter((l) => l.seccionId === sec.id);
        if (!suyas.length) return [];
        const x = (Math.min(...suyas.map((l) => l.x)) + Math.max(...suyas.map((l) => l.x))) / 2;
        const y = Math.min(...suyas.map((l) => l.y));
        return [{ id: sec.id, nombre: sec.nombre, x, y }];
      }),
    [lugares, geometria.secciones]
  );

  const enCaja = (e: ReactPointerEvent) => {
    const r = caja.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const enPantalla = (l: Lugar) => ({ x: l.x * escala + tx, y: l.y * escala + ty });

  function abajo(e: ReactPointerEvent) {
    if ((e.target as Element).closest('button')) return;
    const p = enCaja(e);
    dedos.current.set(e.pointerId, p);
    if (dedos.current.size === 1) gesto.current = { inicio: p, movido: false, pinza: 0 };
    else gesto.current.movido = true;
  }

  function mueve(e: ReactPointerEvent) {
    const antes = dedos.current.get(e.pointerId);
    if (!antes) return;
    const p = enCaja(e);
    dedos.current.set(e.pointerId, p);
    if (dedos.current.size === 2) {
      const [a, b] = [...dedos.current.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (gesto.current.pinza) acercar(d / gesto.current.pinza);
      gesto.current.pinza = d;
      return;
    }
    const lejos = Math.hypot(p.x - gesto.current.inicio.x, p.y - gesto.current.inicio.y) > 8;
    if (!gesto.current.movido && !lejos) return;
    if (!gesto.current.movido) caja.current?.setPointerCapture(e.pointerId);
    gesto.current.movido = true;
    if (varios) {
      setMarco({ x0: gesto.current.inicio.x, y0: gesto.current.inicio.y, x1: p.x, y1: p.y });
    } else {
      setVista((v) => ({ ...v, dx: v.dx + p.x - antes.x, dy: v.dy + p.y - antes.y }));
    }
  }

  function arriba(e: ReactPointerEvent) {
    if (!dedos.current.delete(e.pointerId) || dedos.current.size) return;
    if (marco) {
      const [x0, x1] = [Math.min(marco.x0, marco.x1), Math.max(marco.x0, marco.x1)];
      const [y0, y1] = [Math.min(marco.y0, marco.y1), Math.max(marco.y0, marco.y1)];
      onBarrer(
        lugares
          .filter((l) => {
            const q = enPantalla(l);
            return l.estado !== 'fuera' && q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1;
          })
          .map((l) => l.id)
      );
      setMarco(null);
      return;
    }
    if (gesto.current.movido) return;
    // Un toque: la butaca más cercana, con margen de dedo.
    const p = enCaja(e);
    let mejor: Lugar | null = null;
    let distancia = Math.max(14, paso * escala * 0.75);
    for (const l of lugares) {
      if (l.estado === 'fuera') continue;
      const q = enPantalla(l);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < distancia) {
        distancia = d;
        mejor = l;
      }
    }
    if (!mejor) return;
    // Con butacas diminutas el dedo no atina: primero abre la zona.
    if (e.pointerType === 'touch' && paso * escala < 13 && !zona && !varios) onZona(mejor.zona);
    else onTocar(mejor.id);
  }

  return (
    <div
      ref={caja}
      className={s.lienzo}
      style={{ touchAction: varios || vista.k > 1 ? 'none' : 'pan-y' }}
      onPointerDown={abajo}
      onPointerMove={mueve}
      onPointerUp={arriba}
      onPointerCancel={(e) => {
        dedos.current.delete(e.pointerId);
        setMarco(null);
      }}
      onWheel={(e) => {
        if (e.ctrlKey) acercar(e.deltaY < 0 ? 1.15 : 1 / 1.15);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const id = (e.target as Element).getAttribute('data-lugar');
        if (!id) return;
        e.preventDefault();
        onTocar(id);
      }}
    >
      <svg className={s.svg} role="group" aria-label="Plano de butacas">
        {tam.w ? (
          <g transform={`translate(${tx} ${ty}) scale(${escala})`}>
            {!zona && geometria.escenario ? (
              <g className={s.escenario}>
                <rect
                  x={geometria.escenario.x}
                  y={geometria.escenario.y}
                  width={geometria.escenario.width ?? 200}
                  height={geometria.escenario.depth ?? 40}
                  rx={(geometria.escenario.depth ?? 40) / 2}
                />
                <text
                  x={geometria.escenario.x + (geometria.escenario.width ?? 200) / 2}
                  y={geometria.escenario.y + (geometria.escenario.depth ?? 40) / 2}
                  dy="0.35em"
                  fontSize={Math.max(paso * 0.7, 10 / escala)}
                >
                  ESCENARIO
                </text>
              </g>
            ) : null}
            {conNumeros
              ? filas
                  .filter(([, f]) => !zona || f.zona === zona)
                  .map(([clave, f]) => (
                    <g key={clave} className={s.fila}>
                      <text x={f.min.x - paso} y={f.min.y} dy="0.35em" fontSize={paso * 0.5}>
                        {f.fila}
                      </text>
                      <text x={f.max.x + paso} y={f.max.y} dy="0.35em" fontSize={paso * 0.5}>
                        {f.fila}
                      </text>
                    </g>
                  ))
              : null}
            {!zona
              ? rotulos.map((t) => (
                  <text
                    key={t.id}
                    className={s.rotulo}
                    x={t.x}
                    y={t.y - paso * 0.8}
                    fontSize={Math.min(paso, 11 / escala)}
                  >
                    {[t.nombre.toLocaleUpperCase('es-MX'), precios.get(t.nombre)]
                      .filter(Boolean)
                      .join(' · ')}
                  </text>
                ))
              : null}
            <Butacas
              lugares={lugares}
              paso={paso}
              seleccion={seleccion}
              conNumeros={conNumeros}
              zona={zona}
              filtro={filtro}
            />
          </g>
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
      {zona ? <span className={s.pildoraEscena}>Escenario arriba · {zona}</span> : null}
      <button
        type="button"
        className={`${s.flotante} ${s.modo} ${varios ? s.activo : ''}`}
        aria-pressed={varios}
        onClick={onVarios}
      >
        {varios ? 'Eligiendo varios' : 'Elegir varios'}
      </button>
      <div className={s.zoom}>
        {vista.k > 1 ? (
          <button
            type="button"
            className={s.flotante}
            aria-label="Ver todo"
            onClick={() => setVista(INICIAL)}
          >
            ⤢
          </button>
        ) : null}
        <button
          type="button"
          className={s.flotante}
          aria-label="Acercar"
          onClick={() => acercar(1.6)}
        >
          +
        </button>
        <button
          type="button"
          className={s.flotante}
          aria-label="Alejar"
          disabled={vista.k <= 1}
          onClick={() => acercar(1 / 1.6)}
        >
          −
        </button>
      </div>
    </div>
  );
}
