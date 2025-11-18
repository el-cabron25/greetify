## IG Chatbot Builder

Visual chatbot builder that can be hosted as a static site and paired with a lightweight Express server to reply to Instagram DMs automatically via the Instagram Graph API.

### Prerequisites

- Instagram Business or Creator account connected to a Facebook Page.
- Meta developer app approved for `instagram_basic`, `instagram_manage_messages`, `pages_show_list`, and webhook subscriptions.
- Long-lived user access token with the scopes above.

### Frontend (Builder)

The builder lives in `index.html`. You can deploy it directly to any static hosting service (Vercel, Netlify, GitHub Pages, S3/CloudFront, etc.).

The UI now supports a **Deploy Flow** action that POSTs the active list of flows to the backend described below. Set the deployment endpoint under **Deploy Settings** in the sidebar. The URL should target the server’s `/api/flows` route.

### Backend (Auto-responder)

1. Copy `env.sample` to `.env` and fill out:
   - `IG_ACCESS_TOKEN`
   - `IG_BUSINESS_ACCOUNT_ID`
   - `IG_VERIFY_TOKEN`
   - `PORT` (optional)
2. Install dependencies and start the server:
   ```bash
   npm install
   npm run start
   ```
3. Expose `https://<your-domain>/webhook` publicly (Vercel, Render, Fly, Railway, etc.) and configure the Webhook in your Meta app (Instagram > Webhooks > messages field). Use `IG_VERIFY_TOKEN` during verification.
4. Subscribe the Instagram account to your app (via Graph API Explorer or your own script).

### Webhook Flow

- Instagram sends message events to `/webhook`.
- The server looks up the flow state for the sender, determines the next node, and replies through `https://graph.facebook.com/v19.0/{IG_BUSINESS_ACCOUNT_ID}/messages`.
- Conversation state resets automatically when a flow ends or when no matching node is found.

### Deployment Notes

- Run the frontend and backend on separate hosts or the same origin (e.g., serve the static assets via CDN and keep the API on Render).
- Always secure your access token. Never embed it in the frontend.
- For production, enable HTTPS, webhook signature validation, retry logic, and persistent storage for conversation state.

