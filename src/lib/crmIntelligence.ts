import { DEMO_BRAND } from '../data/demoCrm';
import type {
  Campaign,
  CampaignPlan,
  CampaignStats,
  Channel,
  ChannelSelection,
  Communication,
  CommunicationStatus,
  Customer,
  MessageTemplate,
  Order,
  SegmentDefinition,
  SegmentRule,
  SegmentSummary,
} from '../types/crm';

export const CHANNELS: Channel[] = ['WhatsApp', 'SMS', 'Email', 'RCS'];
export const ALL_CHANNELS = 'All' as const satisfies ChannelSelection;

const statusPriority: Record<CommunicationStatus, number> = {
  queued: 0,
  sent: 1,
  delivered: 2,
  failed: 2,
  opened: 3,
  read: 4,
  clicked: 5,
  converted: 6,
};

function normalize(value: string) {
  return value.trim().toLowerCase();
}

export function formatCurrency(value: number) {
  return `Rs ${Math.round(value).toLocaleString('en-IN')}`;
}

export function formatPercent(value: number) {
  return `${Math.round(value)}%`;
}

export function getDaysSince(date: string) {
  const current = new Date(DEMO_BRAND.asOf).getTime();
  const previous = new Date(date).getTime();
  return Math.max(0, Math.round((current - previous) / 86_400_000));
}

function getRevenueSince(orders: Order[], customerIds: string[], days: number) {
  const cutoff = new Date(DEMO_BRAND.asOf).getTime() - days * 86_400_000;
  const audience = new Set(customerIds);

  return orders
    .filter((order) => audience.has(order.customerId) && new Date(order.orderedAt).getTime() >= cutoff)
    .reduce((sum, order) => sum + order.amount, 0);
}

function countCategories(customers: Customer[]) {
  const counts = customers.reduce<Record<string, number>>((acc, customer) => {
    acc[customer.favoriteCategory] = (acc[customer.favoriteCategory] ?? 0) + 1;
    return acc;
  }, {});

  return Object.entries(counts)
    .map(([category, count]) => ({ category, count }))
    .sort((left, right) => right.count - left.count)
    .slice(0, 3);
}

function readRuleValue(rule: SegmentRule) {
  return Array.isArray(rule.value) ? rule.value.map(String) : [String(rule.value)];
}

function parseAmountFromIntent(intent: string) {
  const amountMatch = intent.match(/(?:rs\.?\s*|inr\s*)?(\d[\d,]*(?:\.\d+)?)/i);
  if (!amountMatch) return undefined;

  return Number(amountMatch[1].replace(/,/g, ''));
}

function createOrderAmountSegment(intent: string): SegmentDefinition | undefined {
  const normalized = normalize(intent);
  const mentionsTransaction = /(transaction|order|purchase|bill|cart|invoice|amount)/.test(normalized);
  const asksForAmountFilter = /(above|over|greater than|more than|higher than|below|under|less than|<|>)/.test(normalized);
  const amount = parseAmountFromIntent(intent);

  if (!mentionsTransaction || !asksForAmountFilter || !amount) return undefined;

  const isBelow = /(below|under|less than|<)/.test(normalized) && !/(above|over|greater than|more than|higher than|>)/.test(normalized);
  const operator: SegmentRule['operator'] = isBelow ? 'less_than' : 'greater_than';
  const direction = operator === 'greater_than' ? 'above' : 'below';

  return {
    id: `seg-order-amount-${operator === 'greater_than' ? 'gt' : 'lt'}-${amount}`,
    name: `Transactions ${direction} ${formatCurrency(amount)}`,
    intent: `Find shoppers who have at least one order ${direction} ${formatCurrency(amount)}.`,
    description: `Custom AI audience created from the marketer request: transaction amount ${direction} ${formatCurrency(amount)}.`,
    createdBy: 'ai',
    rules: [
      rule(
        `order-amount-${operator === 'greater_than' ? 'gt' : 'lt'}`,
        'orderAmount',
        operator,
        amount,
        `Has at least one transaction ${direction} ${formatCurrency(amount)}`,
      ),
    ],
  };
}

