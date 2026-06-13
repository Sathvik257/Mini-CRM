import { readJsonBody, routeServer, sendJson } from './http-utils.mjs';

const PORT = Number(process.env.CRM_PORT ?? 3000);
const CHANNEL_URL = process.env.CHANNEL_URL ?? 'http://127.0.0.1:5000/send';
const RECEIPT_URL = process.env.CRM_RECEIPT_URL ?? `http://127.0.0.1:${PORT}/receipts`;

const channels = ['WhatsApp', 'SMS', 'Email', 'RCS'];
const statusRank = {
  queued: 0,
  sent: 1,
  delivered: 2,
  failed: 2,
  opened: 3,
  read: 4,
  clicked: 5,
  converted: 6,
};

function daysAgo(days) {
  const base = Date.UTC(2026, 5, 9);
  return new Date(base - days * 86_400_000).toISOString().slice(0, 10);
}

function seedCustomers() {
  const names = [
    'Anika Rao',
    'Rhea Kapoor',
    'Maya Iyer',
    'Sara Dsouza',
    'Neha Menon',
    'Aarav Sharma',
    'Diya Verma',
    'Kabir Sethi',
    'Ira Nair',
    'Tara Singh',
    'Nisha Batra',
    'Tanvi Bansal',
  ];
  const cities = ['Bengaluru', 'Mumbai', 'Chennai', 'Goa', 'Kochi', 'Delhi', 'Pune', 'Hyderabad'];
  const categories = ['Skincare', 'Makeup', 'Haircare', 'Fragrance', 'Wellness'];
  const lifecycles = ['vip', 'active', 'lapsing', 'at-risk', 'new'];

  return names.map((name, index) => {
    const orderCount = 1 + ((index * 3) % 16);
    const totalSpend = 2200 + index * 4250;
    const lifecycle = lifecycles[index % lifecycles.length];

    return {
      id: `api-cus-${index + 1}`,
      name,
      email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`,
      phone: `+91 90000 ${String(10000 + index).slice(-5)}`,
      city: cities[index % cities.length],
      lifecycle,
      tier: index % 4 === 0 ? 'Platinum' : index % 3 === 0 ? 'Gold' : index % 2 === 0 ? 'Silver' : 'Bronze',
      totalSpend,
      orderCount,
      predictedClv: totalSpend + 8500,
      favoriteCategory: categories[index % categories.length],
      lastOrderAt: daysAgo([5, 12, 28, 44, 76, 110][index % 6]),
      consent: {
        WhatsApp: index % 5 !== 0,
        SMS: index % 3 !== 0,
        Email: true,
        RCS: index % 4 !== 0,
      },
    };
  });
}

function seedOrders(customers) {
  return customers.map((customer, index) => ({
    id: `api-ord-${index + 1}`,
    customerId: customer.id,
    amount: 1200 + ((index * 740) % 7200),
    category: customer.favoriteCategory,
    orderedAt: customer.lastOrderAt,
  }));
}

const customers = seedCustomers();
const orders = seedOrders(customers);
const db = {
  customers,
  orders,
  segments: [],
  campaigns: [],
  communications: [],
  receipts: [],
};

function parseAmount(goal) {
  const match = goal.match(/(?:rs\.?\s*|inr\s*)?(\d[\d,]*)/i);
  return match ? Number(match[1].replace(/,/g, '')) : undefined;
}

function pickSegment(goal) {
  const normalized = goal.toLowerCase();
  const amount = parseAmount(goal);

  if (amount && /(above|over|greater|more|>)/.test(normalized)) {
    return {
      id: `seg-order-gt-${amount}`,
      name: `Transactions above Rs ${amount.toLocaleString('en-IN')}`,
      rules: [`order.amount > ${amount}`],
      match: (customer) => db.orders.some((order) => order.customerId === customer.id && order.amount > amount),
    };
  }

  if (/(inactive|quiet|win.?back|lost|laps)/.test(normalized)) {
    return {
      id: 'seg-inactive-high-spenders',
      name: 'Inactive high spenders',
      rules: ['daysSinceLastOrder > 60', 'totalSpend > 5000'],
      match: (customer) => ['lapsing', 'at-risk'].includes(customer.lifecycle) && customer.totalSpend > 5000,
    };
  }

  if (/(vip|premium|early|launch|loyal)/.test(normalized)) {
    return {
      id: 'seg-premium',
      name: 'Premium early access',
      rules: ['tier in Gold/Platinum', 'totalSpend > 10000'],
      match: (customer) => ['Gold', 'Platinum'].includes(customer.tier) && customer.totalSpend > 10_000,
    };
  }

  if (/(second|repeat|first.?time|new)/.test(normalized)) {
    return {
      id: 'seg-second-purchase',
      name: 'Second purchase lift',
      rules: ['orderCount < 3', 'lifecycle = new'],
      match: (customer) => customer.orderCount < 3 || customer.lifecycle === 'new',
    };
  }

  return {
    id: 'seg-seasonal-routine',
    name: 'Seasonal routine builders',
    rules: ['category affinity', 'recent enough to engage'],
    match: (customer) => ['Skincare', 'Haircare', 'Wellness'].includes(customer.favoriteCategory),
  };
}

function chooseChannel(goal, audience) {
  const normalized = goal.toLowerCase();
  const explicit = channels.find((channel) => normalized.includes(channel.toLowerCase()));

  if (/(all|multi|omni)/.test(normalized)) return 'All';
  if (explicit) return explicit;
  if (audience.filter((customer) => customer.consent.WhatsApp).length >= audience.length * 0.6) return 'WhatsApp';
  return 'Email';
}

function createSegment(goal) {
  const segment = pickSegment(goal);
  const audience = db.customers.filter(segment.match);
  const summary = {
    id: segment.id,
    name: segment.name,
    goal,
    rules: segment.rules,
    audienceIds: audience.map((customer) => customer.id),
    audienceSize: audience.length,
    createdAt: new Date().toISOString(),
  };
  db.segments = [summary, ...db.segments.filter((item) => item.id !== summary.id)];
  return summary;
}

function personalize(message, customer) {
  return message
    .replace(/\{\{name\}\}/g, customer.name)
    .replace(/\{\{firstName\}\}/g, customer.name.split(' ')[0])
    .replace(/\{\{city\}\}/g, customer.city)
    .replace(/\{\{category\}\}/g, customer.favoriteCategory);
}

function allowedChannels(customer, selection) {
  if (selection === 'All') return channels.filter((channel) => customer.consent[channel]);
  return customer.consent[selection] ? [selection] : [];
}

function campaignStats(campaignId) {
  const related = db.communications.filter((communication) => communication.campaignId === campaignId);
  const count = (type) => related.filter((communication) => communication.events.some((event) => event.type === type)).length;
  const readOrOpened = Math.max(count('read'), count('opened'));

  return {
    audience: related.length,
    sent: count('sent'),
    delivered: count('delivered'),
    failed: count('failed'),
    readOrOpened,
    clicked: count('clicked'),
    converted: count('converted'),
    revenue: related.reduce(
      (sum, communication) => sum + communication.events.reduce((eventSum, event) => eventSum + (event.revenue ?? 0), 0),
      0,
    ),
  };
}

async function sendCampaign(campaign) {
  const segment = db.segments.find((item) => item.id === campaign.segmentId);
  const audience = db.customers.filter((customer) => segment?.audienceIds.includes(customer.id));
  const requests = [];

  for (const customer of audience) {
    for (const channel of allowedChannels(customer, campaign.channel)) {
      const communication = {
        id: `${campaign.id}-msg-${db.communications.length + requests.length + 1}`,
        campaignId: campaign.id,
        customerId: customer.id,
        channel,
        status: 'queued',
        message: personalize(campaign.message, customer),
        events: [],
      };
      requests.push({ communication, customer });
    }
  }

  db.communications.push(...requests.map((item) => item.communication));
  campaign.communicationIds = requests.map((item) => item.communication.id);
  campaign.status = 'running';

  await Promise.all(
    requests.map(({ communication, customer }) =>
      fetch(CHANNEL_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messageId: communication.id,
          campaignId: campaign.id,
          customerId: customer.id,
          recipient: { name: customer.name, phone: customer.phone, email: customer.email },
          channel: communication.channel,
          message: communication.message,
          predictedOrderValue: Math.max(1299, Math.round(customer.predictedClv * 0.04)),
          callbackUrl: RECEIPT_URL,
        }),
      }),
    ),
  );

  return { campaign, sentToChannel: requests.length };
}

function applyReceipt(receipt) {
  if (db.receipts.some((item) => item.id === receipt.id)) return { duplicate: true };

  db.receipts.push(receipt);
  const communication = db.communications.find((item) => item.id === receipt.messageId);
  if (!communication) return { duplicate: false, missingCommunication: true };

  communication.events.push(receipt);
  const nextRank = statusRank[receipt.type] ?? communication.status;
  const currentRank = statusRank[communication.status] ?? 0;

  if (receipt.type !== 'retry_scheduled' && nextRank >= currentRank) {
    communication.status = receipt.type;
  }

  return { duplicate: false, communication };
}

const server = routeServer(async ({ request, response, url }) => {
  if (request.method === 'GET' && url.pathname === '/health') {
    sendJson(response, 200, { ok: true, service: 'crm-service', port: PORT, channelUrl: CHANNEL_URL });
    return;
  }

  if (request.method === 'GET' && url.pathname === '/customers') {
    sendJson(response, 200, db.customers);
    return;
  }

  if (request.method === 'POST' && url.pathname === '/customers') {
    const body = await readJsonBody(request);
    const customer = { id: `api-cus-${db.customers.length + 1}`, ...body };
    db.customers.push(customer);
    sendJson(response, 201, customer);
    return;
  }

  if (request.method === 'GET' && url.pathname === '/orders') {
    sendJson(response, 200, db.orders);
    return;
  }

  if (request.method === 'POST' && url.pathname === '/orders') {
    const body = await readJsonBody(request);
    const order = { id: `api-ord-${db.orders.length + 1}`, ...body };
    db.orders.push(order);
    sendJson(response, 201, order);
    return;
  }

  if (request.method === 'GET' && url.pathname === '/segments') {
    sendJson(response, 200, db.segments);
    return;
  }

  if (request.method === 'POST' && url.pathname === '/segments/ai') {
    const body = await readJsonBody(request);
    const segment = createSegment(body.goal ?? 'Find inactive high spenders');
    const audience = db.customers.filter((customer) => segment.audienceIds.includes(customer.id));
    sendJson(response, 201, { segment, audience });
    return;
  }

  if (request.method === 'GET' && url.pathname === '/campaigns') {
    sendJson(response, 200, db.campaigns);
    return;
  }

  if (request.method === 'POST' && url.pathname === '/campaigns') {
    const body = await readJsonBody(request);
    const segment = body.segmentId
      ? db.segments.find((item) => item.id === body.segmentId) ?? createSegment(body.goal ?? '')
      : createSegment(body.goal ?? '');
    const audience = db.customers.filter((customer) => segment.audienceIds.includes(customer.id));
    const channel = body.channel ?? chooseChannel(body.goal ?? '', audience);
    const campaign = {
      id: `api-cmp-${db.campaigns.length + 1}`,
      name: body.name ?? `${segment.name} campaign`,
      goal: body.goal ?? '',
      segmentId: segment.id,
      channel,
      message: body.message ?? 'Hi {{firstName}}, your {{category}} edit is ready in {{city}}.',
      status: 'draft',
      communicationIds: [],
      createdAt: new Date().toISOString(),
    };
    db.campaigns.unshift(campaign);
    sendJson(response, 201, { campaign, segment, audienceSize: audience.length });
    return;
  }

  const sendMatch = url.pathname.match(/^\/campaigns\/([^/]+)\/send$/);
  if (request.method === 'POST' && sendMatch) {
    const campaign = db.campaigns.find((item) => item.id === sendMatch[1]);
    if (!campaign) {
      sendJson(response, 404, { error: 'campaign_not_found' });
      return;
    }

    const result = await sendCampaign(campaign);
    sendJson(response, 202, result);
    return;
  }

  const analyticsMatch = url.pathname.match(/^\/campaigns\/([^/]+)\/analytics$/);
  if (request.method === 'GET' && analyticsMatch) {
    sendJson(response, 200, campaignStats(analyticsMatch[1]));
    return;
  }

  if (request.method === 'GET' && url.pathname === '/communications') {
    sendJson(response, 200, db.communications);
    return;
  }

  if (request.method === 'POST' && url.pathname === '/receipts') {
    const receipt = await readJsonBody(request);
    sendJson(response, 202, applyReceipt(receipt));
    return;
  }

  sendJson(response, 404, { error: 'not_found' });
});

server.listen(PORT, () => {
  console.log(`CRM Service listening on http://127.0.0.1:${PORT}`);
  console.log(`Channel callback URL ${RECEIPT_URL}`);
});
