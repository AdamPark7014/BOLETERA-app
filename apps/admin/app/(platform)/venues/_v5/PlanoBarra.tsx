'use client';

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { NamedStatus, V4Icon } from '@boletera/ui';
import type { AccionesEditor, MapValidationState, PlantillaId } from '@/components/SeatMapEditor';
import { chequeosDelPlano, textoDePildora, type EstadoChequeo } from './plano-revision';
import s from './plano.module.scss';

export type PasoBarra = { id: string; etiqueta: string };

type Props = {
  version: number | string | null;
  pasos: readonly PasoBarra[];
  /** Índice del paso actual en `pasos` (-1 si no hay). */
  indicePaso: number;
  archivado: boolean;
  conVentas: boolean;
  validation: MapValidationState;
  /** Lo que presta el editor: plantillas y «Crear mapa». */
  acciones: AccionesEditor;
  /**
   * Contenido de «Más»: lo que no cabe en la barra (evento donde se publica, enviar a revisión, historial).
   * Siempre queda montado aunque el menú esté cerrado: su estado (flujo de revisión) no se puede perder.
   */
  mas: ReactNode;
};

const ETIQUETA_ESTADO: Record<EstadoChequeo, string> = {
  listo: 'Listo',
  aviso: 'Aviso',
  error: 'Error',
};

/**
 * Barra del plano en una sola línea: versión, etapa, plantilla, lectura del plano y «Más».
 * Los dos menús (lectura y más) se cierran con Escape, con un toque fuera y al abrir el otro.
 */
