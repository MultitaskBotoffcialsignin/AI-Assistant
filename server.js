require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";
const API_BASE = (process.env.AI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai/").replace(/\/$/, "");

app.disable("x-powered-by");
// Render runs the app behind one trusted reverse proxy.
app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use("/api", rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    app: "AI Assistant",
    aiConfigured: Boolean(process.env.AI_API_KEY),
    chatModel: process.env.AI_CHAT_MODEL || "gemini-3.5-flash-lite",
    imageConfigured: Boolean(process.env.AI_API_KEY),
    integrations: {
      youtubeMusic: process.env.YOUTUBE_API_KEY ? "search_ready" : "needs_api_key",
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
  })).filter((item) => item.content.trim());

  if (!safeMessages.some((item) => item.role === "user")) {
    return res.status(400).json({ error: "At least one user message is required." });
  }
  if (!process.env.AI_API_KEY) {
    return res.status(503).json({ error: "AI is not configured yet. Add AI_API_KEY to your server environment." });
  }

  try {
    const systemText = "You are AI Assistant, a helpful, clear, and safe AI assistant.";
    const contents = safeMessages.map((item) => ({
      role: item.role === "assistant" ? "model" : "user",
      parts: [{ text: item.content }]
    }));

    const model = process.env.AI_CHAT_MODEL || "gemini-3.5-flash-lite";
    const upstream = await fetch(
      `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "x-goog-api-key": process.env.AI_API_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemText }] },
          contents,
          generationConfig: { temperature: 0.7 }
        }),
        signal: AbortSignal.timeout(90_000)
      }
    );

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const providerMessage = data.error?.message || data.message || "No error details returned";
      console.error("Gemini chat provider error:", upstream.status, providerMessage);
      return res.status(502).json({
        error: `Gemini returned HTTP ${upstream.status}. Check the server logs for the provider's error details.`
      });
    }

    const reply = (data.candidates?.[0]?.content?.parts || [])
      .map((part) => part.text || "")
      .join("")
      .trim();

    if (!reply) {
      console.error("Gemini returned no text:", JSON.stringify(data.promptFeedback || data.candidates?.[0] || {}));
      return res.status(502).json({ error: "Gemini returned no text. Try a different message." });
    }
    res.json({ reply });
  } catch (error) {
    console.error("Gemini chat request failed:", error.message);
    res.status(504).json({ error: "The Gemini request timed out or could not connect. Please try again." });
  }
});


app.get("/api/youtube/search", async (req, res) => {
  const query = String(req.query.q || "").trim().slice(0, 100);
  if (query.length < 2) {
    return res.status(400).json({ error: "Enter at least 2 characters to search YouTube." });
  }
  if (!process.env.YOUTUBE_API_KEY) {
    return res.status(503).json({ error: "YouTube search is not configured. Add YOUTUBE_API_KEY to the server environment." });
  }

  try {
    const params = new URLSearchParams({
      key: process.env.YOUTUBE_API_KEY,
      part: "snippet",
      q: query,
      type: "video",
      maxResults: "8",
      safeSearch: "moderate",
      videoEmbeddable: "true",
      regionCode: "US"
    });
    const upstream = await fetch(
      `https://www.googleapis.com/youtube/v3/search?${params.toString()}`,
      { signal: AbortSignal.timeout(20_000) }
    );
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      console.error("YouTube search provider error:", upstream.status, data.error?.message || "Unknown provider error");
      return res.status(502).json({ error: "YouTube search failed. Check the API key and YouTube Data API settings." });
    }

    const items = (data.items || [])
      .filter(item => item.id?.videoId && item.snippet)
      .map(item => ({
        videoId: item.id.videoId,
        title: item.snippet.title || "Untitled video",
        channelTitle: item.snippet.channelTitle || "YouTube channel",
        thumbnail: item.snippet.thumbnails?.medium?.url || item.snippet.thumbnails?.default?.url || ""
      }));
    res.json({ items });
  } catch (error) {
    console.error("YouTube search request failed:", error.message);
    res.status(504).json({ error: "YouTube search timed out or could not connect. Please try again." });
  }
});

app.post("/api/images", async (req, res) => {
  const prompt = String(req.body?.prompt || "").trim().slice(0, 2000);
  if (!prompt) return res.status(400).json({ error: "Enter a description for the image." });

  const geminiKey = process.env.AI_API_KEY;
  if (!geminiKey) {
    return res.status(503).json({ error: "Gemini image generation is not configured. Add AI_API_KEY to the server environment." });
  }

  try {
    const model = process.env.GEMINI_IMAGE_MODEL || "gemini-3.1-flash-image";
    const upstream = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "x-goog-api-key": geminiKey,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: `Generate an image: ${prompt}` }] }],
          generationConfig: {
            responseModalities: ["TEXT", "IMAGE"]
          }
        }),
        signal: AbortSignal.timeout(120_000)
      }
    );

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const providerMessage = data.error?.message || data.message || "Unknown provider error";
      console.error("Gemini image provider error:", upstream.status, providerMessage);
      return res.status(502).json({
        error: `Gemini image generation failed (HTTP ${upstream.status}). Check Render logs and confirm this model is available to your Google AI API key.`
      });
    }

    const parts = data.candidates?.[0]?.content?.parts || [];
    const imagePart = parts.find(part => part.inlineData?.data || part.inline_data?.data);
    const imageData = imagePart?.inlineData || imagePart?.inline_data;
    if (!imageData?.data) {
      const blockReason = data.promptFeedback?.blockReason || data.candidates?.[0]?.finishReason || "No image returned";
      console.error("Gemini returned no image:", blockReason, JSON.stringify(data).slice(0, 1200));
      return res.status(502).json({ error: "Gemini returned no image. Try making the prompt more specific or try again." });
    }

    const mimeType = imageData.mimeType || imageData.mime_type || "image/png";
    res.json({ image: `data:${mimeType};base64,${imageData.data}` });
  } catch (error) {
    console.error("Gemini image request failed:", error.message);
    res.status(504).json({ error: "Gemini image generation timed out or could not connect. Please try again." });
  }
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, "0.0.0.0", () => {
  console.log(`AI Assistant server listening on port ${PORT}`);
});
