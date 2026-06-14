import { createReceipt, type ChannelSendRequest } from './channelSimulator';
import { personalizeMessage, resolveStatus } from './crmIntelligence';
import type { Campaign, CampaignPlan, Channel, Communication, Customer, ReceiptEvent } from '../types/crm';

export type CampaignRecipient = {
  customer: Customer;
  channel: Channel;
};

export interface CampaignSendBatch {
  campaign: Campaign;
  communications: Communication[];
  queuedReceipts: ReceiptEvent[];
  channelRequests: ChannelSendRequest[];
}

export function createCampaignSendBatch({
  plan,
  audience,
  recipients,
  campaignId,
  createdAt,
}: {
  plan: CampaignPlan;
  audience: Customer[];
  recipients: CampaignRecipient[];
  campaignId: string;
  createdAt: string;
}): CampaignSendBatch {
  const communications: Communication[] = recipients.map(({ customer, channel }, index) => {
    const message = { ...plan.message, channel };
    const communication: Communication = {
      id: `${campaignId}-msg-${index + 1}`,
      campaignId,
      customerId: customer.id,
      channel,
      message,
      personalizedBody: personalizeMessage(message, customer),
      status: 'queued',
      attempts: 1,
      revenue: 0,
      createdAt,
      updatedAt: createdAt,
      events: [],
    };
    const queued = createReceipt(
      communication,
      customer,
      'queued',
      'crm',
      'CRM send API accepted the recipient and persisted the communication.',
      1,
    );

    return { ...communication, events: [queued] };
  });

  const campaign: Campaign = {
    id: campaignId,
    name: plan.name,
    goal: plan.goal,
    channel: plan.channel,
    message: { ...plan.message },
    offer: plan.offer,
    tone: plan.tone,
    segmentSnapshot: plan.segment,
    audienceIds: audience.map((customer) => customer.id),
    communicationIds: communications.map((communication) => communication.id),
    createdAt,
    status: 'running',
  };

  return {
    campaign,
    communications,
    queuedReceipts: communications.flatMap((communication) => communication.events),
    channelRequests: communications.map((communication, index) => ({
      communication,
      customer: recipients[index].customer,
    })),
  };
}

export function applyReceiptToCommunications(communications: Communication[], event: ReceiptEvent) {
  return communications.map((communication) => {
    if (communication.id !== event.communicationId) return communication;

    const alreadyApplied = communication.events.some((item) => item.id === event.id);
    if (alreadyApplied) return communication;

    const nextStatus =
      event.type === 'retry_scheduled' ? communication.status : resolveStatus(communication.status, event.type);

    return {
      ...communication,
      attempts: Math.max(communication.attempts, event.attempt),
      status: nextStatus,
      revenue: event.type === 'converted' ? communication.revenue + (event.revenue ?? 0) : communication.revenue,
      updatedAt: event.occurredAt,
      events: [...communication.events, event],
    };
  });
}

export function appendReceiptLog(current: ReceiptEvent[], event: ReceiptEvent, limit = 80) {
  if (current.some((item) => item.id === event.id)) return current;
  return [event, ...current].slice(0, limit);
}
