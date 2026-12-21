'use client';

import { Suspense, useEffect, useState } from 'react';
import { USER_ROLE_VALUES, type UserRoleValue } from '@boletera/shared';
import { Modal, TicketButton, TicketState } from '@boletera/ui';
import { ApiError, adminApi, decodeToken } from '@/lib/api';
import {
  CAPABILITY_LABELS,
  INVITABLE_ROLES,
  capabilitiesFor,
  hasCapability,
  isKnownRole,
} from '@/lib/permissions';
import { actionMessage } from '@/lib/user-message';
import { useSession } from '../events/_shared/api-state';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { SheetSelect } from '../events/_ticket/controls';
import frame from '../events/_ticket/frame.module.scss';
import { asRecord, readString } from '../events/_ticket/read';
import { InviteMemberModal, type InvitePayload } from './_components/InviteMemberModal';
import styles from './staff.module.scss';

/** Nombres de `UserRole`. No añade roles. */
const ROLE_NAME: Record<UserRoleValue, string> = {
  CUSTOMER: 'Cliente',
  PROMOTER: 'Promotor',
  VENUE_MANAGER: 'Gestor de recinto',
  ARTIST: 'Artista',
  ADMIN: 'Administrador',
  SUPER_ADMIN: 'Super administrador',
  TAQUILLA: 'Taquilla',
  TAQUILLA_SUPERVISOR: 'Supervisor de taquilla',
  TAQUILLA_ADMIN: 'Admin de taquilla',
  SCANNER: 'Escáner',
  FINANCE: 'Finanzas',
  MARKETING: 'Marketing',
  SUPPORT: 'Soporte',
  AUDITOR: 'Auditor',
  AFFILIATE: 'Afiliado',
};

const INVITE = new Set<string>(INVITABLE_ROLES);

/**
 * Espejo de `ROLE_RANK` en apps/api/src/modules/organization/team-role.ts.
 * El API responde 403 a lo que esta tabla no ofrece: nadie concede por encima
 * de su rango, nadie toca a alguien de su rango o mayor, solo SUPER_ADMIN
 * concede o toca SUPER_ADMIN, y nadie se cambia su propio rol.
 */
const ROLE_RANK: Record<UserRoleValue, number> = {
  CUSTOMER: 0,
  AFFILIATE: 1,
  SCANNER: 1,
  TAQUILLA: 2,
  ARTIST: 2,
  SUPPORT: 2,
  TAQUILLA_SUPERVISOR: 3,
  TAQUILLA_ADMIN: 3,
  MARKETING: 3,
  AUDITOR: 3,
  VENUE_MANAGER: 3,
  FINANCE: 4,
  PROMOTER: 4,
  ADMIN: 5,
  SUPER_ADMIN: 6,
};

function rankOf(role: string | null | undefined): number {
  return role && role in ROLE_RANK ? ROLE_RANK[role as UserRoleValue] : 0;
}

function grantableOptions(actorRole: string | null) {
  const isSuper = actorRole === 'SUPER_ADMIN';
  return USER_ROLE_VALUES.filter(
    (role) => isSuper || (role !== 'SUPER_ADMIN' && rankOf(role) <= rankOf(actorRole))
  ).map((role) => ({ value: role, label: ROLE_NAME[role] }));
}

function canModify(actorRole: string | null, actorId: string | null, person: Person): boolean {
  if (actorId && actorId === person.id) return false;
  if (actorRole === 'SUPER_ADMIN') return true;
  if (person.role === 'SUPER_ADMIN') return false;
  return rankOf(person.role) < rankOf(actorRole);
}

type Person = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  /** `false` = dado de baja: no puede entrar, pero su cuenta y su historial se conservan. */
  active: boolean;
};

function isCatalogRole(role: string): role is UserRoleValue {
  return (USER_ROLE_VALUES as readonly string[]).includes(role);
}

function roleName(role: string): string {
  return isCatalogRole(role) ? ROLE_NAME[role] : role;
}

/**
 * Un correo se lee de una pieza. Usuario y «@dominio» van en renglones propios que no se parten ni se cortan: si el
 * correo no cabe en una línea, el salto cae en el @, nunca en medio de un nombre. El correo completo queda en el
 * texto y en `title`.
 */
function EmailText({ email }: { email: string }) {
  const at = email.lastIndexOf('@');
  const parts = at > 0 ? [email.slice(0, at), email.slice(at)] : [email];
  return (
    <p className={styles.mail} title={email}>
      {/* Escritorio: el correo entero en un renglón. Teléfono y tablet: partido en el @. */}
      <span className={styles.mailWhole}>{email}</span>
      {parts.map((part) => (
        <span key={part} className={styles.mailPart}>
          {part}
        </span>
      ))}
    </p>
  );
}

