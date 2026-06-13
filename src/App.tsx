import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Database,
  Eye,
  Layers3,
  Mail,
  MessageCircle,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Target,
  Users,
  Wand2,
  Zap,
} from 'lucide-react';
import { DEMO_BRAND, getDemoCustomers, getDemoOrders } from './data/demoCrm';
import { ChannelServiceStub } from './lib/channelSimulator';
import {
  appendReceiptLog,
  applyReceiptToCommunications,
  createCampaignSendBatch,
  type CampaignRecipient,
} from './lib/crmRuntime';
import {
  ALL_CHANNELS,
  CHANNELS,
  createCampaignPlan,
  createPlanFromSegment,
  describeRule,
  formatCurrency,
  formatPercent,
  getCampaignStats,
  getRecommendedSegments,
  personalizeMessage,
  summarizeSegment,
} from './lib/crmIntelligence';
import type {
  Campaign,
  CampaignPlan,
  CampaignStats,
  Channel,
  ChannelSelection,
  Communication,
  CommunicationEventType,
  Customer,
  Order,
  ReceiptEvent,
  SegmentSummary,
} from './types/crm';

const DEFAULT_GOAL =
  'Win back high-value shoppers who have not purchased recently. Keep the offer margin-aware and send it over WhatsApp.';

function createDemoWorkspace() {
  const demoCustomers = getDemoCustomers();
  const demoOrders = getDemoOrders();

  return {
    customers: demoCustomers,
    orders: demoOrders,
    plan: createCampaignPlan(DEFAULT_GOAL, demoCustomers, demoOrders),
  };
}

const eventLabels: Record<CommunicationEventType, string> = {
  queued: 'Queued',
  sent: 'Sent',
  delivered: 'Delivered',
  failed: 'Failed',
  opened: 'Opened',
  read: 'Read',
  clicked: 'Clicked',
  converted: 'Converted',
  retry_scheduled: 'Retry',
};

const eventStyles: Record<CommunicationEventType, string> = {
  queued: 'border-stone-200 bg-stone-50 text-stone-700',
  sent: 'border-sky-200 bg-sky-50 text-sky-800',
  delivered: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  failed: 'border-rose-200 bg-rose-50 text-rose-800',
  opened: 'border-amber-200 bg-amber-50 text-amber-800',
  read: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  clicked: 'border-cyan-200 bg-cyan-50 text-cyan-800',
  converted: 'border-teal-200 bg-teal-50 text-teal-800',
  retry_scheduled: 'border-orange-200 bg-orange-50 text-orange-800',
};

const demoModels = [
  {
    title: 'Premium Launch Model',
    detail: 'Early access for Gold and Platinum high-value shoppers.',
    channel: 'RCS ready',
    prompt: 'Give premium high-value shoppers early access without a deep discount over RCS.',
  },
  {
    title: 'High-Value Transaction Model',
    detail: 'Targets shoppers with at least one order above Rs 4,000.',
    channel: 'WhatsApp focused',
    prompt: 'Send a WhatsApp offer to shoppers with transactions above Rs 4,000.',
  },
  {
    title: 'Seasonal Routine Model',
    detail: 'Seasonal routine campaign for humid-city shoppers.',
    channel: 'Multi-channel fit',
    prompt: 'Build a seasonal routine campaign for shoppers in humid cities across all consented channels.',
  },
];

type PageId = 'overview' | 'goal' | 'audience' | 'message' | 'delivery' | 'review' | 'results';

const navItems: Array<{ id: PageId; label: string; path: string; icon: typeof Users }> = [
  { id: 'overview', label: 'Overview', path: '/', icon: Activity },
  { id: 'goal', label: 'Goal', path: '/goal', icon: Wand2 },
  { id: 'audience', label: 'Audience', path: '/audience', icon: Target },
  { id: 'message', label: 'Message', path: '/message', icon: MessageCircle },
  { id: 'delivery', label: 'Delivery', path: '/delivery', icon: Layers3 },
  { id: 'review', label: 'Review', path: '/review', icon: ClipboardCheck },
  { id: 'results', label: 'Results', path: '/results', icon: BarChart3 },
];

const legacyHashToPage: Record<string, PageId> = {
  goal: 'goal',
  'ai-audiences': 'goal',
  audience: 'audience',
  message: 'message',
  system: 'delivery',
  delivery: 'delivery',
  review: 'review',
  results: 'results',
};

function getPathForPage(page: PageId) {
  return navItems.find((item) => item.id === page)?.path ?? '/';
}

