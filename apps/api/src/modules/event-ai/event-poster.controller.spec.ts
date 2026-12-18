import 'reflect-metadata';
import { THROTTLER_SKIP } from '@nestjs/throttler/dist/throttler.constants';
import { EventPosterController } from './event-poster.controller';

/** El panel pide decenas de portadas a la vez: leerlas no debe chocar con ningún límite (429 = imagen rota). */
describe('EventPosterController · portadas sin límite de peticiones', () => {
  const handler = EventPosterController.prototype.file;

  it.each(['burst', 'default'])('la lectura de portadas se salta el límite «%s»', (name) => {
    expect(Reflect.getMetadata(THROTTLER_SKIP + name, handler)).toBe(true);
  });

  it('rehacer el arte sigue con límite', () => {
    const regen = EventPosterController.prototype.regenerate;
    expect(Reflect.getMetadata(THROTTLER_SKIP + 'default', regen)).toBeUndefined();
  });
});
