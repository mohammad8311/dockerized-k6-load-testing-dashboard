import http from 'k6/http';
import { check, sleep } from 'k6';
import { SharedArray } from 'k6/data';
import papaparse from 'https://jslib.k6.io/papaparse/5.1.1/index.js';
import { Counter, Trend } from 'k6/metrics';

// ---- Custom Metrics ----
let failedRequests = new Counter('failed_requests');
let failedDuration = new Trend('failed_duration');
let failedStatus = new Counter('failed_status');

// ---- Load CSV ----
const csvData = new SharedArray('data', function () {
  return papaparse.parse(open('./data.csv'), { header: true }).data;
});

const BASE_URL = 'http://172.16.0.161';

export let options = {
  stages: [
    { duration: '10s', target: 5 },
    { duration: '30s', target: 10 },
    { duration: '20s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<1000'],   // 95% under 1s
    http_req_failed: ['rate<0.05'],      // <5% failures
    checks: ['rate>0.95'],               // 95% checks must pass
  },
};

export default function () {
  let row = csvData[__VU % csvData.length];

  // === 1. Authenticate ===
  let authRes = http.post(
    `${BASE_URL}/api/v1/auth/authenticate`,
    JSON.stringify({ username: 'QA1', password: '123' }),
    { headers: { 'Content-Type': 'application/json' }, tags: { name: 'Auth' } }
  );

  let okAuth = check(authRes, { 'auth status 200': (r) => r.status === 200 });
  let token = okAuth ? authRes.json('token') : null;

  if (!token) {
    failedRequests.add(1, { api: 'Auth' });
    failedStatus.add(authRes.status || 0, { api: 'Auth' });
    failedDuration.add(authRes.timings.duration, { api: 'Auth' });
    console.error(`Auth failed: ${authRes.status} - ${authRes.body}`);
    return;
  }

  // === 2. Create Charge ===
  let chargeRes = http.post(
    `${BASE_URL}/api/v1/bcharge/create_general_charge_for_ipd_with_store`,
    JSON.stringify({
      bItemCode: row.bItemCode,
      batchNumber: 'null',
      doctorId: row.doctorId,
      outsideDoctorId: '',
      groupName: row.groupName,
      bitemName: row.bitemName,
      bitemRate: parseFloat(row.bitemRate) || 0,
      chargeNote: '',
      totalAmount: parseFloat(row.bitemRate) || 0,
      invoiceId: '',
      uhId: row.uhid,
      quantity: 1,
      isUrgent: false,
    }),
    {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      tags: { name: 'CreateCharge' },
    }
  );

  let chargeJson = {};
  try {
    chargeJson = chargeRes.json();
  } catch (e) {
    failedRequests.add(1, { api: 'CreateCharge' });
    failedStatus.add(chargeRes.status || 0, { api: 'CreateCharge' });
    failedDuration.add(chargeRes.timings.duration, { api: 'CreateCharge' });
    console.error(`Charge invalid JSON: ${chargeRes.body}`);
    return;
  }

  let newInvoiceId = chargeJson?.data?.invoiceId;
  let uhId = chargeJson?.data?.uhId;
  let amount = chargeJson?.data?.totalAmount;

  check(chargeRes, { 'charge status 200': (r) => r.status === 200 });
  if (!newInvoiceId || !uhId || !amount) {
    failedRequests.add(1, { api: 'CreateCharge' });
    failedStatus.add(chargeRes.status || 0, { api: 'CreateCharge' });
    failedDuration.add(chargeRes.timings.duration, { api: 'CreateCharge' });
    console.error(`Charge failed: ${chargeRes.status} - ${chargeRes.body}`);
    return;
  }

  // === 3. Generate Bill ===
  let billRes = http.post(
    `${BASE_URL}/api/v1/bbill/generate_patient_bill`,
    JSON.stringify({
      uhId: uhId,
      invoiceId: newInvoiceId,
      fnaCashBankPayerReceiptDetailsRequests: [
        {
          fnaPaymentTypeId: 1,
          fnaPaymentMethodId: 52,
          bankId: null,
          accountNo: null,
          txId: null,
          amount: parseFloat(amount),
          uhId: uhId,
          corporateId: null,
        },
      ],
    }),
    {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      tags: { name: 'GenerateBill' },
    }
  );

  let okBill = check(billRes, { 'bill status 200': (r) => r.status === 200 });
  if (!okBill) {
    failedRequests.add(1, { api: 'GenerateBill' });
    failedStatus.add(billRes.status || 0, { api: 'GenerateBill' });
    failedDuration.add(billRes.timings.duration, { api: 'GenerateBill' });
    console.error(`Bill failed: ${billRes.status} - ${billRes.body}`);
  }

  sleep(0.3);
}
