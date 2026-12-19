import { clientIp } from './client-ip';

describe('clientIp · limitador por comprador detrás del SSR de la tienda', () => {
  const secret = 'a'.repeat(32);

  it('sin secreto usa la IP de la conexión', () => {
    expect(clientIp({ ip: '10.0.0.5', headers: { 'x-bt-client-ip': '1.2.3.4' } }, undefined)).toBe(
      '10.0.0.5'
    );
  });

  it('con el secreto correcto usa la IP que reenvía la tienda', () => {
    expect(
      clientIp(
        { ip: '10.0.0.5', headers: { 'x-bt-client-ip': '189.203.1.7', 'x-bt-ssr-key': secret } },
        secret
      )
    ).toBe('189.203.1.7');
  });

  it('un cliente que inventa la cabecera sin el secreto no elige su IP', () => {
    expect(
      clientIp(
        { ip: '200.1.1.1', headers: { 'x-bt-client-ip': '9.9.9.9', 'x-bt-ssr-key': 'adivina' } },
        secret
      )
    ).toBe('200.1.1.1');
  });

  it('descarta una IP reenviada que no parece IP', () => {
    expect(
      clientIp(
        { ip: '10.0.0.5', headers: { 'x-bt-client-ip': '<script>', 'x-bt-ssr-key': secret } },
        secret
      )
    ).toBe('10.0.0.5');
  });

  it('un secreto corto no se usa', () => {
    expect(
      clientIp(
        { ip: '10.0.0.5', headers: { 'x-bt-client-ip': '1.2.3.4', 'x-bt-ssr-key': 'x' } },
        'x'
      )
    ).toBe('10.0.0.5');
  });
});
