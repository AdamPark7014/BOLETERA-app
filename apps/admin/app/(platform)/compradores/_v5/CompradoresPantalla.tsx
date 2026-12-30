'use client';

import { Suspense, useEffect, useState } from 'react';
import { V4Button, V4Icon, V4State } from '@boletera/ui';
import { ApiError, adminDownload } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import {
  listPastBuyers,
  mailingSummary,
  type MailingSummary,
  type PastBuyersPage,
} from '@/lib/sales-history';
import { actionMessage } from '@/lib/user-message';
import { useSession } from '../../events/_shared/api-state';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import { cuenta } from '../../_listas/dinero';
import { claveDiaMx, diaMesAnio } from '../../_listas/fechas';
import { ListaCabecera } from '../../_listas/ListaCabecera';
import { Pantalla, useCarga } from '../../_listas/Pantalla';
import { Buscador, Persona, Tarjeta, panel, useRetraso } from '../../_listas/Panel';
import s from './compradores.module.scss';

export function CompradoresPantalla() {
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
  const permiso = hasCapability(sesion.role, 'org.manage');
  const { datos, error, cargando, reintentar } = useCarga<MailingSummary>(
    sesion,
    permiso,
    (token) => mailingSummary(token),
    []
  );
  return (
    <Pantalla
      etiqueta="Compradores del sistema anterior"
      titulo="Sistema anterior"
      sesion={sesion}
      permiso={permiso}
      error={error}
      cargando={cargando && !datos}
      onReintentar={reintentar}
    >
      {datos ? <Contenido resumen={datos} token={sesion.token ?? ''} /> : null}
    </Pantalla>
  );
}

function Contenido({ resumen, token }: { resumen: MailingSummary; token: string }) {
  const [consulta, setConsulta] = useState('');
  const q = useRetraso(consulta.trim(), 250);
  const [pagina, setPagina] = useState(1);
  const [datos, setDatos] = useState<PastBuyersPage | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [intento, setIntento] = useState(0);
  const [descargando, setDescargando] = useState(false);
  const [errorDescarga, setErrorDescarga] = useState<string | null>(null);

  useEffect(() => setPagina(1), [q]);

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    setError(null);
    listPastBuyers(token, q, pagina)
      .then((next) => vivo && setDatos(next))
      .catch((causa: unknown) => vivo && setError(causa))
      .finally(() => vivo && setCargando(false));
    return () => {
      vivo = false;
    };
  }, [token, q, pagina, intento]);

  async function descargar() {
    if (descargando) return;
    setDescargando(true);
    setErrorDescarga(null);
    try {
      await adminDownload('/sales-history/mailing.csv', token, 'correos-black-ticket.csv');
    } catch (causa) {
      setErrorDescarga(actionMessage(causa, 'No se pudo descargar la lista.'));
    } finally {
      setDescargando(false);
    }
  }

  return (
    <div className={panel.pila}>
      <ListaCabecera
        titulo="Sistema anterior"
        subtitulo="Compradores que venían del sistema anterior. Los de ahora están en Clientes."
      />

      {/* Sin un solo correo guardado no hay lista que descargar. */}
      {resumen.active || resumen.optedOut ? (
        <Tarjeta
          titulo="Lista de correo"
          accion={
            <V4Button
              variant="secondary"
              disabled={descargando || !resumen.active}
              onClick={() => void descargar()}
            >
              <V4Icon name="download-simple" size={18} />
              {descargando ? 'Descargando' : 'Descargar correos'}
            </V4Button>
          }
        >
          <dl className={s.resumen}>
            <div>
              <dt>correos sin repetir</dt>
              <dd>{cuenta(resumen.active)}</dd>
            </div>
            <div>
              <dt>no quieren publicidad</dt>
              <dd>{cuenta(resumen.optedOut)}</dd>
            </div>
          </dl>
          {errorDescarga ? (
            <p
              className={`${panel.aviso} ${panel.avisoMalo}`}
              role="alert"
              style={{ margin: '0 24px 16px' }}
            >
              {errorDescarga}
            </p>
          ) : null}
        </Tarjeta>
      ) : null}

      <Tarjeta
        titulo="Compradores"
        nota={
          datos
            ? `${cuenta(datos.total)} ${datos.total === 1 ? 'comprador' : 'compradores'}`
            : undefined
        }
        plana
      >
        <div className={panel.barra}>
          <Buscador
            valor={consulta}
            onChange={setConsulta}
            etiqueta="Buscar compradores por nombre, correo o teléfono"
            placeholder="Nombre, correo o teléfono"
          />
        </div>
        {error ? (
          <V4State
            kind="error"
            title="No pudimos cargar los compradores"
            action={
              <V4Button variant="primary" onClick={() => setIntento((n) => n + 1)}>
                Reintentar
              </V4Button>
            }
          >
            {error instanceof ApiError
              ? error.userMessage
              : 'Revisa tu conexión e intenta de nuevo.'}
          </V4State>
        ) : !datos ? (
          <div className={panel.esqueleto} aria-busy="true" aria-label="Cargando compradores" />
        ) : datos.total === 0 ? (
          <V4State
            icon="users"
            title={q ? 'Nadie coincide con esa búsqueda' : 'Todavía no hay compradores guardados'}
          >
            {q
              ? 'Prueba con otro nombre, correo o teléfono.'
              : 'Aquí aparecen los compradores que se importan del sistema anterior.'}
          </V4State>
        ) : (
          <>
            <ul className={s.lista} aria-busy={cargando}>
              {datos.rows.map((b) => {
                const nombre = [b.firstName, b.lastName].filter(Boolean).join(' ') || 'Sin nombre';
                return (
                  <li key={b.id} className={s.fila}>
                    <Persona nombre={nombre} />
                    <span className={b.email ? undefined : s.vacio}>{b.email ?? 'Sin correo'}</span>
                    <span className={b.phone ? undefined : s.vacio}>
                      {b.phone ?? 'Sin teléfono'}
                    </span>
                    <span className={s.desde}>
                      {b.registeredAt
                        ? `Desde ${diaMesAnio(claveDiaMx(b.registeredAt) ?? '')}`
                        : ''}
                    </span>
                  </li>
                );
              })}
            </ul>
            {datos.pages > 1 ? (
              <nav className={s.paginas} aria-label="Páginas de compradores">
                <V4Button
                  variant="secondary"
                  disabled={pagina <= 1 || cargando}
                  onClick={() => setPagina(pagina - 1)}
                >
                  Anterior
                </V4Button>
                <span>
                  {cuenta(datos.page)} de {cuenta(datos.pages)}
                </span>
                <V4Button
                  variant="secondary"
                  disabled={pagina >= datos.pages || cargando}
                  onClick={() => setPagina(pagina + 1)}
                >
                  Siguiente
                </V4Button>
              </nav>
            ) : null}
          </>
        )}
      </Tarjeta>
    </div>
  );
}