export function customerMatchesRule(customer: Customer, rule: SegmentRule, customerOrders: Order[] = []) {
  const values = readRuleValue(rule);

  switch (rule.field) {
    case 'lifecycle':
      return rule.operator === 'is_any_of'
        ? values.includes(customer.lifecycle)
        : customer.lifecycle === values[0];
    case 'tier':
      return rule.operator === 'is_any_of' ? values.includes(customer.tier) : customer.tier === values[0];
    case 'favoriteCategory':
      return rule.operator === 'is_any_of'
        ? values.includes(customer.favoriteCategory)
        : customer.favoriteCategory === values[0];
    case 'city':
      return rule.operator === 'is_any_of' ? values.includes(customer.city) : customer.city === values[0];
    case 'daysSinceLastOrder': {
      const days = getDaysSince(customer.lastOrderAt);
      const threshold = Number(rule.value);
      return rule.operator === 'greater_than' ? days > threshold : days < threshold;
    }
    case 'totalSpend': {
      const threshold = Number(rule.value);
      return rule.operator === 'greater_than' ? customer.totalSpend > threshold : customer.totalSpend < threshold;
    }
    case 'orderAmount': {
      const threshold = Number(rule.value);
      return customerOrders.some((order) =>
        rule.operator === 'greater_than' ? order.amount > threshold : order.amount < threshold,
      );
    }
    case 'orderCount': {
      const threshold = Number(rule.value);
      return rule.operator === 'greater_than' ? customer.orderCount > threshold : customer.orderCount < threshold;
    }
    case 'consent': {
      const channel = values[0] as Channel;
      return customer.consent[channel] === true;
    }
    default:
      return false;
  }
}

export function summarizeSegment(definition: SegmentDefinition, customers: Customer[], orders: Order[]): SegmentSummary {
  const ordersByCustomer = orders.reduce<Record<string, Order[]>>((acc, order) => {
    acc[order.customerId] = [...(acc[order.customerId] ?? []), order];
    return acc;
  }, {});
  const matchedCustomers = customers.filter((customer) =>
    definition.rules.every((rule) => customerMatchesRule(customer, rule, ordersByCustomer[customer.id] ?? [])),
  );
  const customerIds = matchedCustomers.map((customer) => customer.id);
  const totalOrders = matchedCustomers.reduce((sum, customer) => sum + customer.orderCount, 0);
  const totalSpend = matchedCustomers.reduce((sum, customer) => sum + customer.totalSpend, 0);

  return {
    definition,
    customerIds,
    revenue30d: getRevenueSince(orders, customerIds, 30),
    averageOrderValue: totalOrders > 0 ? totalSpend / totalOrders : 0,
    consentReach: CHANNELS.reduce<Record<Channel, number>>(
      (acc, channel) => {
        acc[channel] = matchedCustomers.filter((customer) => customer.consent[channel]).length;
        return acc;
      },
      { WhatsApp: 0, SMS: 0, Email: 0, RCS: 0 },
    ),
    allChannelReach: matchedCustomers.filter((customer) => CHANNELS.some((channel) => customer.consent[channel]))
      .length,
    topCategories: countCategories(matchedCustomers),
  };
}

function rule(id: string, field: SegmentRule['field'], operator: SegmentRule['operator'], value: SegmentRule['value'], label: string) {
  return { id, field, operator, value, label };
}

