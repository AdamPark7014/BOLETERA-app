import {
  canChangeAudience,
  canPost,
  canPostInternal,
  canSeeMessage,
  canSeeThread,
  canSetStatus,
  canStartThread,
  Circle,
  CIRCLES,
  defaultAudience,
  defaultPermissions,
  normalizeCircles,
  RoomViewer,
  shareChoiceOf,
  SHARE_CHOICES,
  ThreadAudience,
  waitingOn,
} from './room-policy';

function viewer(circle: Circle, over: Partial<RoomViewer> = {}): RoomViewer {
  return {
    userId: `u-${circle.toLowerCase()}`,
    circle,
    ...defaultPermissions(circle),
    muted: false,
    active: true,
    ...over,
  };
}

function threadBy(creator: RoomViewer, over: Partial<ThreadAudience> = {}): ThreadAudience {
  const a = defaultAudience(creator.circle);
  return {
    createdById: creator.userId,
    creatorCircle: creator.circle,
    circles: a.circles,
    private: a.private,
    allowReplies: a.allowReplies,
    ...over,
  };
}

const ceo = viewer('DIRECCION');
const encargado = viewer('CUENTA');
const cliente = viewer('CLIENTE');
const otroCliente = viewer('CLIENTE', { userId: 'u-cliente-2' });
const sucursal = viewer('CAMPO');
const otraSucursal = viewer('CAMPO', { userId: 'u-campo-2' });

describe('room-policy · defaultAudience', () => {
  it('campo abre privado solo para Black Ticket', () => {
    expect(defaultAudience('CAMPO')).toEqual({
      circles: ['CUENTA'],
      private: true,
      allowReplies: true,
    });
  });

  it('campo no puede elegir otra audiencia aunque la pida', () => {
    expect(defaultAudience('CAMPO', 'TODOS')).toEqual(defaultAudience('CAMPO'));
  });

  it('el cliente abre para Black Ticket y su círculo, sin campo', () => {
    expect(defaultAudience('CLIENTE', 'CAMPO')).toEqual({
      circles: ['CUENTA', 'CLIENTE'],
      private: false,
      allowReplies: true,
    });
  });

  it.each([
    ['EQUIPO', ['CUENTA']],
    ['CLIENTE', ['CUENTA', 'CLIENTE']],
    ['CAMPO', ['CUENTA', 'CAMPO']],
    ['TODOS', ['CUENTA', 'CLIENTE', 'CAMPO']],
  ] as const)('Black Ticket elige %s', (choice, circles) => {
    for (const c of ['CUENTA', 'DIRECCION'] as const) {
      expect(defaultAudience(c, choice).circles).toEqual(circles);
      expect(defaultAudience(c, choice).private).toBe(false);
    }
  });

  it('Black Ticket sin elegir: solo equipo', () => {
    expect(defaultAudience('CUENTA').circles).toEqual(['CUENTA']);
  });

  it('un aviso puede ser de solo lectura', () => {
    expect(defaultAudience('CUENTA', 'TODOS', false).allowReplies).toBe(false);
  });

  it('shareChoiceOf es el inverso de defaultAudience', () => {
    for (const choice of SHARE_CHOICES) {
      expect(shareChoiceOf(defaultAudience('CUENTA', choice))).toBe(choice);
    }
    expect(shareChoiceOf(defaultAudience('CAMPO'))).toBeNull();
  });
});

describe('room-policy · normalizeCircles', () => {
  it('quita DIRECCION, repetidos y basura, y siempre deja a CUENTA', () => {
    expect(normalizeCircles(['CAMPO', 'DIRECCION', 'CAMPO', 'x' as Circle])).toEqual([
      'CUENTA',
      'CAMPO',
    ]);
  });
  it('mantiene el orden fijo', () => {
    expect(normalizeCircles(['CAMPO', 'CLIENTE'])).toEqual(['CUENTA', 'CLIENTE', 'CAMPO']);
  });
});