function getPageFromLocation(pathname: string, hash = ''): PageId {
  const normalizedPath = pathname.replace(/\/+$/, '') || '/';
  const pathMatch = navItems.find((item) => item.path === normalizedPath);

  if (pathMatch && pathMatch.id !== 'overview') {
    return pathMatch.id;
  }

  const legacyHash = hash.replace(/^#/, '');
  return legacyHashToPage[legacyHash] ?? pathMatch?.id ?? 'overview';
}

function getRecordId(prefix: string) {
  if ('crypto' in window && 'randomUUID' in window.crypto) {
    return `${prefix}-${window.crypto.randomUUID()}`;
  }

  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function channelIcon(channel: ChannelSelection) {
  if (channel === ALL_CHANNELS) return Layers3;
  if (channel === 'Email') return Mail;
  if (channel === 'SMS') return Smartphone;
  return MessageCircle;
}

function channelTone(channel: ChannelSelection) {
  if (channel === ALL_CHANNELS) return 'Multi-channel';
  if (channel === 'Email') return 'Long-form';
  if (channel === 'SMS') return 'Concise';
  if (channel === 'RCS') return 'Rich card';
  return 'Conversational';
}

function channelLabel(channel: ChannelSelection) {
  return channel === ALL_CHANNELS ? 'All channels' : channel;
}

const CHANNEL_SELECTIONS: ChannelSelection[] = [ALL_CHANNELS, ...CHANNELS];

function getChannelSelectionCount(selection: ChannelSelection, summary: SegmentSummary) {
  if (selection === ALL_CHANNELS) {
    return CHANNELS.reduce((sum, channel) => sum + summary.consentReach[channel], 0);
  }

  return summary.consentReach[selection];
}

function getConsentedChannels(customer: Customer, selection: ChannelSelection): Channel[] {
  if (selection === ALL_CHANNELS) return CHANNELS.filter((channel) => customer.consent[channel]);
  return customer.consent[selection] ? [selection] : [];
}

function MetricCard({
  icon: Icon,
  label,
  value,
  detail,
  tone,
}: {
  icon: typeof Users;
  label: string;
  value: string;
  detail: string;
  tone: string;
}) {
  return (
    <section className="rounded-lg border border-stone-200 bg-white p-4 shadow-sm transition hover:border-teal-200 hover:shadow-md" aria-label={`${label}: ${value}. ${detail}`}>
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-black uppercase tracking-wide text-stone-500">{label}</p>
          <p className="mt-1 text-2xl font-black tracking-tight text-stone-950">{value}</p>
          <p className="mt-2 max-w-48 text-sm font-semibold leading-5 text-stone-600">{detail}</p>
        </div>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md ${tone}`}>
          <Icon className="h-5 w-5" />
        </span>
      </div>
    </section>
  );
}

function SectionShell({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  const titleId = `${id}-title`;

  return (
    <section id={id} aria-labelledby={titleId} className="min-w-0 scroll-mt-24 overflow-hidden rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
      <div className="mb-5 border-b border-stone-100 pb-4">
        <h2 id={titleId} className="text-2xl font-black tracking-tight text-stone-950">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function WorkflowNavigation({
  currentPage,
  onNavigate,
}: {
  currentPage: PageId;
  onNavigate: (page: PageId) => void;
}) {
  const currentIndex = navItems.findIndex((item) => item.id === currentPage);
  const previousPage = currentIndex > 0 ? navItems[currentIndex - 1] : undefined;
  const nextPage = currentIndex >= 0 && currentIndex < navItems.length - 1 ? navItems[currentIndex + 1] : undefined;

  return (
    <nav
      aria-label="Workflow navigation"
      className="flex flex-col gap-3 rounded-lg border border-stone-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-sm font-black text-stone-600">
        Page {currentIndex + 1} of {navItems.length}
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        {previousPage && (
          <button
            type="button"
            onClick={() => onNavigate(previousPage.id)}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-md border border-stone-300 bg-white px-4 text-sm font-black text-stone-700 transition hover:bg-stone-50 focus:outline-none focus:ring-2 focus:ring-teal-500"
            aria-label={`Go to previous page: ${previousPage.label}`}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Previous: {previousPage.label}
          </button>
        )}
        {nextPage ? (
          <button
            type="button"
            onClick={() => onNavigate(nextPage.id)}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-teal-700 px-4 text-sm font-black text-white transition hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-300"
            aria-label={`Go to next page: ${nextPage.label}`}
          >
            Next: {nextPage.label}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onNavigate('overview')}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-teal-700 px-4 text-sm font-black text-white transition hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-300"
            aria-label="Go back to overview"
          >
            Back to Overview
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </nav>
  );
}

function ChannelButton({
  channel,
  active,
  count,
  onClick,
}: {
  channel: ChannelSelection;
  active: boolean;
  count: number;
  onClick: () => void;
}) {
  const Icon = channelIcon(channel);
  const label = channelLabel(channel);
  const countLabel = channel === ALL_CHANNELS ? 'simulated channel touches' : 'shoppers can be reached';

  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-12 items-center justify-between gap-3 rounded-md border px-3 text-left text-sm font-black transition focus:outline-none focus:ring-2 focus:ring-teal-500 ${
        active
          ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
          : 'border-stone-200 bg-white text-stone-700 hover:border-teal-300 hover:bg-teal-50'
      }`}
      title={`${label} reach`}
      aria-pressed={active}
      aria-label={`${active ? 'Selected' : 'Select'} ${label}. ${count} ${countLabel}.`}
    >
      <span className="flex items-center gap-2">
        <Icon className="h-4 w-4" />
        {label}
      </span>
      <span className={active ? 'text-teal-100' : 'text-stone-500'}>{count}</span>
    </button>
  );
}

function SegmentCard({
  summary,
  active,
  onSelect,
}: {
  summary: SegmentSummary;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      aria-label={`${active ? 'Selected audience' : 'Select audience'}: ${summary.definition.name}. ${summary.customerIds.length} shoppers match.`}
      className={`rounded-lg border p-4 text-left transition focus:outline-none focus:ring-2 focus:ring-teal-500 ${
        active ? 'border-teal-600 bg-teal-50 shadow-sm' : 'border-stone-200 bg-white hover:border-teal-300'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-black text-stone-950">{summary.definition.name}</p>
          <p className="mt-1 text-sm leading-5 text-stone-600">{summary.definition.description}</p>
        </div>
        <span className="rounded-md border border-stone-200 bg-white px-2 py-1 text-xs font-black text-stone-700">
          {summary.customerIds.length} matched
        </span>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 text-xs font-bold text-stone-600">
        <span>AOV {formatCurrency(summary.averageOrderValue)}</span>
        <span>30d {formatCurrency(summary.revenue30d)}</span>
      </div>
    </button>
  );
}

function RuleList({ plan }: { plan: CampaignPlan }) {
  return (
    <ul className="grid gap-2">
      {plan.segment.definition.rules.map((rule) => (
        <li
          key={rule.id}
          className="flex items-center gap-2 rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-700"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{describeRule(rule)}</span>
        </li>
      ))}
    </ul>
  );
}

function LifecycleBars({ customers }: { customers: Customer[] }) {
  const counts = customers.reduce<Record<string, number>>((acc, customer) => {
    acc[customer.lifecycle] = (acc[customer.lifecycle] ?? 0) + 1;
    return acc;
  }, {});
  const rows = [
    ['vip', 'VIP', 'bg-teal-600'],
    ['active', 'Active', 'bg-sky-500'],
    ['new', 'New', 'bg-emerald-500'],
    ['lapsing', 'Lapsing', 'bg-amber-500'],
    ['at-risk', 'At-risk', 'bg-rose-500'],
  ];

  return (
    <section id="lifecycle-pulse" aria-labelledby="lifecycle-pulse-title" className="rounded-lg border border-stone-200 bg-stone-50 p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 id="lifecycle-pulse-title" className="font-black text-stone-950">Lifecycle pulse</h2>
        </div>
        <Activity className="h-5 w-5 text-teal-700" />
      </div>
      <div className="grid gap-3">
        {rows.map(([key, label, color]) => {
          const value = counts[key] ?? 0;
          const width = customers.length > 0 ? Math.max(6, Math.round((value / customers.length) * 100)) : 0;
          return (
            <div key={key}>
              <div className="mb-1 flex items-center justify-between text-xs font-black uppercase tracking-wide text-stone-500">
                <span>{label}</span>
                <span>{value}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-white">
                <div className={`h-full rounded-full ${color}`} style={{ width: `${width}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function AudienceTable({ customers }: { customers: Customer[] }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-stone-200 bg-white">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] text-left text-sm">
          <caption className="sr-only">Demo shopper data with lifecycle, spend, and channel consent.</caption>
          <thead className="bg-stone-100 text-xs uppercase tracking-wide text-stone-500">
            <tr>
              <th className="px-4 py-3">Shopper</th>
              <th className="px-4 py-3">Lifecycle</th>
              <th className="px-4 py-3">Spend</th>
              <th className="px-4 py-3">Consent</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {customers.slice(0, 8).map((customer) => (
              <tr key={customer.id} className="align-top">
                <td className="px-4 py-3">
                  <p className="font-bold text-stone-950">{customer.name}</p>
                  <p className="text-xs text-stone-500">{customer.city} - {customer.favoriteCategory}</p>
                </td>
                <td className="px-4 py-3 capitalize text-stone-700">{customer.lifecycle}</td>
                <td className="px-4 py-3 font-bold text-stone-950">{formatCurrency(customer.totalSpend)}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {CHANNELS.filter((channel) => customer.consent[channel]).map((channel) => (
                      <span
                        key={channel}
                        className="rounded border border-stone-200 bg-stone-50 px-1.5 py-0.5 text-xs font-bold text-stone-600"
                      >
                        {channel}
                      </span>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function getHighestOrderAmount(customerId: string, orders: Order[]) {
  return Math.max(0, ...orders.filter((order) => order.customerId === customerId).map((order) => order.amount));
}

function SelectedAudienceList({
  audience,
  orders,
  channel,
}: {
  audience: Customer[];
  orders: Order[];
  channel: ChannelSelection;
}) {
  const channelLabel = channel === ALL_CHANNELS ? 'consented channels' : channel;
  const sortedAudience = useMemo(
    () =>
      [...audience].sort(
        (left, right) => getHighestOrderAmount(right.id, orders) - getHighestOrderAmount(left.id, orders),
      ),
    [audience, orders],
  );

  return (
    <section className="rounded-lg border border-stone-200 bg-white p-4" aria-label="Shoppers who will receive this campaign">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-wide text-stone-500">Will receive on {channelLabel}</p>
          <h3 className="mt-1 text-lg font-black text-stone-950">Selected shoppers</h3>
        </div>
        <span className="rounded-md border border-teal-200 bg-teal-50 px-2 py-1 text-xs font-black text-teal-900">
          {audience.length}
        </span>
      </div>

      {sortedAudience.length === 0 ? (
        <p className="mt-4 rounded-md border border-dashed border-stone-300 p-4 text-sm font-semibold text-stone-500">
          No shoppers match this audience and channel consent yet.
        </p>
      ) : (
        <ul className="mt-4 grid gap-2">
          {sortedAudience.slice(0, 6).map((customer) => (
            <li
              key={customer.id}
              className="flex items-center justify-between gap-3 rounded-md border border-stone-200 bg-stone-50 px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-black text-stone-950">{customer.name}</p>
                <p className="text-xs text-stone-500">{customer.favoriteCategory}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-black text-stone-950">{formatCurrency(getHighestOrderAmount(customer.id, orders))}</p>
                <p className="text-xs font-bold text-stone-500">Top transaction</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function EventPill({ type }: { type: CommunicationEventType }) {
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-1 text-xs font-black ${eventStyles[type]}`}>
      {eventLabels[type]}
    </span>
  );
}

function CallbackLog({ events, customers }: { events: ReceiptEvent[]; customers: Customer[] }) {
  const customerById = useMemo(() => new Map(customers.map((customer) => [customer.id, customer])), [customers]);

  return (
    <section className="min-w-0 rounded-lg border border-stone-200 bg-white shadow-sm" aria-live="polite" aria-label="Delivery updates from the simulated channel service">
      <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
        <div>
          <p className="text-xs font-black uppercase tracking-wide text-stone-500">Fake channel service</p>
          <h2 className="text-lg font-black text-stone-950">Delivery updates</h2>
        </div>
        <Activity className="h-5 w-5 text-teal-700" />
      </div>
      <div className="max-h-[430px] overflow-y-auto p-3">
        {events.length === 0 ? (
          <div className="rounded-lg border border-dashed border-stone-300 p-6 text-center text-sm font-semibold text-stone-500">
            No delivery updates yet. Launch the simulation from the final review step.
          </div>
        ) : (
          <ul className="grid gap-2">
            {events.slice(0, 10).map((event) => {
              const customer = customerById.get(event.customerId);
              return (
                <li key={event.id} className="rounded-lg border border-stone-200 bg-stone-50 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-black text-stone-950">{customer?.name ?? event.customerId}</p>
                      <p className="mt-1 text-xs text-stone-500">
                        {event.channel} - attempt {event.attempt} - {event.source}
                      </p>
                    </div>
                    <EventPill type={event.type} />
                  </div>
                  <p className="mt-2 text-xs font-semibold text-stone-500">{event.detail}</p>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

function FunnelRow({ label, value, total, tone }: { label: string; value: number; total: number; tone: string }) {
  const width = total > 0 ? Math.max(4, Math.round((value / total) * 100)) : 0;

  return (
    <div aria-label={`${label}: ${value} of ${total}`}>
      <div className="mb-1 flex items-center justify-between gap-3 text-sm">
        <span className="font-bold text-stone-700">{label}</span>
        <span className="font-black text-stone-950">{value}</span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-stone-100"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={value}
        aria-label={label}
      >
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

function PerformancePanel({
  campaign,
  stats,
}: {
  campaign: Campaign | undefined;
  stats: CampaignStats | undefined;
}) {
  if (!campaign || !stats) {
    return (
      <section className="min-w-0 rounded-lg border border-stone-200 bg-white p-5 shadow-sm" aria-label="Campaign performance">
        <div className="flex items-center gap-3">
          <BarChart3 className="h-5 w-5 text-teal-700" />
          <h2 className="text-lg font-black text-stone-950">Campaign performance</h2>
        </div>
        <div className="mt-4 rounded-lg border border-dashed border-stone-300 p-8 text-center text-sm font-semibold text-stone-500">
          Launch the simulation from the final review step to see performance.
        </div>
      </section>
    );
  }

  return (
    <section className="min-w-0 rounded-lg border border-stone-200 bg-white p-5 shadow-sm" aria-live="polite" aria-label="Campaign performance">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-black uppercase tracking-wide text-stone-500">Campaign performance</p>
          <h2 className="mt-1 text-lg font-black text-stone-950">{campaign.name}</h2>
          <p className="mt-1 text-sm text-stone-600">
            {channelLabel(campaign.channel)} - {campaign.segmentSnapshot.definition.name}
          </p>
        </div>
        <div className="rounded-md border border-teal-200 bg-teal-50 px-3 py-2 text-right">
          <p className="text-xs font-black uppercase tracking-wide text-teal-800">Attributed revenue</p>
          <p className="text-lg font-black text-teal-950">{formatCurrency(stats.revenue)}</p>
        </div>
      </div>

      <div className="mt-5 grid gap-3">
        <FunnelRow label="Sent" value={stats.sent} total={stats.audience} tone="bg-sky-500" />
        <FunnelRow label="Delivered" value={stats.delivered} total={stats.audience} tone="bg-emerald-500" />
        <FunnelRow
          label="Read or opened"
          value={Math.max(stats.read, stats.opened)}
          total={stats.audience}
          tone="bg-indigo-500"
        />
        <FunnelRow label="Clicked" value={stats.clicked} total={stats.audience} tone="bg-cyan-500" />
        <FunnelRow label="Converted" value={stats.converted} total={stats.audience} tone="bg-teal-600" />
      </div>

      <div className="mt-5 grid grid-cols-3 gap-2 text-center text-sm">
        <div className="rounded-md border border-stone-200 bg-stone-50 p-3">
          <p className="font-black text-stone-950">
            {formatPercent(stats.audience > 0 ? (stats.delivered / stats.audience) * 100 : 0)}
          </p>
          <p className="mt-1 text-xs font-bold text-stone-500">Delivery</p>
        </div>
        <div className="rounded-md border border-stone-200 bg-stone-50 p-3">
          <p className="font-black text-stone-950">
            {formatPercent(stats.delivered > 0 ? (Math.max(stats.read, stats.opened) / stats.delivered) * 100 : 0)}
          </p>
          <p className="mt-1 text-xs font-bold text-stone-500">Engage</p>
        </div>
        <div className="rounded-md border border-stone-200 bg-stone-50 p-3">
          <p className="font-black text-stone-950">
            {formatPercent(stats.clicked > 0 ? (stats.converted / stats.clicked) * 100 : 0)}
          </p>
          <p className="mt-1 text-xs font-bold text-stone-500">Convert</p>
        </div>
      </div>
    </section>
  );
}

function CommunicationTable({
  communications,
  customers,
}: {
  communications: Communication[];
  customers: Customer[];
}) {
  const customerById = useMemo(() => new Map(customers.map((customer) => [customer.id, customer])), [customers]);

  return (
    <section className="min-w-0 rounded-lg border border-stone-200 bg-white shadow-sm" aria-live="polite">
      <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
        <div>
          <p className="text-xs font-black uppercase tracking-wide text-stone-500">Per shopper</p>
          <h2 className="text-lg font-black text-stone-950">Message status</h2>
        </div>
        <ShieldCheck className="h-5 w-5 text-teal-700" />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-left text-sm">
          <caption className="sr-only">Message status for each shopper after a simulated campaign launch.</caption>
          <thead className="bg-stone-100 text-xs uppercase tracking-wide text-stone-500">
            <tr>
              <th className="px-4 py-3">Recipient</th>
              <th className="px-4 py-3">Channel</th>
              <th className="px-4 py-3">State</th>
              <th className="px-4 py-3">Events</th>
              <th className="px-4 py-3">Revenue</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {communications.length === 0 ? (
              <tr>
                <td className="px-4 py-6 text-center text-sm font-semibold text-stone-500" colSpan={5}>
                  No messages yet. Review the campaign and launch the simulation to see shopper-level status.
                </td>
              </tr>
            ) : (
              communications.slice(0, 12).map((communication) => {
                const customer = customerById.get(communication.customerId);
                return (
                  <tr key={communication.id} className="align-top">
                    <td className="px-4 py-3">
                      <p className="font-bold text-stone-950">{customer?.name ?? communication.customerId}</p>
                      <p className="line-clamp-1 max-w-md text-xs text-stone-500">{communication.personalizedBody}</p>
                    </td>
                    <td className="px-4 py-3 text-stone-700">{communication.channel}</td>
                    <td className="px-4 py-3">
                      <EventPill type={communication.status} />
                    </td>
                    <td className="px-4 py-3 text-stone-700">{communication.events.length}</td>
                    <td className="px-4 py-3 font-bold text-stone-950">{formatCurrency(communication.revenue)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function PhonePreview({
  channel,
  customer,
  message,
  subject,
}: {
  channel: ChannelSelection;
  customer: Customer | undefined;
  message: string;
  subject?: string;
}) {
  const Icon = channelIcon(channel);

  return (
    <section className="rounded-lg border border-teal-100 bg-teal-50 p-4 text-stone-950 shadow-sm" aria-label={`${channelLabel(channel)} message preview`}>
      <div className="mx-auto max-w-sm rounded-[28px] border border-teal-100 bg-white p-3 shadow-sm">
        <div className="mb-3 flex items-center justify-between rounded-full bg-teal-700 px-3 py-2 text-xs font-black text-white">
          <span className="flex items-center gap-2">
            <Icon className="h-4 w-4 text-teal-100" />
            {channelLabel(channel)}
          </span>
          <span>{customer?.name.split(' ')[0] ?? 'Preview'}</span>
        </div>
        <div className="rounded-2xl bg-[#f7fbfa] p-4 text-stone-900">
          {subject && <p className="mb-2 text-sm font-black">{subject}</p>}
          <p className="text-sm leading-6">{message}</p>
        </div>
      </div>
    </section>
  );
}

function ForecastPanel({
  audience,
  plan,
  deliveryCount,
}: {
  audience: Customer[];
  plan: CampaignPlan;
  deliveryCount: number;
}) {
  const volume = Math.max(audience.length, deliveryCount);
  const delivered = Math.round(volume * 0.86);
  const engaged = Math.round(volume * (plan.channel === 'Email' ? 0.52 : plan.channel === ALL_CHANNELS ? 0.72 : 0.68));
  const clicked = Math.round(volume * 0.38);
  const revenue = Math.round(Math.max(0, clicked) * plan.segment.averageOrderValue * 0.42);

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-wide text-amber-800">AI forecast</p>
          <p className="mt-1 text-lg font-black text-stone-950">Expected campaign motion</p>
        </div>
        <Eye className="h-5 w-5 text-amber-700" />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-md bg-white p-3">
          <p className="text-xl font-black">{delivered}</p>
          <p className="text-xs font-bold text-stone-500">Delivered</p>
        </div>
        <div className="rounded-md bg-white p-3">
          <p className="text-xl font-black">{engaged}</p>
          <p className="text-xs font-bold text-stone-500">Read/open</p>
        </div>
        <div className="rounded-md bg-white p-3">
          <p className="text-xl font-black">{clicked}</p>
          <p className="text-xs font-bold text-stone-500">Clicked</p>
        </div>
        <div className="rounded-md bg-white p-3">
          <p className="text-xl font-black">{formatCurrency(revenue)}</p>
          <p className="text-xs font-bold text-stone-500">Potential</p>
        </div>
      </div>
    </div>
  );
}

function getSegmentReview(plan: CampaignPlan) {
  const id = plan.segment.definition.id;

  if (id.includes('order-amount')) {
    return {
      title: 'Transaction filter is exact',
      detail: `The audience is built from real order amounts, so only shoppers matching ${plan.segment.definition.name.toLowerCase()} are included.`,
    };
  }

  if (id.includes('monsoon')) {
    return {
      title: 'Seasonal fit is strong',
      detail: 'The audience combines humid-market cities, recent activity, and category affinity, so the message has a clear seasonal reason.',
    };
  }

  if (id.includes('vip')) {
    return {
      title: 'Premium positioning fits',
      detail: 'The audience focuses on Gold and Platinum high-spend shoppers, so early access feels earned instead of generic.',
    };
  }

  if (id.includes('second')) {
    return {
      title: 'Repeat-purchase path is clear',
      detail: 'The audience is made of newer shoppers with low order count, so the message should push the next habit-forming purchase.',
    };
  }

  if (id.includes('replenishment')) {
    return {
      title: 'Replenishment timing fits',
      detail: 'The audience is based on routine categories and recency, so the message can act like a timely restock reminder.',
    };
  }

  return {
    title: 'Winback logic is focused',
    detail: 'The audience is lapsing or at-risk with meaningful spend, so the campaign targets shoppers worth recovering.',
  };
}

function getChannelReview(plan: CampaignPlan, audience: Customer[], deliveryCount: number) {
  if (plan.channel === ALL_CHANNELS) {
    return {
      title: 'Multi-channel reach is maximized',
      detail: `${audience.length} shoppers create ${deliveryCount} consented channel touches across WhatsApp, SMS, Email, and RCS.`,
    };
  }

  if (plan.channel === 'Email') {
    return {
      title: 'Email depth matches the message',
      detail: 'Email gives enough space for a richer offer and product context while still respecting channel consent.',
    };
  }

  if (plan.channel === 'SMS') {
    return {
      title: 'SMS keeps the ask concise',
      detail: 'The message should stay short, direct, and offer-led because SMS has the least room for explanation.',
    };
  }

  if (plan.channel === 'RCS') {
    return {
      title: 'RCS can carry richer creative',
      detail: 'RCS is a good fit when the campaign benefits from a richer card-style experience.',
    };
  }

  return {
    title: 'WhatsApp fits conversational outreach',
    detail: 'WhatsApp works well for a personal, fast-response campaign with shopper-level personalization.',
  };
}

function getMessageReview(plan: CampaignPlan, previewMessage: string) {
  const message = plan.message.body.trim();
  const hasPersonalization = !previewMessage.includes('{{');
  const hasOffer = message.toLowerCase().includes(plan.offer.toLowerCase()) || message.toLowerCase().includes('offer');
  const isShort = message.length < 220;

  if (!hasPersonalization) {
    return {
      title: 'Personalization needs review',
      detail: 'Some placeholders are still unresolved, so the message should be checked before launch.',
      ok: false,
    };
  }

  if (!hasOffer) {
    return {
      title: 'Offer may be unclear',
      detail: `The selected offer is ${plan.offer}, but the message does not clearly surface it yet.`,
      ok: false,
    };
  }

  return {
    title: isShort ? 'Message is crisp and personalized' : 'Message is personalized but long',
    detail: isShort
      ? `The preview resolves shopper fields and keeps the ${plan.tone} tone easy to scan.`
      : 'The preview resolves shopper fields, but the copy is getting long for short-form channels.',
    ok: isShort || plan.channel === 'Email',
  };
}

function getOfferReview(plan: CampaignPlan) {
  if (/margin|free mini|gift wrap|preview/i.test(plan.offer)) {
    return {
      title: 'Offer protects margin',
      detail: `${plan.offer} gives shoppers a reason to act without relying on a deep discount.`,
    };
  }

  if (/10%|15%|off|code/i.test(plan.offer)) {
    return {
      title: 'Discount is clear',
      detail: `${plan.offer} is easy to understand, so the CTA should be direct and time-bound.`,
    };
  }

  return {
    title: 'Offer matches the audience',
    detail: `${plan.offer} is aligned with the selected audience and campaign tone.`,
  };
}

function AIReviewPanel({
  plan,
  audience,
  deliveryCount,
  previewMessage,
  onLaunch,
}: {
  plan: CampaignPlan;
  audience: Customer[];
  deliveryCount: number;
  previewMessage: string;
  onLaunch: () => void;
}) {
  const matched = plan.segment.customerIds.length;
  const readiness = Math.max(0, Math.min(98, plan.confidence + (audience.length > 0 ? 3 : -35)));
  const selectedChannelLabel = plan.channel === ALL_CHANNELS ? 'all consented channels' : plan.channel;
  const segmentReview = getSegmentReview(plan);
  const channelReview = getChannelReview(plan, audience, deliveryCount);
  const messageReview = getMessageReview(plan, previewMessage);
  const offerReview = getOfferReview(plan);
  const aiVerdict =
    deliveryCount > 0 && messageReview.ok
      ? `Ready for ${plan.segment.definition.name} on ${selectedChannelLabel}.`
      : 'Needs one fix before launch.';
  const reviewItems = [
    {
      title: segmentReview.title,
      detail: `${matched} matched, ${audience.length} reachable.`,
      ok: matched > 0 && audience.length > 0,
    },
    {
      title: channelReview.title,
      detail: `${deliveryCount} simulated messages on ${selectedChannelLabel}.`,
      ok: deliveryCount > 0,
    },
    {
      title: messageReview.title,
      detail: messageReview.ok ? `${messageReview.detail} ${offerReview.title}: ${plan.offer}.` : messageReview.detail,
      ok: messageReview.ok,
    },
    {
      title: 'Callback path is ready',
      detail: 'Send API -> channel stub -> receipt API.',
      ok: true,
    },
  ];

  return (
    <section id="review" aria-labelledby="review-title" className="scroll-mt-24 rounded-lg border border-teal-200 bg-[#f4fbf9] p-5 text-stone-950 shadow-sm">
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <h2 id="review-title" className="text-2xl font-black tracking-tight">AI review before launch</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-stone-600">
            The CRM checks audience fit, channel consent, message clarity, and callback readiness before the simulated send.
          </p>
          <div className="mt-5 grid gap-3 md:grid-cols-2">
            {reviewItems.map((item) => (
              <div key={item.title} className="rounded-lg border border-teal-100 bg-white p-4 shadow-sm">
                <div className="flex items-start gap-3">
                  <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${item.ok ? 'bg-teal-100 text-teal-800' : 'bg-amber-100 text-amber-800'}`}>
                    <CheckCircle2 className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="font-black">{item.title}</p>
                    <p className="mt-1 text-sm leading-5 text-stone-600">{item.detail}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-teal-200 bg-white p-4 text-stone-950 shadow-sm lg:col-span-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-black uppercase tracking-wide text-teal-800">Readiness score</p>
              <p className="mt-2 text-5xl font-black tracking-tight">{readiness}%</p>
            </div>
            <Bot className="h-8 w-8 text-teal-700" />
          </div>
          <p className="mt-4 text-sm font-semibold text-stone-700">Send at {plan.recommendedSendTime}</p>
          <p className="mt-2 rounded-md bg-teal-50 px-3 py-2 text-sm font-bold text-teal-900">{aiVerdict}</p>
          <button
            type="button"
            onClick={onLaunch}
            disabled={deliveryCount === 0}
            className="mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-teal-700 px-4 text-sm font-black text-white transition hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-300 disabled:cursor-not-allowed disabled:opacity-50"
            title="Launch campaign"
            aria-label={`Launch ${deliveryCount} simulated messages and update the results below`}
          >
            <Send className="h-4 w-4" />
            Launch {deliveryCount} simulated messages
          </button>
        </div>
      </div>
    </section>
  );
}

function App() {
  const [customers, setCustomers] = useState<Customer[]>(() => createDemoWorkspace().customers);
  const [orders, setOrders] = useState(() => createDemoWorkspace().orders);
  const [goal, setGoal] = useState(DEFAULT_GOAL);
  const [plan, setPlan] = useState<CampaignPlan>(() => createDemoWorkspace().plan);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [communications, setCommunications] = useState<Communication[]>([]);
  const [callbackLog, setCallbackLog] = useState<ReceiptEvent[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [previewCustomerId, setPreviewCustomerId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState<PageId>(() =>
    getPageFromLocation(window.location.pathname, window.location.hash),
  );
  const [announcement, setAnnouncement] = useState('Mini CRM is ready.');
  const channelServiceRef = useRef(new ChannelServiceStub());

  useEffect(() => () => channelServiceRef.current.clear(), []);

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState({}, '', getPathForPage(currentPage));
    }

    const handlePopState = () => {
      setCurrentPage(getPageFromLocation(window.location.pathname, window.location.hash));
      window.scrollTo({ top: 0 });
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [currentPage]);

  const goToPage = useCallback((page: PageId) => {
    const path = getPathForPage(page);

    if (window.location.pathname !== path || window.location.hash) {
      window.history.pushState({}, '', path);
    }

    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handlePageLink = useCallback(
    (event: React.MouseEvent<HTMLAnchorElement>, page: PageId) => {
      event.preventDefault();
      goToPage(page);
    },
    [goToPage],
  );

  const segmentSummaries = useMemo(
    () => getRecommendedSegments().map((definition) => summarizeSegment(definition, customers, orders)),
    [customers, orders],
  );

  const audience = useMemo(
    () =>
      customers.filter(
        (customer) =>
          plan.segment.customerIds.includes(customer.id) && getConsentedChannels(customer, plan.channel).length > 0,
      ),
    [customers, plan.channel, plan.segment.customerIds],
  );

  const campaignRecipients = useMemo<CampaignRecipient[]>(
    () =>
      audience.flatMap((customer) =>
        getConsentedChannels(customer, plan.channel).map((channel) => ({
          customer,
          channel,
        })),
      ),
    [audience, plan.channel],
  );

  const selectedCampaign = useMemo(
    () => campaigns.find((campaign) => campaign.id === selectedCampaignId) ?? campaigns[0],
    [campaigns, selectedCampaignId],
  );

  const selectedCampaignStats = useMemo(
    () => (selectedCampaign ? getCampaignStats(selectedCampaign, communications) : undefined),
    [communications, selectedCampaign],
  );

  const latestCommunications = useMemo(
    () =>
      selectedCampaign
        ? communications.filter((communication) => communication.campaignId === selectedCampaign.id)
        : communications,
    [communications, selectedCampaign],
  );

  const totalRevenue = useMemo(() => orders.reduce((sum, order) => sum + order.amount, 0), [orders]);
  const reachableCustomers = useMemo(
    () => customers.filter((customer) => CHANNELS.some((channel) => customer.consent[channel])).length,
    [customers],
  );
  const riskCustomers = useMemo(
    () => customers.filter((customer) => customer.lifecycle === 'at-risk' || customer.lifecycle === 'lapsing').length,
    [customers],
  );

  useEffect(() => {
    if (audience.length === 0) {
      setPreviewCustomerId(null);
      return;
    }

    if (!previewCustomerId || !audience.some((customer) => customer.id === previewCustomerId)) {
      setPreviewCustomerId(audience[0].id);
    }
  }, [audience, previewCustomerId]);

  const previewCustomer = audience.find((customer) => customer.id === previewCustomerId) ?? audience[0] ?? customers[0];
  const previewMessage = previewCustomer ? personalizeMessage(plan.message, previewCustomer) : plan.message.body;

  const handleReceipt = useCallback((event: ReceiptEvent) => {
    setCommunications((current) => applyReceiptToCommunications(current, event));
    setCallbackLog((current) => appendReceiptLog(current, event));
  }, []);

  const clearCampaignOutput = useCallback(() => {
    channelServiceRef.current.clear();
    setCampaigns((current) => (current.length > 0 ? [] : current));
    setCommunications((current) => (current.length > 0 ? [] : current));
    setCallbackLog((current) => (current.length > 0 ? [] : current));
    setSelectedCampaignId(null);
  }, []);

  const activatePlan = useCallback(
    (nextPlan: CampaignPlan, nextAnnouncement: string, nextPage?: PageId) => {
      clearCampaignOutput();
      setPlan(nextPlan);
      setPreviewCustomerId(null);
      setAnnouncement(nextAnnouncement);

      if (nextPage) {
        window.setTimeout(() => goToPage(nextPage), 0);
      }
    },
    [clearCampaignOutput, goToPage],
  );

  const regeneratePlan = () => {
    activatePlan(
      createCampaignPlan(goal, customers, orders),
      'AI plan generated. Audience, message, review, and results are now linked to this new plan.',
      'audience',
    );
  };

  const chooseSegment = (summary: SegmentSummary) => {
    activatePlan(
      createPlanFromSegment(summary.definition, customers, orders, goal, plan.channel),
      'Audience changed. Message, review, and launch count updated for the selected audience.',
      'audience',
    );
  };

  const chooseChannel = (channel: ChannelSelection) => {
    activatePlan(
      createPlanFromSegment(plan.segment.definition, customers, orders, goal, channel),
      'Channel changed. Message preview and delivery count updated.',
    );
  };

  const updateMessageBody = (body: string) => {
    clearCampaignOutput();
    setPlan((current) => ({
      ...current,
      message: { ...current.message, body },
    }));
  };

  const updateSubject = (subject: string) => {
    clearCampaignOutput();
    setPlan((current) => ({
      ...current,
      message: { ...current.message, subject },
    }));
  };

  const applyMessageAssist = (mode: 'short' | 'premium' | 'urgent') => {
    clearCampaignOutput();
    setPlan((current) => {
      const bodyByMode = {
        short: `Hi {{firstName}}, ${current.offer} is ready for your {{favoriteCategory}} routine. Start with {{recommendedProduct}}.`,
        premium: `Hi {{firstName}}, your private ${DEMO_BRAND.name} edit is open. Use ${current.offer} and start with {{recommendedProduct}}.`,
        urgent: `Hi {{firstName}}, last call for ${current.offer}. Your {{favoriteCategory}} pick, {{recommendedProduct}}, is ready today.`,
      };

      return {
        ...current,
        tone: mode === 'premium' ? 'elevated' : mode === 'urgent' ? 'urgent' : 'warm',
        message: {
          ...current.message,
          body: bodyByMode[mode],
        },
      };
    });
    setAnnouncement(`AI message assistant applied the ${mode} version.`);
  };

  const resetWorkspace = () => {
    const workspace = createDemoWorkspace();

    channelServiceRef.current.clear();
    setCustomers(workspace.customers);
    setOrders(workspace.orders);
    setGoal(DEFAULT_GOAL);
    setPlan(workspace.plan);
    setCampaigns([]);
    setCommunications([]);
    setCallbackLog([]);
    setSelectedCampaignId(null);
    setPreviewCustomerId(null);
    setAnnouncement(`${DEMO_BRAND.name} demo data reset.`);
  };

  const launchCampaign = () => {
    if (campaignRecipients.length === 0) return;

    const sendBatch = createCampaignSendBatch({
      plan,
      audience,
      recipients: campaignRecipients,
      campaignId: getRecordId('cmp'),
      createdAt: new Date().toISOString(),
    });

    setCampaigns((current) => [sendBatch.campaign, ...current]);
    setCommunications((current) => [...sendBatch.communications, ...current]);
    setCallbackLog((current) => [...sendBatch.queuedReceipts.reverse(), ...current].slice(0, 80));
    setSelectedCampaignId(sendBatch.campaign.id);

    channelServiceRef.current.sendBatch(sendBatch.channelRequests, handleReceipt);

    setAnnouncement(`${sendBatch.communications.length} simulated messages launched. Performance and callback panels are updating.`);

    window.setTimeout(() => {
      goToPage('results');
    }, 250);
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#f6faf8] text-stone-950">
      <a href="#main-content" className="skip-link">
        Skip to campaign builder
      </a>
      <header className="sticky top-0 z-40 border-b border-stone-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1500px] flex-col gap-4 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-md bg-teal-700 text-white" aria-hidden="true">
              <Zap className="h-5 w-5" />
            </span>
            <div>
              <p className="text-lg font-black leading-none">Mini CRM</p>
              <p className="mt-1 text-xs font-semibold text-stone-500">
                {DEMO_BRAND.name} - {DEMO_BRAND.vertical}
              </p>
            </div>
          </div>

          <nav aria-label="Product pages" className="flex flex-wrap gap-2 text-sm font-bold text-stone-600">
            {navItems.map((item) => {
              const Icon = item.icon;

              return (
                <a
                  key={item.id}
                  className={`inline-flex h-9 items-center gap-2 rounded-md px-2.5 transition focus:outline-none focus:ring-2 focus:ring-teal-500 ${
                    currentPage === item.id ? 'bg-teal-700 text-white shadow-sm' : 'hover:bg-teal-50 hover:text-teal-800'
                  }`}
                  href={item.path}
                  onClick={(event) => handlePageLink(event, item.id)}
                  aria-current={currentPage === item.id ? 'page' : undefined}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {item.label}
                </a>
              );
            })}
          </nav>

          <div className="flex flex-wrap gap-2">
            <span className="inline-flex h-10 items-center gap-2 rounded-md border border-teal-200 bg-teal-50 px-3 text-sm font-black text-teal-900">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Demo mode
            </span>
            <button
              type="button"
              onClick={resetWorkspace}
              className="inline-flex h-10 items-center gap-2 rounded-md border border-stone-300 bg-white px-3 text-sm font-bold text-stone-700 transition hover:bg-stone-50 focus:outline-none focus:ring-2 focus:ring-teal-500"
              title="Reset workspace"
              aria-label="Reset the demo workspace"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Reset
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto grid w-full max-w-[1500px] gap-5 px-4 py-5">
        <p className="sr-only" role="status" aria-live="polite">
          {announcement}
        </p>
        {currentPage === 'overview' && (
          <>
        <section aria-labelledby="demo-data-title" className="rounded-lg border border-teal-100 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-black uppercase tracking-wide text-teal-700">Demo data</p>
              <h1 id="demo-data-title" className="text-2xl font-black tracking-tight text-stone-950">
                {DEMO_BRAND.name} shopper dataset
              </h1>
            </div>
            <span className="rounded-md bg-teal-50 px-3 py-2 text-sm font-black text-teal-900">
              {customers.length} shoppers loaded
            </span>
          </div>
          <p className="max-w-3xl text-sm font-semibold leading-6 text-stone-600">
            One realistic 200-member shopper dataset is loaded with customer profiles, channel consent, lifecycle stage,
            spending history, and matching order records.
          </p>
        </section>

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Demo data summary">
          <MetricCard
            icon={Users}
            label="Shoppers"
            value={customers.length.toString()}
            detail={`${reachableCustomers} reachable with consent`}
            tone="bg-teal-100 text-teal-800"
          />
          <MetricCard
            icon={ShoppingBag}
            label="Orders"
            value={orders.length.toString()}
            detail={`${formatCurrency(totalRevenue)} historical revenue`}
            tone="bg-amber-100 text-amber-800"
          />
          <MetricCard
            icon={AlertCircle}
            label="Winback Pool"
            value={riskCustomers.toString()}
            detail="Lapsing or at-risk shoppers"
            tone="bg-rose-100 text-rose-800"
          />
          <MetricCard
            icon={Database}
            label="Demo Data"
            value={DEMO_BRAND.name}
            detail={DEMO_BRAND.vertical}
            tone="bg-sky-100 text-sky-800"
          />
        </section>

        <LifecycleBars customers={customers} />
          </>
        )}

        {currentPage === 'goal' && (
          <>
        <section id="goal" aria-labelledby="goal-title" className="min-w-0 scroll-mt-24 overflow-hidden rounded-lg border border-teal-200 bg-[#f4fbf9] p-5 text-stone-950 shadow-sm">
          <div className="grid gap-5 xl:grid-cols-12">
            <div className="campaign-mobile-width min-w-0 xl:col-span-12">
              <h2 id="goal-title" className="max-w-[18rem] break-words text-xl font-black tracking-tight sm:max-w-3xl sm:text-3xl md:text-4xl">
                Campaign goal
              </h2>
              <div className="mt-5 grid min-w-0 gap-4 lg:grid-cols-5">
                <label className="text-sm font-black text-stone-700 lg:col-span-5" htmlFor="campaign-goal">
                  Campaign goal
                </label>
                <textarea
                  id="campaign-goal"
                  value={goal}
                  onChange={(event) => setGoal(event.target.value)}
                    className="min-h-32 w-full max-w-xs resize-y rounded-md border border-teal-100 bg-white px-3 py-3 text-sm leading-6 text-stone-950 outline-none transition placeholder:text-stone-400 focus:border-teal-400 focus:ring-2 focus:ring-teal-200 sm:max-w-full lg:col-span-4"
                  placeholder="Example: Bring back shoppers who have not purchased recently."
                />
                <div className="grid content-start gap-2 lg:col-span-1">
                  <button
                    type="button"
                    onClick={regeneratePlan}
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-md bg-teal-700 px-4 text-sm font-black text-white transition hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-300"
                    title="Generate AI plan"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Create plan
                  </button>
                </div>
              </div>
              <div className="mt-5">
                <p className="text-xs font-black uppercase tracking-wide text-stone-500">Demo models</p>
                <div className="mt-3 grid gap-3 md:grid-cols-3">
                {demoModels.map((model) => (
                  <button
                    key={model.title}
                    type="button"
                    aria-label={`Use demo: ${model.prompt}`}
                    onClick={() => {
                      setGoal(model.prompt);
                      activatePlan(
                        createCampaignPlan(model.prompt, customers, orders),
                        'Demo campaign goal selected. Audience, message, and review updated.',
                        'audience',
                      );
                    }}
                    className="group rounded-lg border border-teal-100 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-teal-400 hover:bg-teal-50 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-teal-300"
                  >
                    <span className="flex items-start justify-between gap-3">
                      <span>
                        <span className="block text-base font-black text-stone-950">{model.title}</span>
                        <span className="mt-2 block text-sm font-semibold leading-5 text-stone-600">{model.detail}</span>
                      </span>
                      <Sparkles className="h-5 w-5 shrink-0 text-teal-700 transition group-hover:scale-105" />
                    </span>
                    <span className="mt-4 inline-flex rounded-full bg-teal-50 px-2.5 py-1 text-xs font-black text-teal-800">
                      {model.channel}
                    </span>
                  </button>
                ))}
                </div>
              </div>
            </div>

          </div>
        </section>

        <section
          id="ai-audiences"
          aria-labelledby="ai-audiences-title"
          className="min-w-0 scroll-mt-24 rounded-lg border border-stone-200 bg-white p-5 shadow-sm"
        >
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-black uppercase tracking-wide text-teal-700">AI recommendation</p>
              <h2 id="ai-audiences-title" className="mt-1 text-xl font-black tracking-tight text-stone-950">
                AI recommended audiences
              </h2>
            </div>
            <p className="text-sm font-semibold text-stone-500">Send time {plan.recommendedSendTime}</p>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {segmentSummaries.map((summary) => (
              <SegmentCard
                key={summary.definition.id}
                summary={summary}
                active={summary.definition.id === plan.segment.definition.id}
                onSelect={() => chooseSegment(summary)}
              />
            ))}
          </div>
        </section>
          </>
        )}

        {currentPage === 'audience' && (
        <SectionShell
          id="audience"
          title="Audience"
        >
          <div className="grid min-w-0 gap-5">
            <div className="grid content-start gap-4">
              <div className="rounded-lg border border-teal-200 bg-teal-50 p-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-black uppercase tracking-wide text-teal-800">Selected audience</p>
                    <h3 className="mt-1 text-xl font-black text-stone-950">{plan.segment.definition.name}</h3>
                    <p className="mt-2 text-sm leading-6 text-stone-700">{plan.segment.definition.intent}</p>
                  </div>
                  <div className="rounded-md border border-emerald-200 bg-white px-3 py-2 text-center">
                    <p className="text-xs font-black uppercase tracking-wide text-emerald-800">Confidence</p>
                    <p className="text-lg font-black text-emerald-950">{plan.confidence}%</p>
                  </div>
                </div>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <div className="rounded-md border border-stone-200 bg-white p-3">
                    <p className="text-xs font-black uppercase tracking-wide text-stone-500">Matched</p>
                    <p className="mt-1 text-xl font-black text-stone-950">{plan.segment.customerIds.length}</p>
                  </div>
                  <div className="rounded-md border border-stone-200 bg-white p-3">
                    <p className="text-xs font-black uppercase tracking-wide text-stone-500">Reachable</p>
                    <p className="mt-1 text-xl font-black text-stone-950">{audience.length}</p>
                  </div>
                </div>
              </div>
              <RuleList plan={plan} />
              <SelectedAudienceList audience={audience} orders={orders} channel={plan.channel} />
            </div>
          </div>
        </SectionShell>
        )}

        {currentPage === 'message' && (
        <SectionShell
          id="message"
          title="Message and channel"
        >
          <div className="grid min-w-0 gap-5 xl:grid-cols-3">
            <div className="grid content-start gap-3">
              <div>
                <p className="text-sm font-black text-stone-700">Channel reach</p>
                <p className="mt-1 text-xs font-semibold text-stone-500">
                  All channels creates one simulated message for each consented channel.
                </p>
              </div>
              {CHANNEL_SELECTIONS.map((channel) => (
                <ChannelButton
                  key={channel}
                  channel={channel}
                  active={plan.channel === channel}
                  count={getChannelSelectionCount(channel, plan.segment)}
                  onClick={() => chooseChannel(channel)}
                />
              ))}
              <ForecastPanel audience={audience} plan={plan} deliveryCount={campaignRecipients.length} />
            </div>

            <div className="min-w-0 rounded-lg border border-stone-200 bg-stone-50 p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-black uppercase tracking-wide text-stone-500">Composer</p>
                  <h3 className="mt-1 text-xl font-black text-stone-950">{channelLabel(plan.channel)} message</h3>
                </div>
                <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-black text-amber-900">
                  {channelTone(plan.channel)}
                </div>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2" aria-label="AI message rewrite tools">
                <button
                  type="button"
                  onClick={() => applyMessageAssist('short')}
                  className="inline-flex h-10 items-center justify-center gap-1 rounded-md border border-stone-200 bg-white px-2 text-xs font-black text-stone-700 transition hover:border-teal-300 hover:bg-teal-50 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  title="Rewrite as a shorter message"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  Short
                </button>
                <button
                  type="button"
                  onClick={() => applyMessageAssist('premium')}
                  className="inline-flex h-10 items-center justify-center gap-1 rounded-md border border-stone-200 bg-white px-2 text-xs font-black text-stone-700 transition hover:border-teal-300 hover:bg-teal-50 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  title="Rewrite with a premium tone"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Premium
                </button>
                <button
                  type="button"
                  onClick={() => applyMessageAssist('urgent')}
                  className="inline-flex h-10 items-center justify-center gap-1 rounded-md border border-stone-200 bg-white px-2 text-xs font-black text-stone-700 transition hover:border-teal-300 hover:bg-teal-50 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  title="Rewrite with urgency"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Urgent
                </button>
              </div>
              <div className="mt-4 grid gap-3">
                {plan.channel === 'Email' && (
                  <div className="grid gap-1">
                    <label htmlFor="message-subject" className="text-sm font-black text-stone-700">
                      Email subject
                    </label>
                    <input
                      id="message-subject"
                      value={plan.message.subject ?? ''}
                      onChange={(event) => updateSubject(event.target.value)}
                      className="h-11 rounded-md border border-stone-300 bg-white px-3 text-sm font-semibold outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                      placeholder="Subject"
                    />
                  </div>
                )}
                <div className="grid gap-1">
                  <label htmlFor="message-body" className="text-sm font-black text-stone-700">
                    Message text
                  </label>
                  <textarea
                    id="message-body"
                    value={plan.message.body}
                    onChange={(event) => updateMessageBody(event.target.value)}
                    className="min-h-44 resize-y rounded-md border border-stone-300 bg-white px-3 py-3 text-sm leading-6 text-stone-900 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                  />
                </div>
                <div className="grid gap-1">
                  <label htmlFor="preview-customer" className="text-sm font-black text-stone-700">
                    Preview recipient
                  </label>
                  <select
                    id="preview-customer"
                    value={previewCustomerId ?? audience[0]?.id ?? ''}
                    onChange={(event) => setPreviewCustomerId(event.target.value)}
                    disabled={audience.length === 0}
                    className="h-11 rounded-md border border-stone-300 bg-white px-3 text-sm font-semibold text-stone-900 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100 disabled:cursor-not-allowed disabled:bg-stone-100 disabled:text-stone-500"
                  >
                    {audience.length === 0 ? (
                      <option value="">No reachable shoppers</option>
                    ) : (
                      audience.slice(0, 12).map((customer) => (
                        <option key={customer.id} value={customer.id}>
                          {customer.name} - {customer.favoriteCategory}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>
              <div className="mt-4 grid gap-2">
                {plan.rationale.slice(0, 2).map((item) => (
                  <div key={item} className="flex items-center gap-2 text-sm text-stone-600">
                    <Sparkles className="h-4 w-4 shrink-0 text-teal-700" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            </div>

            <PhonePreview
              channel={plan.channel}
              customer={previewCustomer}
              message={previewMessage}
              subject={plan.message.subject}
            />
          </div>
        </SectionShell>
        )}

        {currentPage === 'delivery' && (
        <SectionShell
          id="delivery"
          title="Delivery simulation"
        >
          <div className="grid min-w-0 gap-5 xl:grid-cols-2">
            <section className="min-w-0 rounded-lg border border-stone-200 bg-stone-50 p-5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-black uppercase tracking-wide text-stone-500">Architecture</p>
                  <h3 className="mt-1 text-xl font-black text-stone-950">Send and receipt loop</h3>
                </div>
                <Clock className="h-5 w-5 text-teal-700" />
              </div>
              <div className="mt-5 grid gap-3">
                <div className="flex items-center gap-3 rounded-lg border border-stone-200 bg-white p-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-md bg-teal-700 text-white">
                    <Send className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="font-black text-stone-950">CRM Service :3000</p>
                    <p className="text-sm text-stone-600">Stores customers, orders, segments, campaigns, analytics, and receipt state.</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 rounded-lg border border-stone-200 bg-white p-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-md bg-teal-700 text-white">
                    <MessageCircle className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="font-black text-stone-950">Channel Service :5000</p>
                    <p className="text-sm text-stone-600">Receives send requests and simulates delivery, read, click, retry, and conversion outcomes.</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 rounded-lg border border-stone-200 bg-white p-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-md bg-amber-600 text-white">
                    <MousePointerClick className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="font-black text-stone-950">Receipt callback API</p>
                    <p className="text-sm text-stone-600">Channel callbacks update communication state and campaign performance.</p>
                  </div>
                </div>
              </div>
            </section>

            <section className="min-w-0">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <p className="text-xs font-black uppercase tracking-wide text-stone-500">Data</p>
                  <h3 className="mt-1 text-xl font-black text-stone-950">Shopper sample</h3>
                </div>
              </div>
              <AudienceTable customers={customers} />
            </section>
          </div>
        </SectionShell>
        )}

        {currentPage === 'review' && (
        <AIReviewPanel
          plan={plan}
          audience={audience}
          deliveryCount={campaignRecipients.length}
          previewMessage={previewMessage}
          onLaunch={launchCampaign}
        />
        )}

        {currentPage === 'results' && (
          <>
        <section id="results" className="scroll-mt-24 grid min-w-0 gap-5 xl:grid-cols-2">
          <PerformancePanel campaign={selectedCampaign} stats={selectedCampaignStats} />
          <CallbackLog events={callbackLog} customers={customers} />
        </section>

        <CommunicationTable communications={latestCommunications} customers={customers} />
          </>
        )}

        <WorkflowNavigation currentPage={currentPage} onNavigate={goToPage} />
      </main>

    </div>
  );
}

export default App;