export function getRecommendedSegments(): SegmentDefinition[] {
  return [
    {
      id: 'seg-winback-margin',
      name: 'High-intent winback',
      intent: 'Recover shoppers who have gone quiet but still have meaningful predicted value.',
      description: 'Lapsing or at-risk shoppers with enough order history to justify a tailored offer.',
      createdBy: 'ai',
      rules: [
        rule('winback-stage', 'lifecycle', 'is_any_of', ['lapsing', 'at-risk'], 'Lifecycle is lapsing or at-risk'),
        rule('winback-recency', 'daysSinceLastOrder', 'greater_than', 60, 'Last order is more than 60 days ago'),
        rule('winback-value', 'totalSpend', 'greater_than', 5_000, 'Lifetime spend is above Rs 5,000'),
      ],
    },
    {
      id: 'seg-vip-preview',
      name: 'Premium early access',
      intent: 'Give high-value Gold and Platinum shoppers first access to premium drops.',
      description: 'Gold and Platinum shoppers with high lifetime spend, not only lifecycle VIPs.',
      createdBy: 'ai',
      rules: [
        rule('vip-tier', 'tier', 'is_any_of', ['Gold', 'Platinum'], 'Tier is Gold or Platinum'),
        rule('vip-spend', 'totalSpend', 'greater_than', 25_000, 'Lifetime spend is above Rs 25,000'),
      ],
    },
    {
      id: 'seg-monsoon-routine',
      name: 'Monsoon routine builders',
      intent: 'Nudge shoppers likely to buy seasonal routine products.',
      description: 'Recent shoppers in humid markets with seasonal category preference.',
      createdBy: 'ai',
      rules: [
        rule(
          'monsoon-category',
          'favoriteCategory',
          'is_any_of',
          ['Skincare', 'Haircare', 'Apparel', 'Footwear', 'Coffee', 'Cold Brew', 'Supplements', 'Activewear'],
          'Favorite category is seasonally responsive',
        ),
        rule('monsoon-city', 'city', 'is_any_of', ['Mumbai', 'Kochi', 'Goa', 'Chennai', 'Kolkata'], 'City is in a humid market'),
        rule('monsoon-recency', 'daysSinceLastOrder', 'less_than', 120, 'Last order is within 120 days'),
      ],
    },
    {
      id: 'seg-second-purchase',
      name: 'Second purchase lift',
      intent: 'Move first-time customers into a repeat habit before they cool off.',
      description: 'New shoppers with one or two orders and full channel consent.',
      createdBy: 'ai',
      rules: [
        rule('new-stage', 'lifecycle', 'is', 'new', 'Lifecycle is new'),
        rule('new-orders', 'orderCount', 'less_than', 3, 'Order count is below 3'),
      ],
    },
    {
      id: 'seg-replenishment',
      name: 'Replenishment reminder',
      intent: 'Catch likely repeat windows for consumable routines.',
      description: 'Routine buyers whose last order is old enough for replenishment.',
      createdBy: 'ai',
      rules: [
        rule(
          'replenish-category',
          'favoriteCategory',
          'is_any_of',
          [
            'Skincare',
            'Haircare',
            'Wellness',
            'Coffee',
            'Cold Brew',
            'Ready-to-drink',
            'Supplements',
            'Nutrition',
            'Recovery',
            'Essentials',
          ],
          'Favorite category is a replenishable routine',
        ),
        rule('replenish-recency', 'daysSinceLastOrder', 'greater_than', 28, 'Last order is more than 28 days ago'),
      ],
    },
  ];
}

function chooseSegment(intent: string) {
  const normalized = normalize(intent);
  const segments = getRecommendedSegments();
  const customOrderAmountSegment = createOrderAmountSegment(intent);

  if (customOrderAmountSegment) return customOrderAmountSegment;

  if (/(win.?back|inactive|dormant|lost|quiet|at.?risk|laps)/.test(normalized)) return segments[0];
  if (/(vip|premium|high.?value|early|drop|launch|loyal)/.test(normalized)) return segments[1];
  if (/(second|repeat|first.?time|new shopper|welcome|onboard)/.test(normalized)) return segments[3];
  if (/(monsoon|rain|humidity|season|spf|hair|frizz|skincare|coffee|cold brew|apparel|footwear|fitness|activewear)/.test(normalized)) return segments[2];
  if (/(replenish|restock|routine|subscription|refill|habit)/.test(normalized)) return segments[4];

  return segments[0];
}

function chooseChannel(intent: string, segment: SegmentSummary) {
  const normalized = normalize(intent);
  if (/(all channels|every channel|select all|multi.?channel|omni.?channel|all consented)/.test(normalized)) {
    return ALL_CHANNELS;
  }

  const explicitChannel = CHANNELS.find((channel) => normalized.includes(channel.toLowerCase()));

  if (explicitChannel) return explicitChannel;
  if (segment.consentReach.WhatsApp >= Math.max(segment.consentReach.Email, segment.consentReach.RCS)) return 'WhatsApp';
  if (segment.consentReach.RCS > 0) return 'RCS';
  return 'Email';
}

