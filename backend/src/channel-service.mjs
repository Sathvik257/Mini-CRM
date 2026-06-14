import { readJsonBody, routeServer, sendJson } from './http-utils.mjs';

const PORT = Number(process.env.CHANNEL_PORT ?? 5000);
const DEFAULT_CALLBACK_URL = process.env.CRM_RECEIPT_URL ?? 'http://127.0.0.1:3000/receipts';

function hash(input) {
  let value = 0;

  for (let index = 0; index < input.length; index += 1) {
    value = (value * 31 + input.charCodeAt(index)) % 10_000;
  }

  return value / 10_000;
}

function engagementEvent(channel) {
  return channel === 'Email' ? 'opened' : 'read';
}

function eventPayload(request, type, attempt, detail, revenue) {
  return {
    id: `rcpt-${request.messageId}-${type}-${attempt}`,
    messageId: request.messageId,
    campaignId: request.campaignId,
    customerId: request.customerId,
    channel: request.channel,
    type,
    occurredAt: new Date().toISOString(),
    source: 'channel-service',
    attempt,
    detail,
    revenue,
  };
}

async function postReceipt(callbackUrl, payload) {
  await fetch(callbackUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

function scheduleReceipt(callbackUrl, payload, delayMs) {
  setTimeout(() => {
    postReceipt(callbackUrl, payload).catch((error) => {
      console.error(`Callback failed for ${payload.id}: ${error.message}`);
    });
  }, delayMs);
}

function simulateLifecycle(sendRequest) {
  const callbackUrl = sendRequest.callbackUrl ?? DEFAULT_CALLBACK_URL;
  const score = hash(`${sendRequest.messageId}-${sendRequest.customerId}-${sendRequest.channel}`);
  const engageScore = hash(`${sendRequest.customerId}-${sendRequest.channel}-engage`);
  const clickScore = hash(`${sendRequest.messageId}-click`);
  const convertScore = hash(`${sendRequest.customerId}-convert`);
  const baseDelay = sendRequest.channel === 'Email' ? 700 : 350;

  scheduleReceipt(callbackUrl, eventPayload(sendRequest, 'sent', 1, 'Accepted by channel service'), 120);

  if (score >= 0.9) {
    scheduleReceipt(callbackUrl, eventPayload(sendRequest, 'failed', 1, 'Simulated provider failure'), baseDelay);

    if (score > 0.96) {
      scheduleReceipt(callbackUrl, eventPayload(sendRequest, 'retry_scheduled', 2, 'Retry queued after provider failure'), baseDelay + 300);
    }

    return;
  }

  scheduleReceipt(callbackUrl, eventPayload(sendRequest, 'delivered', 1, 'Delivered by simulated provider'), baseDelay);

  if (engageScore < 0.7) {
    const eventType = engagementEvent(sendRequest.channel);
    scheduleReceipt(callbackUrl, eventPayload(sendRequest, eventType, 1, `${eventType} engagement received`), baseDelay + 450);
  }

  if (clickScore < 0.3) {
    scheduleReceipt(callbackUrl, eventPayload(sendRequest, 'clicked', 1, 'Shopper clicked campaign link'), baseDelay + 850);
  }

  if (clickScore < 0.3 && convertScore < 0.15) {
    const revenue = Math.max(999, Math.round((sendRequest.predictedOrderValue ?? 2400) * 0.82));
    scheduleReceipt(callbackUrl, eventPayload(sendRequest, 'converted', 1, 'Order attributed to campaign', revenue), baseDelay + 1200);
  }
}

const server = routeServer(async ({ request, response, url }) => {
  if (request.method === 'GET' && url.pathname === '/health') {
    sendJson(response, 200, { ok: true, service: 'channel-service', port: PORT });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/send') {
    const body = await readJsonBody(request);

    if (!body.messageId || !body.customerId || !body.campaignId || !body.channel || !body.message) {
      sendJson(response, 400, { error: 'invalid_send_request' });
      return;
    }

    simulateLifecycle(body);
    sendJson(response, 202, {
      accepted: true,
      messageId: body.messageId,
      callbackUrl: body.callbackUrl ?? DEFAULT_CALLBACK_URL,
    });
    return;
  }

  sendJson(response, 404, { error: 'not_found' });
});

server.listen(PORT, () => {
  console.log(`Channel Service listening on http://127.0.0.1:${PORT}`);
});
