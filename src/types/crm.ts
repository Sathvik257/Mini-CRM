export type Channel = 'WhatsApp' | 'SMS' | 'Email' | 'RCS';

export type ChannelSelection = Channel | 'All';

export type LifecycleStage = 'new' | 'active' | 'vip' | 'lapsing' | 'at-risk';

export type CommunicationEventType =
  | 'queued'
  | 'sent'
  | 'delivered'
  | 'failed'
  | 'opened'
  | 'read'
  | 'clicked'
  | 'converted'
  | 'retry_scheduled';

export type CommunicationStatus = Exclude<CommunicationEventType, 'retry_scheduled'>;

export type SegmentField =
  | 'lifecycle'
  | 'tier'
  | 'favoriteCategory'
  | 'city'
  | 'daysSinceLastOrder'
  | 'totalSpend'
  | 'orderAmount'
  | 'orderCount'
  | 'consent';

export type SegmentOperator =
  | 'is'
  | 'is_any_of'
  | 'greater_than'
  | 'less_than'
  | 'contains'
  | 'has_consent';

export interface Customer {
  id: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  tier: 'Bronze' | 'Silver' | 'Gold' | 'Platinum';
  joinedAt: string;
  lastOrderAt: string;
  favoriteCategory: string;
  totalSpend: number;
  orderCount: number;
  predictedClv: number;
  lifecycle: LifecycleStage;
  tags: string[];
  consent: Record<Channel, boolean>;
}

export interface Order {
  id: string;
  customerId: string;
  orderedAt: string;
  amount: number;
  category: string;
  items: string[];
  source: 'website' | 'store' | 'marketplace' | 'app';
}

export interface SegmentRule {
  id: string;
  field: SegmentField;
  operator: SegmentOperator;
  value: string | number | string[];
  label: string;
}

export interface SegmentDefinition {
  id: string;
  name: string;
  intent: string;
  description: string;
  createdBy: 'ai' | 'manual';
  rules: SegmentRule[];
}

export interface SegmentSummary {
  definition: SegmentDefinition;
  customerIds: string[];
  revenue30d: number;
  averageOrderValue: number;
  consentReach: Record<Channel, number>;
  allChannelReach: number;
  topCategories: Array<{ category: string; count: number }>;
}

export interface MessageTemplate {
  channel: ChannelSelection;
  subject?: string;
  body: string;
}

export interface CampaignPlan {
  id: string;
  name: string;
  goal: string;
  segment: SegmentSummary;
  channel: ChannelSelection;
  message: MessageTemplate;
  offer: string;
  tone: string;
  confidence: number;
  recommendedSendTime: string;
  rationale: string[];
}

export interface Campaign {
  id: string;
  name: string;
  goal: string;
  channel: ChannelSelection;
  message: MessageTemplate;
  offer: string;
  tone: string;
  segmentSnapshot: SegmentSummary;
  audienceIds: string[];
  communicationIds: string[];
  createdAt: string;
  status: 'draft' | 'running' | 'completed';
}

export interface ReceiptEvent {
  id: string;
  communicationId: string;
  campaignId: string;
  customerId: string;
  channel: Channel;
  type: CommunicationEventType;
  occurredAt: string;
  source: 'crm' | 'channel-stub';
  attempt: number;
  detail: string;
  revenue?: number;
}

export interface Communication {
  id: string;
  campaignId: string;
  customerId: string;
  channel: Channel;
  message: MessageTemplate;
  personalizedBody: string;
  status: CommunicationStatus;
  attempts: number;
  revenue: number;
  createdAt: string;
  updatedAt: string;
  events: ReceiptEvent[];
}

export interface CampaignStats {
  audience: number;
  queued: number;
  sent: number;
  delivered: number;
  failed: number;
  opened: number;
  read: number;
  clicked: number;
  converted: number;
  revenue: number;
}
