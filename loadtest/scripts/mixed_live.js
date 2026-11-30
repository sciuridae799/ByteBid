import http from 'k6/http';
import ws from 'k6/ws';
import { check, sleep } from 'k6';

const BASE = __ENV.TARGET_BASE || 'http://118.145.147.65:8000';
const WS_URL = BASE.replace(/^http/, 'ws') + '/ws';
const VUS = Number(__ENV.VUS || 30);
const DURATION = __ENV.DURATION || '15s';

export const options = {
  vus: VUS,
  duration: DURATION,
  tags: { scenario_name: 'mixed_live' },
};

function getBuyerTokens(count) {
  const tokens = [];
  const cap = Math.min(Math.max(count, 4), 16);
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

export function setup() {
  const tokens = getBuyerTokens(Math.ceil(VUS / 4));
  const aucResp = http.get(`${BASE}/api/v1/auctions`).json();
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
    const res = ws.connect(WS_URL, {}, function (socket) {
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
          Authorization: `Bearer ${token}`,
        },
        tags: { name: 'POST /api/v1/auctions/:id/bids' },
      }
    );
    check(res, { 'bid no 5xx': (r) => r.status < 500 });
    sleep(0.15);
  } else {
    const res = http.get(`${BASE}/api/v1/auctions`, {
      tags: { name: 'GET /api/v1/auctions' },
    });
    check(res, { 'snapshot 200': (r) => r.status === 200 });
    sleep(0.1);
  }
}
