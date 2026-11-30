import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.TARGET_BASE || 'http://118.145.147.65:8000';
const MAX_VUS = Number(__ENV.VUS || 100);
const TOTAL_SEC = Math.max(20, parseInt((__ENV.DURATION || '45s').replace('s', ''), 10) || 45);

const s1 = Math.max(5, Math.floor(TOTAL_SEC * 0.25));
const s2 = Math.max(5, Math.floor(TOTAL_SEC * 0.35));
const s3 = Math.max(5, Math.floor(TOTAL_SEC * 0.30));
const s4 = Math.max(3, TOTAL_SEC - s1 - s2 - s3);

export const options = {
  scenarios: {
    ramping_load: {
      executor: 'ramping-vus',
      startVUs: Math.max(5, Math.floor(MAX_VUS * 0.1)),
      stages: [
        { duration: `${s1}s`, target: Math.max(10, Math.floor(MAX_VUS * 0.3)) },
        { duration: `${s2}s`, target: Math.max(20, Math.floor(MAX_VUS * 0.7)) },
        { duration: `${s3}s`, target: MAX_VUS },
        { duration: `${s4}s`, target: 0 },
      ],
      gracefulRampDown: '3s',
    },
  },
  tags: { scenario_name: 'ramp_bid' },
};

export function setup() {
  const tokens = [];
  for (let i = 1; i <= 16; i++) {
    const username = `k6_buyer_${i}`;
    let res = http.post(
      `${BASE}/api/v1/auth/login`,
      JSON.stringify({ username, password: 'k6password123' }),
      { headers: { 'Content-Type': 'application/json' } }
    );
    if (res.status !== 200) {
      res = http.post(
        `${BASE}/api/v1/auth/register`,
        JSON.stringify({ username, password: 'k6password123', name: `压测买家${i}`, role: 'BUYER' }),
        { headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (res.status === 200 && res.json('token')) tokens.push(res.json('token'));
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
  if (__VU % 3 === 0 && data.auctionId && data.tokens.length > 0) {
    const token = data.tokens[(__VU - 1) % data.tokens.length];
    const amount = data.basePrice + 50 + ((__ITER * MAX_VUS + __VU) * 20);
    const res = http.post(
      `${BASE}/api/v1/auctions/${data.auctionId}/bids`,
      JSON.stringify({ amount, requestId: `k6r_${__VU}_${__ITER}_${Date.now()}` }),
      {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        tags: { name: 'POST /api/v1/auctions/:id/bids' },
      }
    );
    check(res, { 'bid no 5xx': (r) => r.status < 500 });
  } else {
    const res = http.get(`${BASE}/api/v1/auctions`, {
      tags: { name: 'GET /api/v1/auctions' },
    });
    check(res, { 'snapshot 200': (r) => r.status === 200 });
  }
  sleep(0.08);
}
