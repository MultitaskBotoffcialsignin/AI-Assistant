require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");
const Alexa = require("ask-sdk-core");
const { ExpressAdapter } = require("ask-sdk-express-adapter");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";
const ALEXA_SKILL_ID = process.env.ALEXA_SKILL_ID || "amzn1.ask.skill.9d0b4559-a0a9-4bc8-861c-102a6eeaba05";

app.disable("x-powered-by");
// Render runs the app behind one trusted reverse proxy.
app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use("/api", rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false }));

async function askGemini(message) {
  if (!process.env.AI_API_KEY) {
    throw new Error("Gemini is not configured on the server.");
  }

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
        systemInstruction: {
          parts: [{
            text: "You are AI Assistant, a helpful, clear, and safe voice assistant. Answer naturally for spoken audio. Keep answers concise unless the user asks for detail. Do not use markdown, tables, or visual formatting."
          }]
        },
        contents: [{ role: "user", parts: [{ text: message.slice(0, 6000) }] }],
        generationConfig: { temperature: 0.7 }
      }),
      signal: AbortSignal.timeout(45_000)
    }
  );

  const data = await upstream.json().catch(() => ({}));
  if (!upstream.ok) {
    console.error("Gemini Alexa provider error:", upstream.status, data.error?.message || "Unknown provider error");
    throw new Error("Gemini could not answer right now.");
  }

  const reply = (data.candidates?.[0]?.content?.parts || [])
    .map((part) => part.text || "")
    .join("")
    .trim();

  if (!reply) throw new Error("Gemini returned an empty answer.");
  return reply.slice(0, 6500);
}

// Alexa request interceptors verify that the signed request belongs to this skill.
const skillIdInterceptor = {
  process(handlerInput) {
    const applicationId = handlerInput.requestEnvelope.context?.System?.application?.applicationId;
    if (applicationId !== ALEXA_SKILL_ID) {
      throw new Error("Request did not match this Alexa skill.");
    }
  }
};

const LaunchRequestHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) === "LaunchRequest";
  },
  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("Hello! AI Assistant is ready. What would you like to ask?")
      .reprompt("What would you like to ask AI Assistant?")
      .getResponse();
  }
};

const HelpIntentHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === "AMAZON.HelpIntent";
  },
  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("You can ask me a question and I'll use Gemini to help answer it. What would you like to know?")
      .reprompt("What would you like to know?")
      .getResponse();
  }
};

const StopIntentHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest" &&
      ["AMAZON.StopIntent", "AMAZON.CancelIntent"].includes(Alexa.getIntentName(handlerInput.requestEnvelope));
  },
  handle(handlerInput) {
    return handlerInput.responseBuilder.speak("Goodbye!").getResponse();
  }
};

const AskGeminiIntentHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === "AskGeminiIntent";
  },
  async handle(handlerInput) {
    const slots = handlerInput.requestEnvelope.request.intent?.slots || {};
    const question = slots.question?.value || slots.query?.value || slots.command?.value || "";

    if (!question.trim()) {
      return handlerInput.responseBuilder
        .speak("What would you like to ask?")
        .reprompt("Please say your question.")
        .getResponse();
    }

    try {
      const reply = await askGemini(question.trim());
      return handlerInput.responseBuilder
        .speak(reply)
        .reprompt("Would you like to ask something else?")
        .getResponse();
    } catch (error) {
      console.error("Alexa Gemini request failed:", error.message);
      return handlerInput.responseBuilder
        .speak("Sorry, AI Assistant couldn't reach Gemini right now. Please try again in a moment.")
        .getResponse();
    }
  }
};

const GenericIntentHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest";
  },
  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("I can answer questions with Gemini. Try asking me a question.")
      .reprompt("What would you like to ask?")
      .getResponse();
  }
};

const SessionEndedRequestHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) === "SessionEndedRequest";
  },
  handle(handlerInput) {
    return handlerInput.responseBuilder.getResponse();
  }
};

const ErrorHandler = {
  canHandle() {
    return true;
  },
  handle(handlerInput, error) {
    console.error("Alexa skill error:", error.message);
    return handlerInput.responseBuilder
      .speak("Sorry, something went wrong. Please try again.")
      .getResponse();
  }
};

const alexaSkill = Alexa.SkillBuilders.custom()
  .addRequestHandlers(
    LaunchRequestHandler,
    HelpIntentHandler,
    StopIntentHandler,
    AskGeminiIntentHandler,
    GenericIntentHandler,
    SessionEndedRequestHandler
  )
  .addRequestInterceptors(skillIdInterceptor)
  .addErrorHandlers(ErrorHandler)
  .create();

const alexaAdapter = new ExpressAdapter(alexaSkill, true, true);

// Register this route before express.json(). The ASK adapter reads and verifies
// the exact raw request body, including Alexa's signature and timestamp.
app.post("/api/alexa", ...alexaAdapter.getRequestHandlers());

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    app: "AI Assistant",
    aiConfigured: Boolean(process.env.AI_API_KEY),
    chatModel: process.env.AI_CHAT_MODEL || "gemini-3.5-flash-lite",
    integrations: {
      youtubeMusic: process.env.YOUTUBE_API_KEY ? "search_ready" : "needs_api_key",
      amazonMusic: "not_configured",
      alexa: "endpoint_ready"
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

  const webSearchRequested = req.body.webSearch === true;


  if (!safeMessages.some((item) => item.role === "user")) {
    return res.status(400).json({ error: "At least one user message is required." });
  }
  if (!process.env.AI_API_KEY) {
    return res.status(503).json({ error: "AI is not configured yet. Add AI_API_KEY to your server environment." });
  }

  try {
    const systemText = webSearchRequested
      ? "You are AI Assistant, a helpful, clear, and safe AI assistant. The user has requested a web search. Use the Google Search tool to look for relevant public web information before answering. Do not claim you searched if you did not. Base current facts on retrieved sources."
      : "You are AI Assistant, a helpful, clear, and safe AI assistant.";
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
          ...(webSearchRequested ? { tools: [{ googleSearch: {} }] } : {}),
          generationConfig: { temperature: webSearchRequested ? 1.0 : 0.7 }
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
    const grounding = data.candidates?.[0]?.groundingMetadata || {};
    const sources = (grounding.groundingChunks || [])
      .filter((chunk) => chunk.web?.uri)
      .map((chunk) => ({
        title: String(chunk.web.title || chunk.web.uri).slice(0, 300),
        url: chunk.web.uri
      }));
    const searchQueries = (grounding.webSearchQueries || []).map((query) => String(query).slice(0, 300));
    res.json({
      reply,
      search: {
        requested: webSearchRequested,
        performed: Boolean(sources.length || searchQueries.length || grounding.searchEntryPoint),
        queries: searchQueries,
        sources
      }
    });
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

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, "0.0.0.0", () => {
  console.log(`AI Assistant server listening on port ${PORT}`);
});
