'use client';

import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { V4Button, V4Card, V4Icon } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { publicAsset } from '@/lib/web-url';
import { useSession } from '../../../events/_shared/api-state';
import { AdminFrame } from '../../../events/_ticket/AdminFrame';
import { ListaCabecera } from '../../../_listas/ListaCabecera';
import { Pantalla, useCarga } from '../../../_listas/Pantalla';
import { Aviso, Tarjeta, panel } from '../../../_listas/Panel';
import { SubirImagen } from '../../../_listas/SubirImagen';
import { usePanelNuevo } from '../../../../sistema/_panel/contexto';
import {
  cuerpoDe,
  huella,
  leerContenido,
  primerProblema,
  problemasDe,
  resumenDeCambios,
  whatsappEtiqueta,
  type Contenido,
  type Diapositiva,
  type Problemas,
  type Tarjeta as TarjetaWeb,
} from './contenido';
import s from './contenido.module.scss';

export function ContenidoPantalla() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <Cuerpo />
      </AdminFrame>
    </Suspense>
  );
}

function Cuerpo() {
  const nuevo = usePanelNuevo();
  const sesion = useSession();
  const permiso = hasCapability(sesion.role, 'settings.branding');
  const { datos, error, cargando, reintentar } = useCarga<Contenido>(
    sesion,
    permiso,
    async (token) => leerContenido(await adminApi<unknown>('/admin/site-content', token))
  );

  const [c, setC] = useState<Contenido | null>(null);
  const [base, setBase] = useState<Contenido | null>(null);
  const [intento, setIntento] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);

  useEffect(() => {
    if (!datos) return;
    setC(datos);
    setBase(datos);
  }, [datos]);

  const problemas: Problemas = c ? problemasDe(c) : {};
  const sucio = c && base ? huella(c) !== huella(base) : false;
  const ver = (clave: string) => (intento ? problemas[clave] : undefined);

  function cambiar(recetas: (actual: Contenido) => Contenido) {
    setC((actual) => (actual ? recetas(actual) : actual));
    setAviso(null);
    setFallo(null);
  }

  async function guardar() {
    if (!c || !base || !sesion.token || guardando || !sucio) return;
    setIntento(true);
    if (Object.keys(problemas).length > 0) return;
    setGuardando(true);
    setFallo(null);
    try {
      await adminApi('/admin/site-content', sesion.token, {
        method: 'POST',
        body: JSON.stringify({ siteContent: cuerpoDe(c) }),
      });
      setAviso(resumenDeCambios(base, c));
      setIntento(false);
      reintentar();
    } catch (causa) {
      setFallo(causa instanceof ApiError ? causa.userMessage : 'No se guardó. Revisa la conexión.');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Pantalla
      etiqueta="Contenido del sitio"
      titulo="Contenido del sitio"
      sesion={sesion}
      permiso={permiso}
      error={error}
      cargando={cargando && !datos}
      onReintentar={reintentar}
    >
      {c ? (
        <div className={panel.pila}>
          <ListaCabecera titulo="Contenido del sitio" />
          <div className={s.columnas}>
            <div className={panel.pila}>
              <Tarjeta titulo="Portada">
                <div className={s.cuerpo}>
                  <Campo
                    etiqueta="Titular"
                    valor={c.titular}
                    onCambio={(titular) => cambiar((a) => ({ ...a, titular }))}
                  />
                  <Campo
                    etiqueta="Subtítulo"
                    valor={c.subtitulo}
                    onCambio={(subtitulo) => cambiar((a) => ({ ...a, subtitulo }))}
                  />
                  <Campo
                    etiqueta="WhatsApp de atención"
                    valor={c.whatsapp}
                    tipo="tel"
                    placeholder="222 123 4567"
                    error={ver('whatsapp')}
                    ayuda="Aparece como «Dudas por WhatsApp» en cada evento. Vacío: sin botón."
                    onCambio={(whatsapp) => cambiar((a) => ({ ...a, whatsapp }))}
                  />
                </div>
              </Tarjeta>

              <Tarjeta
                titulo="Imágenes de la portada"
                nota="La descripción de cada imagen la leen los lectores de pantalla."
              >
                <div className={s.cuerpo}>
                  {ver('portada') ? <Aviso tono="malo">{ver('portada')}</Aviso> : null}
                  {c.portada.map((d, i) => (
                    <Bloque
                      key={`p${i}`}
                      url={d.url}
                      numero={i + 1}
                      error={ver(`portada.${i}.url`)}
                      onUrl={(url) => cambiar((a) => cambiarEn(a, 'portada', i, { url }))}
                    >
                      <Campo
                        etiqueta="Etiqueta"
                        valor={d.label}
                        onCambio={(label) => cambiar((a) => cambiarEn(a, 'portada', i, { label }))}
                      />
                      <Campo
                        etiqueta="Descripción"
                        valor={d.alt}
                        onCambio={(alt) => cambiar((a) => cambiarEn(a, 'portada', i, { alt }))}
                      />
                    </Bloque>
                  ))}
                </div>
              </Tarjeta>

              <Tarjeta titulo="Tarjetas destacadas">
                <div className={s.cuerpo}>
                  {c.tarjetas.length === 0 ? (
                    <p className={s.vacio}>Sin tarjetas: el sitio muestra las de siempre.</p>
                  ) : null}
                  {c.tarjetas.map((t, i) => (
                    <Bloque
                      key={`t${i}`}
                      url={t.image}
                      numero={i + 1}
                      error={ver(`tarjeta.${i}.image`)}
                      onUrl={(image) => cambiar((a) => cambiarEn(a, 'tarjetas', i, { image }))}
                    >
                      <div className={panel.dosCampos}>
                        <Campo
                          etiqueta="Título"
                          valor={t.title}
                          error={ver(`tarjeta.${i}.title`)}
                          onCambio={(title) =>
                            cambiar((a) => cambiarEn(a, 'tarjetas', i, { title }))
                          }
                        />
                        <Campo
                          etiqueta="Subtítulo"
                          valor={t.subtitle}
                          onCambio={(subtitle) =>
                            cambiar((a) => cambiarEn(a, 'tarjetas', i, { subtitle }))
                          }
                        />
                      </div>
                      <Campo
                        etiqueta="Enlace"
                        mono
                        valor={t.href}
                        error={ver(`tarjeta.${i}.href`)}
                        onCambio={(href) => cambiar((a) => cambiarEn(a, 'tarjetas', i, { href }))}
                      />
                    </Bloque>
                  ))}
                </div>
              </Tarjeta>

              <Tarjeta titulo="Fotos por ciudad">
                <div className={`${s.cuerpo} ${s.ciudades}`}>
                  {c.ciudades.map((x, i) => (
                    <div key={x.city} className={s.ciudad}>
                      <ImagenEditable
                        url={x.url}
                        ancha
                        etiqueta={`Foto de ${x.city}`}
                        error={ver(`ciudad.${x.city}`)}
                        onUrl={(url) =>
                          cambiar((a) => ({
                            ...a,
                            ciudades: a.ciudades.map((y, j) => (j === i ? { ...y, url } : y)),
                          }))
                        }
                      />
                      <strong className={s.nombreCiudad}>{x.city}</strong>
                    </div>
                  ))}
                </div>
              </Tarjeta>
            </div>

            <aside className={s.vista} aria-label="Así se ve la portada">
              <Vista c={c} />
            </aside>
          </div>

          {/* Panel nuevo: la barra de guardar sale cuando hay algo que guardar o que contar. */}
          {!nuevo || sucio || guardando || fallo || aviso ? (
            <V4Card className={s.guarda}>
              <div className={panel.guardaBarra}>
                <p
                  aria-live="polite"
                  className={fallo || (intento && primerProblema(problemas)) ? s.mal : undefined}
                >
                  {fallo ??
                    (intento ? primerProblema(problemas) : null) ??
                    (sucio ? 'Sin guardar' : (aviso ?? 'No hay cambios'))}
                </p>
                <V4Button
                  variant="primary"
                  disabled={!sucio || guardando}
                  onClick={() => void guardar()}
                >
                  {guardando ? 'Guardando' : 'Guardar cambios'}
                </V4Button>
              </div>
            </V4Card>
          ) : null}
        </div>
      ) : null}
    </Pantalla>
  );
}