function getReachableCount(segment: SegmentSummary, channel: ChannelSelection) {
  return channel === ALL_CHANNELS ? segment.allChannelReach : segment.consentReach[channel];
}

function describeChannelSelection(channel: ChannelSelection) {
  return channel === ALL_CHANNELS ? 'all consented channels' : channel;
}

function chooseOffer(intent: string, segmentId: string) {
  const normalized = normalize(intent);

  if (/(no discount|without discount|margin)/.test(normalized)) return 'free mini on orders above Rs 2,499';
  if (segmentId.includes('vip')) return '48-hour preview with complimentary gift wrap';
  if (segmentId.includes('second')) return '10% off the next routine builder';
  if (segmentId.includes('monsoon')) return 'seasonal routine kit at Rs 999';
  if (segmentId.includes('replenishment')) return 'buy 2, get 1 refill';
  return '15% comeback code PILOT15';
}

function chooseTone(intent: string, segmentId: string) {
  const normalized = normalize(intent);

  if (/(luxury|premium|elegant|editorial)/.test(normalized) || segmentId.includes('vip')) return 'elevated';
  if (/(urgent|flash|today|fast)/.test(normalized)) return 'urgent';
  if (segmentId.includes('second')) return 'coaching';
  return 'warm';
}

function buildMessage(channel: ChannelSelection, segmentId: string, offer: string, tone: string): MessageTemplate {
  const greeting = channel === 'Email' ? 'Hi {{firstName}},' : 'Hi {{firstName}}';
  const subject =
    channel === 'Email'
      ? segmentId.includes('vip')
        ? 'Your private preview is open'
        : 'A routine picked for you'
      : undefined;

  const closers: Record<string, string> = {
    elevated: 'Your private edit is ready in {{favoriteCategory}}.',
    urgent: 'Your saved picks are moving fast in {{city}}.',
    coaching: 'Want help building a simple {{favoriteCategory}} routine?',
    warm: 'We saved something useful for your {{favoriteCategory}} routine.',
  };

  return {
    channel,
    subject,
    body: `${greeting}, ${closers[tone] ?? closers.warm} Use ${offer} today. Based on your last order, start with {{recommendedProduct}}.`,
  };
}

export function createCampaignPlan(goal: string, customers: Customer[], orders: Order[]): CampaignPlan {
  const trimmedGoal =
    goal.trim() ||
    'Win back high-value shoppers who have not purchased recently with a personal WhatsApp campaign.';
  const segmentDefinition = chooseSegment(trimmedGoal);
  const segment = summarizeSegment(segmentDefinition, customers, orders);
  const channel = chooseChannel(trimmedGoal, segment);
  const offer = chooseOffer(trimmedGoal, segmentDefinition.id);
  const tone = chooseTone(trimmedGoal, segmentDefinition.id);
  const audienceCount = getReachableCount(segment, channel);
  const confidence = Math.min(94, 62 + audienceCount * 4 + segment.topCategories.length * 3);

  return {
    id: `plan-${segmentDefinition.id}`,
    name: `${segment.definition.name} campaign`,
    goal: trimmedGoal,
    segment,
    channel,
    message: buildMessage(channel, segmentDefinition.id, offer, tone),
    offer,
    tone,
    confidence,
    recommendedSendTime: channel === 'Email' ? '10:30 AM' : channel === ALL_CHANNELS ? 'Best channel window' : '6:15 PM',
    rationale: [
      `${segment.customerIds.length} shoppers match the behavioral rules.`,
      `${audienceCount} can be reached on ${describeChannelSelection(channel)} with existing consent.`,
      `Top affinity: ${segment.topCategories[0]?.category ?? 'mixed categories'}.`,
      `Average order value is ${formatCurrency(segment.averageOrderValue)}.`,
    ],
  };
}

