# Mini CRM

Mini CRM is an AI-native CRM for a DTC beauty brand, Aster Bloom. It includes one realistic 200-member shopper dataset so reviewers can immediately test segmentation, messaging, delivery simulation, and performance analytics. It helps a marketer decide who to contact, what to say, which channel to use, and then tracks simulated delivery and engagement callbacks from a separate channel service stub.

## Product Point Of View

I chose a focused multi-page campaign workflow instead of a broad CRM suite. The marketer starts with intent in natural language, then the product creates a campaign plan with:

- a behavioral segment,
- consent-aware channel recommendation,
- editable personalized message,
- reachable audience preview,
- three demo campaign models,
- simulated send and callback loop,
- campaign and audience-level performance.

The app avoids sales CRM concepts like deals, leads, tickets, or pipelines.

## What Works

- Ingest data: a 200-member Aster Bloom shopper dataset and matching orders load immediately.
- Segment shoppers: local AI heuristics map marketer intent to audience rules such as winback, premium access, monsoon routine, second purchase, replenishment, and custom transaction amount filters like "transactions above Rs 4,000".
- Send communications: launch creates one communication per reachable shopper and calls the channel service stub.
- Personalized messaging: templates use shopper name, city, category affinity, and recommended product.
- Callback lifecycle: the stub emits queued, sent, delivered, failed, retry, opened, read, clicked, and converted events asynchronously.
- Performance insights: live campaign funnel, attributed revenue, communication state table, and callback log.

## Architecture

```mermaid
flowchart LR
  Marketer["Marketer"] --> UI["React CRM UI"]
  UI --> Planner["AI campaign planner"]
  Planner --> Segment["Audience segment"]
  Planner --> Message["Personalized message"]
  UI --> Runtime["CRM Service :3000"]
  Segment --> Runtime
  Message --> Runtime
  Runtime --> Records["Campaign + communication records"]
  Records --> Channel["Channel Service :5000"]
  Channel --> Callback["Async receipt callbacks"]
  Callback --> Runtime
  Runtime --> Results["Performance insights"]
```

The channel service is deliberately separated from the CRM flow. A launch creates CRM communication records first, then the channel service simulates provider behavior and calls back with receipt events such as sent, delivered, failed, opened, read, clicked, converted, and retry scheduled.

## ER / Data Model

```mermaid
erDiagram
  CUSTOMER ||--o{ ORDER : places
  CUSTOMER ||--o{ COMMUNICATION : receives
  CAMPAIGN ||--o{ COMMUNICATION : sends
  COMMUNICATION ||--o{ RECEIPT_EVENT : updates

  CUSTOMER {
    string id
    string name
    string city
    string lifecycle
    string tier
    number totalSpend
    number orderCount
    string favoriteCategory
  }

  ORDER {
    string id
    string customerId
    number amount
    string category
    string orderedAt
    string source
  }

  CAMPAIGN {
    string id
    string name
    string goal
    string channel
    string offer
    string status
  }

  COMMUNICATION {
    string id
    string campaignId
    string customerId
    string channel
    string personalizedBody
    string status
  }

  RECEIPT_EVENT {
    string id
    string communicationId
    string campaignId
    string customerId
    string type
    string occurredAt
  }
```

Repository structure:

- `frontend/` - React, TypeScript, Vite, and Tailwind shopper marketing UI.
- `backend/` - runnable CRM and channel-service stubs that model the callback lifecycle.

Key files:

- `frontend/src/App.tsx` - multi-page product workflow, campaign launch, receipt ingestion.
- `frontend/src/types/crm.ts` - shopper, order, segment, campaign, communication, receipt types.
- `frontend/src/data/demoCrm.ts` - deterministic 200-shopper Aster Bloom customer and order data.
- `frontend/src/lib/crmIntelligence.ts` - AI-style segment planning, natural-language transaction filters, message personalization, campaign stats.
- `frontend/src/lib/crmRuntime.ts` - CRM send API model, queued communication records, and idempotent receipt ingestion.
- `frontend/src/lib/channelSimulator.ts` - separate stubbed channel service with delayed callbacks and retry paths.
- `backend/src/crm-service.mjs` - runnable CRM API service on port `3000` for customers, orders, AI segments, campaigns, receipts, and analytics.
- `backend/src/channel-service.mjs` - runnable channel service on port `5000` that receives messages and asynchronously calls back to the CRM receipt API.
- `backend/src/dev-all.mjs` - local helper that starts both backend services together.

