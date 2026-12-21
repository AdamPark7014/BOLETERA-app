import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  adoptionByTier,
  adoptionRate,
  buildMembershipAlerts,
  computeMembershipKpis,
  filterAndSortPlans,
  statusOf,
} from './plans.ts';

const plan = (extra: Record<string, unknown> = {}) =>
  ({
    id: 'p1',
    name: 'Black',
    slug: 'black',
    tier: 'Esencial',
    price: '149',
    billingPeriod: 'MONTHLY',
    active: true,
    memberCount: 861,
    maxMembers: 1500,
    benefitCount: 4,
    renewalRate: 0.78,
    ...extra,
  }) as never;

const renovacion = (status: string) =>
  ({
    id: status,
    membershipId: 'm',
    memberName: 'x',
    planName: 'p',
    expiresAt: '2027-01-01',
    status,
  }) as never;

test('el estado de un plan sale de si está activo y de su cupo', () => {
  assert.equal(statusOf(plan()), 'active');
  assert.equal(statusOf(plan({ active: false })), 'inactive');
  assert.equal(statusOf(plan({ memberCount: 1500 })), 'full');
  assert.equal(statusOf(plan({ maxMembers: null, memberCount: 9999 })), 'active');
});

test('la adopción es miembros sobre cupo, y sin cupo no se inventa un porcentaje', () => {
  assert.equal(Math.round(adoptionRate(plan()) * 100), 57);
  assert.equal(adoptionRate(plan({ maxMembers: null, memberCount: 0 })), 0);
});

test('las cifras salen de las métricas de la API y, si faltan, de los planes', () => {
  const k = computeMembershipKpis(
    [plan(), plan({ id: 'p2', memberCount: 100, price: 299, maxMembers: 100 })],
    undefined
  );
  assert.equal(k.activeMembers, 961);
  assert.equal(k.revenueCents, (861 * 149 + 100 * 299) * 100);
  assert.equal(k.planCount, 2);
  const m = computeMembershipKpis([plan()], {
    activeMembers: 1284,
    benefitsRedeemed: 3906,
    renewalRate: 71,
    retention12m: 0.64,
    revenue: '480367',
  });
  assert.equal(m.activeMembers, 1284);
  assert.equal(m.renewalRate, 0.71);
  assert.equal(m.retention12m, 0.64);
  assert.equal(m.revenueCents, 48036700);
});

test('Atención junta casos con su cuenta, su destino y el texto del enlace', () => {
  const avisos = buildMembershipAlerts(
    [plan({ memberCount: 1500 }), plan({ id: 'p2', active: false })],
    [renovacion('OVERDUE'), renovacion('OVERDUE'), renovacion('DUE')],
    [
      { id: 'b', name: 'b', type: 't', redemptionLimit: 100, redemptionsUsed: 5, active: true },
    ] as never
  );
  const por = Object.fromEntries(avisos.map((a) => [a.id, a]));
  assert.equal(por.overdue!.text, '2 renovaciones vencidas');
  assert.equal(por.overdue!.action, 'Ver las 2');
  assert.equal(por.overdue!.target, 'renewals');
  assert.equal(por.due!.text, '1 renovación por vencer');
  assert.equal(por.due!.action, 'Verla');
  assert.equal(por.full!.text, '1 plan sin cupo');
  assert.equal(por.full!.action, 'Ver el plan');
  assert.equal(por['low-usage']!.target, 'benefits');
  assert.equal(por.inactive!.count, 1);
  assert.deepEqual(buildMembershipAlerts([plan()], [], []), []);
});

test('los niveles se agrupan y se ordenan por miembros', () => {
  const t = adoptionByTier([
    plan({ tier: 'Plus', memberCount: 312 }),
    plan({ id: 'p2', tier: 'Esencial', memberCount: 861 }),
    plan({ id: 'p3', tier: 'Esencial', memberCount: 10 }),
  ]);
  assert.deepEqual(
    t.map((x) => [x.tier, x.members, x.plans]),
    [
      ['Esencial', 871, 2],
      ['Plus', 312, 1],
    ]
  );
});

test('buscar y ordenar planes', () => {
  const lista = [
    plan(),
    plan({ id: 'p2', name: 'Black Plus', slug: 'black-plus', tier: 'Plus', memberCount: 312 }),
  ];
  assert.deepEqual(
    filterAndSortPlans(lista, { query: 'plus', status: 'all', sort: 'members' }).map((p) => p.name),
    ['Black Plus']
  );
  assert.deepEqual(
    filterAndSortPlans(lista, { query: '', status: 'all', sort: 'name' }).map((p) => p.name),
    ['Black', 'Black Plus']
  );
  assert.equal(filterAndSortPlans(lista, { query: '', status: 'full', sort: 'members' }).length, 0);
});
