import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';

const BASE = __ENV.TARGET_BASE || 'http://118.145.147.65:8000';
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
    http_req_duration: ['p(99)<150'],
  },
  tags: { scenario_name: 'read_snapshot', load_mode: LOAD_MODE },
};

export default function () {
  const res = http.get(`${BASE}/api/v1/auctions`, {
    headers: { 'X-ByteBid-Loadtest': '1' },
    tags: { name: 'GET /api/v1/auctions' },
  });
  server5xxRate.add(res.status >= 500 || res.status === 0);
  check(res, {
    'status 200': (r) => r.status === 200,
    'has auctions': (r) => r.body && r.body.indexOf('"auctions"') !== -1,
  });
  sleep(0.05);
}
