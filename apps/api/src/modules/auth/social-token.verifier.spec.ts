import { createHash } from 'crypto';
import { SignJWT, generateKeyPair } from 'jose';
import { SocialTokenVerifier, parseAudienceList } from './social-token.verifier';
import {
  TEST_APPLE_AUDIENCE,
  TEST_GOOGLE_ANDROID_AUDIENCE,
  TEST_GOOGLE_AUDIENCE,
  createTestIssuer,
  type TestIssuer,
} from './social-test-keys-spec';

/**
 * Verificación real de la firma: las llaves se generan aquí, no se llama a Google
 * ni a Apple.
 */
describe('SocialTokenVerifier', () => {
  let issuer: TestIssuer;
  let verifier: SocialTokenVerifier;
  const saved = { g: process.env.GOOGLE_CLIENT_IDS, a: process.env.APPLE_AUDIENCES };

  beforeAll(async () => {
    issuer = await createTestIssuer();
  }, 60_000);

  beforeEach(() => {
    process.env.GOOGLE_CLIENT_IDS = ` ${TEST_GOOGLE_AUDIENCE}, ${TEST_GOOGLE_ANDROID_AUDIENCE} `;
    process.env.APPLE_AUDIENCES = TEST_APPLE_AUDIENCE;
    verifier = new SocialTokenVerifier();
    verifier.useKeySet('google', issuer.keySet);
    verifier.useKeySet('apple', issuer.keySet);
  });

  afterAll(() => {
    process.env.GOOGLE_CLIENT_IDS = saved.g;
    process.env.APPLE_AUDIENCES = saved.a;
    if (saved.g === undefined) delete process.env.GOOGLE_CLIENT_IDS;
    if (saved.a === undefined) delete process.env.APPLE_AUDIENCES;
  });

  const verified = { email: 'Ana@Example.com', email_verified: true };

  it('acepta un token de Google con firma, emisor y audiencia válidos', async () => {
    const token = await issuer.sign('google', {
      ...verified,
      given_name: 'Ana',
      family_name: 'Pérez',
    });
    await expect(verifier.verify('google', token)).resolves.toMatchObject({
      provider: 'google',
      subject: 'sub-123',
      email: 'ana@example.com',
      emailVerified: true,
      givenName: 'Ana',
      familyName: 'Pérez',
    });
  });

  it('entrega lo que hace falta para el uso único: exp, jti y la huella SHA-256 del token', async () => {
    const withJti = await issuer.sign('google', { ...verified, jti: 'id-del-token' });
    const claims = await verifier.verify('google', withJti);
    expect(claims.tokenId).toBe('id-del-token');
    expect(claims.tokenHash).toBe(createHash('sha256').update(withJti).digest('hex'));
    expect(claims.expiresAt).toBeGreaterThan(Math.floor(Date.now() / 1000));

    // Sin `jti` (lo normal en Google y Apple) solo queda la huella.
    const plain = await issuer.sign('google', verified);
    await expect(verifier.verify('google', plain)).resolves.toMatchObject({ tokenId: null });
  });

  it('acepta cualquiera de los client IDs configurados (web, Android, iOS)', async () => {
    const token = await issuer.sign('google', verified, { audience: TEST_GOOGLE_ANDROID_AUDIENCE });
    await expect(verifier.verify('google', token)).resolves.toMatchObject({ subject: 'sub-123' });
  });

  it('acepta el emisor sin https de Google', async () => {
    const token = await issuer.sign('google', verified, { issuer: 'accounts.google.com' });
    await expect(verifier.verify('google', token)).resolves.toMatchObject({ provider: 'google' });
  });

  it('acepta un token de Apple y lee email_verified como cadena "true"', async () => {
    const token = await issuer.sign('apple', {
      email: 'abc123@privaterelay.appleid.com',
      email_verified: 'true',
      is_private_email: 'true',
    });
    await expect(verifier.verify('apple', token)).resolves.toMatchObject({
      provider: 'apple',
      email: 'abc123@privaterelay.appleid.com',
      emailVerified: true,
    });
  });

  it('rechaza una audiencia que no es de la app (aud incorrecto)', async () => {
    const token = await issuer.sign('google', verified, {
      audience: 'otra-app.apps.googleusercontent.test',
    });
    await expect(verifier.verify('google', token)).rejects.toMatchObject({
      response: { code: 'INVALID_ID_TOKEN' },
    });
  });

  it('rechaza un emisor equivocado (iss)', async () => {
    const token = await issuer.sign('google', verified, { issuer: 'https://evil.example.com' });
    await expect(verifier.verify('google', token)).rejects.toMatchObject({
      response: { code: 'INVALID_ID_TOKEN' },
    });
    // Un token de Apple no vale en el endpoint de Google, aunque la audiencia coincidiera.
    const apple = await issuer.sign('apple', verified, { audience: TEST_GOOGLE_AUDIENCE });
    await expect(verifier.verify('google', apple)).rejects.toMatchObject({
      response: { code: 'INVALID_ID_TOKEN' },
    });
  });

  it('rechaza un token caducado (exp)', async () => {
    const token = await issuer.sign('google', verified, {
      expiresInSeconds: -3600,
      issuedAgoSeconds: 7200,
    });
    await expect(verifier.verify('google', token)).rejects.toMatchObject({
      status: 401,
      response: { code: 'ID_TOKEN_EXPIRED' },
    });
  });

  it('rechaza un token firmado con otra llave', async () => {
    const token = await issuer.sign('google', verified, { withOtherKey: true });
    await expect(verifier.verify('google', token)).rejects.toMatchObject({
      response: { code: 'INVALID_ID_TOKEN' },
    });
  });

  it('rechaza un token con otro algoritmo (HS256) y uno sin firma', async () => {
    const hs = await new SignJWT({ ...verified })
      .setProtectedHeader({ alg: 'HS256', kid: 'test-key' })
      .setIssuer('https://accounts.google.com')
      .setAudience(TEST_GOOGLE_AUDIENCE)
      .setSubject('sub-123')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(new TextEncoder().encode('x'.repeat(32)));
    await expect(verifier.verify('google', hs)).rejects.toMatchObject({
      response: { code: 'INVALID_ID_TOKEN' },
    });

    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(
      JSON.stringify({
        iss: 'https://accounts.google.com',
        aud: TEST_GOOGLE_AUDIENCE,
        sub: 'sub-123',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 600,
        ...verified,
      })
    ).toString('base64url');
    await expect(verifier.verify('google', `${header}.${body}.`)).rejects.toMatchObject({
      response: { code: 'INVALID_ID_TOKEN' },
    });
  });

  it('rechaza basura y valores que no son cadena', async () => {
    await expect(
      verifier.verify('google', 'no-es-un-jwt-pero-es-largo-123456')
    ).rejects.toMatchObject({
      response: { code: 'INVALID_ID_TOKEN' },
    });
    await expect(verifier.verify('google', undefined)).rejects.toMatchObject({
      response: { code: 'INVALID_ID_TOKEN' },
    });
    await expect(verifier.verify('google', { x: 1 })).rejects.toMatchObject({
      response: { code: 'INVALID_ID_TOKEN' },
    });
  });

  it('rechaza el correo sin verificar', async () => {
    const token = await issuer.sign('google', { email: 'ana@example.com', email_verified: false });
    await expect(verifier.verify('google', token)).rejects.toMatchObject({
      status: 401,
      response: { code: 'EMAIL_NOT_VERIFIED' },
    });
    const noFlag = await issuer.sign('google', { email: 'ana@example.com' });
    await expect(verifier.verify('google', noFlag)).rejects.toMatchObject({
      response: { code: 'EMAIL_NOT_VERIFIED' },
    });
  });

  it('deja pasar un token de Apple sin correo (la cuenta se reconoce por sub)', async () => {
    const token = await issuer.sign('apple', {});
    await expect(verifier.verify('apple', token)).resolves.toMatchObject({
      email: null,
      emailVerified: false,
    });
  });

  describe('nonce', () => {
    it('acepta el nonce en claro y el SHA-256 en hexadecimal (iOS)', async () => {
      const raw = 'nonce-de-la-app-0123456789';
      const plain = await issuer.sign('google', { ...verified, nonce: raw });
      await expect(verifier.verify('google', plain, { nonce: raw })).resolves.toBeDefined();

      const hashed = await issuer.sign('apple', {
        ...verified,
        nonce: createHash('sha256').update(raw).digest('hex'),
      });
      await expect(verifier.verify('apple', hashed, { nonce: raw })).resolves.toBeDefined();
    });

    it('rechaza un nonce distinto y un token sin nonce cuando la app mandó uno', async () => {
      const token = await issuer.sign('google', { ...verified, nonce: 'otro-nonce' });
      await expect(
        verifier.verify('google', token, { nonce: 'el-de-la-app' })
      ).rejects.toMatchObject({
        response: { code: 'NONCE_MISMATCH' },
      });
      const sinNonce = await issuer.sign('google', verified);
      await expect(
        verifier.verify('google', sinNonce, { nonce: 'el-de-la-app' })
      ).rejects.toMatchObject({
        response: { code: 'NONCE_MISMATCH' },
      });
    });

    it('no exige nonce si la app no mandó ninguno', async () => {
      const token = await issuer.sign('google', { ...verified, nonce: 'lo-que-sea' });
      await expect(verifier.verify('google', token)).resolves.toBeDefined();
    });
  });

  it('exige un token reciente cuando se pide maxAgeSeconds', async () => {
    const old = await issuer.sign('google', verified, {
      issuedAgoSeconds: 1200,
      expiresInSeconds: 1800,
    });
    await expect(verifier.verify('google', old, { maxAgeSeconds: 300 })).rejects.toMatchObject({
      response: { code: 'ID_TOKEN_EXPIRED' },
    });
    const fresh = await issuer.sign('google', verified, { issuedAgoSeconds: 30 });
    await expect(verifier.verify('google', fresh, { maxAgeSeconds: 300 })).resolves.toBeDefined();
  });

  it('responde 503 con un mensaje claro si el proveedor no está configurado', async () => {
    delete process.env.GOOGLE_CLIENT_IDS;
    const token = await issuer.sign('google', verified);
    await expect(verifier.verify('google', token)).rejects.toMatchObject({
      status: 503,
      response: { code: 'SOCIAL_LOGIN_NOT_CONFIGURED', message: expect.stringContaining('Google') },
    });
    process.env.APPLE_AUDIENCES = '  ,  ';
    await expect(verifier.verify('apple', token)).rejects.toMatchObject({ status: 503 });
    expect(verifier.isConfigured('apple')).toBe(false);
  });

  it('no confía en un token firmado con una llave que no está en el JWKS aunque diga ser de Apple', async () => {
    const stranger = await generateKeyPair('RS256');
    const token = await new SignJWT({ ...verified })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer('https://appleid.apple.com')
      .setAudience(TEST_APPLE_AUDIENCE)
      .setSubject('sub-123')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(stranger.privateKey);
    await expect(verifier.verify('apple', token)).rejects.toMatchObject({
      response: { code: 'INVALID_ID_TOKEN' },
    });
  });

  it('parseAudienceList limpia espacios, vacíos y repetidos', () => {
    expect(parseAudienceList(' a , b,, a ,')).toEqual(['a', 'b']);
    expect(parseAudienceList(undefined)).toEqual([]);
  });
});
