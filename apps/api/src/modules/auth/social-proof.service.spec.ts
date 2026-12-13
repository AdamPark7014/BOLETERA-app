import { createHash } from 'crypto';
import { NONCE_TTL_SECONDS, SocialProofService, socialNonceRequired } from './social-proof.service';
import { SocialTokenVerifier } from './social-token.verifier';
import {
  TEST_APPLE_AUDIENCE,
  TEST_GOOGLE_AUDIENCE,
  createProofStore,
  createTestIssuer,
  type TestIssuer,
} from './social-test-keys-spec';

const ana = { email: 'ana@example.com', email_verified: true };

describe('SocialProofService · nonce del servidor y token de un solo uso', () => {
  let issuer: TestIssuer;
  const saved = {
    g: process.env.GOOGLE_CLIENT_IDS,
    a: process.env.APPLE_AUDIENCES,
    n: process.env.SOCIAL_NONCE_REQUIRED,
  };

  beforeAll(async () => {
    issuer = await createTestIssuer();
  }, 60_000);
  afterEach(() => {
    if (saved.n === undefined) delete process.env.SOCIAL_NONCE_REQUIRED;
    else process.env.SOCIAL_NONCE_REQUIRED = saved.n;
  });
  afterAll(() => {
    for (const [name, value] of [
      ['GOOGLE_CLIENT_IDS', saved.g],
      ['APPLE_AUDIENCES', saved.a],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  function build() {
    process.env.GOOGLE_CLIENT_IDS = TEST_GOOGLE_AUDIENCE;
    process.env.APPLE_AUDIENCES = TEST_APPLE_AUDIENCE;
    const { rows, store } = createProofStore();
    const verifier = new SocialTokenVerifier();
    verifier.useKeySet('google', issuer.keySet);
    verifier.useKeySet('apple', issuer.keySet);
    const service = new SocialProofService({ socialAuthProof: store } as never, verifier);
    return { service, rows };
  }

  describe('SOCIAL_NONCE_REQUIRED', () => {
    it('por omisión es obligatorio; solo false, 0, no y off lo apagan', () => {
      expect(socialNonceRequired({})).toBe(true);
      expect(socialNonceRequired({ SOCIAL_NONCE_REQUIRED: '' })).toBe(true);
      expect(socialNonceRequired({ SOCIAL_NONCE_REQUIRED: 'true' })).toBe(true);
      expect(socialNonceRequired({ SOCIAL_NONCE_REQUIRED: 'cualquier-cosa' })).toBe(true);
      for (const off of ['false', 'FALSE', '0', 'no', 'off', ' false '])
        expect(socialNonceRequired({ SOCIAL_NONCE_REQUIRED: off })).toBe(false);
    });
  });

  describe('con nonce obligatorio (la configuración por omisión)', () => {
    beforeEach(() => {
      delete process.env.SOCIAL_NONCE_REQUIRED;
    });

    it('sin nonce: 400 NONCE_REQUIRED aunque el token sea válido', async () => {
      const { service, rows } = build();
      const token = await issuer.sign('google', ana);
      await expect(service.verify('google', token)).rejects.toMatchObject({
        status: 400,
        response: { code: 'NONCE_REQUIRED' },
      });
      // Y el token no se quema: se puede volver a presentar con un nonce.
      expect(rows).toHaveLength(0);
    });

    it('emite un nonce de 32 bytes, de 10 min y guarda solo su SHA-256', async () => {
      const { service, rows } = build();
      const now = new Date('2026-12-13T12:00:00Z');
      const issued = await service.issueNonce(now);

      expect(issued.expiresInSeconds).toBe(600);
      expect(issued.nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toEqual({
        kind: 'nonce',
        key: createHash('sha256').update(issued.nonce).digest('hex'),
        expiresAt: new Date(now.getTime() + NONCE_TTL_SECONDS * 1000),
      });
      expect(JSON.stringify(rows)).not.toContain(issued.nonce);
      // Dos nonces nunca se repiten.
      expect((await service.issueNonce(now)).nonce).not.toBe(issued.nonce);
    });

    it('un nonce emitido sirve UNA vez: la segunda vez es 401 NONCE_INVALID', async () => {
      const { service } = build();
      const { nonce } = await service.issueNonce();
      const first = await issuer.sign('google', { ...ana, nonce });
      await expect(service.verify('google', first, { nonce })).resolves.toMatchObject({
        subject: 'sub-123',
      });

      // Otro token distinto (así el rechazo es por el nonce y no por reuso del token).
      const second = await issuer.sign('google', { ...ana, nonce }, { subject: 'sub-otro' });
      await expect(service.verify('google', second, { nonce })).rejects.toMatchObject({
        status: 401,
        response: { code: 'NONCE_INVALID' },
      });
    });

    it('un nonce que el servidor nunca emitió es 401 NONCE_INVALID', async () => {
      const { service, rows } = build();
      const token = await issuer.sign('google', { ...ana, nonce: 'inventado-por-un-atacante' });
      await expect(
        service.verify('google', token, { nonce: 'inventado-por-un-atacante' })
      ).rejects.toMatchObject({ status: 401, response: { code: 'NONCE_INVALID' } });
      expect(rows).toHaveLength(0);
    });

    it('un nonce caducado (más de 10 min) ya no sirve', async () => {
      const { service } = build();
      const issuedAt = new Date('2026-12-13T12:00:00Z');
      const { nonce } = await service.issueNonce(issuedAt);
      const token = await issuer.sign('google', { ...ana, nonce });
      const eleven = new Date(issuedAt.getTime() + 11 * 60_000);
      await expect(service.verify('google', token, { nonce }, eleven)).rejects.toMatchObject({
        status: 401,
        response: { code: 'NONCE_INVALID' },
      });
    });

    it('si el token lleva otro nonce que el reenviado: NONCE_MISMATCH y el nonce NO se gasta', async () => {
      const { service, rows } = build();
      const { nonce } = await service.issueNonce();
      const token = await issuer.sign('google', { ...ana, nonce: 'otro' });
      await expect(service.verify('google', token, { nonce })).rejects.toMatchObject({
        response: { code: 'NONCE_MISMATCH' },
      });
      expect(rows.filter((r) => r.kind === 'nonce')).toHaveLength(1);
    });

    it('Apple en iOS: el token trae el SHA-256 del nonce y el servidor recibe el nonce en claro', async () => {
      const { service } = build();
      const { nonce } = await service.issueNonce();
      const hashed = createHash('sha256').update(nonce).digest('hex');
      const token = await issuer.sign('apple', { ...ana, nonce: hashed });
      await expect(service.verify('apple', token, { nonce })).resolves.toMatchObject({
        provider: 'apple',
      });
    });
  });

  describe('con SOCIAL_NONCE_REQUIRED=false', () => {
    beforeEach(() => {
      process.env.SOCIAL_NONCE_REQUIRED = 'false';
    });

    it('sin nonce entra, pero el token igual es de un solo uso', async () => {
      const { service } = build();
      const token = await issuer.sign('google', ana);
      await expect(service.verify('google', token)).resolves.toMatchObject({ email: ana.email });
      await expect(service.verify('google', token)).rejects.toMatchObject({
        status: 401,
        response: { code: 'ID_TOKEN_REUSED' },
      });
    });

    it('si la app manda un nonce, tiene que existir y se consume aunque no sea obligatorio', async () => {
      const { service } = build();
      const fake = await issuer.sign('google', { ...ana, nonce: 'no-existe' });
      await expect(service.verify('google', fake, { nonce: 'no-existe' })).rejects.toMatchObject({
        response: { code: 'NONCE_INVALID' },
      });

      const { nonce } = await service.issueNonce();
      const ok = await issuer.sign('google', { ...ana, nonce }, { subject: 'sub-b' });
      await expect(service.verify('google', ok, { nonce })).resolves.toBeDefined();
      const again = await issuer.sign('google', { ...ana, nonce }, { subject: 'sub-c' });
      await expect(service.verify('google', again, { nonce })).rejects.toMatchObject({
        response: { code: 'NONCE_INVALID' },
      });
    });

    it('un nonce con forma rara (no es texto o es larguísimo) es 400', async () => {
      const { service } = build();
      const token = await issuer.sign('google', ana);
      for (const nonce of [42, { a: 1 }, 'x'.repeat(300)]) {
        await expect(service.verify('google', token, { nonce })).rejects.toMatchObject({
          status: 400,
          response: { code: 'INVALID_NONCE' },
        });
      }
    });
  });

  describe('token de un solo uso', () => {
    beforeEach(() => {
      process.env.SOCIAL_NONCE_REQUIRED = 'false';
    });

    it('guarda la huella SHA-256 del token hasta su exp y rechaza repetirlo', async () => {
      const { service, rows } = build();
      const token = await issuer.sign('google', ana, { expiresInSeconds: 600 });
      const claims = await service.verify('google', token);

      const used = rows.filter((r) => r.kind === 'token');
      expect(used).toHaveLength(1);
      expect(used[0].key).toBe(createHash('sha256').update(token).digest('hex'));
      // Vence después del `exp` del token (con un margen), no antes.
      expect(used[0].expiresAt.getTime()).toBeGreaterThan(claims.expiresAt * 1000);
      expect(JSON.stringify(rows)).not.toContain(token);

      await expect(service.verify('google', token)).rejects.toMatchObject({
        status: 401,
        response: { code: 'ID_TOKEN_REUSED' },
      });
    });

    it('si el token trae `jti`, ese es el identificador (por proveedor)', async () => {
      const { service, rows } = build();
      const a = await issuer.sign('google', { ...ana, jti: 'abc-1' });
      await service.verify('google', a);
      expect(rows.find((r) => r.kind === 'token')?.key).toBe(
        createHash('sha256').update('google:abc-1').digest('hex')
      );
      // Otro token firmado con el mismo `jti` es el mismo uso.
      const b = await issuer.sign('google', { ...ana, jti: 'abc-1' }, { subject: 'sub-b' });
      await expect(service.verify('google', b)).rejects.toMatchObject({
        response: { code: 'ID_TOKEN_REUSED' },
      });
    });

    it('un token inválido no gasta ni deja nada guardado', async () => {
      const { service, rows } = build();
      const bad = await issuer.sign('google', ana, { audience: 'otra-app' });
      await expect(service.verify('google', bad)).rejects.toMatchObject({ status: 401 });
      expect(rows).toHaveLength(0);
    });

    it('lo caducado se barre solo al emitir nonces', async () => {
      const { service, rows } = build();
      const old = new Date('2026-12-13T10:00:00Z');
      await service.issueNonce(old); // expira 10:10
      const later = new Date('2026-12-13T12:00:00Z');
      await service.issueNonce(later);
      // El barrido corre sin esperar (void): dejamos que termine.
      await new Promise((r) => setImmediate(r));
      expect(rows).toHaveLength(1);
      expect(rows[0].expiresAt.getTime()).toBeGreaterThan(later.getTime());
    });
  });
});
