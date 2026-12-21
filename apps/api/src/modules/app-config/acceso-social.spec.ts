import { AppConfigController } from './app-config.controller';
import { buildAppConfig } from './app-config';
import { SocialTokenVerifier, isSocialProviderConfigured } from '../auth/social-token.verifier';

/**
 * `GET /app/config` dice qué botones de «Continuar con…» puede atender el servidor (20-12-2026: producción
 * respondía 503 SOCIAL_LOGIN_NOT_CONFIGURED y la app seguía enseñando el botón de Google).
 */
describe('app/config · social', () => {
  const env = (valores: Record<string, string | undefined>) => valores as NodeJS.ProcessEnv;

  it('sin audiencias configuradas, ninguno de los dos', () => {
    expect(buildAppConfig({}, env({})).social).toEqual({ google: false, apple: false });
  });

  it('solo Google configurado: Google sí, Apple no', () => {
    const cfg = buildAppConfig({}, env({ GOOGLE_CLIENT_IDS: 'web.apps.googleusercontent.com' }));
    expect(cfg.social).toEqual({ google: true, apple: false });
  });

  it('solo Apple configurado: Apple sí, Google no', () => {
    expect(buildAppConfig({}, env({ APPLE_AUDIENCES: 'mx.boletera.mobile' })).social).toEqual({
      google: false,
      apple: true,
    });
  });

  it('con las dos listas, los dos; cuentan las listas con varias audiencias', () => {
    const cfg = buildAppConfig(
      {},
      env({
        GOOGLE_CLIENT_IDS: 'a.apps.googleusercontent.com, b.apps.googleusercontent.com',
        APPLE_AUDIENCES: 'x,y',
      })
    );
    expect(cfg.social).toEqual({ google: true, apple: true });
  });

  it('una variable vacía, con espacios o con solo comas NO cuenta como configurada', () => {
    const cfg = buildAppConfig({}, env({ GOOGLE_CLIENT_IDS: '   ', APPLE_AUDIENCES: ' , ,' }));
    expect(cfg.social).toEqual({ google: false, apple: false });
  });

  it('solo booleanos: jamás se publica un identificador', () => {
    const cfg = buildAppConfig(
      { platform: 'ios', version: '1.0.0' },
      env({
        GOOGLE_CLIENT_IDS: 'secreto-web.apps.googleusercontent.com',
        APPLE_AUDIENCES: 'mx.boletera.mobile',
      })
    );
    expect(typeof cfg.social.google).toBe('boolean');
    expect(typeof cfg.social.apple).toBe('boolean');
    const texto = JSON.stringify(cfg);
    expect(texto).not.toContain('secreto-web');
    expect(texto).not.toContain('mx.boletera.mobile');
  });

  it('el campo nuevo no cambia la comprobación de versión', () => {
    const cfg = buildAppConfig(
      { platform: 'android', version: '1.0.0' },
      env({ APP_MIN_VERSION_ANDROID: '2.0.0' })
    );
    expect(cfg.status).toBe('UPDATE_REQUIRED');
    expect(cfg.social).toEqual({ google: false, apple: false });
  });

  describe('la misma respuesta que el verificador', () => {
    const guardado = { g: process.env.GOOGLE_CLIENT_IDS, a: process.env.APPLE_AUDIENCES };
    afterEach(() => {
      if (guardado.g === undefined) delete process.env.GOOGLE_CLIENT_IDS;
      else process.env.GOOGLE_CLIENT_IDS = guardado.g;
      if (guardado.a === undefined) delete process.env.APPLE_AUDIENCES;
      else process.env.APPLE_AUDIENCES = guardado.a;
    });

    it('el controlador lee el entorno en cada llamada (no al arrancar)', () => {
      const controlador = new AppConfigController();
      delete process.env.GOOGLE_CLIENT_IDS;
      delete process.env.APPLE_AUDIENCES;
      expect(controlador.config().social).toEqual({ google: false, apple: false });

      process.env.GOOGLE_CLIENT_IDS = 'web.apps.googleusercontent.com';
      expect(controlador.config().social).toEqual({ google: true, apple: false });
    });

    it('verifier.isConfigured y app/config nunca se contradicen', () => {
      const verificador = new SocialTokenVerifier();
      for (const [g, a] of [
        [undefined, undefined],
        ['id.apps.googleusercontent.com', undefined],
        [undefined, 'mx.boletera.mobile'],
        ['id.apps.googleusercontent.com', 'mx.boletera.mobile'],
        [' ', ','],
      ] as const) {
        if (g === undefined) delete process.env.GOOGLE_CLIENT_IDS;
        else process.env.GOOGLE_CLIENT_IDS = g;
        if (a === undefined) delete process.env.APPLE_AUDIENCES;
        else process.env.APPLE_AUDIENCES = a;
        const { social } = new AppConfigController().config();
        expect(social.google).toBe(verificador.isConfigured('google'));
        expect(social.apple).toBe(verificador.isConfigured('apple'));
        expect(isSocialProviderConfigured('google')).toBe(social.google);
      }
    });
  });
});
