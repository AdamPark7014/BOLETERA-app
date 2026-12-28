'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { V4Button, V4Card, V4Icon, V4State, V4Tag } from '@boletera/ui';
import { ApiError } from '@/lib/api';
import {
  ago,
  salas,
  TYPE_LABEL,
  type Account,
  type AccountType,
  type ClientDetail,
  type PlannedAccount,
} from '@/components/salas/api';
import { MenuFila, type AccionMenu } from '../../_listas/MenuFila';
import { Cifra, Cifras, Aviso, Buscador, Dialogo, Esqueleto, panel } from '../../_listas/Panel';
import { agruparCuentas, entroTexto, resumenCuentas } from './salas';
import s from './salas.module.scss';

function mensaje(causa: unknown, respaldo: string): string {
  return causa instanceof ApiError ? causa.userMessage : respaldo;
}

/**
 * Accesos de un cliente: cuentas por sucursal, bóveda, habilitar y alta de sucursales con IA. Sin `cliente` son los de
 * quien mira (el promotor): los administra, pero el alta la hace Black Ticket.
 */
export function AccesosVista({ token, cliente }: { token: string; cliente?: ClientDetail }) {
  const clienteId = cliente?.id;
  const [cuentas, setCuentas] = useState<Account[] | null>(null);
  const [error, setError] = useState('');
  const [consulta, setConsulta] = useState('');
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [ver, setVer] = useState<Account | null>(null);
  const [cambiar, setCambiar] = useState<Account | null>(null);
  const [alta, setAlta] = useState(false);
  const [aviso, setAviso] = useState('');

  const cargar = useCallback(() => {
    (clienteId ? salas.accounts(token, clienteId) : salas.myAccounts(token))
      .then((a) => {
        setCuentas(a);
        setError('');
      })
      .catch((causa) => setError(mensaje(causa, 'No pudimos cargar los accesos.')));
  }, [token, clienteId]);

  useEffect(() => cargar(), [cargar]);

  const grupos = useMemo(() => agruparCuentas(cuentas ?? [], consulta), [cuentas, consulta]);
  const resumen = resumenCuentas(cuentas ?? []);

  async function alternar(a: Account) {
    setOcupada(a.id);
    setAviso('');
    try {
      await salas.setActive(token, a.id, !a.active);
      setAviso(`${a.label} · ${a.active ? 'deshabilitada' : 'habilitada'}`);
      cargar();
    } catch (causa) {
      setError(mensaje(causa, 'No se guardó.'));
    } finally {
      setOcupada(null);
    }
  }

  async function nuevaContrasena(a: Account) {
    setOcupada(a.id);
    setAviso('');
    try {
      const r = await salas.resetPassword(token, a.id);
      setAviso(
        r.sent
          ? `Enviamos el enlace a ${a.email ?? 'su correo'}`
          : `${a.label} · contraseña nueva en la bóveda`
      );
      setCambiar(null);
      cargar();
    } catch (causa) {
      setError(mensaje(causa, 'No se cambió.'));
      setCambiar(null);
    } finally {
      setOcupada(null);
    }
  }

  return (
    <div className={panel.pila}>
      {!cliente && !cuentas?.length ? null : (
        <>
          <Cifras columnas={3} etiqueta="Resumen de accesos">
            <Cifra etiqueta="Cuentas" valor={resumen.total} ancla="lista-accesos" />
            <Cifra etiqueta="En bóveda" valor={resumen.enBoveda} ancla="lista-accesos" />
            <Cifra etiqueta="Deshabilitadas" valor={resumen.deshabilitadas} ancla="lista-accesos" />
          </Cifras>

          <div className={s.herramientas}>
            <Buscador
              valor={consulta}
              onChange={setConsulta}
              etiqueta="Buscar"
              placeholder="Buscar sucursal o usuario"
            />
            {cliente ? (
              <V4Button variant="secondary" onClick={() => setAlta(true)}>
                <V4Icon name="plus" size={18} />
                Crear sucursales y accesos
              </V4Button>
            ) : null}
          </div>
        </>
      )}

      {aviso ? <Aviso tono="ok">{aviso}</Aviso> : null}
      {error ? <Aviso tono="malo">{error}</Aviso> : null}

      {cuentas == null ? (
        <Esqueleto etiqueta="Cargando accesos" filas={4} />
      ) : cuentas.length === 0 ? (
        <V4Card>
          <V4State
            icon="users"
            title="Sin accesos todavía"
            action={
              cliente ? (
                <V4Button variant="primary" onClick={() => setAlta(true)}>
                  Crear sucursales y accesos
                </V4Button>
              ) : undefined
            }
          >
            {cliente
              ? 'Aquí viven las cuentas de taquilla, puerta y sucursales de este cliente.'
              : 'Cuando Black Ticket cree las cuentas de tus sucursales, las administras desde aquí.'}
          </V4State>
        </V4Card>
      ) : grupos.length === 0 ? (
        <V4Card>
          <V4State icon="magnifying-glass" title="Ningún acceso con esa búsqueda">
            Prueba con otro nombre o usuario.
          </V4State>
        </V4Card>
      ) : (
        grupos.map((g, indice) => (
          <V4Card
            key={g.sucursal}
            id={indice === 0 ? 'lista-accesos' : undefined}
            className={s.sucursal}
          >
            <header>
              <h2>{g.sucursal}</h2>
              <span className={s.contador}>{g.cuentas.length}</span>
            </header>
            <ul>
              {g.cuentas.map((a) => {
                const entro = entroTexto(a.lastLogin, ago);
                const acciones: AccionMenu[] = [
                  ...(a.inVault ? [{ texto: 'Ver contraseña', onClick: () => setVer(a) }] : []),
                  {
                    texto: a.kind === 'PUNTO' ? 'Nueva contraseña' : 'Enviar enlace',
                    deshabilitada: ocupada === a.id,
                    onClick: () => setCambiar(a),
                  },
                  {
                    texto: a.active ? 'Deshabilitar' : 'Habilitar',
                    peligro: a.active,
                    deshabilitada: ocupada === a.id,
                    onClick: () => void alternar(a),
                  },
                ];
                return (
                  <li key={a.id} className={s.cuenta} data-apagada={a.active ? undefined : 'si'}>
                    <div className={s.cuentaDatos}>
                      <strong>{a.label}</strong>
                      <span>
                        <span className={s.soloTelTexto}>{TYPE_LABEL[a.type]} · </span>
                        {a.email ?? a.username}
                      </span>
                      <span className={s.etiquetas}>
                        <V4Tag tone="neutral" className={s.etiquetaExtra}>
                          {TYPE_LABEL[a.type]}
                        </V4Tag>
                        <V4Tag tone="neutral" className={s.etiquetaExtra}>
                          {a.kind === 'PUNTO' ? 'Punto' : 'Persona'}
                        </V4Tag>
                        <V4Tag tone={a.active ? 'ok' : 'bad'}>
                          {a.active ? 'Activa' : 'Deshabilitada'}
                        </V4Tag>
                        {entro ? (
                          <V4Tag tone="neutral" className={s.etiquetaExtra}>
                            {entro}
                          </V4Tag>
                        ) : null}
                      </span>
                    </div>
                    <div className={s.cuentaAcciones}>
                      {a.inVault ? (
                        <button
                          type="button"
                          className={panel.accionTexto}
                          onClick={() => setVer(a)}
                        >
                          Ver contraseña
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className={panel.accionTexto}
                        disabled={ocupada === a.id}
                        onClick={() => setCambiar(a)}
                      >
                        {a.kind === 'PUNTO' ? 'Nueva contraseña' : 'Enviar enlace'}
                      </button>
                      <button
                        type="button"
                        className={`${panel.accionTexto} ${a.active ? s.peligro : ''}`}
                        disabled={ocupada === a.id}
                        onClick={() => void alternar(a)}
                      >
                        {a.active ? 'Deshabilitar' : 'Habilitar'}
                      </button>
                    </div>
                    <div className={`${panel.soloTel} ${s.menuCuenta}`}>
                      <MenuFila etiqueta={`Acciones de ${a.label}`} acciones={acciones} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </V4Card>
        ))
      )}

      {ver ? <VerContrasena token={token} cuenta={ver} onCerrar={() => setVer(null)} /> : null}
      <Dialogo
        abierto={cambiar !== null}
        ocupado={ocupada !== null}
        titulo={cambiar?.kind === 'PUNTO' ? 'Nueva contraseña' : 'Enviar enlace'}
        descripcion={
          cambiar
            ? cambiar.kind === 'PUNTO'
              ? `${cambiar.label} dejará de entrar con su contraseña actual. La nueva queda en la bóveda.`
              : `Se manda un enlace a ${cambiar.email ?? 'su correo'} para que ${cambiar.label} elija una contraseña.`
            : undefined
        }
        onCerrar={() => setCambiar(null)}
        pie={
          <>
            <V4Button variant="ghost" onClick={() => setCambiar(null)} disabled={ocupada !== null}>
              Cancelar
            </V4Button>
            <V4Button
              variant="primary"
              disabled={ocupada !== null}
              onClick={() => cambiar && void nuevaContrasena(cambiar)}
            >
              {ocupada !== null ? 'Un momento' : cambiar?.kind === 'PUNTO' ? 'Cambiar' : 'Enviar'}
            </V4Button>
          </>
        }
      />
      {alta && cliente ? (
        <AltaMasiva
          token={token}
          cliente={cliente}
          onCerrar={() => setAlta(false)}
          onListo={cargar}
        />
      ) : null}
    </div>
  );
}

function VerContrasena({
  token,
  cuenta,
  onCerrar,
}: {
  token: string;
  cuenta: Account;
  onCerrar: () => void;
}) {
  const [clave, setClave] = useState('');
  const [secreto, setSecreto] = useState<{ valor: string; segundos: number } | null>(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [copiada, setCopiada] = useState(false);

  useEffect(() => {
    if (!secreto) return;
    const t = window.setTimeout(() => setSecreto(null), secreto.segundos * 1000);
    return () => window.clearTimeout(t);
  }, [secreto]);

  async function abrir() {
    setOcupado(true);
    setError('');
    try {
      const r = await salas.reveal(token, cuenta.id, clave);
      setSecreto({ valor: r.password, segundos: r.visibleSeconds });
      setClave('');
    } catch (causa) {
      setError(mensaje(causa, 'No se pudo abrir.'));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Dialogo
      abierto
      ocupado={ocupado}
      titulo={cuenta.label}
      descripcion={
        secreto
          ? `Se oculta sola en ${secreto.segundos} segundos.`
          : 'Escribe tu contraseña para ver la de esta cuenta.'
      }
      onCerrar={onCerrar}
      pie={
        secreto ? (
          <>
            <V4Button
              variant="secondary"
              onClick={() => {
                void navigator.clipboard?.writeText(secreto.valor);
                setCopiada(true);
              }}
            >
              {copiada ? 'Copiada' : 'Copiar'}
            </V4Button>
            <V4Button variant="primary" onClick={onCerrar}>
              Listo
            </V4Button>
          </>
        ) : (
          <>
            <V4Button variant="ghost" onClick={onCerrar} disabled={ocupado}>
              Cancelar
            </V4Button>
            <V4Button variant="primary" disabled={ocupado || !clave} onClick={() => void abrir()}>
              {ocupado ? 'Abriendo' : 'Ver contraseña'}
            </V4Button>
          </>
        )
      }
    >
      {secreto ? (
        <div className={s.secreto}>
          <code>{secreto.valor}</code>
          <span
            className={s.cuentaAtras}
            style={{ animationDuration: `${secreto.segundos}s` }}
            aria-hidden="true"
          />
          <p>
            Usuario <code>{cuenta.email ?? cuenta.username}</code>
          </p>
        </div>
      ) : (
        <form
          className={s.formulario}
          onSubmit={(e) => {
            e.preventDefault();
            if (clave && !ocupado) void abrir();
          }}
        >
          <label className={panel.campo}>
            <span>Tu contraseña</span>
            <input
              type="password"
              autoComplete="current-password"
              autoFocus
              value={clave}
              onChange={(e) => setClave(e.target.value)}
            />
          </label>
          {error ? <Aviso tono="malo">{error}</Aviso> : null}
        </form>
      )}
    </Dialogo>
  );
}

const TIPOS = Object.keys(TYPE_LABEL) as AccountType[];

function AltaMasiva({
  token,
  cliente,
  onCerrar,
  onListo,
}: {
  token: string;
  cliente: ClientDetail;
  onCerrar: () => void;
  onListo: () => void;
}) {
  const [texto, setTexto] = useState('');
  const [plan, setPlan] = useState<PlannedAccount[] | null>(null);
  const [origen, setOrigen] = useState<'ia' | 'reglas' | null>(null);
  const [eventos, setEventos] = useState<string[]>([]);
  const [promotor, setPromotor] = useState('');
  const [creadas, setCreadas] = useState<
    { id: string; label: string; email: string; password: string | null }[] | null
  >(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const proximos = cliente.events.slice(0, 12);

  async function preparar() {
    setOcupado(true);
    setError('');
    try {
      const r = await salas.preview(token, cliente.id, texto);
      setPlan(r.accounts);
      setOrigen(r.source);
    } catch (causa) {
      setError(mensaje(causa, 'No se pudo preparar.'));
    } finally {
      setOcupado(false);
    }
  }

  async function confirmar() {
    if (!plan?.length) return;
    setOcupado(true);
    setError('');
    try {
      const r = await salas.confirm(token, cliente.id, {
        accounts: plan,
        eventIds: eventos,
        ...(promotor ? { clientUserId: promotor } : {}),
      });
      setCreadas(r.created);
      onListo();
    } catch (causa) {
      setError(mensaje(causa, 'No se crearon.'));
    } finally {
      setOcupado(false);
    }
  }

  function editar(i: number, parche: Partial<PlannedAccount>) {
    setPlan((p) => p && p.map((a, j) => (j === i ? { ...a, ...parche } : a)));
  }

  const copiarTodo = () =>
    void navigator.clipboard?.writeText(
      (creadas ?? [])
        .map((c) => `${c.label}\t${c.email}\t${c.password ?? '(correo enviado)'}`)
        .join('\n')
    );

  const titulo = creadas ? 'Accesos creados' : 'Alta de sucursales y accesos';
  const descripcion = creadas
    ? 'Guarda las contraseñas ahora: después solo se ven desde la bóveda.'
    : plan
      ? `${plan.length} ${plan.length === 1 ? 'cuenta' : 'cuentas'}${origen === 'ia' ? ' preparadas con IA' : ''}. Revísalas antes de crear.`
      : 'Describe las sucursales y qué acceso lleva cada una.';

  return (
    <Dialogo
      abierto
      ocupado={ocupado}
      titulo={titulo}
      descripcion={descripcion}
      onCerrar={onCerrar}
      pie={
        creadas ? (
          <>
            <V4Button variant="secondary" onClick={copiarTodo}>
              Copiar todo
            </V4Button>
            <V4Button variant="primary" onClick={onCerrar}>
              Listo
            </V4Button>
          </>
        ) : plan ? (
          <>
            <V4Button variant="ghost" onClick={() => setPlan(null)} disabled={ocupado}>
              Volver al texto
            </V4Button>
            <V4Button
              variant="primary"
              disabled={ocupado || plan.length === 0}
              onClick={() => void confirmar()}
            >
              {ocupado
                ? 'Creando'
                : `Crear ${plan.length} ${plan.length === 1 ? 'cuenta' : 'cuentas'}`}
            </V4Button>
          </>
        ) : (
          <>
            <V4Button variant="ghost" onClick={onCerrar} disabled={ocupado}>
              Cancelar
            </V4Button>
            <V4Button
              variant="primary"
              disabled={ocupado || texto.trim().length < 3}
              onClick={() => void preparar()}
            >
              {ocupado ? 'Preparando' : 'Preparar'}
            </V4Button>
          </>
        )
      }
    >
      {creadas ? (
        <ul className={s.creadas}>
          {creadas.map((c) => (
            <li key={c.id}>
              <strong>{c.label}</strong>
              <code>{c.password ?? 'Correo enviado'}</code>
              <span>{c.email}</span>
            </li>
          ))}
        </ul>
      ) : plan ? (
        <div className={s.formulario}>
          <ul className={s.plan}>
            {plan.map((a, i) => (
              <li key={i}>
                <input
                  value={a.label}
                  aria-label="Nombre"
                  onChange={(e) => editar(i, { label: e.target.value })}
                />
                <select
                  value={a.type}
                  aria-label="Tipo"
                  onChange={(e) => editar(i, { type: e.target.value as AccountType })}
                >
                  {TIPOS.map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABEL[t]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className={s.quitar}
                  aria-label={`Quitar ${a.label}`}
                  onClick={() => setPlan((p) => p && p.filter((_, j) => j !== i))}
                >
                  <V4Icon name="x" size={16} />
                </button>
              </li>
            ))}
          </ul>
          {proximos.length > 0 ? (
            <fieldset className={s.grupo}>
              <legend>Sumar a la sala de</legend>
              <span className={s.opciones}>
                {proximos.map((ev) => {
                  const puesto = eventos.includes(ev.id);
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      className={s.opcion}
                      aria-pressed={puesto}
                      onClick={() =>
                        setEventos((x) => (puesto ? x.filter((y) => y !== ev.id) : [...x, ev.id]))
                      }
                    >
                      {ev.title}
                    </button>
                  );
                })}
              </span>
            </fieldset>
          ) : null}
          {cliente.promoters.length > 0 ? (
            <label className={panel.campo}>
              <span>Promotor</span>
              <select value={promotor} onChange={(e) => setPromotor(e.target.value)}>
                <option value="">Ninguno</option>
                {cliente.promoters.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {error ? <Aviso tono="malo">{error}</Aviso> : null}
        </div>
      ) : (
        <div className={s.formulario}>
          <label className={panel.campo}>
            <span>Describe o pega la lista</span>
            <textarea
              autoFocus
              rows={6}
              value={texto}
              maxLength={6000}
              placeholder="12 sucursales en Puebla, cada una con taquilla y dos de puerta"
              onChange={(e) => setTexto(e.target.value)}
            />
          </label>
          {error ? <Aviso tono="malo">{error}</Aviso> : null}
        </div>
      )}
    </Dialogo>
  );
}
