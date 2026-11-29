import http from 'k6/http';
import ws from 'k6/ws';
import { check, sleep } from 'k6';

const BASE = __ENV.TARGET_BASE || 'http://118.145.147.65';
const WS_URL = BASE.replace(/^http/, 'ws') + '/ws';
const VUS = Number(__ENV.VUS || 30);
const DURATION = __ENV.DURATION || '15s';

export const options = {
  vus: VUS,
  duration: DURATION,
  tags: { scenario_name: 'mixed_live' },
};

export function setup() {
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
    check(res, { 'bid http 200': (r) => r.status === 200 });
    sleep(0.15);
  } else {
    const res = http.get(`${BASE}/api/v1/auctions`, {
      tags: { name: 'GET /api/v1/auctions' },
    });
    check(res, { 'snapshot 200': (r) => r.status === 200 });
    sleep(0.1);
  }
}

export function teardown() {
  http.del(`${BASE}/api/v1/lab/accounts`);
}
