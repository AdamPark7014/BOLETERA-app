import express from 'express';
import request from 'supertest';
import { PRIVATE_PROXY_NETWORKS, trustProxySetting } from './trust-proxy';

function appWith(raw: string) {
  const app = express();
  const setting = trustProxySetting(raw);
  if (setting !== null) app.set('trust proxy', setting);
  app.get('/ip', (req, res) => {
    res.json({ ip: req.ip });
  });
  return app;
}

describe('TRUST_PROXY · de quién se acepta x-forwarded-for', () => {
  it('lee redes, saltos y vacío', () => {
    expect(trustProxySetting(undefined)).toBeNull();
    expect(trustProxySetting('  ')).toBeNull();
    expect(trustProxySetting('false')).toBeNull();
    expect(trustProxySetting('1')).toBe(1);
    expect(trustProxySetting('loopback, uniquelocal')).toBe('loopback, uniquelocal');
  });

  it('«true» nunca significa confiar en cualquiera', () => {
    expect(trustProxySetting('true')).toBe(PRIVATE_PROXY_NETWORKS);
  });

  it('confía en la red de Docker y en nadie de fuera', () => {
    const trusts = appWith(PRIVATE_PROXY_NETWORKS).get('trust proxy fn') as (
      address: string,
      hop: number
    ) => boolean;
    expect(trusts('172.18.0.5', 0)).toBe(true);
    expect(trusts('10.0.1.4', 0)).toBe(true);
    expect(trusts('189.203.1.7', 0)).toBe(false);
  });

  it('toma la IP que puso el proxy, no la que inventó el cliente', async () => {
    // La prueba llega desde loopback, que hace de proxy de confianza.
    const res = await request(appWith(PRIVATE_PROXY_NETWORKS))
      .get('/ip')
      .set('x-forwarded-for', '1.2.3.4, 189.203.1.7');
    expect(res.body.ip).toBe('189.203.1.7');
  });

  it('sin proxies de confianza ignora la cabecera', async () => {
    const res = await request(appWith('')).get('/ip').set('x-forwarded-for', '1.2.3.4');
    expect(res.body.ip).not.toBe('1.2.3.4');
  });
});
