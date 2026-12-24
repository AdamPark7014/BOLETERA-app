import { pickBestSeats, scoreSeats, stageFocalPoint, type BestSeatCandidate } from './best-seats';

/** Fila de butacas en planta: y = distancia al escenario, x de -n a n alrededor del centro. */
function row(name: string, y: number, count: number, taken: number[] = []): BestSeatCandidate[] {
  return Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    return {
      ticketId: `t-${name}-${n}`,
      seatId: `s-${name}-${n}`,
      section: 'Luneta',
      row: name,
      seatNumber: String(n),
      x: (n - (count + 1) / 2) * 22,
      y,
      viewQuality: null,
      available: !taken.includes(n),
    };
  });
}

const focal = stageFocalPoint({ x: -100, y: 0, width: 200, depth: 0 });

describe('mejor lugar con punto focal', () => {
  it('elige la fila más cercana y el centro, no la primera de la lista', () => {
    // La fila «A» va al final de la lista y está más lejos; «M» está pegada al escenario.
    const seats = [...row('A', 600, 20), ...row('M', 60, 20)];
    const pick = pickBestSeats(seats, 2, focal)!;
    expect(pick.contiguous).toBe(true);
    expect(pick.seats.map((s) => s.row)).toEqual(['M', 'M']);
    const nums = pick.seats.map((s) => Number(s.seatNumber));
    expect(Math.min(...nums)).toBeGreaterThanOrEqual(9);
    expect(Math.max(...nums)).toBeLessThanOrEqual(12);
  });

  it('no deja una butaca suelta entre el bloque y una ocupada', () => {
    // Fila de 10 con la 6 vendida: 1-5 libres y 7-10 libres. Pedir 4 en el lado 7-10 no deja hueco;
    // pedir 4 en 2-5 deja la 1 sola, y en 1-4 deja la 5 sola.
    const seats = row('B', 60, 10, [6]);
    const pick = pickBestSeats(seats, 4, focal)!;
    const nums = pick.seats.map((s) => Number(s.seatNumber)).sort((a, b) => a - b);
    expect(nums).toEqual([7, 8, 9, 10]);
  });

  it('usa la calidad de vista guardada cuando existe', () => {
    const seats = row('C', 60, 6).map((s) => ({
      ...s,
      viewQuality: Number(s.seatNumber) >= 5 ? 95 : 20,
    }));
    const pick = pickBestSeats(seats, 2, focal)!;
    expect(pick.seats.map((s) => s.seatNumber)).toEqual(['5', '6']);
    expect(pick.score).toBeGreaterThan(0.9);
  });

  it('si ninguna fila tiene tantas juntas, da las mejores sueltas', () => {
    const seats = [...row('D', 60, 4, [2, 4]), ...row('E', 100, 4, [2, 4])];
    const pick = pickBestSeats(seats, 3, focal)!;
    expect(pick.contiguous).toBe(false);
    expect(pick.seats).toHaveLength(3);
    expect(pick.seats.every((s) => s.available)).toBe(true);
  });

  it('sin lugares suficientes regresa null', () => {
    expect(pickBestSeats(row('F', 60, 3, [1, 2]), 2, focal)).toBeNull();
  });

  it('sin escenario ni calidad todas puntúan igual', () => {
    const scores = scoreSeats(row('G', 60, 3), null);
    expect(new Set(scores.values()).size).toBe(1);
  });
  it('sin ruido (jitter 0) siempre elige el mismo bloque', () => {
    const seats = [...row('M', 60, 20), ...row('N', 90, 20), ...row('O', 120, 20)];
    const keys = new Set(
      Array.from({ length: 10 }, () =>
        pickBestSeats(seats, 2, focal)!
          .seats.map((s) => s.seatId)
          .join()
      )
    );
    expect(keys.size).toBe(1);
  });

  it('con ruido, muchos compradores que chocaron prueban bloques distintos (12 a la vez no se pisan)', () => {
    const seats = [...row('M', 60, 20), ...row('N', 90, 20), ...row('O', 120, 20)];
    const keys = new Set(
      Array.from({ length: 12 }, () =>
        pickBestSeats(seats, 2, focal, { jitter: 1.05 })!
          .seats.map((s) => s.seatId)
          .join()
      )
    );
    expect(keys.size).toBeGreaterThan(4);
    // Sigue siendo un bloque junto en la misma fila.
    const pick = pickBestSeats(seats, 2, focal, { jitter: 1.05 })!;
    expect(pick.contiguous).toBe(true);
    expect(new Set(pick.seats.map((s) => s.row)).size).toBe(1);
  });
});
