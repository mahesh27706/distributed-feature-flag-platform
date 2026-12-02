import http from 'k6/http';
import { check, sleep } from 'k6';

// Usage:
//   k6 run -e BASE_URL=http://localhost:3000 -e SDK_KEY=ff_srv_... infrastructure/load-test.k6.js

export const options = {
  stages: [
    { duration: '10s', target: 15 },
    { duration: '20s', target: 30 },
    { duration: '10s', target: 0 }
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<100']
  }
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const SDK_KEY = __ENV.SDK_KEY || '';
const FLAG_KEY = __ENV.FLAG_KEY || 'new_checkout';

export default function () {
  const headers = {
    'Content-Type': 'application/json',
    'X-SDK-Key': SDK_KEY
  };

  const evalRes = http.post(
    `${BASE_URL}/api/v1/evaluate`,
    JSON.stringify({
      flagKey: FLAG_KEY,
      fallbackValue: false,
      context: {
        userId: `load_user_${__VU}_${__ITER}`,
        attributes: { plan: 'premium', country: 'India' }
      }
    }),
    { headers }
  );

  check(evalRes, {
    'evaluate status 200': (r) => r.status === 200
  });

  const cfgRes = http.get(`${BASE_URL}/api/v1/sdk/config`, { headers });
  check(cfgRes, {
    'config status 200': (r) => r.status === 200
  });

  sleep(0.1);
}
