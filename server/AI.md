# Spark AI provider setup

Spark's `ai("prompt")` function sends requests to the Spark server's `/api/ai` route. The server calls the selected provider and keeps the provider key out of browser code and exported HTML.

## Choose Groq

Set these environment variables in your local `server/.env` file or your hosting provider's private environment settings:

```env
AI_PROVIDER=groq
AI_MODEL=your-current-groq-model-id
GROQ_API_KEY=your-groq-api-key
```

Create/manage a key in [Groq Console](https://console.groq.com/).

## Choose Gemini

Use:

```env
AI_PROVIDER=gemini
AI_MODEL=your-current-gemini-model-id
GEMINI_API_KEY=your-gemini-api-key
```

Create/manage a key in [Google AI Studio](https://aistudio.google.com/).

Only the key for the selected provider is needed. Model IDs and free-tier limits can change, so use a model currently available to your account in the provider's console. Never commit `.env`, paste API keys into Spark source files, or put keys in exported HTML/JavaScript.

## Python-style ownership

A developer who runs their own Spark server can configure their own provider and key in that server's private environment. This is the closest equivalent to a Python developer configuring an API client locally. The public Spark Studio deployment still uses the environment configured by its operator; this change does not create per-Spark-user credentials or billing isolation.

## Exported websites

An exported HTML file calls `/api/ai` on the same origin that serves the HTML. Therefore, AI works when the exported site is hosted alongside a compatible Spark backend (or when its API endpoint is deliberately configured to point at that backend). A static host by itself cannot safely store a provider key or execute the private server route.

The server currently applies a shared IP-based limit of 20 AI requests per 15 minutes. This is a basic safeguard, not per-user quotas or a complete public-production abuse-control system.
