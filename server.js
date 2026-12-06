require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const API_BASE = (process.env.AI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai/").replace(/\/$/, "");

app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use("/api", rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    app: "AI Assistant",
    aiConfigured: Boolean(process.env.AI_API_KEY),
    chatModel: process.env.AI_CHAT_MODEL || "gemini-2.5-flash",
    imageConfigured: Boolean(process.env.AI_API_KEY),
    integrations: {
      youtubeMusic: "not_configured",
      amazonMusic: "not_configured"
    }
  });
});

app.post("/api/chat", async (req, res) => {
  const messages = req.body && req.body.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 40) {
    return res.status(400).json({ error: "Send between 1 and 40 chat messages." });
  }
  const safeMessages = messages.map((item) => ({
    role: ["user", "assistant"].includes(item.role) ? item.role : "user",
    content: String(item.content || "").slice(0, 12_000)
  }));
  if (!safeMessages.some((item) => item.role === "user")) {
    return res.status(400).json({ error: "At least one user message is required." });
  }
  if (!process.env.AI_API_KEY) {
    return res.status(503).json({ error: "AI is not configured yet. Add AI_API_KEY to your server environment." });
  }
  try {
    const upstream = await fetch(`${API_BASE}/chat/completions`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.AI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: process.env.AI_CHAT_MODEL || "gpt-4.1-mini",
        messages: [
          { role: "system", content: "You are AI Assistant, a helpful, clear, and safe AI assistant." },
          ...safeMessages
        ],
        temperature: 0.7
      }),
      signal: AbortSignal.timeout(90_000)
    });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      console.error("AI chat provider error:", upstream.status, data.error?.message || "Unknown provider error");
      return res.status(502).json({ error: "The AI provider could not complete the request. Check the server configuration and try again." });
    }
    const reply = data.choices?.[0]?.message?.content;
    if (!reply) return res.status(502).json({ error: "The AI provider returned an empty response." });
    res.json({ reply });
  } catch (error) {
    console.error("AI chat request failed:", error.message);
    res.status(504).json({ error: "The AI request timed out or could not connect. Please try again." });
  }
});

app.post("/api/images", async (req, res) => {
  const prompt = String(req.body?.prompt || "").trim().slice(0, 2000);
  if (!prompt) return res.status(400).json({ error: "Enter a description for the image." });
  if (!process.env.AI_API_KEY) {
    return res.status(503).json({ error: "Image generation is not configured yet. Add AI_API_KEY to your server environment." });
  }
  try {
    const upstream = await fetch(`${API_BASE}/images/generations`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.AI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: process.env.AI_IMAGE_MODEL || "gpt-image-1",
        prompt,
        size: ["1024x1024", "1536x1024", "1024x1536"].includes(req.body?.size) ? req.body.size : "1024x1024"
      }),
      signal: AbortSignal.timeout(120_000)
    });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      console.error("Image provider error:", upstream.status, data.error?.message || "Unknown provider error");
      return res.status(502).json({ error: "The image provider could not generate this image. Check model access and billing." });
    }
    const image = data.data?.[0];
    if (!image?.b64_json && !image?.url) return res.status(502).json({ error: "The image provider returned no image." });
    res.json({ image: image.b64_json ? `data:image/png;base64,${image.b64_json}` : image.url });
  } catch (error) {
    console.error("Image request failed:", error.message);
    res.status(504).json({ error: "Image generation timed out or could not connect. Please try again." });
  }
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, "0.0.0.0", () => {
  console.log(`AI Assistant server listening on port ${PORT}`);
});