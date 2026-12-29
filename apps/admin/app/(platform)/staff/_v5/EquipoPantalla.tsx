'use client';

import { Suspense, useState, type FormEvent } from 'react';
import { USER_ROLE_VALUES } from '@boletera/shared';
import { V4Button, V4Icon, V4State, V4Tag } from '@boletera/ui';
import { ApiError, adminApi, decodeToken } from '@/lib/api';
import {
  CAPABILITY_LABELS,
  INVITABLE_ROLES,
  capabilitiesFor,
  hasCapability,
  isKnownRole,
} from '@/lib/permissions';
import { actionMessage } from '@/lib/user-message';
import { haceCuanto } from '@/lib/sistema-hoy';
import { useSession } from '../../events/_shared/api-state';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import { ListaCabecera } from '../../_listas/ListaCabecera';
import { Pantalla, useCarga } from '../../_listas/Pantalla';
import { MenuFila } from '../../_listas/MenuFila';
import {
  Aviso,
  Buscador,
  Dialogo,
  Persona as PersonaVista,
  Tarjeta,
  panel,
} from '../../_listas/Panel';
import { TEAM_ROLES } from '../_lib/roles';
import { INITIAL_INVITE, type InviteForm } from '../_lib/types';
import {
  cambiosDeRol,
  esRolDelCatalogo,
  filtrarPersonas,
  leerPersonas,
  ordenarPersonas,
  AREA_DE_ROL,
  motivoSinCambio,
  nombreCompleto,
  nombreRol,
  permisosTexto,
  puedeModificar,
  resumenCambios,
  rolesQueSePuedenDar,
  textoConteo,
  textoConteoNuevo,
  type Persona,
} from './equipo';
import { usePanelNuevo } from '../../../sistema/_panel/contexto';
import s from './equipo.module.scss';

const SE_INVITA = new Set<string>(INVITABLE_ROLES);

export function EquipoPantalla() {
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
  // El gerente de recinto consulta quién está; invitar, cambiar roles y dar de baja es de la administración.
  const permiso = sesion.status !== 'loading' && hasCapability(sesion.role, 'team.view');
  const { datos, error, cargando, reintentar } = useCarga<Persona[]>(
    sesion,
    permiso,
    async (token, orgId) =>
      leerPersonas(await adminApi<unknown>(`/organization/${orgId}/team`, token))
  );
  return (
    <Pantalla
      etiqueta="Equipo"
      titulo="Equipo"
      sesion={sesion}
      permiso={permiso}
      error={error}
      cargando={cargando && !datos}
      onReintentar={reintentar}
    >
      {datos ? (
        <Contenido
          personas={datos}
          token={sesion.token ?? ''}
          orgId={sesion.orgId ?? ''}
          rol={sesion.role ?? null}
          onRecargar={reintentar}
        />
      ) : null}
    </Pantalla>
  );
}

