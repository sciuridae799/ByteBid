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
  const buyerUsernames = ['lin', 'chen', 'su', 'zhou', 'tang'];
  const tokens = [];
  for (const u of buyerUsernames) {
    const r = http.post(
      `${BASE}/api/v1/auth/login`,
      JSON.stringify({ username: u, password: '123456' }),
      { headers: { 'Content-Type': 'application/json' } }
    );
    if (r.status === 200) {
      const body = r.json();
      if (body && body.token) tokens.push(body.token);
    }
  }

  // Ensure there is an active LIVE auction
  let snap = http.get(`${BASE}/api/v1/snapshot`).json();
  let live = (snap.auctions || []).find((a) => a.status === 'LIVE');
  if (!live) {
    const mRes = http.post(
      `${BASE}/api/v1/auth/login`,
      JSON.stringify({ username: 'anchor', password: '123456' }),
      { headers: { 'Content-Type': 'application/json' } }
    );
    const mToken = mRes.status === 200 ? mRes.json().token : '';
    const prodId = (snap.products && snap.products[0] && snap.products[0].id) || 'prod_jade_01';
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
      snap = http.get(`${BASE}/api/v1/snapshot`).json();
      live = (snap.auctions || []).find((a) => a.status === 'LIVE');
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
  const token = data.tokens[(__VU + __ITER) % data.tokens.length];
  // Compute an escalating candidate price to trigger genuine Lua accepts & realistic contention
  const bump = ((__ITER * data.tokens.length + __VU) * 20);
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
