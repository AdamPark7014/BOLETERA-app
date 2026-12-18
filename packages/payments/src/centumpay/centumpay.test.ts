import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { afterEach, describe, it } from 'node:test';
import {
  CentumPayProvider,
  centumPayAccountAllowed,
} from '../../dist/providers/centumpay.provider.js';
import {
  CENTUMPAY_CONTRACT,
  centumPayToken,
  verifyWebhook,
} from '../../dist/centumpay/contract.js';
import { totpCode } from '../../dist/centumpay/totp.js';

/**
 * Prueba contra dist/ con un servidor falso que responde como dice el Manual
 * de Integración de CentumPay v1.00. Todos los valores son de prueba.
 */

const originalFetch = globalThis.fetch;
// Semilla del RFC 6238 ("12345678901234567890") en base32: valor de prueba.
const SEED = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const account = {
  id: 'pga_prueba',
  provider: 'centumpay' as const,
  credentials: {
    apiKey: 'llave-de-prueba',
    apiSecret: 'secreto-de-prueba',
    apiTotp: SEED,
    apiHash: 'hash-de-prueba',
  },
  webUrl: 'https://payasos.ejemplo.test',
  apiUrl: 'https://payasos.ejemplo.test',
  testMode: true,
};
const ctx = {
  amount: 150,
  currency: 'MXN',
  orderId: 'ord_1',
  channel: 'WEB' as const,
  buyerEmail: 'comprador@ejemplo.test',
  buyerName: 'Ana Prueba',
  metadata: { publicId: 'pub-1', eventName: 'Show de payasos' },
};

type Call = { url: string; body: any };
const ok = (payload: unknown) => ({ status: { code: '0', description: 'Message ok.' }, payload });

function mockApi(byMethod: Record<string, unknown>, calls: Call[] = []) {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url: String(input), body });
    const answer = byMethod[body?.method];
    if (!answer) {
      return new Response(
        JSON.stringify({ status: { code: '7005', description: 'ERROR' }, payload: {} })
      );
    }
    return new Response(JSON.stringify(answer), { status: 200 });
  }) as typeof fetch;
  return calls;
}

