import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.TARGET_BASE || 'http://118.145.147.65';
const VUS = Number(__ENV.VUS || 30);
const DURATION = __ENV.DURATION || '15s';

export const options = {
  vus: VUS,
  duration: DURATION,
  tags: { scenario_name: 'hot_bid' },
};

function ruleStep(p) {
  if (p < 50) return 5;
  if (p < 150) return 10;
  if (p < 350) return 20;
  if (p < 1000) return 50;
  if (p < 2000) return 100;
  if (p < 4000) return 200;
  if (p < 10000) return 500;
  return 1000;
}

export function setup() {
  // 1. Seed N real buyer accounts in MySQL (1 VU = 1 distinct real buyer + real JWT)
  const seedRes = http.post(
    `${BASE}/api/v1/lab/accounts/seed`,
    JSON.stringify({ count: VUS }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  const tokens = [];
  if (seedRes.status === 200) {
    const body = seedRes.json();
    for (const acc of (body.accounts || [])) {
      if (acc.token) tokens.push(acc.token);
    }
  }

  // 2. Ensure there is an active LIVE auction
  let aucResp = http.get(`${BASE}/api/v1/auctions`).json();
  let live = (aucResp.auctions || []).find((a) => a.status === 'LIVE');
  if (!live) {
    const mRes = http.post(
      `${BASE}/api/v1/auth/login`,
      JSON.stringify({ username: 'anchor', password: '123456' }),
      { headers: { 'Content-Type': 'application/json' } }
    );
    const mToken = mRes.status === 200 ? mRes.json().token : '';
    const prodResp = http.get(`${BASE}/api/v1/products`).json();
    const prodId = (prodResp.products && prodResp.products[0] && prodResp.products[0].id) || 'prod_jade_01';
    const launchRes = http.post(
      `${BASE}/api/v1/auctions/launch`,
      JSON.stringify({
        productId: prodId,
        rule: {
          startPrice: 100,
          incrementMode: 'RULE_BASED',
          fixedIncrement: 10,
          buyoutPrice: null,
          durationSec: 180,
          extendSec: 10,
          payWindowSec: 86400,
        },
      }),
      {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${mToken}`,
        },
      }
    );
    if (launchRes.status === 200) {
      live = launchRes.json();
    } else {
      aucResp = http.get(`${BASE}/api/v1/auctions`).json();
      live = (aucResp.auctions || []).find((a) => a.status === 'LIVE');
    }
  }
  return {
    tokens,
    auctionId: live ? live.id : '',
    basePrice: live ? (live.currentPrice || 100) : 100,
  };
}

export default function (data) {
  if (!data.auctionId || !data.tokens || data.tokens.length === 0) {
    sleep(0.5);
    return;
  }
  // Strict 1 VU = 1 unique real buyer account
  const token = data.tokens[(__VU - 1) % data.tokens.length];
  const bump = ((__ITER * VUS + __VU) * 20);
  const amount = data.basePrice + ruleStep(data.basePrice) + bump;
  const reqId = `k6_${__VU}_${__ITER}_${Date.now()}`;

  const res = http.post(
    `${BASE}/api/v1/auctions/${data.auctionId}/bids`,
    JSON.stringify({ amount, requestId: reqId }),
    {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      tags: { name: 'POST /api/v1/auctions/:id/bids' },
    }
  );

  check(res, {
    'no 5xx server error': (r) => r.status < 500,
    'http 200 handled by Lua': (r) => r.status === 200,
  });
  sleep(0.08);
}

export function teardown() {
  // Automatically clean up temporary loadtest accounts, bids, and orders
  http.del(`${BASE}/api/v1/lab/accounts`);
}