function cambiarEn<K extends 'portada' | 'tarjetas'>(
  actual: Contenido,
  clave: K,
  i: number,
  parcial: K extends 'portada' ? Partial<Diapositiva> : Partial<TarjetaWeb>
): Contenido {
  return {
    ...actual,
    [clave]: (actual[clave] as object[]).map((x, j) => (j === i ? { ...x, ...parcial } : x)),
  };
}

function Campo({
  etiqueta,
  valor,
  onCambio,
  error,
  ayuda,
  mono,
  tipo,
  placeholder,
}: {
  etiqueta: string;
  valor: string;
  onCambio: (v: string) => void;
  error?: string;
  ayuda?: string;
  mono?: boolean;
  tipo?: 'text' | 'tel';
  placeholder?: string;
}) {
  return (
    <label className={panel.campo}>
      <span>{etiqueta}</span>
      <input
        className={mono ? panel.mono : undefined}
        type={tipo ?? 'text'}
        inputMode={tipo === 'tel' ? 'tel' : undefined}
        value={valor}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={mono ? false : undefined}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onCambio(e.target.value)}
      />
      {error ? <small className={s.mal}>{error}</small> : ayuda ? <small>{ayuda}</small> : null}
    </label>
  );
}

function Bloque({
  url,
  numero,
  error,
  onUrl,
  children,
}: {
  url: string;
  numero: number;
  error?: string;
  onUrl: (url: string) => void;
  children: ReactNode;
}) {
  return (
    <ImagenEditable
      className={s.bloque}
      url={url}
      numero={numero}
      etiqueta="Enlace de la imagen"
      error={error}
      onUrl={onUrl}
    >
      {children}
    </ImagenEditable>
  );
}

