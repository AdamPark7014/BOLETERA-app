'use client';

import { useEffect, useRef, useState } from 'react';
import { V4Button, V4Icon, V4Skeleton } from '@boletera/ui';
import { ApiError } from '@/lib/api';
import { previewArt, TAMANOS_ARTE, textoPermiso, type ArtCandidate } from '@/lib/event-art-api';
import { CampoTexto } from '../../../_v5/campos';
import s from './crear.module.scss';

/** Lo que el promotor decidió del arte antes de crear el borrador. */
export type ArteElegido =
  /** Nadie tocó nada: la API busca y arma el arte sola al crear (la misma foto que se ve aquí). */
  | { tipo: 'auto' }
  /** Otra foto de las que salieron; si no trae licencia abierta, `confirmaDerechos` debe ser true. */
  | { tipo: 'opcion'; candidato: ArtCandidate; confirmaDerechos: boolean }
  /** El cartel que subió: manda sobre cualquier foto. */
  | { tipo: 'cartel' };

type Estado =
  | { fase: 'buscando' }
  | { fase: 'listo'; candidatos: ArtCandidate[]; avisos: string[] }
  | { fase: 'error'; mensaje: string };

const CONFIANZA: Record<ArtCandidate['confidence'], string> = {
  subida: 'Subida por ti',
  exacta: 'Coincidencia exacta',
  alta: 'Coincidencia alta',
  duda: 'Coincidencia dudosa',
  ninguna: 'Sin coincidencia',
};

/**
 * «Arte del evento» de Crear con IA: enseña cómo quedan los siete tamaños con la foto que la API encontró.
 * Es una vista aproximada (recorte por el punto central); el arte final, con título, fecha y recinto, lo arma
 * la API al crear el borrador. Con el cartel subido no se busca nada: el cartel manda.
 */
