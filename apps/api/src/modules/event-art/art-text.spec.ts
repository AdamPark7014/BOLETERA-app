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