export function PlanoBarra({
  version,
  pasos,
  indicePaso,
  archivado,
  conVentas,
  validation,
  acciones,
  mas,
}: Props) {
  const [abierto, setAbierto] = useState<'lectura' | 'mas' | null>(null);
  const [aplicada, setAplicada] = useState<PlantillaId | null>(null);
  const [porConfirmar, setPorConfirmar] = useState<PlantillaId | null>(null);
  const [aplicando, setAplicando] = useState(false);
  const [falloPlantilla, setFalloPlantilla] = useState<string | null>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const idLectura = useId();
  const idMas = useId();

  const cerrar = useCallback(() => setAbierto(null), []);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) cerrar();
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Un diálogo abierto dentro de «Más» (historial) atiende su propio Escape.
      if (raiz.current?.querySelector('[role="dialog"][aria-modal="true"]')) return;
      cerrar();
      (raiz.current?.querySelector('[aria-expanded="true"]') as HTMLElement | null)?.focus();
    };
    document.addEventListener('pointerdown', fuera);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('pointerdown', fuera);
      document.removeEventListener('keydown', tecla);
    };
  }, [abierto, cerrar]);

  const issues = validation.issues ?? [];
  const { chequeos, otros } = chequeosDelPlano(issues);
  const tono = validation.errorCount > 0 ? 'malo' : validation.warningCount > 0 ? 'aviso' : 'bueno';

  async function aplicar(id: PlantillaId) {
    setAplicando(true);
    setFalloPlantilla(null);
    try {
      await acciones.aplicarPlantilla(id);
      setAplicada(id);
      setPorConfirmar(null);
    } catch (causa) {
      setFalloPlantilla(
        causa instanceof Error && causa.message
          ? causa.message
          : 'No se pudo aplicar la plantilla. Intenta de nuevo.'
      );
    } finally {
      setAplicando(false);
    }
  }

  function elegirPlantilla(id: PlantillaId) {
    if (aplicando || !acciones.puedeAplicarPlantilla) return;
    // Una plantilla reemplaza el plano: con butacas puestas se pide confirmar primero.
    if (acciones.hayPlano) {
      setPorConfirmar(id);
      setFalloPlantilla(null);
      return;
    }
    void aplicar(id);
  }

  const etiquetaPendiente = acciones.plantillas.find((p) => p.id === porConfirmar)?.label;

  return (
    <section className={s.barra} aria-label="Estado del plano" ref={raiz}>
      <div className={s.barraFila}>
        <div className={s.version}>
          <span className={s.versionEt}>Versión</span>
          <span className={s.versionNum}>{version ?? '—'}</span>
        </div>
        <ol className={s.pasos} aria-label="Etapa del plano">
          {pasos.map((paso, i) => (
            <li
              key={paso.id}
              className={s.paso}
              data-estado={
                archivado
                  ? 'hecho'
                  : i < indicePaso
                    ? 'hecho'
                    : i === indicePaso
                      ? 'actual'
                      : 'luego'
              }
              aria-current={i === indicePaso ? 'step' : undefined}
            >
              <span className={s.pasoPunto} aria-hidden="true">
                {archivado || i < indicePaso ? <V4Icon name="check" size={12} /> : i + 1}
              </span>
              {paso.etiqueta}
            </li>
          ))}
          {archivado ? (
            <li className={s.paso} data-estado="actual" aria-current="step">
              <span className={s.pasoPunto} aria-hidden="true">
                <V4Icon name="lock-simple" size={12} />
              </span>
              Archivado
            </li>
          ) : null}
        </ol>

        {acciones.plantillas.length > 0 && acciones.puedeAplicarPlantilla ? (
          <div className={s.plantilla} role="group" aria-label="Plantilla del plano">
            <span className={s.plantillaEt}>Plantilla</span>
            <div className={s.segmentos}>
              {acciones.plantillas.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={s.segmento}
                  aria-pressed={aplicada === p.id}
                  disabled={aplicando}
                  onClick={() => elegirPlantilla(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className={s.barraDerecha}>
          {conVentas ? <span className={s.chipOro}>Con ventas</span> : null}
          <div className={s.menu}>
            <button
              type="button"
              className={s.pildora}
              data-tono={tono}
              aria-expanded={abierto === 'lectura'}
              aria-controls={idLectura}
              onClick={() => setAbierto((a) => (a === 'lectura' ? null : 'lectura'))}
            >
              <V4Icon
                name={tono === 'bueno' ? 'check-circle' : 'warning'}
                size={16}
                weight="fill"
              />
              <span>{textoDePildora(validation.errorCount, validation.warningCount)}</span>
              <span className={s.pildoraSep} aria-hidden="true">
                ·
              </span>
              <span className={s.pildoraEt}>Lectura del plano</span>
              <V4Icon name="caret-down" size={14} />
            </button>
            <div
              id={idLectura}
              className={s.popover}
              data-lado="der"
              hidden={abierto !== 'lectura'}
            >
              <p className={s.popoverTitulo}>Lectura del plano</p>
              <p className={s.popoverTexto}>
                Esto es lo que el editor entiende de tu plano y lo que conviene revisar antes de
                publicar.
              </p>
              <ul className={s.chequeos}>
                {chequeos.map((c) => (
                  <li key={c.id} className={s.chequeo} data-estado={c.estado}>
                    <span className={s.chequeoPunto} aria-hidden="true">
                      <V4Icon
                        name={
                          c.estado === 'listo' ? 'check' : c.estado === 'error' ? 'x' : 'warning'
                        }
                        size={12}
                        weight="fill"
                      />
                    </span>
                    <span className={s.chequeoTexto}>
                      <span className={s.chequeoEt}>{c.etiqueta}</span>
                      {c.detalle ? <span className={s.chequeoDetalle}>{c.detalle}</span> : null}
                    </span>
                    <span className={s.chequeoEstado}>{ETIQUETA_ESTADO[c.estado]}</span>
                  </li>
                ))}
                {otros.slice(0, 4).map((o, i) => (
                  <li
                    key={`o${i}`}
                    className={s.chequeo}
                    data-estado={o.severity === 'error' ? 'error' : 'aviso'}
                  >
                    <span className={s.chequeoPunto} aria-hidden="true">
                      <V4Icon
                        name={o.severity === 'error' ? 'x' : 'warning'}
                        size={12}
                        weight="fill"
                      />
                    </span>
                    <span className={s.chequeoTexto}>
                      <span className={s.chequeoDetalle}>{o.message}</span>
                    </span>
                    <span className={s.chequeoEstado}>
                      {ETIQUETA_ESTADO[o.severity === 'error' ? 'error' : 'aviso']}
                    </span>
                  </li>
                ))}
              </ul>
              <div className={s.popoverPie}>
                {acciones.puedeAplicarPlantilla ? (
                  <button
                    type="button"
                    className={s.popoverAccion}
                    onClick={() => {
                      cerrar();
                      acciones.abrirCrearMapa();
                    }}
                  >
                    <V4Icon name="arrows-clockwise" size={16} />
                    Volver a leer el plano
                  </button>
                ) : null}
                <a href="#plano-validacion" className={s.popoverEnlace} onClick={cerrar}>
                  Ver la validación completa
                </a>
              </div>
            </div>
          </div>

          <div className={s.menu}>
            <button
              type="button"
              className={s.botonMas}
              aria-expanded={abierto === 'mas'}
              aria-controls={idMas}
              onClick={() => setAbierto((a) => (a === 'mas' ? null : 'mas'))}
            >
              <V4Icon name="dots-three" size={18} weight="fill" />
              Más
            </button>
            <div
              id={idMas}
              className={s.popover}
              data-lado="der"
              data-ancho="mas"
              hidden={abierto !== 'mas'}
            >
              <p className={s.popoverTitulo}>Revisión y publicación</p>
              <div className={s.masFlujo}>{mas}</div>
              <p className={s.popoverTitulo}>Leyenda del plano</p>
              <ul className={s.leyenda} aria-label="Leyenda del plano">
                <li>
                  <NamedStatus status="libre" />
                </li>
                <li>
                  <NamedStatus status="apartado" />
                </li>
                <li>
                  <NamedStatus status="vendido" />
                </li>
                <li>
                  <NamedStatus status="bloqueado" />
                </li>
                <li>
                  <NamedStatus status="accesible" />
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>

      {porConfirmar ? (
        <div className={s.confirmar} role="alertdialog" aria-label="Reemplazar el plano">
          <p>
            ¿Reemplazar el plano de este recinto por la plantilla {etiquetaPendiente}? La plantilla
            se guarda enseguida y sustituye al plano actual, incluidos los cambios que aún no
            guardaste.
          </p>
          <div className={s.confirmarAcciones}>
            <button
              type="button"
              className={s.confirmarSi}
              disabled={aplicando}
              onClick={() => void aplicar(porConfirmar)}
            >
              {aplicando ? 'Aplicando…' : 'Reemplazar'}
            </button>
            <button
              type="button"
              className={s.confirmarNo}
              disabled={aplicando}
              onClick={() => setPorConfirmar(null)}
            >
              Cancelar
            </button>
          </div>
        </div>
      ) : null}
      {falloPlantilla ? (
        <p className={s.falloPlantilla} role="alert">
          {falloPlantilla}
        </p>
      ) : null}
    </section>
  );
}
