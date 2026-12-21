import { createHmac, randomUUID } from 'node:crypto';

const [orderId, amountArg, url = 'http://localhost:3000'] = process.argv.slice(2);
const amount = Number(amountArg);
const secret = process.env.WEBHOOK_SECRET;
if (!secret || !orderId || !Number.isSafeInteger(amount) || amount <= 0) {
  console.error('Usage: node --env-file-if-exists=.env scripts/sign-webhook.mjs ORDER_ID AMOUNT [BASE_URL]');
  process.exit(1);
}

const body = JSON.stringify({ id: randomUUID(), type: 'payment.succeeded', data: { order_id: orderId, amount } });
const seconds = Math.floor(Date.now() / 1_000);
const signature = createHmac('sha256', secret).update(`${seconds}.`).update(body).digest('hex');
const response = await fetch(new URL('/api/payments/webhook', url), {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Signature': `t=${seconds},v1=${signature}` },
  body,
  signal: AbortSignal.timeout(10_000)
});
console.log(response.status, await response.text());
if (!response.ok) process.exitCode = 1;
