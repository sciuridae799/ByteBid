import http from 'k6/http';
import { check } from 'k6';
import { Rate } from 'k6/metrics';

const BASE = __ENV.TARGET_BASE || 'http://118.145.147.65:8000';
const TARGET_RPS = Math.max(5, Number(__ENV.TARGET_RPS || 100));
const DURATION_SEC = Math.max(5, parseInt((__ENV.DURATION || '15s').replace('s', ''), 10) || 15);
const LOAD_MODE = (__ENV.LOAD_MODE || 'constant').toLowerCase();

export const server5xxRate = new Rate('server_5xx');

function buildOpenLoopScenarios() {
  const preVUs = Math.min(180, Math.max(20, Math.ceil(TARGET_RPS * 0.35)));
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
}
