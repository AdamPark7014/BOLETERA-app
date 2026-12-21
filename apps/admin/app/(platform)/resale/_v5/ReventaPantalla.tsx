'use client';

import Link from 'next/link';
import { Suspense, useState } from 'react';
import { V4Button, V4Icon, V4Segmented, V4SrOnly, V4State, V4Tag } from '@boletera/ui';
import { adminApi } from '@/lib/api';
import { useSession } from '../../events/_shared/api-state';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import { cuenta, pesos } from '../../_listas/dinero';
import { ListaCabecera } from '../../_listas/ListaCabecera';
import { Pantalla, useCarga } from '../../_listas/Pantalla';
import { Aviso, Cifra, Cifras, Tarjeta, irAlListado, panel } from '../../_listas/Panel';
import {
  avisoSobreprecio,
  detalleAnuncio,
  esAlto,
  estadoTexto,
  eventoDeAlertas,
  leerReventa,
  ofertasTexto,
  pestanas,
  sobreprecioTexto,
  tonoEstado,
  type Reventa,
} from './reventa';
import s from './reventa.module.scss';

export function ReventaPantalla() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <Cuerpo />
      </AdminFrame>
    </Suspense>
  );
}

function Cuerpo() {
  const sesion = useSession();
  // Los mismos roles que la API: administración y finanzas.
  const permiso =
    sesion.role === 'ADMIN' || sesion.role === 'SUPER_ADMIN' || sesion.role === 'FINANCE';
  const [estado, setEstado] = useState('ALL');
  const [soloAlertas, setSoloAlertas] = useState(false);

  function verLista(nuevo: string, alertas: boolean) {
    setEstado(nuevo);
    setSoloAlertas(alertas);
    requestAnimationFrame(() => irAlListado('lista-reventa'));
  }
  const { datos, error, cargando, reintentar } = useCarga<Reventa>(
    sesion,
    permiso,
    async (token) =>
      leerReventa(
        await adminApi<unknown>(`/admin/resale/listings?status=${estado}&limit=100`, token)
      ),
    [estado]
  );

  const umbral = datos?.umbral ?? 20;
  const t = datos?.totales;
  const visibles = (datos?.anuncios ?? []).filter((a) => !soloAlertas || esAlto(a, umbral));
  const eventoAlerta = datos ? eventoDeAlertas(datos.anuncios, umbral) : null;

  return (
    <Pantalla
      etiqueta="Reventa"
      titulo="Reventa"
      sesion={sesion}
      permiso={permiso}
      error={error}
      cargando={cargando && !datos}
      onReintentar={reintentar}
    >
      {datos && t ? (
        <div className={panel.pila}>
          <ListaCabecera
            titulo="Reventa"
            accion={
              <V4Button variant="ghost" onClick={reintentar} disabled={cargando}>
                <V4Icon name="arrows-clockwise" size={18} />
                {cargando ? 'Actualizando' : 'Actualizar'}
              </V4Button>
            }
          />

          <Cifras columnas={4} etiqueta="Cifras de reventa">
            <Cifra
              etiqueta="Listados"
              valor={cuenta(t.listados)}
              onAbrir={() => verLista('ALL', false)}
            />
            <Cifra
              etiqueta="Activos"
              valor={cuenta(t.activos)}
              onAbrir={() => verLista('ACTIVE', false)}
            />
            <Cifra
              etiqueta="Sobreprecio alto"
              valor={cuenta(t.sobreprecioAlto)}
              nota={`Más de ${umbral} % sobre el precio original`}
              aviso={t.sobreprecioAlto > 0}
              onAbrir={() => verLista('ACTIVE', true)}
            />
            <Cifra
              etiqueta="Ofertas recibidas"
              valor={cuenta(t.ofertasRecibidas)}
              ancla="lista-reventa"
            />
          </Cifras>

          {t.sobreprecioAlto > 0 ? (
            <Aviso tono="atencion">
              {avisoSobreprecio(t.sobreprecioAlto, umbral)} Revisa el{' '}
              {eventoAlerta ? (
                <Link href={`/events/${eventoAlerta}/edit`} className={s.enlace}>
                  tope de reventa del evento
                </Link>
              ) : (
                <Link href="/events" className={s.enlace}>
                  tope de reventa de cada evento
                </Link>
              )}{' '}
              antes de dejarlos publicados.{' '}
              {!soloAlertas ? (
                <button
                  type="button"
                  className={panel.accionTexto}
                  onClick={() => {
                    setEstado('ACTIVE');
                    setSoloAlertas(true);
                  }}
                >
                  Ver los {cuenta(t.sobreprecioAlto)}
                </button>
              ) : (
                <button
                  type="button"
                  className={panel.accionTexto}
                  onClick={() => {
                    setEstado('ALL');
                    setSoloAlertas(false);
                  }}
                >
                  Ver todos
                </button>
              )}
            </Aviso>
          ) : null}

          {datos.recortado ? (
            <Aviso tono="atencion">
              Hay muchísimos anuncios: las cifras cubren los más recientes. Filtra por estado para
              acotar.
            </Aviso>
          ) : null}

          <Tarjeta id="lista-reventa" plana etiqueta="Anuncios de reventa">
            {t.listados > 0 ? (
              <div className={s.pestanas}>
                <V4Segmented
                  label="Estado del anuncio"
                  value={estado}
                  options={pestanas(t)}
                  onChange={(valor) => {
                    setEstado(valor);
                    setSoloAlertas(false);
                  }}
                />
              </div>
            ) : null}

            {t.listados === 0 ? (
              <V4State icon="swap" title="Todavía no hay anuncios de reventa">
                Aparecen cuando alguien pone su boleto a la venta.
              </V4State>
            ) : visibles.length === 0 ? (
              <V4State icon="swap" title="Ningún anuncio con ese filtro">
                Prueba con otro estado.
              </V4State>
            ) : (
              <table className={panel.tabla} aria-busy={cargando}>
                <thead>
                  <tr>
                    <th scope="col">Evento</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Ofertas</th>
                    <th scope="col" className={panel.num}>
                      Original
                    </th>
                    <th scope="col" className={panel.num}>
                      Sobreprecio
                    </th>
                    <th scope="col" className={panel.num}>
                      Precio pedido
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((a) => {
                    const alto = esAlto(a, umbral);
                    const dinero = (n: number) =>
                      a.moneda === 'MXN' ? pesos(n) : `${pesos(n)} ${a.moneda}`;
                    return (
                      <tr key={a.id}>
                        <td className={s.celdaEvento}>
                          <div className={s.evento}>
                            <strong>{a.evento.titulo}</strong>
                            <span>{detalleAnuncio(a)}</span>
                          </div>
                        </td>
                        <td className={s.celdaEstado}>
                          <V4Tag tone={tonoEstado(a.estado)}>{estadoTexto(a.estado)}</V4Tag>
                        </td>
                        <td className={`${s.celdaOfertas} ${panel.suave}`} data-etiqueta="Ofertas">
                          {ofertasTexto(a.ofertas)}
                        </td>
                        <td
                          className={`${panel.num} ${panel.suave} ${s.celdaOriginal}`}
                          data-etiqueta="Original"
                        >
                          {a.original !== null ? dinero(a.original) : '—'}
                        </td>
                        <td className={`${panel.num} ${s.celdaSobre}`}>
                          <span className={s.sobre}>
                            {alto ? <V4Tag tone="bad">Revisar</V4Tag> : null}
                            <span className={alto ? panel.negativo : undefined}>
                              <V4SrOnly>Sobreprecio </V4SrOnly>
                              {sobreprecioTexto(a.sobreprecio)}
                            </span>
                          </span>
                        </td>
                        <td
                          className={`${panel.num} ${panel.fuerte} ${s.celdaPedido}`}
                          data-etiqueta="Pedido"
                        >
                          {dinero(a.pedido)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {datos.coinciden > datos.anuncios.length && !soloAlertas ? (
              <p className={s.pie}>
                Se muestran {cuenta(datos.anuncios.length)} de {cuenta(datos.coinciden)}: los de
                mayor sobreprecio primero.
              </p>
            ) : null}
          </Tarjeta>
        </div>
      ) : null}
    </Pantalla>
  );
}
