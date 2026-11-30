import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.TARGET_BASE || 'http://118.145.147.65:8000';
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

function getBuyerTokens(count) {
  const tokens = [];
  const cap = Math.min(Math.max(count, 5), 24);
  for (let i = 1; i <= cap; i++) {
    const username = `k6_buyer_${i}`;
    let res = http.post(
      `${BASE}/api/v1/auth/login`,
      JSON.stringify({ username, password: 'k6password123' }),
      { headers: { 'Content-Type': 'application/json' }, tags: { name: 'POST /api/v1/auth/login' } }
    );
    if (res.status !== 200) {
      res = http.post(
        `${BASE}/api/v1/auth/register`,
        JSON.stringify({ username, password: 'k6password123', name: `压测买家${i}`, role: 'BUYER' }),
        { headers: { 'Content-Type': 'application/json' }, tags: { name: 'POST /api/v1/auth/register' } }
      );
    }
    if (res.status === 200) {
      const tok = res.json('token');
      if (tok) tokens.push(tok);
    }
  }
  return tokens;
}

function ensureLiveAuction() {
  let aucResp = http.get(`${BASE}/api/v1/auctions`).json();
  let live = (aucResp.auctions || []).find((a) => a.status === 'LIVE');
  if (live) return live;

  const mRes = http.post(
    `${BASE}/api/v1/auth/login`,
    JSON.stringify({ username: 'anchor', password: '123456' }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  const mToken = mRes.status === 200 ? mRes.json('token') : '';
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
  if (launchRes.status === 200) return launchRes.json();
  aucResp = http.get(`${BASE}/api/v1/auctions`).json();
  return (aucResp.auctions || []).find((a) => a.status === 'LIVE');
}

export function setup() {
  const tokens = getBuyerTokens(VUS);
  const live = ensureLiveAuction();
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
    'handled cleanly by Lua': (r) => r.status === 200 || r.status === 400 || r.status === 409,
  });
  sleep(0.08);
}
