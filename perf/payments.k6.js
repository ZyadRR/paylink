// Load test for the non-functional requirement: 100 payments/second for 1 minute.
//
//   k6 run -e BASE_URL=http://localhost:3000 perf/payments.k6.js
//
// Why many customers: fraud rules are per customer (max 5 payments per 60 s and a
// daily limit), so 6,000 payments need >= 1,200 customers. setup() creates them,
// tops up their wallets, and logs them in. Needs the mock billers running.
//
// Env: TOKENS_FILE (optional), USERS (default 2000), BILLER_CODE, SERVICE_CODE, ACCOUNT_REF, RATE (100), DURATION (60s)
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://localhost:3000';
const USERS = Number(__ENV.USERS || 2000);
const RATE = Number(__ENV.RATE || 100);
const DURATION = __ENV.DURATION || '60s';
const BILLER = __ENV.BILLER_CODE || 'ELECTROCO';
const SERVICE = __ENV.SERVICE_CODE || 'ELECTRICITY';
const ACCOUNT = __ENV.ACCOUNT_REF || '1000001';

const json = { headers: { 'Content-Type': 'application/json' } };
// Optional shortcut: a JSON array of ready JWTs (see docs/analysis-quality-attributes.md).
// Skips registration and login, which are slow because passwords are hashed with argon2.
const PRESEEDED = __ENV.TOKENS_FILE ? JSON.parse(open(__ENV.TOKENS_FILE)) : null;
const doubleSpendSuspects = new Counter('payments_unexpected_status');

export const options = {
  setupTimeout: '15m',
  scenarios: {
    payments: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: 200,
      maxVUs: 600,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<2000'],
    'http_req_duration{name:payment}': ['p(95)<2000'],
    checks: ['rate>0.99'],
  },
};

function authed(token, idempotencyKey) {
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  return { headers };
}

export function setup() {
  const run = Date.now();
  if (PRESEEDED) {
    for (let i = 0; i < PRESEEDED.length; i += 50) {
      http.batch(
        PRESEEDED.slice(i, i + 50).map((t) => [
          'POST',
          `${BASE}/wallets/me/top-ups`,
          JSON.stringify({ amount: '1000.00', method: 'SIMULATED_CARD' }),
          authed(t),
        ]),
      );
    }
    return { tokens: PRESEEDED, run };
  }
  const tokens = [];
  for (let start = 0; start < USERS; start += 50) {
    const batch = [];
    for (let i = start; i < Math.min(start + 50, USERS); i++) {
      batch.push([
        'POST',
        `${BASE}/auth/register`,
        JSON.stringify({
          fullName: `Load User ${i}`,
          email: `load-${run}-${i}@example.com`,
          phone: `010${String(10000000 + i)}`,
          password: 'load-test-password-1',
        }),
        json,
      ]);
    }
    http.batch(batch);
    const logins = [];
    for (let i = start; i < Math.min(start + 50, USERS); i++) {
      logins.push([
        'POST',
        `${BASE}/auth/login`,
        JSON.stringify({ email: `load-${run}-${i}@example.com`, password: 'load-test-password-1' }),
        json,
      ]);
    }
    const responses = http.batch(logins);
    const sessions = responses.map((r) => r.json('accessToken')).filter(Boolean);
    http.batch(
      sessions.map((t) => [
        'POST',
        `${BASE}/wallets/me/top-ups`,
        JSON.stringify({ amount: '1000.00', method: 'SIMULATED_CARD' }),
        authed(t),
      ]),
    );
    sessions.forEach((t) => tokens.push(t));
  }
  if (tokens.length < USERS * 0.95) {
    throw new Error(`Only ${tokens.length}/${USERS} users could be prepared`);
  }
  return { tokens, run };
}

export default function (data) {
  const token = data.tokens[(__VU * 100003 + __ITER * 7919 + Date.now()) % data.tokens.length];
  const key = `perf-${data.run}-${__VU}-${__ITER}`;
  const res = http.post(
    `${BASE}/payments`,
    JSON.stringify({ billerCode: BILLER, serviceCode: SERVICE, accountReference: ACCOUNT }),
    { ...authed(token, key), tags: { name: 'payment' } },
  );
  const ok = check(res, { 'payment accepted (2xx)': (r) => r.status >= 200 && r.status < 300 });
  if (!ok) doubleSpendSuspects.add(1);
}

export function handleSummary(data) {
  const m = data.metrics;
  const seconds = parseInt(DURATION, 10);
  const pay = m['http_req_duration{name:payment}'];
  const started = m.iterations ? m.iterations.values.count : 0;
  const dropped = m.dropped_iterations ? m.dropped_iterations.values.count : 0;
  const summary = {
    targetRatePerSecond: RATE,
    durationSeconds: seconds,
    paymentsTarget: RATE * seconds,
    paymentsStarted: started,
    paymentsNotStartedForLackOfVUs: dropped,
    achievedStartedPerSecond: Number((started / seconds).toFixed(1)),
    failedRateAllRequests: m.http_req_failed.values.rate,
    paymentP95Ms: pay ? pay.values['p(95)'] : null,
    paymentP99Ms: pay ? pay.values['p(99)'] : null,
  };
  return {
    stdout: `\nPERF RESULT ${JSON.stringify(summary, null, 2)}\n`,
    'perf/last-result.json': JSON.stringify(summary, null, 2),
  };
}
