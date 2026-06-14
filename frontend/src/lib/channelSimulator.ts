import type {
  Channel,
  Communication,
  CommunicationEventType,
  Customer,
  ReceiptEvent,
} from '../types/crm';

export interface ChannelSendRequest {
  communication: Communication;
  customer: Customer;
}

export interface ChannelAck {
  communicationId: string;
  accepted: boolean;
  attempt: number;
  detail: string;
}

type ReceiptHandler = (event: ReceiptEvent) => void;

let receiptSequence = 0;

function hash(input: string) {
  return input.split('').reduce((acc, char) => (acc * 31 + char.charCodeAt(0)) % 10_000, 7);
}

function nextReceiptId() {
  receiptSequence += 1;
  return `rcpt-${receiptSequence.toString().padStart(4, '0')}`;
}

export function createReceipt(
  communication: Communication,
  customer: Customer,
  type: CommunicationEventType,
  source: ReceiptEvent['source'],
  detail: string,
  attempt = communication.attempts,
  revenue = 0,
): ReceiptEvent {
  return {
    id: nextReceiptId(),
    communicationId: communication.id,
    campaignId: communication.campaignId,
    customerId: customer.id,
    channel: communication.channel,
    type,
    occurredAt: new Date().toISOString(),
    source,
    attempt,
    detail,
    revenue,
  };
}

function delayFor(channel: Channel, step: number, score: number) {
  const channelBase: Record<Channel, number> = {
    WhatsApp: 420,
    SMS: 320,
    Email: 620,
    RCS: 460,
  };

  return channelBase[channel] + step * 540 + (score % 7) * 80;
}

function readEventFor(channel: Channel) {
  return channel === 'Email' ? 'opened' : 'read';
}

function conversionRevenue(customer: Customer, score: number) {
  const base = Math.max(1290, Math.round(customer.predictedClv * 0.045));
  return base + (score % 5) * 220;
}

export class ChannelServiceStub {
  private timers: number[] = [];

  sendBatch(requests: ChannelSendRequest[], onReceipt: ReceiptHandler): ChannelAck[] {
    return requests.map((request, index) => this.sendOne(request, onReceipt, index));
  }

  clear() {
    this.timers.forEach((timer) => globalThis.clearTimeout(timer));
    this.timers = [];
  }

  private sendOne(request: ChannelSendRequest, onReceipt: ReceiptHandler, index: number): ChannelAck {
    const { communication, customer } = request;
    const score = hash(`${communication.id}-${customer.id}-${communication.channel}`);
    const firstAttemptFails = score % 100 < 18;
    const recoversOnRetry = score % 100 < 10;

    this.schedule(260 + index * 70, () => {
      onReceipt(createReceipt(communication, customer, 'sent', 'channel-stub', 'Provider accepted the outbound request.', 1));
    });

    if (firstAttemptFails) {
      this.schedule(delayFor(communication.channel, 1, score), () => {
        onReceipt(createReceipt(communication, customer, 'failed', 'channel-stub', 'Temporary provider failure on first attempt.', 1));
      });

      if (recoversOnRetry) {
        this.schedule(delayFor(communication.channel, 2, score), () => {
          onReceipt(createReceipt(communication, customer, 'retry_scheduled', 'crm', 'CRM queued a retry with idempotency key.', 2));
        });
        this.schedule(delayFor(communication.channel, 3, score), () => {
          onReceipt(createReceipt(communication, customer, 'sent', 'channel-stub', 'Retry accepted by provider.', 2));
        });
        this.scheduleLifecycle(request, onReceipt, score, 4, 2);
      }

      return {
        communicationId: communication.id,
        accepted: true,
        attempt: 1,
        detail: recoversOnRetry ? 'Accepted with simulated retry path.' : 'Accepted with simulated final failure.',
      };
    }

    this.scheduleLifecycle(request, onReceipt, score, 1, 1);

    return {
      communicationId: communication.id,
      accepted: true,
      attempt: 1,
      detail: 'Accepted by stubbed channel service.',
    };
  }

  private scheduleLifecycle(
    request: ChannelSendRequest,
    onReceipt: ReceiptHandler,
    score: number,
    startStep: number,
    attempt: number,
  ) {
    const { communication, customer } = request;
    const readEvent = readEventFor(communication.channel);
    const clicked = score % 100 >= 34;
    const converted = score % 100 >= 70;

    this.schedule(delayFor(communication.channel, startStep, score), () => {
      onReceipt(createReceipt(communication, customer, 'delivered', 'channel-stub', 'Device or inbox delivery confirmed.', attempt));
    });
    this.schedule(delayFor(communication.channel, startStep + 1, score), () => {
      onReceipt(createReceipt(communication, customer, readEvent, 'channel-stub', `${readEvent} signal received.`, attempt));
    });

    if (communication.channel === 'Email') {
      this.schedule(delayFor(communication.channel, startStep + 2, score), () => {
        onReceipt(createReceipt(communication, customer, 'read', 'channel-stub', 'Email dwell time crossed read threshold.', attempt));
      });
    }

    if (clicked) {
      this.schedule(delayFor(communication.channel, startStep + 3, score), () => {
        onReceipt(createReceipt(communication, customer, 'clicked', 'channel-stub', 'Tracked link click received.', attempt));
      });
    }

    if (converted) {
      this.schedule(delayFor(communication.channel, startStep + 4, score), () => {
        onReceipt(
          createReceipt(
            communication,
            customer,
            'converted',
            'channel-stub',
            'Attributed order created within the campaign window.',
            attempt,
            conversionRevenue(customer, score),
          ),
        );
      });
    }
  }

  private schedule(delay: number, callback: () => void) {
    const timer = globalThis.setTimeout(callback, delay);
    this.timers.push(Number(timer));
  }
}
