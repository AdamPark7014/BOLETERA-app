import { capHeight, fitBlock, measureText, textPath, wrapByWidth } from './art-text';

describe('art-text', () => {
  it('mide con la fuente real: más letras, más ancho; más tamaño, más ancho', () => {
    const a = measureText('DANIEL', { face: 'display', size: 100 });
    const b = measureText('DANIEL BOAVENTURA', { face: 'display', size: 100 });
    expect(a).toBeGreaterThan(100);
    expect(b).toBeGreaterThan(a * 2);
    expect(measureText('DANIEL', { face: 'display', size: 200 })).toBeCloseTo(a * 2, 0);
  });

  it('convierte el texto en trazos (no depende de fuentes del sistema)', () => {
    const t = textPath('Hola', { face: 'bold', size: 40 }, 10, 50, { fill: '#fff' });
    expect(t.svg).toContain('<path');
    expect(t.svg).not.toContain('<text');
    expect(t.width).toBeGreaterThan(40);
  });

  it('el nombre nunca se corta: cabe en el ancho dado o baja de renglón/tamaño', () => {
    for (const width of [300, 520, 900, 1200]) {
      const fit = fitBlock('DANIEL BOAVENTURA', 'display', width, {
        maxSize: 160,
        minSize: 60,
        maxLines: 3,
        tracking: -1,
      });
      const style = { face: 'display' as const, size: fit.size, tracking: -1 };
      for (const line of fit.lines)
        expect(measureText(line, style)).toBeLessThanOrEqual(width + 0.5);
      // Ninguna palabra se parte a la mitad.
      expect(fit.lines.join(' ')).toBe('DANIEL BOAVENTURA');
    }
  });

  it('una palabra más larga que el ancho baja de tamaño en vez de salirse', () => {
    const fit = fitBlock('ELECTROENCEFALOGRAFISTAS', 'display', 400, {
      maxSize: 150,
      minSize: 40,
      maxLines: 2,
    });
    expect(fit.width).toBeLessThanOrEqual(400);
  });

  it('una palabra larga baja el tamaño hasta caber, aunque pase del mínimo, y no se parte', () => {
    const fit = fitBlock('Extraordinariamente', 'display', 300, {
      maxSize: 150,
      minSize: 80,
      maxLines: 4,
    });
    expect(fit.lines).toEqual(['Extraordinariamente']);
    expect(fit.size).toBeLessThan(80);
    expect(fit.width).toBeLessThanOrEqual(300);
    expect(fit.truncated).toBeUndefined();
  });

  it('con más palabras de las que caben en 4 renglones, recorta solo al final con «…» y sin partir palabras', () => {
    const text =
      'Festival Nacional de la Canción Ranchera, el Mariachi Tradicional, la Banda Sinaloense, el Son Jarocho y la Música Norteña de Todos los Estados de la República Mexicana';
    const fit = fitBlock(text, 'display', 420, { maxSize: 150, minSize: 80, maxLines: 4 });
    expect(fit.lines.length).toBeLessThanOrEqual(4);
    expect(fit.truncated).toBe(true);
    const last = fit.lines[fit.lines.length - 1];
    expect(last.endsWith('…')).toBe(true);
    for (const line of fit.lines.slice(0, -1)) expect(line).not.toContain('…');
    const shown = fit.lines.join(' ').replace(/…$/, '').split(' ');
    expect(shown).toEqual(text.split(' ').slice(0, shown.length));
    const style = { face: 'display' as const, size: fit.size };
    for (const line of fit.lines) expect(measureText(line, style)).toBeLessThanOrEqual(420 + 0.5);
  });

  it('un nombre de 80 caracteres cabe en 4 renglones sin recorte cuando hay ancho de cartel', () => {
    const text =
      'Gran Festival Internacional de Música Electrónica y Cultura Urbana de Puebla 2027';
    const fit = fitBlock(text, 'display', 1000, { maxSize: 158, minSize: 78, maxLines: 4 });
    expect(fit.lines.length).toBeLessThanOrEqual(4);
    expect(fit.truncated).toBeUndefined();
    expect(fit.lines.join(' ')).toBe(text);
  });

  it('envuelve por palabras', () => {
    const lines = wrapByWidth('uno dos tres cuatro', { face: 'medium', size: 30 }, 160);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(' ')).toBe('uno dos tres cuatro');
  });

  it('la altura de mayúscula crece con el tamaño', () => {
    expect(capHeight('display', 100)).toBeGreaterThan(50);
    expect(capHeight('display', 200)).toBeGreaterThan(capHeight('display', 100));
  });
});