/**
 * Miniatura con «Cambiar imagen». El enlace en bruto no se enseña: se abre al pedirlo, cuando hay un error
 * o cuando la imagen no carga (para poder corregirlo). Los campos de al lado entran como hijos.
 */
function ImagenEditable({
  url,
  numero,
  ancha,
  etiqueta,
  error,
  onUrl,
  className,
  children,
}: {
  url: string;
  numero?: number;
  ancha?: boolean;
  etiqueta: string;
  error?: string;
  onUrl: (url: string) => void;
  className?: string;
  children?: ReactNode;
}) {
  const nuevo = usePanelNuevo();
  const [abierto, setAbierto] = useState(false);
  const [noCarga, setNoCarga] = useState(false);
  // Panel nuevo: una imagen que no carga se arregla subiendo otra; el enlace solo sale si se pide.
  const visible = abierto || Boolean(error) || (noCarga && !nuevo);
  return (
    <div className={`${s.imagen} ${className ?? ''}`}>
      <Miniatura url={url} numero={numero} ancha={ancha} onFallo={setNoCarga} />
      <div className={s.campos}>
        {children}
        {nuevo ? (
          <SubirImagen
            para="sitio"
            etiqueta={`Subir foto: ${numero ? `imagen ${numero}` : etiqueta}`}
            onLista={onUrl}
          />
        ) : null}
        {visible ? (
          <Campo etiqueta={etiqueta} mono valor={url} error={error} onCambio={onUrl} />
        ) : (
          <V4Button variant="ghost" onClick={() => setAbierto(true)}>
            <V4Icon name="pencil-simple" size={16} />
            {nuevo ? 'Usar un enlace' : 'Cambiar imagen'}
          </V4Button>
        )}
        {noCarga && !error ? (
          <small className={s.mal}>
            {nuevo ? 'Esta imagen no carga. Sube otra.' : 'La imagen no carga. Revisa el enlace.'}
          </small>
        ) : null}
      </div>
    </div>
  );
}

/** Vista previa de una imagen por su enlace. Si no carga, un recuadro neutro: nunca un icono roto. */
function Miniatura({
  url,
  numero,
  ancha,
  onFallo,
}: {
  url: string;
  numero?: number;
  ancha?: boolean;
  onFallo?: (f: boolean) => void;
}) {
  const [fallo, setFallo] = useState(false);
  const src = url.trim() ? publicAsset(url.trim()) : null;
  useEffect(() => setFallo(false), [src]);
  useEffect(() => onFallo?.(fallo), [fallo, onFallo]);
  return (
    <span className={`${s.mini} ${ancha ? s.miniAncha : ''}`}>
      {src && !fallo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" onError={() => setFallo(true)} />
      ) : (
        <span className={s.sinImagen}>
          <V4Icon name="eye" size={20} />
          {url.trim() ? 'No carga' : 'Sin imagen'}
        </span>
      )}
      {numero ? <b className={s.numero}>{numero}</b> : null}
    </span>
  );
}

/** Así se ve la portada en el sitio: primera imagen, titular, botón de WhatsApp, tarjetas y ciudades. */
function Vista({ c }: { c: Contenido }) {
  const primera = c.portada[0];
  const src = primera ? publicAsset(primera.url.trim()) : null;
  return (
    <V4Card className={s.ventana}>
      <div className={s.barra} aria-hidden="true">
        <i />
        <i />
        <i />
        <span>Portada</span>
      </div>
      <div className={s.portada}>
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" />
        ) : null}
        <div className={s.portadaTexto}>
          {primera?.label ? <small>{primera.label}</small> : null}
          <strong>{c.titular.trim() || 'Tu titular'}</strong>
          {c.subtitulo.trim() ? <p>{c.subtitulo}</p> : null}
          {c.whatsapp.trim() ? (
            <span className={s.boton} title={whatsappEtiqueta(c.whatsapp)}>
              Dudas por WhatsApp
            </span>
          ) : null}
        </div>
      </div>
      {c.tarjetas.length > 0 ? (
        <ul className={s.tarjetasVista}>
          {c.tarjetas.slice(0, 3).map((t, i) => (
            <li key={i}>
              <Miniatura url={t.image} ancha />
              <strong>{t.title || '—'}</strong>
              <span>{t.subtitle}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {c.ciudades.length > 0 ? (
        <ul className={s.ciudadesVista}>
          {c.ciudades.slice(0, 4).map((x) => (
            <li key={x.city}>
              <Miniatura url={x.url} ancha />
              <span>{x.city}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </V4Card>
  );
}
