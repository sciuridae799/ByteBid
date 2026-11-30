import http from 'k6/http';
import ws from 'k6/ws';
import { check } from 'k6';
import { Rate } from 'k6/metrics';

const BASE = __ENV.TARGET_BASE || 'http://118.145.147.65:8000';
const WS_URL = BASE.replace(/^http/, 'ws') + '/ws';
const TARGET_RPS = Math.max(5, Number(__ENV.TARGET_RPS || 100));
const DURATION_SEC = Math.max(5, parseInt((__ENV.DURATION || '15s').replace('s', ''), 10) || 15);
const LOAD_MODE = (__ENV.LOAD_MODE || 'constant').toLowerCase();

export const server5xxRate = new Rate('server_5xx');

function buildOpenLoopScenarios() {
  const preVUs = Math.min(180, Math.max(20, Math.ceil(TARGET_RPS * 0.45)));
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
  tags: { scenario_name: 'mixed_live', load_mode: LOAD_MODE },
};

function getBuyerTokens() {
  const tokens = [];
  for (let i = 1; i <= 16; i++) {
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

export function setup() {
  const tokens = getBuyerTokens();
  const aucResp = http.get(`${BASE}/api/v1/auctions`, { headers: { 'X-ByteBid-Loadtest': '1' } }).json();
  const live = (aucResp.auctions || []).find((a) => a.status === 'LIVE');
  return {
    tokens,
    auctionId: live ? live.id : '',
    basePrice: live ? (live.currentPrice || 100) : 100,
  };
}

export default function (data) {
  const role = (__ITER + __VU) % 10;
  if (role === 0) {
    const res = ws.connect(WS_URL, { headers: { 'X-ByteBid-Loadtest': '1' } }, function (socket) {
      socket.on('open', () => {
        socket.send(JSON.stringify({ type: 'PING', ts: Date.now() }));
      });
      socket.setTimeout(() => socket.close(), 600);
    });
    check(res, { 'ws connected 101': (r) => r && r.status === 101 });
  } else if (role <= 2 && data.auctionId && data.tokens.length > 0) {
    const token = data.tokens[(__VU - 1) % data.tokens.length];
    const amount = data.basePrice + 50 + ((__ITER * 31 + __VU) * 20);
    const res = http.post(
      `${BASE}/api/v1/auctions/${data.auctionId}/bids`,
      JSON.stringify({ amount, requestId: `k6m_${__VU}_${__ITER}_${Date.now()}` }),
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
    check(res, { 'bid no 5xx': (r) => r.status > 0 && r.status < 500 });
  } else {
    const res = http.get(`${BASE}/api/v1/auctions`, {
      headers: { 'X-ByteBid-Loadtest': '1' },
      tags: { name: 'GET /api/v1/auctions' },
    });
    server5xxRate.add(res.status >= 500 || res.status === 0);
    check(res, { 'snapshot 200': (r) => r.status === 200 });
  }
}
