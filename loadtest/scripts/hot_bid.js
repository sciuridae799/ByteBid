import http from 'k6/http';
import { check } from 'k6';
import { Rate } from 'k6/metrics';

const BASE = __ENV.TARGET_BASE || 'http://118.145.147.65:8000';
const TARGET_RPS = Math.max(5, Number(__ENV.TARGET_RPS || 100));
const DURATION_SEC = Math.max(5, parseInt((__ENV.DURATION || '15s').replace('s', ''), 10) || 15);
const LOAD_MODE = (__ENV.LOAD_MODE || 'constant').toLowerCase();

export const server5xxRate = new Rate('server_5xx');

function buildOpenLoopScenarios() {
  const preVUs = Math.min(180, Math.max(20, Math.ceil(TARGET_RPS * 0.4)));
  const maxVUs = Math.min(300, Math.max(60, TARGET_RPS));
  if (LOAD_MODE === 'ramp') {
    const s1 = Math.max(3, Math.floor(DURATION_SEC * 0.25));
    const s2 = Math.max(3, Math.floor(DURATION_SEC * 0.35));
    const s3 = Math.max(3, Math.floor(DURATION_SEC * 0.30));
    const s4 = Math.max(2, DURATION_SEC - s1 - s2 - s3);
    return {
      open_loop_ramp: {
        executor: 'ramping-arrival-rate',
        startRate: Math.max(5, Math.floor(TARGET_RPS * 0.15)),
        timeUnit: '1s',
        preAllocatedVUs: preVUs,
        maxVUs,
        stages: [
          { duration: `${s1}s`, target: Math.max(10, Math.floor(TARGET_RPS * 0.35)) },
          { duration: `${s2}s`, target: Math.max(20, Math.floor(TARGET_RPS * 0.70)) },
          { duration: `${s3}s`, target: TARGET_RPS },
          { duration: `${s4}s`, target: Math.max(5, Math.floor(TARGET_RPS * 0.15)) },
        ],
      },
    };
  }
  return {
    open_loop_constant: {
      executor: 'constant-arrival-rate',
      rate: TARGET_RPS,
      timeUnit: '1s',
      duration: `${DURATION_SEC}s`,
      preAllocatedVUs: preVUs,
      maxVUs,
    },
  };
}

export const options = {
  scenarios: buildOpenLoopScenarios(),
  thresholds: {
    server_5xx: [{ threshold: 'rate<0.10', abortOnFail: true, delayAbortEval: '5s' }],
    http_req_duration: ['p(99)<200'],
  },
  tags: { scenario_name: 'hot_bid', load_mode: LOAD_MODE },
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

function getBuyerTokens() {
  const tokens = [];
  for (let i = 1; i <= 20; i++) {
    const username = `k6_buyer_${i}`;
    let res = http.post(
      `${BASE}/api/v1/auth/login`,
      JSON.stringify({ username, password: 'k6password123' }),
      { headers: { 'Content-Type': 'application/json', 'X-ByteBid-Loadtest': '1' } }
    );
    if (res.status !== 200) {
      res = http.post(
        `${BASE}/api/v1/auth/register`,
        JSON.stringify({ username, password: 'k6password123', name: `压测买家${i}`, role: 'BUYER' }),
        { headers: { 'Content-Type': 'application/json', 'X-ByteBid-Loadtest': '1' } }
      );
    }
    if (res.status === 200 && res.json('token')) tokens.push(res.json('token'));
  }
  return tokens;
}

function ensureLiveAuction() {
  let aucResp = http.get(`${BASE}/api/v1/auctions`, { headers: { 'X-ByteBid-Loadtest': '1' } }).json();
  let live = (aucResp.auctions || []).find((a) => a.status === 'LIVE');
  if (live) return live;

  const mRes = http.post(
    `${BASE}/api/v1/auth/login`,
    JSON.stringify({ username: 'anchor', password: '123456' }),
    { headers: { 'Content-Type': 'application/json', 'X-ByteBid-Loadtest': '1' } }
  );
  const mToken = mRes.status === 200 ? mRes.json('token') : '';
  const prodResp = http.get(`${BASE}/api/v1/products`, { headers: { 'X-ByteBid-Loadtest': '1' } }).json();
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
        'X-ByteBid-Loadtest': '1',
        Authorization: `Bearer ${mToken}`,
      },
    }
  );
  if (launchRes.status === 200) return launchRes.json();
  aucResp = http.get(`${BASE}/api/v1/auctions`, { headers: { 'X-ByteBid-Loadtest': '1' } }).json();
  return (aucResp.auctions || []).find((a) => a.status === 'LIVE');
}

export function setup() {
  const tokens = getBuyerTokens();
  const live = ensureLiveAuction();
  return {
    tokens,
    auctionId: live ? live.id : '',
    basePrice: live ? (live.currentPrice || 100) : 100,
  };
}

export default function (data) {
  if (!data.auctionId || !data.tokens || data.tokens.length === 0) return;
  const token = data.tokens[(__VU - 1) % data.tokens.length];
  const bump = ((__ITER * 31 + __VU) * 20);
  const amount = data.basePrice + ruleStep(data.basePrice) + bump;
  const reqId = `k6_${__VU}_${__ITER}_${Date.now()}`;

  const res = http.post(
    `${BASE}/api/v1/auctions/${data.auctionId}/bids`,
    JSON.stringify({ amount, requestId: reqId }),
    {
      headers: {
        'Content-Type': 'application/json',
        'X-ByteBid-Loadtest': '1',
        Authorization: `Bearer ${token}`,
      },
      tags: { name: 'POST /api/v1/auctions/:id/bids' },
    }
  );

  server5xxRate.add(res.status >= 500 || res.status === 0);
  check(res, {
    'no 5xx server error': (r) => r.status > 0 && r.status < 500,
    'handled cleanly by Lua': (r) => r.status === 200 || r.status === 400 || r.status === 409,
  });
}
