import { adminApi } from '@/lib/api';

/** Salas por evento y accesos del cliente (docs/SALAS-Y-ACCESOS.md). El servidor filtra; aquí solo se pinta. */

export type Circle = 'DIRECCION' | 'CUENTA' | 'CLIENTE' | 'CAMPO';
export type Share = 'EQUIPO' | 'CLIENTE' | 'CAMPO' | 'TODOS';
export type Priority = 'BAJA' | 'NORMAL' | 'ALTA' | 'URGENTE';
export type Status = 'ABIERTO' | 'EN_ATENCION' | 'RESUELTO';
export type Topic = 'AVANCE' | 'INCIDENCIA' | 'PREGUNTA' | 'PAGOS' | 'ACCESO' | 'AVISO';

export type ThreadCard = {
  id: string;
  title: string;
  topic: Topic;
  priority: Priority;
  status: Status;
  creatorCircle: Circle;
  createdBy: string | null;
  mine: boolean;
  circles?: Circle[];
  private: boolean;
  share?: Share | null;
  allowReplies: boolean;
  assigneeId: string | null;
  assignee: string | null;
  aiSummary: string | null;
  protocolKey: string | null;
  lastMessageAt: string;
  createdAt: string;
  waitingOnYou: boolean;
  canPost: boolean;
};

export type Room = {
  room: { id: string; eventId: string };
  event: { id: string; title: string; startsAt: string | null; venue: string | null };
  me: { circle: Circle; canStartThreads: boolean; canManage: boolean; shareChoices: Share[] };
  brief: {
    open: number;
    urgent: number;
    waitingOnYou: number;
    assignedToYou: number;
    resolved: number;
  };
  threads: ThreadCard[];
  protocols: { key: string; title: string }[];
};

export type Message = {
  id: string;
  kind: 'USER' | 'SYSTEM' | 'AI';
  body: string;
  internal: boolean;
  authorId: string | null;
  author: string | null;
  authorCircle: Circle | null;
  mine: boolean;
  createdAt: string;
};

export type Thread = ThreadCard & {
  event: { id: string; title: string };
  protocol: {
    key: string;
    title: string;
    steps: { key: string; label: string; done: boolean }[];
  } | null;
  messages: Message[];
  me: {
    circle: Circle;
    canPost: boolean;
    canPostInternal: boolean;
    canManage: boolean;
    canSetStatus: boolean;
  };
  assignable: { id: string; name: string }[];
};

export type InboxItem = ThreadCard & { eventId: string; eventTitle: string; reason: string };

export type Client = {
  id: string;
  name: string;
  type: string;
  city: string | null;
  logoUrl: string | null;
  accounts: number;
  disabled: number;
  events: number;
  openThreads: number;
};

export type ClientDetail = Omit<Client, 'accounts' | 'disabled' | 'events' | 'openThreads'> & {
  slug: string;
  events: {
    id: string;
    title: string;
    startsAt: string | null;
    status: string;
    venue: string | null;
    openThreads: number;
    lastActivityAt: string | null;
  }[];
  promoters: { id: string; name: string; email: string }[];
};

export type AccountType =
  | 'SUCURSAL'
  | 'PUNTO_DE_VENTA'
  | 'TAQUILLA'
  | 'PUERTA'
  | 'STAFF'
  | 'ADMIN_CLIENTE';

export type Account = {
  id: string;
  label: string;
  type: AccountType;
  kind: 'PUNTO' | 'PERSONA';
  branch: string | null;
  username: string;
  email: string | null;
  role: string | null;
  active: boolean;
  lastLogin: string | null;
  recoveryEmail: string | null;
  inVault: boolean;
  passwordChangedAt: string | null;
  createdAt: string;
};

export type PlannedAccount = {
  label: string;
  type: AccountType;
  kind: 'PUNTO' | 'PERSONA';
  role: string;
  branch: string | null;
  username: string;
  email: string | null;
};

const json = (body: unknown) => ({ body: JSON.stringify(body) });

