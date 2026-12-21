import { compactPlace, posterDate, posterTexts, subtitleOf } from './art-copy';

describe('art-copy', () => {
  it('quita al artista y la marca de prueba del renglón de abajo', () => {
    expect(
      subtitleOf({
        title: 'Daniel Boaventura · En Casa Tour (función de prueba)',
        headliner: 'Daniel Boaventura',
      })
    ).toBe('En Casa Tour');
  });

  it('no repite el nombre cuando el título es solo el artista', () => {
    expect(
      subtitleOf({ title: 'Daniel Boaventura (prueba)', headliner: 'Daniel Boaventura' })
    ).toBe('');
    expect(subtitleOf({ title: 'DANIEL BOAVENTURA', headliner: 'Daniel Boaventura' })).toBe('');
  });

  it('respeta acentos y mayúsculas distintas entre título y artista', () => {
    expect(
      subtitleOf({
        title: 'ALEJANDRO FERNÁNDEZ: Hecho en México',
        headliner: 'Alejandro Fernandez',
      })
    ).toBe('Hecho en México');
  });

  it('el título grande es el del evento tal como lo escribió el promotor, aunque haya un artista ligado', () => {
    const base = {
      startsAt: new Date('2027-03-20T02:30:00Z'),
      timeZone: 'America/Mexico_City',
      venueName: 'Estadio Ciudad de los Deportes',
      city: 'Ciudad de México',
      category: 'SPORTS',
    };
    // El «artista» (la selección) no está en el título: el título manda y el resto va de subtítulo.
    const partido = posterTexts({
      ...base,
      title: 'México vs Estados Unidos · Amistoso',
      headliner: 'Selección de fútbol de México',
    });
    expect(partido.headline).toBe('MÉXICO VS ESTADOS UNIDOS');
    expect(partido.subtitle).toBe('AMISTOSO');
    // Si el título empieza con el artista, sigue como siempre.
    const concierto = posterTexts({
      ...base,
      category: 'MUSIC',
      title: 'Daniel Boaventura · En Casa Tour',
      headliner: 'Daniel Boaventura',
    });
    expect(concierto.headline).toBe('DANIEL BOAVENTURA');
    expect(concierto.subtitle).toBe('EN CASA TOUR');
  });

  it('la ciudad de México se abrevia solo para los bloques angostos', () => {
    expect(compactPlace('ESTADIO CIUDAD DE LOS DEPORTES · CIUDAD DE MÉXICO')).toBe(
      'ESTADIO CIUDAD DE LOS DEPORTES · CDMX'
    );
    expect(compactPlace('TEATRO DE LA CIUDAD · PUEBLA')).toBe('TEATRO DE LA CIUDAD · PUEBLA');
  });

  it('da la fecha y la hora en la zona del recinto, no en la del servidor', () => {
    // 28-feb-2027 03:00 UTC = sábado 27 de febrero, 21:00 en Ciudad de México.
    const d = posterDate(new Date('2027-02-28T03:00:00Z'), 'America/Mexico_City');
    expect(d.day).toBe('SÁBADO 27 DE FEBRERO 2027');
    expect(d.time).toBe('21:00');
  });

  it('una zona inválida no rompe el cartel', () => {
    expect(posterDate(new Date('2027-02-28T03:00:00Z'), 'No/Existe').time).toBe('21:00');
  });

  it('arma los textos sin repetir ni arrastrar «función de prueba»', () => {
    const t = posterTexts({
      title: 'Daniel Boaventura · En Casa Tour (función de prueba)',
      headliner: 'Daniel Boaventura',
      support: ['Invitada Uno'],
      startsAt: new Date('2027-02-28T03:00:00Z'),
      timeZone: 'America/Mexico_City',
      venueName: 'Auditorio Metropolitano',
      city: 'Puebla',
      category: 'MUSIC',
    });
    expect(t.headline).toBe('DANIEL BOAVENTURA');
    expect(t.subtitle).toBe('EN CASA TOUR');
    expect(t.guests).toBe('con Invitada Uno');
    expect(t.kicker).toBe('EN CONCIERTO');
    expect(t.time).toBe('21:00 H');
    expect(t.place).toBe('AUDITORIO METROPOLITANO · PUEBLA');
    expect(JSON.stringify(t).toLowerCase()).not.toContain('prueba');
  });

  it('no repite «en concierto» si ya está en el rótulo', () => {
    const t = posterTexts({
      title: 'Daniel Rodríguez en concierto',
      headliner: 'Daniel Rodríguez',
      startsAt: new Date('2027-02-28T03:00:00Z'),
      timeZone: 'America/Mexico_City',
      venueName: 'Teatro',
      category: 'MUSIC',
    });
    expect(t.kicker).toBe('EN CONCIERTO');
    expect(t.subtitle).toBe('');
  });
});