export function ArteBorrador({
  token,
  titulo,
  artista,
  categoria,
  cartel,
  elegido,
  onElegir,
  onSubirCartel,
  onQuitarCartel,
}: {
  token: string;
  titulo: string;
  artista: string;
  categoria: string;
  /** Vista local (blob:) del cartel que subió el promotor; null si no subió. */
  cartel: string | null;
  elegido: ArteElegido;
  onElegir: (next: ArteElegido) => void;
  onSubirCartel: () => void;
  onQuitarCartel: () => void;
}) {
  const [estado, setEstado] = useState<Estado>({ fase: 'buscando' });
  const [otroNombre, setOtroNombre] = useState('');
  const [intento, setIntento] = useState(0);
  const [verOpciones, setVerOpciones] = useState<boolean | null>(null);
  const [permisos, setPermisos] = useState<Record<string, boolean>>({});
  const nombreBuscado = useRef<string | undefined>(undefined);

  // Una búsqueda por título, artista y categoría (y otra cada vez que pide «Volver a buscar»).
  // La primera sale al instante; si el título cambia mientras se escribe, espera a que pare
  // (la API limita las búsquedas por minuto).
  const yaBusco = useRef(false);
  const ultimoIntento = useRef(0);
  useEffect(() => {
    if (cartel || titulo.trim().length < 2) return;
    let vivo = true;
    const espera = yaBusco.current && ultimoIntento.current === intento ? 700 : 0;
    ultimoIntento.current = intento;
    setEstado({ fase: 'buscando' });
    const reloj = setTimeout(() => {
      yaBusco.current = true;
      previewArt(token, {
        title: titulo,
        headliner: artista || undefined,
        category: categoria || undefined,
        name: nombreBuscado.current,
      })
        .then((r) => {
          if (!vivo) return;
          setEstado({ fase: 'listo', candidatos: r.candidates, avisos: r.notes });
        })
        .catch((cause: unknown) => {
          if (!vivo) return;
          setEstado({
            fase: 'error',
            mensaje:
              cause instanceof ApiError
                ? cause.userMessage
                : 'No se pudo buscar la foto. Revisa la conexión.',
          });
        });
    }, espera);
    return () => {
      vivo = false;
      clearTimeout(reloj);
    };
  }, [token, titulo, artista, categoria, cartel, intento]);

  const candidatos = estado.fase === 'listo' ? estado.candidatos : [];
  const automatica = candidatos.find((c) => c.permission === 'abierta') ?? null;
  const principal = elegido.tipo === 'opcion' ? elegido.candidato : automatica;
  const imagen = cartel ?? principal?.previewUrl ?? null;
  const buscando = !cartel && estado.fase === 'buscando';
  const opcionesAbiertas = verOpciones ?? candidatos.length > 1;
  const nombreBusqueda = nombreBuscado.current || artista || titulo;

  const insignia = cartel
    ? 'Tu cartel'
    : buscando
      ? 'Buscando…'
      : imagen
        ? `Listo · ${TAMANOS_ARTE.length} tamaños`
        : 'Sin foto segura';

  function usar(c: ArtCandidate) {
    onElegir(
      c.permission === 'abierta' && c.id === automatica?.id
        ? { tipo: 'auto' }
        : { tipo: 'opcion', candidato: c, confirmaDerechos: c.permission === 'sin-confirmar' }
    );
  }

  return (
    <section className={s.tarjeta} aria-labelledby="arte-borrador">
      <div className={s.tarjetaCabeza}>
        <div>
          <h2 id="arte-borrador">Arte del evento</h2>
          <p>
            La IA lo busca y lo arma sola; no tienes que subir nada. Se rehace si cambias título,
            categoría, recinto o fecha.
          </p>
        </div>
        <span
          className={s.insignia}
          data-tono={imagen ? undefined : 'aviso'}
          role="status"
          aria-live="polite"
        >
          <V4Icon name={imagen ? 'check' : buscando ? 'clock' : 'warning'} size={14} />
          {insignia}
        </span>
      </div>

      {buscando ? (
        <div className={s.arteLienzo} role="status" aria-label="Buscando la foto del evento">
          <p className={s.paso}>
            <V4Icon name="magnifying-glass" size={16} />
            Buscando «{nombreBusqueda}» con licencia abierta…
          </p>
          <V4Skeleton height={140} radius={16} />
        </div>
      ) : imagen ? (
        <div className={s.arteLienzo}>
          {TAMANOS_ARTE.map((t) => (
            <figure className={s.tamano} key={t.clave}>
              {/* eslint-disable-next-line @next/next/no-img-element -- vista previa de una foto externa o local (blob:) */}
              <img
                className={s.tamanoImg}
                src={imagen}
                alt=""
                style={{ aspectRatio: String(t.ratio), objectPosition: '50% 28%' }}
                loading="lazy"
                decoding="async"
              />
              <figcaption>
                {t.nombre}
                <small>{t.razon}</small>
              </figcaption>
            </figure>
          ))}
        </div>
      ) : estado.fase === 'error' ? (
        <p className={s.arteVacio} role="alert">
          <V4Icon name="warning" size={20} />
          {estado.mensaje}
        </p>
      ) : (
        <p className={s.arteVacio}>
          <V4Icon name="sparkle" size={20} />
          No encontramos una foto con permiso claro. Se armará con el fondo de la marca y el título;
          puedes subir tu cartel o elegir otra opción.
        </p>
      )}

      {!buscando && (imagen || candidatos.length > 0) ? (
        <div className={s.origenFila}>
          {imagen ? (
            // eslint-disable-next-line @next/next/no-img-element -- miniatura de la foto elegida
            <img className={s.origenMini} src={imagen} alt="" decoding="async" />
          ) : null}
          <div className={s.origenTexto}>
            {cartel ? (
              <>
                <b>Cartel que subiste</b>
                <span>{textoPermiso('propia')}</span>
              </>
            ) : principal ? (
              <>
                <b>{principal.label}</b>
                <span>
                  {CONFIANZA[principal.confidence]}
                  {principal.matchedName ? ` con «${principal.matchedName}»` : ''}
                  {principal.credit ? ` · ${principal.credit}` : ''}
                </span>
              </>
            ) : null}
          </div>
          {principal && !cartel ? (
            <span
              className={s.insignia}
              data-tono={principal.permission === 'abierta' ? undefined : 'aviso'}
            >
              <V4Icon
                name={principal.permission === 'abierta' ? 'check' : 'lock-simple'}
                size={14}
              />
              {principal.permission === 'abierta' ? 'Licencia abierta' : 'Sin confirmar'}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className={s.acciones}>
        {!cartel && candidatos.length > 1 ? (
          <V4Button
            type="button"
            variant="secondary"
            aria-expanded={opcionesAbiertas}
            onClick={() => setVerOpciones(!opcionesAbiertas)}
          >
            <V4Icon name="eye" size={16} />
            {opcionesAbiertas ? 'Ocultar opciones' : 'Cambiar foto'}
          </V4Button>
        ) : null}
        <V4Button type="button" variant="secondary" onClick={onSubirCartel}>
          <V4Icon name="export" size={16} />
          {cartel ? 'Cambiar cartel' : 'Subir cartel'}
        </V4Button>
        {cartel ? (
          <button type="button" className={s.enlace} onClick={onQuitarCartel}>
            Usar una foto de internet
          </button>
        ) : null}
      </div>

      {!cartel && opcionesAbiertas && candidatos.length > 1 ? (
        <fieldset className={s.opciones}>
          <legend>
            Solo la licencia abierta se pone sola. Las demás se ofrecen y se usan cuando confirmas
            que tienes permiso.
          </legend>
          <ul className={s.opcionesLista}>
            {candidatos.map((c) => {
              const enUso = principal?.id === c.id;
              const pide = c.permission === 'sin-confirmar';
              const confirmado = permisos[c.id] === true;
              return (
                <li key={c.id} className={`${s.opcion} ${enUso ? s.opcionOn : ''}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- opción externa */}
                  <img src={c.previewUrl} alt="" loading="lazy" decoding="async" />
                  <b>{c.label}</b>
                  <span className={s.opcionMeta}>{CONFIANZA[c.confidence]}</span>
                  <span className={s.insignia} data-tono={pide ? 'aviso' : undefined}>
                    <V4Icon name={pide ? 'lock-simple' : 'check'} size={14} />
                    {pide ? 'Sin confirmar' : 'Licencia abierta'}
                  </span>
                  {pide ? (
                    <label className={s.confirma}>
                      <input
                        type="checkbox"
                        checked={confirmado}
                        disabled={enUso}
                        onChange={(e) => setPermisos((p) => ({ ...p, [c.id]: e.target.checked }))}
                      />
                      <span>Tengo permiso de usar esta foto</span>
                    </label>
                  ) : null}
                  {enUso ? (
                    <span className={s.enUso}>En uso</span>
                  ) : (
                    <V4Button
                      type="button"
                      variant="secondary"
                      block
                      disabled={pide && !confirmado}
                      onClick={() => usar(c)}
                    >
                      Usar esta
                    </V4Button>
                  )}
                </li>
              );
            })}
          </ul>
        </fieldset>
      ) : null}

      {!cartel ? (
        <form
          className={s.buscar}
          onSubmit={(e) => {
            e.preventDefault();
            nombreBuscado.current = otroNombre.trim() || undefined;
            onElegir({ tipo: 'auto' });
            setVerOpciones(null);
            setIntento((n) => n + 1);
          }}
        >
          <CampoTexto
            etiqueta="Buscar con otro nombre"
            nota="(opcional)"
            value={otroNombre}
            maxLength={80}
            placeholder={artista || titulo}
            onChange={(e) => setOtroNombre(e.target.value)}
          />
          <V4Button type="submit" variant="secondary" disabled={buscando}>
            <V4Icon name="arrows-clockwise" size={16} />
            Volver a buscar
          </V4Button>
        </form>
      ) : null}
      {estado.fase === 'listo' && estado.avisos.length > 0 && !imagen ? (
        <p className={s.nota}>{estado.avisos[0]}</p>
      ) : null}
    </section>
  );
}
