import { open, seal, strongPassword, vaultKey, VaultUnavailableError } from './vault';

describe('vault', () => {
  const key = vaultKey('a'.repeat(64))!;

  it('cifra y descifra', () => {
    const s = seal('Sucursal#2026', key);
    expect(s.ciphertext).not.toContain('Sucursal');
    expect(open(s, key)).toBe('Sucursal#2026');
  });

  it('cada sellado usa otro iv', () => {
    expect(seal('x', key).iv).not.toBe(seal('x', key).iv);
  });

  it('una llave distinta o un texto alterado no abren', () => {
    const s = seal('secreto', key);
    expect(() => open(s, vaultKey('b'.repeat(64))!)).toThrow();
    const tampered = { ...s, ciphertext: Buffer.from('otro').toString('base64') };
    expect(() => open(tampered, key)).toThrow();
  });

  it('sin llave no sella ni abre', () => {
    expect(vaultKey('')).toBeNull();
    expect(() => seal('x', null)).toThrow(VaultUnavailableError);
  });

  it('acepta base64 de 32 bytes, hex y frase', () => {
    expect(vaultKey(Buffer.alloc(32, 7).toString('base64'))).toHaveLength(32);
    expect(vaultKey('frase de prueba')).toHaveLength(32);
  });

  it('contraseña fuerte', () => {
    for (let i = 0; i < 50; i++) {
      const p = strongPassword();
      expect(p).toHaveLength(16);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[2-9]/);
      expect(p).toMatch(/[#$%*+\-=?@]/);
      expect(p).not.toMatch(/[0O1lI]/);
    }
  });
});
