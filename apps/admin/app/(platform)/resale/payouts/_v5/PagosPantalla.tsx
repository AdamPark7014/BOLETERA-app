'use client';

import { Suspense, useState } from 'react';
import { V4Button, V4Icon, V4Segmented, V4SrOnly, V4State, V4Tag } from '@boletera/ui';
import { ApiError, adminApi, adminDownload } from '@/lib/api';
import { useSession } from '../../../events/_shared/api-state';
import { AdminFrame } from '../../../events/_ticket/AdminFrame';
import { pesosDeCentavos } from '../../../_listas/dinero';
import { ListaCabecera } from '../../../_listas/ListaCabecera';
import { Pantalla, useCarga } from '../../../_listas/Pantalla';
import { Aviso, Dialogo, Tarjeta, Volver, panel } from '../../../_listas/Panel';
import {
  TOPE_PAGOS,
  clabeCorta,
  detallePago,
  juntar,
  leerPagos,
  montoTexto,
  problemaDeReferencia,
  resumirPendientes,
  vendedoresTexto,
  type Pago,
  type Vista,
} from './pagos';
import s from './pagos.module.scss';

type Datos = { pendientes: Pago[]; pagados: Pago[] };

function fallo(causa: unknown): string {
  return causa instanceof ApiError ? causa.userMessage : 'No se pudo guardar. Revisa la conexión.';
}

