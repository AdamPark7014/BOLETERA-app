import { WaitingRoomService } from './waiting-room.service';

/** Sin Redis la fila dice «no disponible» (503) y no «este evento no tiene fila» (400) ni «0 personas». */
describe('sala de espera sin su almacén', () => {
  const build = (opts: { enabled: boolean; ready: boolean }) =>
    new WaitingRoomService(
      {
        event: {
          findUnique: jest.fn(async () => ({
            metadata: {
              waitingRoom: { enabled: opts.enabled, opensAt: '2026-01-01T00:00:00.000Z' },
            },
          })),
        },
      } as never,
      {
        isReady: opts.ready,
        zRank: jest.fn(async () => null),
        zCard: jest.fn(async () => 0),
      } as never
    );

  it.each(['join', 'status'] as const)('%s con Redis caído responde 503', async (metodo) => {
    await expect(build({ enabled: true, ready: false })[metodo]('e1', 'm1')).rejects.toMatchObject({
      status: 503,
    });
  });

  it.each(['join', 'status'] as const)(
    '%s sin fila configurada sigue siendo 400',
    async (metodo) => {
      await expect(
        build({ enabled: false, ready: false })[metodo]('e1', 'm1')
      ).rejects.toMatchObject({
        status: 400,
      });
    }
  );

  it('con Redis sano, quien no se ha formado sale sin posición', async () => {
    await expect(build({ enabled: true, ready: true }).status('e1', 'm1')).resolves.toMatchObject({
      position: null,
      admitted: false,
    });
  });
});