## Backend API Simulation

The hosted frontend runs fully as a static Vite app for easy review on Vercel. The repository also includes a runnable two-service backend simulation that mirrors the assignment architecture:

```bash
npm run server:dev
```

This starts:

- CRM service: `http://127.0.0.1:3000`
- Channel service: `http://127.0.0.1:5000`

Useful API calls:

```bash
curl http://127.0.0.1:3000/customers
curl http://127.0.0.1:3000/orders
curl -X POST http://127.0.0.1:3000/segments/ai ^
  -H "Content-Type: application/json" ^
  -d "{\"goal\":\"Find shoppers with transactions above Rs 4,000\"}"
```

Campaign API flow:

1. `POST /segments/ai` creates an AI-derived segment.
2. `POST /campaigns` creates a campaign from goal, segment, channel, and message.
3. `POST /campaigns/:id/send` sends messages to the channel service.
4. Channel service calls `POST /receipts` asynchronously with delivery and engagement events.
5. `GET /campaigns/:id/analytics` returns sent, delivered, failed, read/opened, clicked, converted, and revenue metrics.

## Scale Assumptions And Tradeoffs

- This prototype uses in-memory browser state so it is easy to deploy as a static app.
- The included Node backend services use in-memory state for simple local review.
- At production scale I would put CRM and channel services behind durable storage such as MongoDB Atlas or PostgreSQL.
- Receipt callbacks would be idempotent by provider event ID, queued through Kafka/SQS/PubSub, and applied by workers.
- Campaign sends would be chunked by channel, consent, rate limits, and provider retry policy.
- Segment computation would move from client heuristics to a warehouse-backed audience service.
- I deliberately did not build auth, billing, visual template editing, real provider integration, or a generic admin panel.

## AI-Native Development Notes

The product itself is AI-native through intent-to-campaign planning, segment suggestions, channel choice, rationale, and personalized copy. The development workflow is also AI-native: I used AI to scope the open-ended brief, generate implementation options, review tradeoffs, and iterate on product clarity while keeping the code deterministic and explainable.

## Run Locally

```bash
npm install
npm run dev
```

For a production build:

```bash
npm run build
npm run preview
```

Full validation before submitting:

```bash
npm run check
```

## Deployment

The app is Vite static output and is ready for static hosting. It includes:

- `vercel.json` for Vercel rewrites and build settings.
- `netlify.toml` plus `public/_redirects` for Netlify SPA hosting.
- `render.yaml` for Render Static Site hosting.
- `site.webmanifest`, `robots.txt`, favicon, and social preview metadata.

Recommended settings:

- Build command: `npm run build`
- Publish directory: `frontend/dist`
- Node version: `20`

### Vercel

1. Push the repository to GitHub.
2. Import it in Vercel.
3. Keep the detected framework as Vite.
4. Build command: `npm run build`.
5. Output directory: `frontend/dist`.
6. Deploy.

### Netlify

1. Push the repository to GitHub.
2. Create a new Netlify site from the repo.
3. Build command: `npm run build`.
4. Publish directory: `frontend/dist`.
5. Deploy.

### Render

1. Push the repository to GitHub.
2. Create a new Static Site or use `render.yaml`.
3. Build command: `npm install && npm run build`.
4. Publish directory: `frontend/dist`.
5. Deploy.

## Submission Checklist

- Hosted URL from Vercel, Netlify, Render, or another static host.
- Repository URL with the code.
- Walkthrough video showing: demo data, AI plan, audience review, message preview, final AI review, launch, callbacks, and performance.
- Mention the scale tradeoffs from this README in the video.

## Walkthrough Video Outline

1. Product intro: explain the shopper CRM workflow and the DTC shopper focus.
2. Demo: start from the 200-member built-in dataset, generate a plan, review audience and message, use the final AI review, launch a campaign, watch callbacks and stats update.
3. Architecture: explain the CRM send model, channel stub, receipt callbacks, retry path, and state updates.
4. Code: walk through `crmIntelligence.ts`, `channelSimulator.ts`, and the launch/receipt handlers in `App.tsx`.
5. AI workflow: explain how AI helped scope, implement, review, and sharpen tradeoffs.