function Contenido({
  personas,
  token,
  orgId,
  rol,
  onRecargar,
}: {
  personas: Persona[];
  token: string;
  orgId: string;
  rol: string | null;
  onRecargar: () => void;
}) {
  const yo = decodeToken(token)?.sub ?? null;
  const administra = hasCapability(rol, 'org.manage');
  const roles = rolesQueSePuedenDar(rol);
  const [borrador, setBorrador] = useState<Record<string, string>>(() =>
    Object.fromEntries(personas.map((p) => [p.id, p.rol]))
  );
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [errorGuardar, setErrorGuardar] = useState<string | null>(null);
  const [invitando, setInvitando] = useState(false);
  const [confirmaRoles, setConfirmaRoles] = useState(false);
  // Panel nuevo: el rol se lee; se cambia a propósito desde el menú del renglón.
  const [eligeRol, setEligeRol] = useState<string | null>(null);
  const [abrirInvitar, setAbrirInvitar] = useState(false);
  const [baja, setBaja] = useState<{ persona: Persona; activar: boolean } | null>(null);
  const [bajaOcupada, setBajaOcupada] = useState(false);
  const [errorBaja, setErrorBaja] = useState<string | null>(null);
  const nuevo = usePanelNuevo();
  const [busca, setBusca] = useState('');
  const cambios = cambiosDeRol(personas, borrador);
  const visibles = filtrarPersonas(nuevo ? ordenarPersonas(personas) : personas, busca);

  /** Se arrepintió: todo vuelve al rol guardado. Con el panel apagado los cambios se quedan esperando «Guardar». */
  function cancelarRoles() {
    setConfirmaRoles(false);
    if (nuevo) setBorrador(Object.fromEntries(personas.map((p) => [p.id, p.rol])));
  }

  async function guardar() {
    if (!orgId || cambios.length === 0 || guardando) return;
    setGuardando(true);
    setErrorGuardar(null);
    try {
      for (const p of cambios) {
        await adminApi(`/organization/${orgId}/team/${p.id}`, token, {
          method: 'PATCH',
          body: JSON.stringify({ role: borrador[p.id] }),
        });
      }
      setAviso(resumenCambios(cambios, borrador));
    } catch (causa) {
      setErrorGuardar(
        causa instanceof ApiError ? causa.userMessage : 'No se guardó. Revisa la conexión.'
      );
    } finally {
      setGuardando(false);
      setConfirmaRoles(false);
      onRecargar();
    }
  }

  async function invitar(datos: InviteForm) {
    setInvitando(true);
    try {
      await adminApi(`/organization/${orgId}/team`, token, {
        method: 'POST',
        body: JSON.stringify(datos),
      });
      setAbrirInvitar(false);
      setAviso(`${datos.firstName} ${datos.lastName} ya es parte del equipo.`);
      onRecargar();
    } catch (causa) {
      // La API contesta 409 solo cuando el correo ya tiene cuenta.
      throw new Error(
        causa instanceof ApiError && causa.status === 409
          ? 'Ese correo ya tiene una cuenta. Usa otro correo.'
          : causa instanceof ApiError
            ? actionMessage(causa, 'No se pudo crear la cuenta.')
            : 'No se pudo crear la cuenta. Revisa la conexión.'
      );
    } finally {
      setInvitando(false);
    }
  }

  async function confirmarBaja() {
    if (!baja || bajaOcupada) return;
    setBajaOcupada(true);
    setErrorBaja(null);
    try {
      await adminApi(`/organization/${orgId}/team/${baja.persona.id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ active: baja.activar }),
      });
      setAviso(
        baja.activar
          ? `${nombreCompleto(baja.persona)} se reactivó.`
          : `${nombreCompleto(baja.persona)} ya no puede entrar. Su cuenta se conserva.`
      );
      setBaja(null);
      onRecargar();
    } catch (causa) {
      setErrorBaja(actionMessage(causa, 'No se pudo cambiar. Revisa la conexión.'));
    } finally {
      setBajaOcupada(false);
    }
  }

  const guiaRoles = USER_ROLE_VALUES.filter((r) => isKnownRole(r) && r !== 'CUSTOMER');

  return (
    <div className={panel.pila}>
      <ListaCabecera
        titulo="Equipo"
        subtitulo={
          nuevo
            ? textoConteoNuevo(personas, (r) => isKnownRole(r) && capabilitiesFor(r).length > 0)
            : textoConteo(personas.length)
        }
        accion={
          administra ? (
            <V4Button variant="primary" onClick={() => setAbrirInvitar(true)}>
              <V4Icon name="plus" size={18} />
              Invitar
            </V4Button>
          ) : undefined
        }
      />
      {errorGuardar ? <Aviso tono="malo">{errorGuardar}</Aviso> : null}
      {nuevo && personas.length > 8 ? (
        <Buscador
          valor={busca}
          onChange={setBusca}
          etiqueta="Buscar en el equipo"
          placeholder="Nombre, correo o rol"
        />
      ) : null}

      <Tarjeta plana etiqueta="Personas del equipo">
        {personas.length === 0 ? (
          <V4State icon="users" title="Aún no hay nadie más en tu equipo">
            Invita a quien vaya a vender en taquilla, escanear boletos o administrar.
          </V4State>
        ) : (
          <>
            <table className={`${panel.tabla} ${s.equipo}`}>
              <thead>
                <tr>
                  <th scope="col">Persona</th>
                  <th scope="col">Rol</th>
                  <th scope="col">{nuevo ? 'Último acceso' : 'Acceso'}</th>
                  <th scope="col">
                    <span className={s.soloLector}>Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((p) => {
                  const actual = borrador[p.id] ?? p.rol;
                  const caps = isKnownRole(actual) ? capabilitiesFor(actual) : [];
                  const sucio = actual !== p.rol;
                  const editable = administra && puedeModificar(rol, yo, p);
                  const nombre = nombreCompleto(p);
                  return (
                    <tr
                      key={p.id}
                      data-baja={p.activa ? undefined : 'true'}
                      data-area={AREA_DE_ROL[p.rol]}
                    >
                      <td className={s.celdaPersona}>
                        <PersonaVista nombre={nombre} apoyo={p.email} />
                      </td>
                      <td className={s.celdaRol} data-etiqueta="Rol">
                        {editable && p.activa && nuevo && !sucio && eligeRol !== p.id ? (
                          <span className={s.rolTexto}>{nombreRol(p.rol)}</span>
                        ) : editable && p.activa ? (
                          <select
                            autoFocus={nuevo && eligeRol === p.id}
                            className={panel.selector}
                            aria-label={`Rol de ${nombre}`}
                            value={esRolDelCatalogo(actual) ? actual : ''}
                            onChange={(e) => {
                              setBorrador((b) => ({ ...b, [p.id]: e.target.value }));
                              setEligeRol(null);
                              // Panel nuevo: se confirma en el momento, sin buscar «Guardar» al fondo.
                              if (nuevo) setConfirmaRoles(e.target.value !== p.rol);
                              setAviso(null);
                            }}
                          >
                            {!esRolDelCatalogo(actual) ? (
                              <option value="">{nombreRol(p.rol)}</option>
                            ) : null}
                            {roles.map((r) => (
                              <option key={r.value} value={r.value}>
                                {r.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className={panel.fijo} title={motivoSinCambio(rol, yo, p)}>
                            {nombreRol(p.rol)}
                            <V4Icon name="lock-simple" size={14} />
                          </span>
                        )}
                      </td>
                      <td className={s.celdaAcceso} data-etiqueta="Acceso">
                        {!p.activa ? (
                          <V4Tag tone="warn">De baja</V4Tag>
                        ) : sucio ? (
                          <V4Tag tone="gold">Sin guardar</V4Tag>
                        ) : (
                          <span
                            className={panel.suave}
                            title={nuevo ? permisosTexto(caps.length) : undefined}
                          >
                            {!nuevo
                              ? permisosTexto(caps.length)
                              : p.entro
                                ? conEntro(haceCuanto(p.entro))
                                : 'Sin entrar'}
                          </span>
                        )}
                      </td>
                      <td className={s.celdaAccion}>
                        {editable ? (
                          <>
                            {/* Panel nuevo: dar de baja se elige en el menú, no va suelto en cada renglón. */}
                            <div className={panel.soloEscritorio} hidden={nuevo}>
                              <button
                                type="button"
                                className={panel.accionTexto}
                                aria-label={`${p.activa ? 'Dar de baja a' : 'Reactivar a'} ${nombre}`}
                                onClick={() => {
                                  setErrorBaja(null);
                                  setBaja({ persona: p, activar: !p.activa });
                                }}
                              >
                                {p.activa ? 'Dar de baja' : 'Reactivar'}
                              </button>
                            </div>
                            <div className={nuevo ? undefined : panel.soloTel}>
                              <MenuFila
                                etiqueta={`Acciones de ${nombre}`}
                                acciones={[
                                  ...(nuevo && p.activa
                                    ? [{ texto: 'Cambiar rol', onClick: () => setEligeRol(p.id) }]
                                    : []),
                                  {
                                    texto: p.activa ? 'Dar de baja' : 'Reactivar',
                                    peligro: p.activa,
                                    onClick: () => {
                                      setErrorBaja(null);
                                      setBaja({ persona: p, activar: !p.activa });
                                    },
                                  },
                                ]}
                              />
                            </div>
                          </>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {visibles.length === 0 ? (
              <p className={s.nadie}>Nadie coincide con «{busca.trim()}».</p>
            ) : null}
            {administra && (!nuevo || cambios.length > 0 || aviso) ? (
              <div className={panel.guardaBarra} data-sucio={cambios.length > 0 ? 'true' : 'false'}>
                <p aria-live="polite">
                  {cambios.length > 0
                    ? `${cambios.length} ${cambios.length === 1 ? 'cambio' : 'cambios'} sin guardar`
                    : (aviso ?? 'Cambia un rol para guardar')}
                </p>
                <V4Button
                  variant="primary"
                  disabled={cambios.length === 0 || guardando}
                  onClick={() => (nuevo ? setConfirmaRoles(true) : void guardar())}
                >
                  {guardando ? 'Guardando' : 'Guardar cambios'}
                </V4Button>
              </div>
            ) : null}
          </>
        )}
      </Tarjeta>

      <Tarjeta plana etiqueta="Qué puede hacer cada rol" desplegable="Qué puede hacer cada rol">
        <table className={`${panel.tabla} ${s.guia}`}>
          <thead>
            <tr>
              <th scope="col">Rol</th>
              <th scope="col">Puede</th>
            </tr>
          </thead>
          <tbody>
            {guiaRoles.map((r) => {
              const caps = capabilitiesFor(r);
              return (
                <tr key={r}>
                  <td>
                    <div className={s.celdaGuiaRol}>
                      <strong>{nombreRol(r)}</strong>
                      <span>
                        {SE_INVITA.has(r) ? 'Se puede invitar' : 'Lo asigna administración'}
                      </span>
                    </div>
                  </td>
                  <td className={panel.suave} data-etiqueta="Puede">
                    {r === 'SUPER_ADMIN'
                      ? 'Todo el panel, en todas las organizaciones.'
                      : r === 'PROMOTER'
                        ? 'Solo su evento, en su portal: ventas, zonas, aforo, entradas y reportes. Se le da acceso desde el evento, en «Promotores».'
                        : caps.length === 0
                          ? 'No entra al panel.'
                          : caps.map((c) => CAPABILITY_LABELS[c]).join(' · ')}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Tarjeta>

      <FormularioInvitar
        roles={roles}
        abierto={abrirInvitar}
        ocupado={invitando}
        onCerrar={() => setAbrirInvitar(false)}
        onEnviar={invitar}
      />

      <Dialogo
        abierto={confirmaRoles && cambios.length > 0}
        ocupado={guardando}
        onCerrar={cancelarRoles}
        titulo={cambios.length === 1 ? 'Cambiar el rol' : `Cambiar ${cambios.length} roles`}
        descripcion="Lo que cada persona puede ver y hacer cambia en cuanto guardes."
        pie={
          <>
            <V4Button variant="ghost" disabled={guardando} onClick={cancelarRoles}>
              Cancelar
            </V4Button>
            <V4Button variant="primary" disabled={guardando} onClick={() => void guardar()}>
              {guardando ? 'Guardando' : 'Cambiar rol'}
            </V4Button>
          </>
        }
      >
        <ul className={s.cambios}>
          {cambios.map((p) => (
            <li key={p.id}>
              <strong>{nombreCompleto(p)}</strong>
              <span>
                {nombreRol(p.rol)} → {nombreRol(borrador[p.id] ?? '')}
              </span>
            </li>
          ))}
        </ul>
      </Dialogo>

      <Dialogo
        abierto={baja !== null}
        ocupado={bajaOcupada}
        onCerrar={() => setBaja(null)}
        titulo={baja?.activar ? 'Reactivar cuenta' : 'Dar de baja'}
        descripcion={
          baja
            ? baja.activar
              ? `${nombreCompleto(baja.persona)} volverá a entrar con su rol de siempre.`
              : `${nombreCompleto(baja.persona)} ya no podrá entrar al panel ni a las apps. Sus ventas y su historial se conservan y puedes reactivarla cuando quieras.`
            : undefined
        }
        pie={
          <>
            <V4Button variant="ghost" disabled={bajaOcupada} onClick={() => setBaja(null)}>
              Cancelar
            </V4Button>
            <V4Button
              variant={baja?.activar ? 'primary' : 'danger'}
              disabled={bajaOcupada}
              onClick={() => void confirmarBaja()}
            >
              {bajaOcupada ? 'Guardando' : baja?.activar ? 'Reactivar' : 'Dar de baja'}
            </V4Button>
          </>
        }
      >
        {errorBaja ? <Aviso tono="malo">{errorBaja}</Aviso> : null}
      </Dialogo>
    </div>
  );
}

/** En el teléfono no hay encabezado de columna y el renglón va justo: qué es esa fecha se dice al lector de pantalla. */
function conEntro(texto: string) {
  return (
    <>
      <span className={s.soloLector}>Entró </span>
      {texto}
    </>
  );
}

function FormularioInvitar({
  roles,
  abierto,
  ocupado,
  onCerrar,
  onEnviar,
}: {
  /** Los que puede dar quien invita: nadie concede por encima de su rango. */
  roles: { value: string }[];
  abierto: boolean;
  ocupado: boolean;
  onCerrar: () => void;
  onEnviar: (datos: InviteForm) => Promise<void>;
}) {
  const [form, setForm] = useState<InviteForm>(INITIAL_INVITE);
  const [error, setError] = useState<string | null>(null);

  function cerrar() {
    if (ocupado) return;
    setForm(INITIAL_INVITE);
    setError(null);
    onCerrar();
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (form.password.length < 8) {
      setError('La contraseña temporal debe tener al menos 8 caracteres.');
      return;
    }
    try {
      await onEnviar(form);
      setForm(INITIAL_INVITE);
    } catch (causa) {
      setError(causa instanceof Error ? causa.message : 'No se pudo crear la cuenta.');
    }
  }

  return (
    <Dialogo
      abierto={abierto}
      ocupado={ocupado}
      onCerrar={cerrar}
      titulo="Invitar miembro"
      descripcion="Se crea la cuenta con una contraseña temporal. Pásasela a la persona: el sistema no le manda correo."
      pie={
        <>
          <V4Button variant="ghost" disabled={ocupado} onClick={cerrar}>
            Cancelar
          </V4Button>
          <V4Button variant="primary" type="submit" form="equipo-invitar" disabled={ocupado}>
            {ocupado ? 'Creando' : 'Crear cuenta'}
          </V4Button>
        </>
      }
    >
      <form id="equipo-invitar" className={s.formulario} onSubmit={(e) => void enviar(e)}>
        <label className={panel.campo}>
          <span>Correo *</span>
          <input
            type="email"
            required
            autoComplete="email"
            autoFocus
            placeholder="nombre@empresa.com"
            value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
          />
        </label>
        <div className={panel.dosCampos}>
          <label className={panel.campo}>
            <span>Nombre *</span>
            <input
              required
              autoComplete="given-name"
              value={form.firstName}
              onChange={(e) => setForm((f) => ({ ...f, firstName: e.target.value }))}
            />
          </label>
          <label className={panel.campo}>
            <span>Apellido *</span>
            <input
              required
              autoComplete="family-name"
              value={form.lastName}
              onChange={(e) => setForm((f) => ({ ...f, lastName: e.target.value }))}
            />
          </label>
        </div>
        <div className={panel.dosCampos}>
          <label className={panel.campo}>
            <span>Rol</span>
            <select
              value={form.role}
              onChange={(e) =>
                setForm((f) => ({ ...f, role: e.target.value as InviteForm['role'] }))
              }
            >
              {TEAM_ROLES.filter((r) => roles.some((x) => x.value === r.value)).map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
            <small>{TEAM_ROLES.find((r) => r.value === form.role)?.summary}</small>
          </label>
          <label className={panel.campo}>
            <span>Contraseña temporal *</span>
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
            />
            <small>Mínimo 8 caracteres</small>
          </label>
        </div>
        <p className={s.nota}>
          Otros roles (supervisor de taquilla, finanzas, marketing…) se asignan en la lista de
          Equipo una vez creada la cuenta.
        </p>
        {error ? <Aviso tono="malo">{error}</Aviso> : null}
      </form>
    </Dialogo>
  );
}
