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
  const buyerUsernames = ['lin', 'chen', 'su', 'zhou', 'tang'];
  const tokens = [];
  for (const u of buyerUsernames) {
    const r = http.post(
      `${BASE}/api/v1/auth/login`,
      JSON.stringify({ username: u, password: '123456' }),
      { headers: { 'Content-Type': 'application/json' } }
    );
    if (r.status === 200 && r.json().token) tokens.push(r.json().token);
  }
  const snap = http.get(`${BASE}/api/v1/snapshot`).json();
  const live = (snap.auctions || []).find((a) => a.status === 'LIVE');
  return {
    tokens,
    auctionId: live ? live.id : '',
    basePrice: live ? (live.currentPrice || 100) : 100,
  };
}

export default function (data) {
  const role = __VU % 5;
  if (role === 0) {
    // 20% VUs hold live WebSocket connections receiving real-time room broadcasts
    const res = ws.connect(WS_URL, {}, function (socket) {
      socket.on('open', () => {
        socket.send(JSON.stringify({ type: 'PING', ts: Date.now() }));
      });
      socket.setTimeout(() => socket.close(), 3000);
    });
    check(res, { 'ws connected 101': (r) => r && r.status === 101 });
  } else if (role === 1 && data.auctionId && data.tokens.length > 0) {
    // 20% VUs place concurrent bids
    const token = data.tokens[(__VU + __ITER) % data.tokens.length];
    const amount = data.basePrice + 50 + ((__ITER * 10 + __VU) * 20);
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
    // 60% VUs simulate viewers reading live room snapshot
    const res = http.get(`${BASE}/api/v1/snapshot`, {
      tags: { name: 'GET /api/v1/snapshot' },
    });
    check(res, { 'snapshot 200': (r) => r.status === 200 });
    sleep(0.1);
  }
}