export function createPlanFromSegment(
  definition: SegmentDefinition,
  customers: Customer[],
  orders: Order[],
  goal: string,
  channel?: ChannelSelection,
) {
  const segment = summarizeSegment(definition, customers, orders);
  const selectedChannel = channel ?? chooseChannel(goal, segment);
  const offer = chooseOffer(goal, definition.id);
  const tone = chooseTone(goal, definition.id);

  return {
    id: `plan-${definition.id}`,
    name: `${definition.name} campaign`,
    goal,
    segment,
    channel: selectedChannel,
    message: buildMessage(selectedChannel, definition.id, offer, tone),
    offer,
    tone,
    confidence: Math.min(94, 60 + getReachableCount(segment, selectedChannel) * 4),
    recommendedSendTime:
      selectedChannel === 'Email' ? '10:30 AM' : selectedChannel === ALL_CHANNELS ? 'Best channel window' : '6:15 PM',
    rationale: [
      definition.intent,
      `${getReachableCount(segment, selectedChannel)} reachable shoppers on ${describeChannelSelection(selectedChannel)}.`,
      `Recent segment revenue: ${formatCurrency(segment.revenue30d)} in the last 30 days.`,
    ],
  } satisfies CampaignPlan;
}

export function personalizeMessage(template: MessageTemplate, customer: Customer) {
  const firstName = customer.name.split(' ')[0] ?? customer.name;
  const recommendedProduct = productByCategory(customer.favoriteCategory);

  return template.body
    .replace(/\{\{firstName\}\}/g, firstName)
    .replace(/\{\{favoriteCategory\}\}/g, customer.favoriteCategory.toLowerCase())
    .replace(/\{\{city\}\}/g, customer.city)
    .replace(/\{\{recommendedProduct\}\}/g, recommendedProduct);
}

function productByCategory(category: string) {
  const products: Record<string, string> = {
    Skincare: 'the Barrier Repair Serum',
    Haircare: 'the Curl Ritual Kit',
    Fragrance: 'the Discovery Set',
    Makeup: 'the Cloud Tint Duo',
    Wellness: 'the Daily Reset Pack',
    Apparel: 'the Linen Shirt',
    Footwear: 'the White Sneakers',
    Accessories: 'the Crossbody Bag',
    Athleisure: 'the Training Set',
    Essentials: 'the Cotton Basics Pack',
    Coffee: 'the House Blend Beans',
    'Cold Brew': 'the Cold Brew Concentrate',
    Bakery: 'the Almond Croissant Box',
    Merchandise: 'the Travel Tumbler',
    'Ready-to-drink': 'the Iced Latte Pack',
    Supplements: 'the Protein Stack',
    Activewear: 'the Training Tee',
    Equipment: 'the Resistance Band Kit',
    Recovery: 'the Recovery Kit',
    Nutrition: 'the Daily Greens Pack',
  };

  return products[category] ?? 'your usual routine';
}

export function getCampaignStats(campaign: Campaign, communications: Communication[]): CampaignStats {
  const related = communications.filter((communication) => communication.campaignId === campaign.id);
  const hasEvent = (communication: Communication, event: CommunicationStatus) =>
    communication.events.some((receipt) => receipt.type === event);

  return {
    audience: campaign.communicationIds.length,
    queued: related.filter((communication) => communication.status === 'queued').length,
    sent: related.filter((communication) => hasEvent(communication, 'sent')).length,
    delivered: related.filter((communication) => hasEvent(communication, 'delivered')).length,
    failed: related.filter((communication) => communication.status === 'failed').length,
    opened: related.filter((communication) => hasEvent(communication, 'opened')).length,
    read: related.filter((communication) => hasEvent(communication, 'read')).length,
    clicked: related.filter((communication) => hasEvent(communication, 'clicked')).length,
    converted: related.filter((communication) => hasEvent(communication, 'converted')).length,
    revenue: related.reduce((sum, communication) => sum + communication.revenue, 0),
  };
}

export function resolveStatus(current: CommunicationStatus, next: CommunicationStatus) {
  if (current === 'failed' && next === 'sent') return 'sent';
  if (next === 'failed' && statusPriority[current] > statusPriority.delivered) return current;
  return statusPriority[next] >= statusPriority[current] ? next : current;
}

export function describeRule(ruleItem: SegmentRule) {
  return ruleItem.label;
}
