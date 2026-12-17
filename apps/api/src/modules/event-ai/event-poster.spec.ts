import {
  accentColor,
  artFileName,
  backdropFor,
  escapeXml,
  posterSvg,
  wrapWords,
} from './event-poster';

const info = {
  title: 'Daniel Boaventura · En Casa Tour',
  headliner: 'Daniel Boaventura',
  support: [],
  startsAt: new Date('2027-02-28T03:00:00Z'),
  timeZone: 'America/Mexico_City',
  venueName: 'Auditorio Metropolitano',
  city: 'Puebla',
  brand: 'Black Ticket',
};

describe('arte del evento', () => {
  it('escapa el texto que va dentro del SVG', () => {
    expect(escapeXml('<a & "b">')).toBe('&lt;a &amp; &quot;b&quot;&gt;');
  });

  it('aclara los colores demasiado oscuros y usa amarillo sin color', () => {
    expect(accentColor()).toBe('#facc15');
    expect(accentColor('#000000')).not.toBe('#000000');
  });

  it('parte el título en renglones sin pasarse del máximo', () => {
    const lines = wrapWords('Una función muy larga con muchas palabras de más', 12, 2);
    expect(lines.length).toBeLessThanOrEqual(2);
    expect(lines.length).toBeGreaterThan(0);
  });

  it('usa el render del recinto cuando lo conoce', () => {
    expect(backdropFor('Auditorio Metropolitano')).toBe('metropolitano-gala');
    expect(backdropFor('Foro desconocido')).toBeNull();
  });

  it('dibuja la hora del recinto y el nombre del artista', () => {
    const svg = posterSvg(info, 'poster', false);
    expect(svg.toUpperCase()).toContain('DANIEL');
    expect(svg).toContain('21:00');
  });

  it('no deja pasar rutas en el nombre del archivo', () => {
    expect(artFileName('../x/1', 'poster', 36)).toBe('x1-poster-10.jpg');
  });
});
