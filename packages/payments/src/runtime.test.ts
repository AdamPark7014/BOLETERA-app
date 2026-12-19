import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { demoPaymentsAllowed, isDevRuntime } from './runtime.ts';

describe('isDevRuntime', () => {
  it('solo desarrollo, pruebas o sin NODE_ENV', () => {
    assert.equal(isDevRuntime({ NODE_ENV: 'development' }), true);
    assert.equal(isDevRuntime({ NODE_ENV: 'test' }), true);
    assert.equal(isDevRuntime({}), true);
    assert.equal(isDevRuntime({ NODE_ENV: 'production' }), false);
    // blackticketapp.com corre así: es un servidor real.
    assert.equal(isDevRuntime({ NODE_ENV: 'staging' }), false);
  });
});

describe('demoPaymentsAllowed', () => {
  it('apagado en el servidor salvo PAYMENTS_DEMO=1, y nunca en production', () => {
    assert.equal(demoPaymentsAllowed({ NODE_ENV: 'development' }), true);
    assert.equal(demoPaymentsAllowed({ NODE_ENV: 'staging' }), false);
    assert.equal(demoPaymentsAllowed({ NODE_ENV: 'staging', PAYMENTS_DEMO: '1' }), true);
    assert.equal(demoPaymentsAllowed({ NODE_ENV: 'production', PAYMENTS_DEMO: '1' }), false);
  });
});
