import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.TARGET_BASE || 'http://118.145.147.65:8000';
const VUS = Number(__ENV.VUS || 30);
const DURATION = __ENV.DURATION || '15s';

export const options = {
  vus: VUS,
  duration: DURATION,
  tags: { scenario_name: 'read_snapshot' },
};

export default function () {
  const res = http.get(`${BASE}/api/v1/auctions`, {
    tags: { name: 'GET /api/v1/auctions' },
  });
  check(res, {
    'status 200': (r) => r.status === 200,
    'has auctions': (r) => r.body && r.body.indexOf('"auctions"') !== -1,
  });
  sleep(0.05);
}