describe('room-policy · canSeeThread (pedido de Adam)', () => {
  it('un ingeniero/sucursal escribe: soporte lo ve, el cliente no, las otras sucursales no', () => {
    const t = threadBy(sucursal);
    expect(canSeeThread(sucursal, t)).toBe(true);
    expect(canSeeThread(encargado, t)).toBe(true);
    expect(canSeeThread(ceo, t)).toBe(true);
    expect(canSeeThread(cliente, t)).toBe(false);
    expect(canSeeThread(otraSucursal, t)).toBe(false);
  });

  it('el cliente escribe: los de campo no lo ven, administración sí', () => {
    const t = threadBy(cliente);
    expect(canSeeThread(sucursal, t)).toBe(false);
    expect(canSeeThread(encargado, t)).toBe(true);
    expect(canSeeThread(ceo, t)).toBe(true);
    expect(canSeeThread(otroCliente, t)).toBe(true);
  });

  it('el CEO ve todo aunque no sea miembro activo', () => {
    const t = threadBy(sucursal);
    expect(canSeeThread(viewer('DIRECCION', { active: false }), t)).toBe(true);
  });

  it('un miembro desactivado no ve nada, ni lo suyo', () => {
    const t = threadBy(sucursal);
    expect(canSeeThread({ ...sucursal, active: false }, t)).toBe(false);
    expect(canSeeThread({ ...encargado, active: false }, t)).toBe(false);
  });

  it('un aviso de Black Ticket «con campo» lo ve campo y no el cliente', () => {
    const t = threadBy(encargado, { ...defaultAudience('CUENTA', 'CAMPO') });
    expect(canSeeThread(sucursal, t)).toBe(true);
    expect(canSeeThread(otraSucursal, t)).toBe(true);
    expect(canSeeThread(cliente, t)).toBe(false);
  });

  it('un hilo «solo equipo» no lo ve nadie de fuera', () => {
    const t = threadBy(encargado);
    expect(canSeeThread(cliente, t)).toBe(false);
    expect(canSeeThread(sucursal, t)).toBe(false);
  });

  it('compartir un hilo privado de campo con el cliente deja de ser privado y lo ven ambos', () => {
    const t = threadBy(sucursal, { circles: ['CUENTA', 'CLIENTE', 'CAMPO'], private: false });
    expect(canSeeThread(cliente, t)).toBe(true);
    expect(canSeeThread(otraSucursal, t)).toBe(true);
  });

  it('privado pero con su círculo listado: solo el autor', () => {
    const t = threadBy(sucursal, { circles: ['CUENTA', 'CAMPO'], private: true });
    expect(canSeeThread(otraSucursal, t)).toBe(false);
  });

  it('matriz completa: cada círculo contra cada opción de compartir', () => {
    const expected: Record<string, Record<Circle, boolean>> = {
      EQUIPO: { DIRECCION: true, CUENTA: true, CLIENTE: false, CAMPO: false },
      CLIENTE: { DIRECCION: true, CUENTA: true, CLIENTE: true, CAMPO: false },
      CAMPO: { DIRECCION: true, CUENTA: true, CLIENTE: false, CAMPO: true },
      TODOS: { DIRECCION: true, CUENTA: true, CLIENTE: true, CAMPO: true },
    };
    for (const choice of SHARE_CHOICES) {
      const t = threadBy(encargado, defaultAudience('CUENTA', choice));
      for (const c of CIRCLES) {
        expect([choice, c, canSeeThread(viewer(c, { userId: `x-${c}` }), t)]).toEqual([
          choice,
          c,
          expected[choice]![c],
        ]);
      }
    }
  });
});

describe('room-policy · canPost', () => {
  it('soporte responde en el hilo de la sucursal y la sucursal contesta', () => {
    const t = threadBy(sucursal);
    expect(canPost(encargado, t)).toBe(true);
    expect(canPost(sucursal, t)).toBe(true);
    expect(canPost(cliente, t)).toBe(false);
  });

  it('campo no responde en un aviso de solo lectura', () => {
    const t = threadBy(encargado, defaultAudience('CUENTA', 'CAMPO', false));
    expect(canSeeThread(sucursal, t)).toBe(true);
    expect(canPost(sucursal, t)).toBe(false);
    expect(canPost(encargado, t)).toBe(true);
  });

  it('campo sí responde en un aviso que permite respuestas', () => {
    const t = threadBy(encargado, defaultAudience('CUENTA', 'CAMPO', true));
    expect(canPost(sucursal, t)).toBe(true);
  });

  it('el cliente no responde al hilo de campo aunque se lo compartan (a quién puede responder)', () => {
    const t = threadBy(sucursal, { circles: ['CUENTA', 'CLIENTE', 'CAMPO'], private: false });
    expect(canSeeThread(cliente, t)).toBe(true);
    expect(canPost(cliente, t)).toBe(false);
  });

  it('si Black Ticket le permite responder a campo, ya puede', () => {
    const t = threadBy(sucursal, { circles: ['CUENTA', 'CLIENTE', 'CAMPO'], private: false });
    expect(canPost({ ...cliente, canReplyTo: ['CUENTA', 'CAMPO'] }, t)).toBe(true);
  });

  it('otra sucursal no responde al hilo compartido de una sucursal', () => {
    const t = threadBy(sucursal, { circles: ['CUENTA', 'CAMPO'], private: false });
    expect(canSeeThread(otraSucursal, t)).toBe(true);
    expect(canPost(otraSucursal, t)).toBe(false);
  });

  it('silenciado o sin permiso de responder no escribe, ni en lo suyo', () => {
    const t = threadBy(sucursal);
    expect(canPost({ ...sucursal, muted: true }, t)).toBe(false);
    expect(canPost({ ...sucursal, canReply: false }, t)).toBe(false);
    expect(canPost({ ...encargado, muted: true }, t)).toBe(false);
  });

  it('el CEO siempre escribe', () => {
    expect(canPost({ ...ceo, muted: true, canReply: false }, threadBy(sucursal))).toBe(true);
  });

  it('no escribe quien no ve el hilo', () => {
    expect(canPost(otraSucursal, threadBy(sucursal))).toBe(false);
    expect(canPost({ ...cliente, canReplyTo: [...CIRCLES] }, threadBy(sucursal))).toBe(false);
  });

  it('notas internas: solo Black Ticket', () => {
    const t = threadBy(cliente);
    expect(canPostInternal(encargado, t)).toBe(true);
    expect(canPostInternal(ceo, t)).toBe(true);
    expect(canPostInternal(cliente, t)).toBe(false);
  });
});

