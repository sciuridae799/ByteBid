import http from 'k6/http';
import ws from 'k6/ws';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';

const BASE = __ENV.TARGET_BASE || 'http://118.145.147.65:8000';
const WS_URL = BASE.replace(/^http/, 'ws') + '/ws';
const VUS = Number(__ENV.VUS || 30);
const DURATION_SEC = Math.max(5, parseInt((__ENV.DURATION || '15s').replace('s', ''), 10) || 15);
const LOAD_MODE = (__ENV.LOAD_MODE || 'constant').toLowerCase();

export const server5xxRate = new Rate('server_5xx');

function buildScenarios() {
  if (LOAD_MODE === 'ramp') {
    const s1 = Math.max(3, Math.floor(DURATION_SEC * 0.25));
    const s2 = Math.max(3, Math.floor(DURATION_SEC * 0.35));
    const s3 = Math.max(3, Math.floor(DURATION_SEC * 0.30));
    const s4 = Math.max(2, DURATION_SEC - s1 - s2 - s3);
    return {
      ramping: {
        executor: 'ramping-vus',
        startVUs: Math.max(2, Math.floor(VUS * 0.15)),
        stages: [
          { duration: `${s1}s`, target: Math.max(5, Math.floor(VUS * 0.35)) },
          { duration: `${s2}s`, target: Math.max(10, Math.floor(VUS * 0.7)) },
          { duration: `${s3}s`, target: VUS },
          { duration: `${s4}s`, target: 0 },
        ],
        gracefulRampDown: '2s',
      },
    };
  }
  return {
    steady: {
      executor: 'constant-vus',
      vus: VUS,
      duration: `${DURATION_SEC}s`,
    },
  };
}

export const options = {
  scenarios: buildScenarios(),
  thresholds: {
    server_5xx: [{ threshold: 'rate<0.10', abortOnFail: true, delayAbortEval: '5s' }],
    http_req_duration: ['p(99)<200'],
  },
  tags: { scenario_name: 'mixed_live', load_mode: LOAD_MODE },
};

function getBuyerTokens(count) {
  const tokens = [];
  const cap = Math.min(Math.max(count, 4), 16);
  for (let i = 1; i <= cap; i++) {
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
  const tokens = getBuyerTokens(Math.ceil(VUS / 4));
  const aucResp = http.get(`${BASE}/api/v1/auctions`, { headers: { 'X-ByteBid-Loadtest': '1' } }).json();
  const live = (aucResp.auctions || []).find((a) => a.status === 'LIVE');
  return {
    tokens,
    auctionId: live ? live.id : '',
    basePrice: live ? (live.currentPrice || 100) : 100,
  };
}

export default function (data) {
  const role = __VU % 5;
  if (role === 0) {
    const res = ws.connect(WS_URL, { headers: { 'X-ByteBid-Loadtest': '1' } }, function (socket) {
      socket.on('open', () => {
        socket.send(JSON.stringify({ type: 'PING', ts: Date.now() }));
      });
      socket.setTimeout(() => socket.close(), 3000);
    });
    check(res, { 'ws connected 101': (r) => r && r.status === 101 });
  } else if (role === 1 && data.auctionId && data.tokens.length > 0) {
    const token = data.tokens[(__VU - 1) % data.tokens.length];
    const amount = data.basePrice + 50 + ((__ITER * VUS + __VU) * 20);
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
    sleep(0.15);
  } else {
    const res = http.get(`${BASE}/api/v1/auctions`, {
      headers: { 'X-ByteBid-Loadtest': '1' },
      tags: { name: 'GET /api/v1/auctions' },
    });
    server5xxRate.add(res.status >= 500 || res.status === 0);
    check(res, { 'snapshot 200': (r) => r.status === 200 });
    sleep(0.1);
  }
}