export const salas = {
  inbox: (t: string) => adminApi<{ items: InboxItem[]; total: number }>('/client-hub/inbox', t),
  room: (t: string, eventId: string) => adminApi<Room>(`/client-hub/events/${eventId}/room`, t),
  thread: (t: string, id: string) => adminApi<Thread>(`/client-hub/threads/${id}`, t),
  open: (
    t: string,
    eventId: string,
    body: { body: string; title?: string; share?: Share; allowReplies?: boolean }
  ) =>
    adminApi<Thread>(`/client-hub/events/${eventId}/room/threads`, t, {
      method: 'POST',
      ...json(body),
    }),
  post: (t: string, id: string, body: { body: string; internal?: boolean }) =>
    adminApi<Thread>(`/client-hub/threads/${id}/messages`, t, { method: 'POST', ...json(body) }),
  update: (t: string, id: string, body: Record<string, unknown>) =>
    adminApi<Thread>(`/client-hub/threads/${id}`, t, { method: 'PATCH', ...json(body) }),
  protocol: (t: string, id: string, protocolKey: string | null) =>
    adminApi<Thread>(`/client-hub/threads/${id}/protocol`, t, {
      method: 'POST',
      ...json({ protocolKey }),
    }),
  step: (t: string, id: string, step: string, done: boolean) =>
    adminApi<Thread>(`/client-hub/threads/${id}/protocol/${step}`, t, {
      method: 'PATCH',
      ...json({ done }),
    }),
  summarize: (t: string, id: string) =>
    adminApi<{ summary: string }>(`/client-hub/threads/${id}/summary`, t, { method: 'POST' }),

  clients: (t: string) => adminApi<Client[]>('/client-hub/clients', t),
  client: (t: string, orgId: string) => adminApi<ClientDetail>(`/client-hub/clients/${orgId}`, t),
  accounts: (t: string, orgId: string) =>
    adminApi<Account[]>(`/client-hub/clients/${orgId}/accounts`, t),
  myAccounts: (t: string) => adminApi<Account[]>('/client-hub/accounts/mine', t),
  preview: (t: string, orgId: string, text: string) =>
    adminApi<{ accounts: PlannedAccount[]; source: 'ia' | 'reglas'; vaultReady: boolean }>(
      `/client-hub/clients/${orgId}/accounts/preview`,
      t,
      { method: 'POST', ...json({ text }) }
    ),
  confirm: (
    t: string,
    orgId: string,
    body: { accounts: PlannedAccount[]; eventIds?: string[]; clientUserId?: string }
  ) =>
    adminApi<{
      created: {
        id: string;
        label: string;
        username: string;
        email: string;
        kind: string;
        password: string | null;
      }[];
    }>(`/client-hub/clients/${orgId}/accounts`, t, { method: 'POST', ...json(body) }),
  setActive: (t: string, id: string, active: boolean) =>
    adminApi<{ id: string; active: boolean }>(`/client-hub/accounts/${id}`, t, {
      method: 'PATCH',
      ...json({ active }),
    }),
  reveal: (t: string, id: string, adminPassword: string) =>
    adminApi<{ password: string; visibleSeconds: number }>(`/client-hub/accounts/${id}/reveal`, t, {
      method: 'POST',
      ...json({ adminPassword }),
    }),
  resetPassword: (t: string, id: string) =>
    adminApi<{ sent: boolean; password: string | null }>(`/client-hub/accounts/${id}/password`, t, {
      method: 'POST',
      ...json({}),
    }),
};

export const CIRCLE_LABEL: Record<Circle, string> = {
  DIRECCION: 'Dirección',
  CUENTA: 'Black Ticket',
  CLIENTE: 'Cliente',
  CAMPO: 'Campo',
};

export const SHARE_LABEL: Record<Share, string> = {
  EQUIPO: 'Solo equipo',
  CLIENTE: 'Con el cliente',
  CAMPO: 'Con campo',
  TODOS: 'Con todos',
};

export const PRIORITY_LABEL: Record<Priority, string> = {
  URGENTE: 'Urgente',
  ALTA: 'Alta',
  NORMAL: 'Normal',
  BAJA: 'Baja',
};

export const STATUS_LABEL: Record<Status, string> = {
  ABIERTO: 'Abierto',
  EN_ATENCION: 'En atención',
  RESUELTO: 'Resuelto',
};

export const TOPIC_LABEL: Record<Topic, string> = {
  AVANCE: 'Avance',
  INCIDENCIA: 'Incidencia',
  PREGUNTA: 'Pregunta',
  PAGOS: 'Pagos',
  ACCESO: 'Acceso',
  AVISO: 'Aviso',
};

export const TYPE_LABEL: Record<AccountType, string> = {
  SUCURSAL: 'Sucursal',
  PUNTO_DE_VENTA: 'Punto de venta',
  TAQUILLA: 'Taquilla',
  PUERTA: 'Puerta',
  STAFF: 'Staff',
  ADMIN_CLIENTE: 'Administrador',
};

export const REASON_LABEL: Record<string, string> = {
  TE_ESCRIBIERON: 'Te escribieron',
  ASIGNADO: 'Asignado a ti',
  SIN_RESPONSABLE: 'Sin responsable',
  TE_RESPONDIERON: 'Te respondieron',
  AVISO: 'Aviso',
  URGENTE: 'Urgente',
};

const rtf = new Intl.RelativeTimeFormat('es-MX', { numeric: 'auto' });

/** «hace 5 min», «ayer», o la fecha corta. */
export function ago(iso: string): string {
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return 'ahora';
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 172800) return rtf.format(Math.round(diff / 86400), 'day');
  return new Date(iso).toLocaleDateString('es-MX', {
    day: 'numeric',
    month: 'short',
    timeZone: 'America/Mexico_City',
  });
}

export function time(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-MX', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/Mexico_City',
  });
}