describe('room-policy · mensajes internos', () => {
  it('el cliente y campo no ven notas internas', () => {
    expect(canSeeMessage(cliente, { internal: true })).toBe(false);
    expect(canSeeMessage(sucursal, { internal: true })).toBe(false);
    expect(canSeeMessage(encargado, { internal: true })).toBe(true);
    expect(canSeeMessage(ceo, { internal: true })).toBe(true);
    expect(canSeeMessage(cliente, { internal: false })).toBe(true);
  });
});

describe('room-policy · gestión', () => {
  it('solo Black Ticket cambia la audiencia', () => {
    expect(canChangeAudience(ceo)).toBe(true);
    expect(canChangeAudience(encargado)).toBe(true);
    expect(canChangeAudience(cliente)).toBe(false);
    expect(canChangeAudience(sucursal)).toBe(false);
    expect(canChangeAudience({ ...encargado, active: false })).toBe(false);
  });

  it('abrir hilos', () => {
    expect(canStartThread(sucursal)).toBe(true);
    expect(canStartThread({ ...sucursal, canStartThreads: false })).toBe(false);
    expect(canStartThread({ ...sucursal, muted: true })).toBe(false);
    expect(canStartThread({ ...sucursal, active: false })).toBe(false);
    expect(canStartThread({ ...ceo, canStartThreads: false })).toBe(true);
  });

  it('el autor marca resuelto lo suyo; otro de su círculo no', () => {
    const t = threadBy(cliente);
    expect(canSetStatus(cliente, t)).toBe(true);
    expect(canSetStatus(otroCliente, t)).toBe(false);
    expect(canSetStatus(encargado, t)).toBe(true);
  });

  it('permisos por omisión', () => {
    expect(defaultPermissions('CAMPO').canReplyTo).toEqual(['DIRECCION', 'CUENTA']);
    expect(defaultPermissions('CLIENTE').canReplyTo).not.toContain('CAMPO');
    expect(defaultPermissions('CUENTA').canReplyTo).toEqual([...CIRCLES]);
  });
});

describe('room-policy · waitingOn', () => {
  it('escribió campo o cliente: le toca al equipo', () => {
    expect(
      waitingOn({ creatorCircle: 'CAMPO', lastAuthorCircle: 'CAMPO', status: 'ABIERTO' })
    ).toBe('EQUIPO');
    expect(
      waitingOn({ creatorCircle: 'CUENTA', lastAuthorCircle: 'CLIENTE', status: 'ABIERTO' })
    ).toBe('EQUIPO');
  });
  it('respondió el equipo: le toca al autor de fuera', () => {
    expect(
      waitingOn({ creatorCircle: 'CLIENTE', lastAuthorCircle: 'CUENTA', status: 'ABIERTO' })
    ).toBe('AUTOR');
  });
  it('hilo interno o resuelto: nadie', () => {
    expect(
      waitingOn({ creatorCircle: 'CUENTA', lastAuthorCircle: 'CUENTA', status: 'ABIERTO' })
    ).toBeNull();
    expect(
      waitingOn({ creatorCircle: 'CAMPO', lastAuthorCircle: 'CAMPO', status: 'RESUELTO' })
    ).toBeNull();
  });
});