function readPeople(payload: unknown): Person[] {
  if (!Array.isArray(payload)) return [];
  return payload.flatMap((row) => {
    const record = asRecord(row);
    const id = readString(record.id);
    const email = readString(record.email);
    const firstName = readString(record.firstName);
    const lastName = readString(record.lastName);
    const role = readString(record.role);
    if (!id || !email || !firstName || !lastName || !role) return [];
    return [{ id, email, firstName, lastName, role, active: record.active !== false }];
  });
}

export function EquipoPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <EquipoBody />
      </AdminFrame>
    </Suspense>
  );
}

function EquipoBody() {
  const session = useSession();
  // SUPER_ADMIN tiene todas las capacidades. ADMIN es quien ya tiene `org.manage`.
  const canAssign = session.status !== 'loading' && hasCapability(session.role, 'org.manage');
  const [people, setPeople] = useState<Person[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [, setLoadingPeople] = useState(false);
  const [peopleError, setPeopleError] = useState<string | null>(null);
  const [, setCustomersHidden] = useState(0);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  // «Invitar» es la acción principal de Equipo; el formulario existía pero no estaba conectado (revisión r9).
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviting, setInviting] = useState(false);
  // Dar de baja / reactivar: pide confirmación y deja la cuenta intacta (el API solo apaga `active`).
  const [bajaTarget, setBajaTarget] = useState<{ person: Person; next: boolean } | null>(null);
  const [bajaBusy, setBajaBusy] = useState(false);
  const [bajaError, setBajaError] = useState<string | null>(null);
  const token = session.token;
  const orgId = session.orgId;
  const actorId = token ? (decodeToken(token)?.sub ?? null) : null;
  const roleOptions = grantableOptions(session.role);
  const menu = USER_ROLE_VALUES.filter((role) => isKnownRole(role) && role !== 'CUSTOMER');

  useEffect(() => {
    if (!canAssign || !token || !orgId) {
      setPeople(null);
      setDrafts({});
      setLoadingPeople(false);
      return;
    }
    let alive = true;
    setLoadingPeople(true);
    setPeopleError(null);
    adminApi<unknown>(`/organization/${orgId}/team`, token)
      .then((payload) => {
        if (!alive) return;
        // Los compradores no son equipo: mezclarlos alargaba la lista y confundía (revisión r8, 20-12-2026).
        const all = readPeople(payload);
        const next = all.filter((person) => person.role !== 'CUSTOMER');
        setCustomersHidden(all.length - next.length);
        setPeople(next);
        setDrafts(Object.fromEntries(next.map((person) => [person.id, person.role])));
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        setPeople(null);
        setPeopleError(
          cause instanceof ApiError ? cause.userMessage : 'No se pudo leer el personal.'
        );
      })
      .finally(() => {
        if (alive) setLoadingPeople(false);
      });
    return () => {
      alive = false;
    };
  }, [canAssign, token, orgId, nonce]);

  const changed = (people ?? []).filter(
    (person) => isCatalogRole(drafts[person.id] ?? '') && drafts[person.id] !== person.role
  );

  async function save() {
    if (!token || !orgId || changed.length === 0 || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      for (const person of changed) {
        await adminApi(`/organization/${orgId}/team/${person.id}`, token, {
          method: 'PATCH',
          body: JSON.stringify({ role: drafts[person.id] }),
        });
      }
      setNotice(
        changed
          .map(
            (person) =>
              `${person.firstName} ${person.lastName}: ${roleName(drafts[person.id] ?? '')}`
          )
          .join(' · ')
      );
      setNonce((current) => current + 1);
    } catch (cause) {
      setSaveError(
        cause instanceof ApiError ? cause.userMessage : 'No se guardó. Revisa la conexión.'
      );
      setNonce((current) => current + 1);
    } finally {
      setSaving(false);
    }
  }

  async function invite(payload: InvitePayload) {
    if (!token || !orgId) throw new Error('Tu sesión no tiene organización.');
    setInviting(true);
    try {
      await adminApi(`/organization/${orgId}/team`, token, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setInviteOpen(false);
      setNotice(`${payload.firstName} ${payload.lastName} ya es parte del equipo.`);
      setNonce((current) => current + 1);
    } catch (cause) {
      // El API contesta 409 solo cuando el correo ya tiene cuenta: el texto genérico decía «Alguien más cambió esto».
      throw new Error(
        cause instanceof ApiError && cause.status === 409
          ? 'Ese correo ya tiene una cuenta. Usa otro correo.'
          : cause instanceof ApiError
            ? actionMessage(cause, 'No se pudo crear la cuenta.')
            : 'No se pudo crear la cuenta. Revisa la conexión.'
      );
    } finally {
      setInviting(false);
    }
  }

  async function confirmBaja() {
    if (!token || !orgId || !bajaTarget || bajaBusy) return;
    const { person, next } = bajaTarget;
    setBajaBusy(true);
    setBajaError(null);
    try {
      await adminApi(`/organization/${orgId}/team/${person.id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ active: next }),
      });
      setBajaTarget(null);
      setNotice(
        next
          ? `${person.firstName} ${person.lastName} se reactivó.`
          : `${person.firstName} ${person.lastName} ya no puede entrar. Su cuenta se conserva.`
      );
      setNonce((current) => current + 1);
    } catch (cause) {
      setBajaError(actionMessage(cause, 'No se pudo cambiar. Revisa la conexión.'));
    } finally {
      setBajaBusy(false);
    }
  }

  return (
    <section>
      <header className={`${frame.sectionHead} ${styles.teamHead}`}>
        <h1 className={frame.sectionTitle}>Equipo</h1>
        {canAssign && orgId ? (
          <button
            type="button"
            className={`${frame.goldLink} ${styles.inviteBtn}`}
            onClick={() => setInviteOpen(true)}
          >
            Invitar
          </button>
        ) : null}
        {/* El renglón existe desde el inicio para que la página no brinque al llegar el conteo. */}
        <p className={frame.quiet} aria-live="polite">
          {/* Sin «1 comprador no se muestra»: era jerga (revisión r15); los compradores no entran al panel. */}
          {people
            ? `${people.length} ${people.length === 1 ? 'persona' : 'personas'} con acceso al panel`
            : '\u00a0'}
        </p>
      </header>
      <div className={frame.stack}>
        {session.status === 'loading' ? (
          <div className={frame.skeleton} style={{ height: 240 }} aria-label="Cargando equipo" />
        ) : null}
        {canAssign ? (
          <>
            {session.status === 'no-org' ? (
              <p className={frame.quiet}>Tu cuenta no tiene organización asignada todavía.</p>
            ) : null}
            {peopleError ? (
              <p className={frame.danger} role="alert">
                {peopleError}
              </p>
            ) : null}
            {!people && !peopleError && session.status !== 'no-org' ? (
              <div
                className={frame.skeleton}
                style={{ height: 240 }}
                aria-label="Cargando equipo"
              />
            ) : null}
            {people && people.length === 0 ? (
              <TicketState kind="empty" align="start" title="Aún no hay nadie más en tu equipo" />
            ) : null}
            {people && people.length > 0 ? (
              <div className={`${frame.tableWrap} ${styles.tableWrapTeam}`} data-scroll-x>
                <table className={`${frame.table} ${styles.teamTable}`}>
                  <thead>
                    <tr>
                      <th scope="col">Persona</th>
                      <th scope="col">Rol</th>
                      <th scope="col">Acceso</th>
                      <th scope="col">
                        <span className={frame.srOnly}>Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {people.map((person) => {
                      const draft = drafts[person.id] ?? person.role;
                      const caps = isKnownRole(draft) ? capabilitiesFor(draft) : [];
                      const dirty = draft !== person.role;
                      const editable = canModify(session.role, actorId, person);
                      return (
                        <tr
                          key={person.id}
                          data-param={`${person.firstName} ${person.lastName}`}
                          data-baja={person.active ? undefined : 'true'}
                        >
                          <td className={styles.personCell}>
                            <span className={styles.avatar} aria-hidden="true">
                              {(person.firstName[0] ?? '') + (person.lastName[0] ?? '')}
                            </span>
                            <p className={frame.rowTitle}>
                              {person.firstName} {person.lastName}
                            </p>
                            <EmailText email={person.email} />
                          </td>
                          <td className={styles.roleCell}>
                            {editable && person.active ? (
                              <SheetSelect
                                label={`Rol de ${person.firstName} ${person.lastName}`}
                                value={isCatalogRole(draft) ? draft : ''}
                                placeholder={roleName(person.role)}
                                options={roleOptions}
                                onChange={(next) => {
                                  if (!isCatalogRole(next)) return;
                                  setDrafts((current) => ({ ...current, [person.id]: next }));
                                  setNotice(null);
                                }}
                              />
                            ) : (
                              <span
                                className={styles.roleFixed}
                                title={
                                  actorId === person.id
                                    ? 'Tu propio rol no se cambia desde aquí'
                                    : editable
                                      ? 'Reactívala para cambiar su rol'
                                      : 'Tu rol no alcanza para cambiar este rol'
                                }
                              >
                                {roleName(person.role)}
                                <svg
                                  aria-hidden="true"
                                  width="14"
                                  height="14"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                >
                                  <rect x="5" y="11" width="14" height="9" rx="2" />
                                  <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                                </svg>
                              </span>
                            )}
                          </td>
                          <td className={styles.accessCell}>
                            {!person.active ? (
                              <span className={frame.chipWarn}>De baja</span>
                            ) : dirty ? (
                              <span className={frame.chipGold}>Sin guardar</span>
                            ) : caps.length === 0 ? (
                              <span className={styles.access}>No entra al panel</span>
                            ) : (
                              <span className={styles.access}>
                                {caps.length} {caps.length === 1 ? 'permiso' : 'permisos'}
                              </span>
                            )}
                          </td>
                          <td className={styles.actionCell}>
                            {editable ? (
                              <TicketButton
                                variant="ghost"
                                aria-label={`${person.active ? 'Dar de baja a' : 'Reactivar a'} ${person.firstName} ${person.lastName}`}
                                onClick={() => {
                                  setBajaError(null);
                                  setBajaTarget({ person, next: !person.active });
                                }}
                              >
                                {person.active ? 'Dar de baja' : 'Reactivar'}
                              </TicketButton>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}
          </>
        ) : null}

        {/* La guía de roles entra cuando ya está la lista de personas: así no la empuja hacia abajo al cargar
            (capataz, salto de diseño en Equipo, 12-12-2026). */}
        {session.status !== 'loading' && (!canAssign || people || peopleError) ? (
          <details className={frame.fold}>
            <summary>Qué puede hacer cada rol</summary>
            <div className={frame.tableWrap} data-scroll-x>
              <table className={`${frame.table} ${styles.teamTable}`}>
                <thead>
                  <tr>
                    <th scope="col">Rol</th>
                    <th scope="col">Puede</th>
                  </tr>
                </thead>
                <tbody>
                  {menu.map((role) => {
                    const caps = capabilitiesFor(role);
                    return (
                      <tr key={role} data-param={ROLE_NAME[role]}>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <p className={frame.rowTitle}>{ROLE_NAME[role]}</p>
                          <p className={frame.rowMeta}>
                            {INVITE.has(role) ? 'Se puede invitar' : 'Lo asigna administración'}
                          </p>
                        </td>
                        <td className={frame.quiet}>
                          {role === 'SUPER_ADMIN'
                            ? 'Todo el panel, en todas las organizaciones.'
                            : role === 'PROMOTER'
                              ? 'Solo su evento, en su portal: ventas, zonas, aforo, entradas y reportes. Se le da acceso desde el evento, en «Promotores».'
                              : caps.length === 0
                                ? 'No entra al panel.'
                                : caps.map((cap) => CAPABILITY_LABELS[cap]).join(' · ')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </details>
        ) : null}
      </div>
      {saveError ? (
        <p className={frame.danger} role="alert">
          {saveError}
        </p>
      ) : null}
      {canAssign && people ? (
        <div
          className={`${frame.saveBar} ${styles.teamSave}`}
          data-dirty={changed.length > 0 ? 'true' : 'false'}
          data-idle={changed.length === 0 && !notice ? 'true' : undefined}
        >
          <p className={frame.quiet} aria-live="polite">
            {changed.length > 0
              ? `${changed.length} ${changed.length === 1 ? 'cambio' : 'cambios'} sin guardar`
              : (notice ?? 'Cambia un rol para guardar')}
          </p>
          <TicketButton disabled={changed.length === 0 || saving} onClick={() => void save()}>
            {saving ? 'Guardando' : 'Guardar cambios'}
          </TicketButton>
        </div>
      ) : null}
      <Modal
        open={bajaTarget !== null}
        onClose={() => (bajaBusy ? undefined : setBajaTarget(null))}
        title={bajaTarget?.next ? 'Reactivar cuenta' : 'Dar de baja'}
        description={
          bajaTarget
            ? bajaTarget.next
              ? `${bajaTarget.person.firstName} ${bajaTarget.person.lastName} volverá a entrar con su rol de siempre.`
              : `${bajaTarget.person.firstName} ${bajaTarget.person.lastName} ya no podrá entrar al panel ni a las apps. Sus ventas y su historial se conservan y puedes reactivarla cuando quieras.`
            : undefined
        }
        size="md"
        className={styles.bajaDialog}
        dismissible={!bajaBusy}
        footer={
          <div className={styles.modalFooter}>
            <TicketButton variant="ghost" disabled={bajaBusy} onClick={() => setBajaTarget(null)}>
              Cancelar
            </TicketButton>
            <TicketButton
              variant={bajaTarget?.next ? 'primary' : 'danger'}
              disabled={bajaBusy}
              onClick={() => void confirmBaja()}
            >
              {bajaBusy ? 'Guardando' : bajaTarget?.next ? 'Reactivar' : 'Dar de baja'}
            </TicketButton>
          </div>
        }
      >
        {bajaError ? (
          <p className={styles.formError} role="alert">
            {bajaError}
          </p>
        ) : null}
      </Modal>
      <InviteMemberModal
        open={inviteOpen}
        busy={inviting}
        onClose={() => setInviteOpen(false)}
        onSubmit={invite}
      />
    </section>
  );
}
