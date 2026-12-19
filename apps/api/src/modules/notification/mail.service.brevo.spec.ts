import { ConfigService } from '@nestjs/config';
import { MailService, parseAddress } from './mail.service';

function service(env: Record<string, string | undefined>) {
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  return new MailService(config);
}

describe('MailService con Brevo', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('parseAddress separa nombre y correo', () => {
    expect(parseAddress('Black Ticket <noreply@blackticketapp.com>')).toEqual({
      name: 'Black Ticket',
      email: 'noreply@blackticketapp.com',
    });
    expect(parseAddress('"Black Ticket" <a@b.com>')).toEqual({
      name: 'Black Ticket',
      email: 'a@b.com',
    });
    expect(parseAddress('a@b.com')).toEqual({ email: 'a@b.com' });
  });

  it('con BREVO_API_KEY manda por la API con el PDF en base64 aunque haya SMTP_HOST', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    global.fetch = jest.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ messageId: '<abc@brevo>' }), { status: 201 });
    }) as unknown as typeof fetch;

    const mail = service({
      BREVO_API_KEY: 'k',
      SMTP_HOST: 'smtp.example.com',
      MAIL_FROM: 'Black Ticket <noreply@blackticketapp.com>',
    });
    expect(mail.isConfigured()).toBe(true);

    const result = await mail.send({
      to: 'comprador@example.com',
      subject: 'Tus boletos',
      html: '<!DOCTYPE html><html><body>Hola</body></html>',
      text: 'Hola',
      attachments: [{ filename: 'boletos.pdf', content: Buffer.from('PDF') }],
    });

    expect(result).toEqual({ sent: true, messageId: '<abc@brevo>' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.brevo.com/v3/smtp/email');
    expect((calls[0].init.headers as Record<string, string>)['api-key']).toBe('k');
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.sender).toEqual({ name: 'Black Ticket', email: 'noreply@blackticketapp.com' });
    expect(body.to).toEqual([{ email: 'comprador@example.com' }]);
    expect(body.attachment).toEqual([
      { name: 'boletos.pdf', content: Buffer.from('PDF').toString('base64') },
    ]);
    expect(body.textContent).toBe('Hola');
  });

  it('un rechazo de Brevo se relanza para que la cola reintente', async () => {
    global.fetch = jest.fn(
      async () => new Response('{"code":"unauthorized"}', { status: 401 })
    ) as unknown as typeof fetch;
    const mail = service({ BREVO_API_KEY: 'k', MAIL_FROM: 'noreply@blackticketapp.com' });
    await expect(
      mail.send({ to: 'x@example.com', subject: 'S', html: '<p>h</p>' })
    ).rejects.toThrow(/Brevo respondió 401/);
  });

  it('sin Brevo ni SMTP en producción lanza el error de correo no configurado', async () => {
    const mail = service({ NODE_ENV: 'production' });
    expect(mail.isConfigured()).toBe(false);
    await expect(
      mail.send({ to: 'x@example.com', subject: 'S', html: '<p>h</p>' })
    ).rejects.toThrow(/BREVO_API_KEY/);
  });
});
