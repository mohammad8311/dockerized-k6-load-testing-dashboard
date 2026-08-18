import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';
import papaparse from 'https://jslib.k6.io/papaparse/5.1.1/index.js';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.0.1/index.js';

// -------- Data --------
const csvData = new SharedArray('data', function () {
  return papaparse.parse(open('./data.csv'), { header: true }).data;
});

const BASE_URL = 'http://172.16.0.251';

// -------- Options (STRESS) --------
export const options = {
  scenarios: {
    stress: {
      executor: 'ramping-arrival-rate',
      startRate: 5,
      timeUnit: '1s',
      preAllocatedVUs: 50,
      maxVUs: 500,
      stages: [
        { target: 10,  duration: '2m' },  // warm-up
        { target: 30,  duration: '3m' },  // ramp
        { target: 50,  duration: '3m' },  // moderate stress
        { target: 100, duration: '3m' },  // push
        { target: 0,   duration: '1m' },  // recovery
      ],
      gracefulStop: '30s',
    },
  },
  thresholds: {
    http_req_failed:   ['rate<0.05'],          // <5% HTTP errors
    http_req_duration: ['p(95)<15000'],        // p95 under 15s (3-API chain)
    checks:            ['rate>0.95'],          // 95% checks pass
  },
  noConnectionReuse: false,
  insecureSkipTLSVerify: true,
};

// -------- Test Flow --------
export default function () {
  const row = csvData[(__VU - 1) % csvData.length];

  // 1. Authenticate
  const authRes = http.post(
    `${BASE_URL}/api/v1/auth/authenticate`,
    JSON.stringify({ username: 'QA1', password: '123' }),
    { headers: { 'Content-Type': 'application/json' }, tags: { name: 'Auth' } }
  );

  const okAuth = check(authRes, { 'auth status 200': (r) => r.status === 200 });
  const token = okAuth ? authRes.json('token') : null;
  if (!token) {
    console.error(`Auth failed [${authRes.status}]: ${authRes.body}`);
    return;
  }

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  // 2. Create Charge
  const chargeRes = http.post(
    `${BASE_URL}/api/v1/bcharge/create_general_charge_for_ipd_with_store`,
    JSON.stringify({
      bItemCode:       row.bItemCode,
      batchNumber:     'null',
      doctorId:        row.doctorId,
      outsideDoctorId: '',
      groupName:       row.groupName,
      bitemName:       row.bitemName,
      bitemRate:       parseFloat(row.bitemRate) || 0,
      chargeNote:      '',
      totalAmount:     parseFloat(row.bitemRate) || 0,
      invoiceId:       '',
      uhId:            row.uhid,
      quantity:        1,
      isUrgent:        false,
    }),
    { headers, tags: { name: 'CreateCharge' } }
  );

  check(chargeRes, { 'charge status 200': (r) => r.status === 200 });

  let chargeJson = {};
  try {
    chargeJson = chargeRes.json();
  } catch (e) {
    console.error(`Charge invalid JSON [${chargeRes.status}]: ${chargeRes.body}`);
    return;
  }

  const newInvoiceId = chargeJson?.data?.invoiceId;
  const uhId         = chargeJson?.data?.uhId;
  const amount       = chargeJson?.data?.totalAmount;

  if (!newInvoiceId || !uhId || !amount) {
    console.error(`Charge missing data [${chargeRes.status}]: ${chargeRes.body}`);
    return;
  }

  // 3. Generate Bill
  const billRes = http.post(
    `${BASE_URL}/api/v1/bbill/generate_patient_bill`,
    JSON.stringify({
      uhId,
      invoiceId: newInvoiceId,
      fnaCashBankPayerReceiptDetailsRequests: [
        {
          fnaPaymentTypeId:  1,
          fnaPaymentMethodId: 52,
          bankId:            null,
          accountNo:         null,
          txId:              null,
          amount:            parseFloat(amount),
          uhId,
          corporateId:       null,
        },
      ],
    }),
    { headers, tags: { name: 'GenerateBill' } }
  );

  check(billRes, { 'bill status 200': (r) => r.status === 200 }) ||
    console.error(`Bill failed [${billRes.status}]: ${billRes.body}`);
}

// -------- Summary --------
export function handleSummary(data) {
  return {
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
    'summary.json': JSON.stringify(data, null, 2),
  };
}