export function PagosPantalla() {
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
  const [vista, setVista] = useState<Vista>('PENDING');
  const [aviso, setAviso] = useState<string | null>(null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [pagando, setPagando] = useState<Pago | null>(null);
  const { datos, error, cargando, reintentar } = useCarga<Datos>(sesion, permiso, async (token) => {
    const [pendientes, pagados] = await Promise.all([
      adminApi<unknown>('/admin/resale/seller-payouts?status=PENDING', token),
      adminApi<unknown>('/admin/resale/seller-payouts?status=PAID', token),
    ]);
    return { pendientes: leerPagos(pendientes), pagados: leerPagos(pagados) };
  });

  const resumen = resumirPendientes(datos?.pendientes ?? []);
  const filas =
    vista === 'PENDING'
      ? (datos?.pendientes ?? [])
      : vista === 'PAID'
        ? (datos?.pagados ?? [])
        : juntar(datos?.pendientes ?? [], datos?.pagados ?? []);
  const hayAlgo = (datos?.pendientes.length ?? 0) + (datos?.pagados.length ?? 0) > 0;

  async function exportar() {
    if (!sesion.token) return;
    setErrorAccion(null);
    const filtro = vista === 'ALL' ? '' : `?status=${vista}`;
    try {
      await adminDownload(
        `/admin/resale/seller-payouts.csv${filtro}`,
        sesion.token,
        'reventa-pagos.csv'
      );
    } catch (causa) {
      setErrorAccion(fallo(causa));
    }
  }

  return (
    <Pantalla
      etiqueta="Reventa · Pagos a vendedores"
      titulo="Reventa · Pagos a vendedores"
      sesion={sesion}
      permiso={permiso}
      error={error}
      cargando={cargando && !datos}
      onReintentar={reintentar}
    >
      {datos ? (
        <div className={panel.pila}>
          <Volver href="/resale">Reventa</Volver>
          <ListaCabecera titulo="Pagos a vendedores">
            <V4Button variant="ghost" onClick={() => void exportar()}>
              <V4Icon name="download-simple" size={18} />
              Exportar CSV
            </V4Button>
          </ListaCabecera>

          <Tarjeta etiqueta="Por depositar">
            <div className={s.resumen}>
              <div>
                <span className={s.resumenEtiqueta}>Por depositar</span>
                <strong className={s.resumenValor}>
                  {resumen.alMenos ? 'Al menos ' : ''}
                  {pesosDeCentavos(resumen.centavos)}
                </strong>
              </div>
              <span className={s.resumenNota}>
                {resumen.pagos === 0 ? 'Nada pendiente' : vendedoresTexto(resumen.vendedores)}
              </span>
            </div>
            {resumen.otraMoneda ? (
              <p className={s.nota}>Hay pagos en otra moneda: este total cuenta solo los pesos.</p>
            ) : null}
          </Tarjeta>

          {aviso ? <Aviso tono="ok">{aviso}</Aviso> : null}
          {errorAccion ? <Aviso tono="malo">{errorAccion}</Aviso> : null}

          <Tarjeta plana etiqueta="Pagos a vendedores">
            <div className={s.pestanas}>
              <V4Segmented
                label="Estado del pago"
                value={vista}
                options={[
                  { value: 'PENDING', label: 'Pendientes' },
                  { value: 'PAID', label: 'Pagados' },
                  { value: 'ALL', label: 'Todos' },
                ]}
                onChange={(v) => setVista(v as Vista)}
              />
            </div>

            {!hayAlgo ? (
              <V4State icon="money" title="Todavía no hay pagos a vendedores">
                Cuando se venda un boleto en reventa, aquí verás lo que hay que depositar al
                vendedor.
              </V4State>
            ) : filas.length === 0 ? (
              <V4State
                icon="check-circle"
                title={vista === 'PENDING' ? 'No hay pagos pendientes' : 'Sin pagos en este filtro'}
              >
                {vista === 'PENDING'
                  ? 'Todo lo vendido en reventa ya se depositó.'
                  : 'Prueba con otra pestaña.'}
              </V4State>
            ) : (
              <table className={panel.tabla} aria-busy={cargando}>
                <thead>
                  <tr>
                    <th scope="col">Boleto</th>
                    <th scope="col" className={panel.num}>
                      A depositar
                    </th>
                    <th scope="col">Estado</th>
                    <th scope="col">CLABE</th>
                    <th scope="col">
                      <V4SrOnly>Pago</V4SrOnly>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((p) => (
                    <tr key={p.id}>
                      <td className={s.celdaBoleto}>
                        <div className={s.boleto}>
                          <strong>{p.evento}</strong>
                          <span>{detallePago(p)}</span>
                        </div>
                      </td>
                      <td className={`${panel.num} ${panel.fuerte} ${s.celdaMonto}`}>
                        {montoTexto(p)}
                      </td>
                      <td className={s.celdaEstado}>
                        <V4Tag tone={p.pagado ? 'ok' : 'warn'}>
                          {p.pagado ? 'Depositado' : 'Pendiente'}
                        </V4Tag>
                      </td>
                      <td
                        className={`${s.celdaClabe} ${p.clabe ? panel.mono : panel.suave}`}
                        data-etiqueta="CLABE"
                      >
                        {clabeCorta(p.clabe)}
                      </td>
                      <td className={s.celdaPago}>
                        {p.pagado ? (
                          <span className={`${panel.mono} ${s.referencia}`}>
                            Ref. {p.referencia ?? '—'}
                          </span>
                        ) : (
                          <V4Button variant="secondary" onClick={() => setPagando(p)}>
                            Marcar pagado
                          </V4Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {(vista !== 'PAID' && (datos?.pendientes.length ?? 0) >= TOPE_PAGOS) ||
            (vista !== 'PENDING' && (datos?.pagados.length ?? 0) >= TOPE_PAGOS) ? (
              <p className={s.pie}>Se muestran los {TOPE_PAGOS} más recientes de cada estado.</p>
            ) : null}
          </Tarjeta>
        </div>
      ) : null}

      <MarcarPagado
        pago={pagando}
        token={sesion.token ?? ''}
        onCerrar={() => setPagando(null)}
        onHecho={(texto) => {
          setAviso(texto);
          setErrorAccion(null);
          setPagando(null);
          reintentar();
        }}
      />
    </Pantalla>
  );
}

/** Registrar el depósito no mueve dinero: solo deja la referencia SPEI y quién lo marcó. */
function MarcarPagado({
  pago,
  token,
  onCerrar,
  onHecho,
}: {
  pago: Pago | null;
  token: string;
  onCerrar: () => void;
  onHecho: (texto: string) => void;
}) {
  const [referencia, setReferencia] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previo, setPrevio] = useState<Pago | null>(null);
  if (pago !== previo) {
    setPrevio(pago);
    setReferencia('');
    setError(null);
  }

  async function guardar() {
    if (!pago || ocupado) return;
    const problema = problemaDeReferencia(referencia);
    if (problema) {
      setError(problema);
      return;
    }
    setOcupado(true);
    setError(null);
    try {
      await adminApi(`/admin/resale/seller-payouts/${pago.id}/paid`, token, {
        method: 'POST',
        body: JSON.stringify({ reference: referencia.trim() }),
      });
      onHecho(`Depósito de ${montoTexto(pago)} por «${pago.evento}» registrado.`);
    } catch (causa) {
      setError(fallo(causa));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Dialogo
      abierto={pago !== null}
      ocupado={ocupado}
      onCerrar={onCerrar}
      titulo="Marcar pagado"
      descripcion={
        pago
          ? `Registra el depósito de ${montoTexto(pago)} por «${pago.evento}». Esto no mueve dinero: solo deja constancia.`
          : undefined
      }
      pie={
        <>
          <V4Button variant="ghost" disabled={ocupado} onClick={onCerrar}>
            Cancelar
          </V4Button>
          <V4Button variant="primary" disabled={ocupado} onClick={() => void guardar()}>
            {ocupado ? 'Guardando' : 'Marcar pagado'}
          </V4Button>
        </>
      }
    >
      <form
        className={s.formulario}
        onSubmit={(e) => {
          e.preventDefault();
          void guardar();
        }}
      >
        <label className={panel.campo}>
          <span>Referencia SPEI del depósito</span>
          <input
            value={referencia}
            maxLength={120}
            autoComplete="off"
            placeholder="Ej. 20270215-7731"
            onChange={(e) => setReferencia(e.target.value)}
          />
          <small>
            {pago?.clabe
              ? `CLABE del vendedor ${clabeCorta(pago.clabe)}.`
              : 'Este vendedor aún no captura su CLABE.'}
          </small>
        </label>
        {error ? <Aviso tono="malo">{error}</Aviso> : null}
      </form>
    </Dialogo>
  );
}
