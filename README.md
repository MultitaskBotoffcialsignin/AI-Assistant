# AI Assistant

A responsive AI workspace with server-side chat and image-generation endpoints. The repository starts with a secure-by-default foundation; integrations are only shown as connected after real provider credentials and supported APIs are configured.

## Requirements
- Node.js 20 or newer
- An API key for an OpenAI-compatible provider if you want AI chat and image generation

## Run locally
1. Clone this repository.
2. Run `npm install`.
3. Copy `.env.example` to `.env`.
4. Add your provider API key to `AI_API_KEY`. Never put secret keys in frontend files.
5. Run `npm start`.
6. Open `http://localhost:3000`.

For development with automatic restarts, run `npm run dev`.

## Environment variables
- `PORT`: web server port (defaults to 3000)
- `AI_API_KEY`: secret API key, stored only on the server
- `AI_BASE_URL`: OpenAI-compatible API base URL
- `AI_CHAT_MODEL`: chat model name
- `AI_IMAGE_MODEL`: image model name

## Deploying
Deploy as a Node web service. Build/install command: `npm install`. Start command: `npm start`. Add the environment variables in your hosting provider's secret/environment settings. Do not commit `.env`.

## Current implementation status
- Responsive workspace and navigation: implemented
- Server-side AI chat endpoint: implemented; requires a valid API key/model
- Server-side image generation endpoint: implemented; requires provider image-model access
- Conversation history: browser session storage only; not account-synced or durable
- Accounts, database-backed history, and role-based admin dashboard: not implemented yet
- YouTube Music and Amazon Music: not connected. Official developer credentials, approved scopes, and supported playback capabilities must be verified before enabling OAuth or controls.
- Extension marketplace: interface foundation only; no third-party code is executed

## Security notes
API keys remain on the server. API endpoints have request-size limits and basic rate limiting. Before public production launch, add durable storage, authenticated user sessions, CSRF protections where applicable, per-user authorization, audit logging, and production monitoring. Do not expose admin routes until role-based authorization is implemented.

## API
- `GET /api/health`: reports whether an AI key is configured and the current integration status.
- `POST /api/chat`: accepts `{ "messages": [{ "role": "user" | "assistant", "content": "..." }] }`.
- `POST /api/images`: accepts `{ "prompt": "...", "size": "1024x1024" | "1536x1024" | "1024x1536" }`.