function signedSale(status: string, token = 'venta-1') {
  const body = {
    event: 'sale',
    amount: '150.00',
    currency: 'mxn',
    status,
    token,
    order_details: {},
  };
  const auth = createHmac('sha256', 'secreto-de-prueba')
    .update(`llave-de-prueba${body.event}${body.amount}${body.currency}${body.status}${body.token}`)
    .digest('hex');
  return { ...body, auth };
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('CentumPay', () => {
  it('código temporal: vectores del RFC 6238', () => {
    assert.equal(totpCode(SEED, { digits: 8, now: 59_000 }), '94287082');
    assert.equal(totpCode(SEED, { now: 59_000 }), '287082');
  });

  it('token de autorización como el ejemplo del manual', () => {
    const secret = '7ab134dfe1cb4c60a72abba2e0cec88178a466b2622e45159a1233b3f917dd4c';
    const token = centumPayToken({ apiKey: 'ABCDEFG123456', apiSecret: secret }, '000000');
    assert.match(token, /^2ba6f0c8dc6823be9f1796df810cdc3c6a561802d/);
  });

  it('contrato confirmado; el cobro real sigue cerrado hasta homologar', async () => {
    assert.equal(CENTUMPAY_CONTRACT.confirmed, true);
    assert.equal(centumPayAccountAllowed({ testMode: true }), true);
    assert.equal(centumPayAccountAllowed({ testMode: false }), CENTUMPAY_CONTRACT.liveApproved);
    await assert.rejects(
      new CentumPayProvider({ ...CENTUMPAY_CONTRACT, liveApproved: false }).createIntent({
        ...ctx,
        account: { ...account, testMode: false },
      }),
      /homologación/
    );
  });

  it('sin cuenta o sin llaves no cobra', async () => {
    const provider = new CentumPayProvider();
    await assert.rejects(provider.createIntent(ctx), /no tiene llaves/);
    await assert.rejects(
      provider.createIntent({ ...ctx, account: { ...account, credentials: { apiKey: 'x' } } }),
      /no tiene llaves/
    );
  });

  it('el resumen viaja sin acentos: CentumPay los pinta como u00f3', async () => {
    const calls = mockApi({ get_token: ok([{ token: 'venta-1', mode: 'BNTE' }]) });
    await new CentumPayProvider().createIntent({
      ...ctx,
      account,
      metadata: { publicId: 'pub-1', eventName: 'Año · Función de prueba', quantity: '2' },
    });
    const body = JSON.stringify(calls[0].body);
    assert.ok(body.includes('Ano - Funcion de prueba'));
    assert.ok(body.includes('"client_phone":false'));
    assert.ok(body.includes('"cant":2,"price":150,"item_price":75'));
    assert.ok(!/[^\x20-\x7e]/.test(body));
  });

  it('get_token en el ambiente de pruebas y liga al CheckOut', async () => {
    const calls = mockApi({ get_token: ok([{ token: 'venta-1', mode: 'BNTE' }]) });
    const intent = await new CentumPayProvider().createIntent({ ...ctx, account });
    const [call] = calls;
    assert.equal(call.url, CENTUMPAY_CONTRACT.apiUrl.test);
    assert.equal(call.body.group, 'wmx_api');
    assert.equal(call.body.method, 'get_token');
    assert.equal(call.body.api_key, 'llave-de-prueba');
    assert.match(call.body.token, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(call).includes('secreto-de-prueba'));
    assert.equal(call.body.data.web_site, 'https://payasos.ejemplo.test');
    assert.equal(call.body.data.order_details.my_id, 'ord_1');
    assert.equal(call.body.data.order_details.wl_name, 'wl_centumpay');
    assert.equal(call.body.data.tx_info.cart.total, 150);
    assert.equal(intent.intentId, 'venta-1');
    assert.equal(
      intent.redirectUrl,
      'https://test-api-centumpay.centum.mx/CheckOut?ApiKey=llave-de-prueba&Token=venta-1&Hash=hash-de-prueba'
    );
  });

  it('un error de CentumPay sale con su descripción', async () => {
    mockApi({});
    await assert.rejects(
      new CentumPayProvider().createIntent({ ...ctx, account }),
      /CentumPay 7005/
    );
  });

  it('el aviso exige auth válido y el estado sale de token_status', async () => {
    const provider = new CentumPayProvider();
    const forged = { ...signedSale('approved'), auth: 'f'.repeat(64) };
    assert.equal(verifyWebhook(forged, account.credentials), false);
    await assert.rejects(
      provider.handleWebhook({ body: forged, headers: {} }, undefined, account),
      /firma/
    );

    // El aviso dice approved pero la API dice pending: manda la API.
    mockApi({ token_status: ok([{ status: 'pending' }]) });
    const pending = await provider.handleWebhook(
      { body: signedSale('approved'), headers: {} },
      undefined,
      account
    );
    assert.equal(pending.intentId, 'venta-1');
    assert.equal(pending.status, 'pending');

    mockApi({ token_status: ok([{ status: 'approved' }]) });
    const paid = await provider.handleWebhook(
      { body: signedSale('approved'), headers: {} },
      undefined,
      account
    );
    assert.equal(paid.status, 'completed');
    assert.equal(paid.amount, 150);
    assert.equal(paid.currency, 'MXN');

    mockApi({ token_status: ok([{ status: 'declined' }]) });
    const declined = await provider.handleWebhook(
      { body: signedSale('declined'), headers: {} },
      undefined,
      account
    );
    assert.equal(declined.status, 'failed');
  });

  it('registra la dirección de avisos de la cuenta', async () => {
    const calls = mockApi({ set_sale_webhook: ok([]), test_sale_webhook: ok([]) });
    const { webhookUrl } = await new CentumPayProvider().registerWebhook(account);
    assert.equal(
      webhookUrl,
      'https://payasos.ejemplo.test/api/v1/payments/webhooks/centumpay/pga_prueba'
    );
    assert.equal(calls[0].body.data.webhook_url, webhookUrl);
    assert.equal(calls[1].body.method, 'test_sale_webhook');
  });

  it('las devoluciones no van por API y lo dice', async () => {
    const result = await new CentumPayProvider().refund('venta-1', 0, account);
    assert.equal(result.success, false);
    assert.match(result.error ?? '', /portal de CentumPay/);
  });
});
