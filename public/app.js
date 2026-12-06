const $ = (id) => document.getElementById(id);
const state = { messages: [], chats: [], activeView: "chat", busy: false };
let activeChatController = null;
function setSendButtonWorking(working) {
  const button = $("sendButton");
  if (!button) return;
  button.classList.toggle("stop-mode", working);
  button.setAttribute("aria-label", working ? "Stop generating" : "Send message");
  button.title = working ? "Stop generating" : "Send message";
  const icon = button.querySelector(".send-icon");
  if (icon) icon.textContent = working ? "■" : "↑";
  button.disabled = false;
}
const views = { chat: "chatView", images: "imagesView", music: "musicView", extensions: "extensionsView" };

function toast(message) {
  const el = $("toast"); el.textContent = message; el.classList.add("show");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove("show"), 2800);
}
let speechRecognition = null;
let isListeningForSpeech = false;
let voiceRepliesEnabled = false;
function updateVoiceButtons() {
  const mic = $("voiceInputButton");
  const speaker = $("voiceOutputButton");
  if (mic) {
    mic.classList.toggle("voice-active", isListeningForSpeech);
    mic.setAttribute("aria-label", isListeningForSpeech ? "Stop voice input" : "Start voice input");
    mic.title = isListeningForSpeech ? "Stop listening" : "Speak your message";
  }
  if (speaker) {
    speaker.classList.toggle("voice-active", voiceRepliesEnabled);
    speaker.setAttribute("aria-label", voiceRepliesEnabled ? "Disable spoken replies" : "Enable spoken replies");
    speaker.title = voiceRepliesEnabled ? "Turn off spoken replies" : "Turn on spoken replies";
    speaker.textContent = voiceRepliesEnabled ? "🔊" : "🔈";
  }
}
function startVoiceInput() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    toast("Voice input isn't supported in this browser. Try the latest Chrome.");
    return;
  }
  if (isListeningForSpeech) {
    speechRecognition?.stop();
    return;
  }
  speechRecognition = new SpeechRecognition();
  speechRecognition.lang = navigator.language || "en-US";
  speechRecognition.continuous = false;
  speechRecognition.interimResults = true;
  speechRecognition.onstart = () => { isListeningForSpeech = true; updateVoiceButtons(); toast("Listening… speak now."); };
  speechRecognition.onresult = event => {
    let transcript = "";
    for (let i = 0; i < event.results.length; i++) transcript += event.results[i][0].transcript;
    $("chatInput").value = transcript;
    $("chatInput").focus();
  };
  speechRecognition.onerror = event => {
    if (event.error === "not-allowed" || event.error === "service-not-allowed") toast("Microphone access was blocked. Allow microphone access in your browser settings.");
    else if (event.error !== "no-speech" && event.error !== "aborted") toast("Voice input couldn't start. Please try again.");
  };
  speechRecognition.onend = () => { isListeningForSpeech = false; updateVoiceButtons(); };
  try { speechRecognition.start(); }
  catch { toast("Voice input is already starting. Please try again."); }
}
function speakAssistantReply(text) {
  if (!voiceRepliesEnabled || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const plainText = String(text || "").replace(/https?:\/\/\S+/g, "link").replace(/[*_#>]/g, "").slice(0, 12000);
  if (!plainText.trim()) return;
  const utterance = new SpeechSynthesisUtterance(plainText);
  utterance.lang = navigator.language || "en-US";
  utterance.rate = 1;
  window.speechSynthesis.speak(utterance);
}

function switchView(name) {
  if (!views[name]) return;
  state.activeView = name;
  document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
  $(views[name]).classList.add("active");
  document.querySelectorAll(".nav-item").forEach(b => b.classList.toggle("active", b.dataset.view === name));
  $("pageName").textContent = ({chat:"AI Chat",images:"Image Studio",music:"Music",extensions:"Extensions"})[name];
  $("sidebar").classList.remove("open");
  if (name === "extensions") loadGithubStatus();
}
function addMessage(role, content, isError = false) {
  const row = document.createElement("div"); row.className = "message " + role;
  const avatar = document.createElement("div"); avatar.className = "message-avatar"; avatar.textContent = role === "user" ? "U" : "✦";
  const body = document.createElement("div"); body.className = "message-content" + (isError ? " message-error" : ""); if (role === "assistant" && !isError) renderFormattedText(body, content); else body.textContent = content;
  row.append(avatar, body); $("messages").append(row); row.scrollIntoView({block:"nearest",behavior:"smooth"});
  return row;
}
function updateHistory() {
  const list = $("historyList"); list.replaceChildren();
  if (!state.chats.length) { const empty=document.createElement("div");empty.className="empty-history";empty.textContent="Your conversations will appear here.";list.append(empty);return; }
  state.chats.slice().reverse().forEach(chat => { const b=document.createElement("button");b.className="history-entry";b.textContent=chat.title;b.onclick=()=>loadChat(chat.id);list.append(b); });
}
function saveCurrentChat() {
  if (!state.messages.length) return;
  let chat = state.chats.find(c => c.id === state.chatId);
  if (!chat) { chat={id:state.chatId || crypto.randomUUID(),title:state.messages.find(m=>m.role==="user")?.content.slice(0,42)||"New chat",messages:[]};state.chatId=chat.id;state.chats.push(chat); }
  chat.messages=state.messages.slice(); updateHistory();
  try { localStorage.setItem("ai-assistant-chats",JSON.stringify(state.chats.slice(-50))); localStorage.setItem("ai-assistant-active-chat",state.chatId); } catch { toast("Chat history could not be saved. Browser storage may be full."); }
}
function loadChat(id) {
  const chat=state.chats.find(c=>c.id===id);if(!chat)return;
  state.chatId=id;try{localStorage.setItem("ai-assistant-active-chat",id);}catch{}state.messages=chat.messages.slice();$("messages").replaceChildren();
  state.messages.forEach(m=>addMessage(m.role,m.content));$("welcome").style.display="none";switchView("chat");
}
function newChat() {
  if (state.messages.length) saveCurrentChat();
  state.chatId=crypto.randomUUID();try{localStorage.setItem("ai-assistant-active-chat",state.chatId);}catch{}state.messages=[];$("messages").replaceChildren();$("welcome").style.display="block";$("chatInput").value="";switchView("chat");
}
let youtubeQueue = [];
let currentVideo = null;
let ytPlayer = null;
let ytApiReady = false;

function updateQueueDisplay() {
  const status = $("queueStatus");
  const list = $("queueList");
  if (!status || !list) return;
  status.textContent = `Up next: ${youtubeQueue.length} song${youtubeQueue.length === 1 ? "" : "s"}`;
  list.replaceChildren();
  if (!youtubeQueue.length) {
    const empty = document.createElement("p");
    empty.className = "youtube-empty";
    empty.textContent = "Your queue is empty.";
    list.append(empty);
    return;
  }
  youtubeQueue.forEach((video, index) => {
    const item = document.createElement("div");
    item.className = "queue-item";
    item.textContent = `${index + 1}. ${video.title} — ${video.channelTitle}`;
    list.append(item);
  });
}

function enqueueYouTubeVideo(video) {
  if (!currentVideo) {
    playYouTubeVideo(video);
    return { started: true, position: 0 };
  }
  youtubeQueue.push(video);
  updateQueueDisplay();
  return { started: false, position: youtubeQueue.length };
}

function playNextQueuedVideo() {
  const next = youtubeQueue.shift();
  updateQueueDisplay();
  if (next) {
    playYouTubeVideo(next);
    return true;
  }
  currentVideo = null;
  if (ytPlayer && ytApiReady) ytPlayer.stopVideo();
  else sendYouTubePlayerCommand("stopVideo");
  $("trackTitle").textContent = "Queue finished";
  $("trackSubtitle").textContent = "Search YouTube to play something";
  return false;
}

function initializeYouTubePlayer() {
  if (!window.YT?.Player || ytPlayer) return;
  ytPlayer = new YT.Player("ytFrame", {
    playerVars: {
      autoplay: 1,
      controls: 1,
      playsinline: 1,
      rel: 0,
      enablejsapi: 1
    },
    events: {
      onReady: () => {
        ytApiReady = true;
        if (currentVideo) {
          ytPlayer.loadVideoById(currentVideo.videoId);
          $("miniPlayer").classList.remove("player-hidden");
          $("playerReopen").hidden = true;
        }
      },
      onStateChange: (event) => {
        if (event.data === YT.PlayerState.ENDED) playNextQueuedVideo();
      },
      onAutoplayBlocked: () => {
        toast("Your browser blocked automatic playback. Press Play in the video player to start.");
        $("miniPlayer").classList.remove("player-hidden");
        $("playerReopen").hidden = true;
      },
      onError: (event) => {
        const unavailable = currentVideo?.title || "This video";
        toast(`${unavailable} can't play in the embedded player. Trying the next queued song.`);
        if (!playNextQueuedVideo()) {
          $("trackTitle").textContent = "Video unavailable";
          $("trackSubtitle").textContent = "Try another song";
        }
      }
    }
  });
}

function loadYouTubeIframeAPI() {
  // Handle all three cases: API already loaded, script still loading, or not yet requested.
  if (window.YT?.Player) {
    initializeYouTubePlayer();
    return;
  }
  window.onYouTubeIframeAPIReady = initializeYouTubePlayer;
  if (!document.getElementById("youtube-iframe-api")) {
    const script = document.createElement("script");
    script.id = "youtube-iframe-api";
    script.src = "https://www.youtube.com/iframe_api";
    script.onerror = () => toast("The YouTube player could not load. Check your connection and refresh.");
    document.head.append(script);
  }
}
loadYouTubeIframeAPI();

async function findYouTubeVideos(query) {
  const response = await fetch(`/api/youtube/search?q=${encodeURIComponent(query)}`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "YouTube search failed.");
  return data.items || [];
}

function sendYouTubePlayerCommand(func, args = []) {
  const frame = $("ytFrame");
  if (!frame?.contentWindow) return;
  frame.contentWindow.postMessage(JSON.stringify({ event: "command", func, args }), "https://www.youtube.com");
}

function parseMusicCommand(prompt) {
  const text = prompt.trim().replace(/^(?:hey\s+)?gemini[,:]?\s*/i, "").trim();
  const play = text.match(/^(?:please\s+)?(?:play|listen to)\s+(.+)$/i);
  if (play) return { action: "play", query: play[1].replace(/^(?:the song|song|music)\s+/i, "").trim() };
  if (/^(?:please\s+)?pause(?:\s+(?:the\s+)?music)?[.!]?$/i.test(text)) return { action: "pause" };
  if (/^(?:please\s+)?(?:resume|continue|unpause)(?:\s+(?:the\s+)?music)?[.!]?$/i.test(text)) return { action: "resume" };
  if (/^(?:please\s+)?(?:skip|next)(?:\s+(?:song|track))?[.!]?$/i.test(text)) return { action: "skip" };
  if (/^(?:please\s+)?(?:replay|restart|play it again)(?:\s+(?:the\s+)?song)?[.!]?$/i.test(text)) return { action: "replay" };
  if (/^(?:please\s+)?(?:stop|stop playing)(?:\s+(?:the\s+)?music)?[.!]?$/i.test(text)) return { action: "stop" };
  return null;
}

async function handleMusicCommand(command, activity = () => {}) {
  if (command.action === "play") {
    if (!command.query) throw new Error("Tell me which song to play.");
    await activity("globe", "Opening YouTube", "Connecting to YouTube search...");
    await activity("search", "Searching YouTube", `Looking for “${command.query}”...`);
    const results = await findYouTubeVideos(command.query);
    if (!results.length) {
      await activity("x-circle", "No results found", "Try a different search.");
      throw new Error("I couldn't find an embeddable YouTube video for that search.");
    }
    await activity("check-circle", "Found a match", `Found ${results.length} matching result(s).`);
    await activity("music", "Loading player", "Preparing your selected video...");
    const result = enqueueYouTubeVideo(results[0]);
    await activity("check-circle", result.started ? "Now playing" : "Added to queue", results[0].title);
    return result.started
      ? `Playing ${results[0].title} by ${results[0].channelTitle} from YouTube.`
      : `Added ${results[0].title} to the queue at position ${result.position}.`;
  }
  if (command.action === "pause") { sendYouTubePlayerCommand("pauseVideo"); return "Paused the YouTube video."; }
  if (command.action === "resume") { sendYouTubePlayerCommand("playVideo"); return "Resumed the YouTube video."; }
  if (command.action === "skip") {
    if (!currentVideo) throw new Error("There isn't a song playing right now.");
    if (!playNextQueuedVideo()) return "Skipped the current song. The queue is now empty."; 
    return `Skipped to ${currentVideo.title}.`;
  }
  if (command.action === "replay") {
    sendYouTubePlayerCommand("seekTo", [0, true]);
    sendYouTubePlayerCommand("playVideo");
    return "Restarted the current YouTube video.";
  }
  if (command.action === "stop") {
    youtubeQueue = [];
    updateQueueDisplay();
    currentVideo = null;
    if (ytPlayer && ytApiReady) ytPlayer.stopVideo();
    else sendYouTubePlayerCommand("stopVideo");
    $("trackTitle").textContent = "Playback stopped";
    $("trackSubtitle").textContent = "Queue cleared";
    return "Stopped playback and cleared the queue.";
  }
  return "I couldn't understand that music command.";
}

async function showActivity(row, icon, title, detail) {
  const content = row.querySelector(".message-content");
  let panel = content.querySelector(".activity-panel");
  if (!panel) {
    content.replaceChildren();
    panel = document.createElement("div");
    panel.className = "activity-panel";
    const heading = document.createElement("div");
    heading.className = "activity-heading";
    heading.textContent = "Live activity";
    panel.append(heading);
    content.append(panel);
  }
  panel.querySelectorAll(".activity-step.active").forEach(step => {
    step.classList.remove("active");
    step.classList.add("complete");
  });
  const step = document.createElement("div");
  step.className = "activity-step active";
  const symbol = document.createElement("span");
  symbol.className = "activity-icon";
  symbol.textContent = ({globe:"🌐",search:"🔎","check-circle":"✓",music:"🎵","x-circle":"✕"})[icon] || "•";
  if (icon !== "check-circle" && icon !== "x-circle") symbol.classList.add("icon-working");
  const words = document.createElement("span");
  words.className = "activity-words";
  const name = document.createElement("strong");
  name.textContent = title;
  const description = document.createElement("small");
  description.textContent = detail;
  words.append(name, description);
  step.append(symbol, words);
  panel.append(step);
  let progress = panel.querySelector(".activity-progress");
  if (!progress) {
    progress = document.createElement("div");
    progress.className = "activity-progress";
    const fill = document.createElement("span");
    progress.append(fill);
    panel.insertBefore(progress, panel.children[1] || null);
  }
  progress.classList.add("is-running");
  row.scrollIntoView({block:"nearest",behavior:"smooth"});
  // Keep each real status visible before the next step is added.
  await new Promise(resolve => setTimeout(resolve, 900));
}

function shouldSearchWeb(prompt) {
  return /\b(search|look\s*up|find\s+(?:out\s+)?(?:about|information|details)|browse|web|internet|latest|current|today|yesterday|this\s+week|recent|news|price|weather|forecast|schedule|release\s+date|who\s+won|what\s+happened)\b/i.test(prompt);
}


function addInlineFormatting(parent, text) {
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) parent.append(document.createTextNode(text.slice(last, match.index)));
    const token = match[0];
    const node = document.createElement(token.startsWith("**") ? "strong" : "em");
    node.textContent = token.startsWith("**") ? token.slice(2, -2) : token.slice(1, -1);
    parent.append(node);
    last = match.index + token.length;
  }
  if (last < text.length) parent.append(document.createTextNode(text.slice(last)));
}

function renderFormattedText(container, rawText) {
  container.replaceChildren();
  const lines = String(rawText || "").replace(/\r\n?/g, "\n").split("\n");
  let paragraph = [];
  let list = null;
  let listType = "";
  const flushParagraph = () => {
    if (!paragraph.length) return;
    const p = document.createElement("p");
    addInlineFormatting(p, paragraph.join(" "));
    container.append(p);
    paragraph = [];
  };
  const closeList = () => { list = null; listType = ""; };
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) { flushParagraph(); closeList(); continue; }
    const heading = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flushParagraph(); closeList();
      const h = document.createElement(heading[1].length === 1 ? "h2" : "h3");
      addInlineFormatting(h, heading[2]);
      container.append(h);
      continue;
    }
    const bullet = trimmed.match(/^[-*•]\s+(.+)$/);
    const numbered = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      flushParagraph();
      const type = bullet ? "ul" : "ol";
      if (!list || listType !== type) {
        closeList();
        list = document.createElement(type);
        listType = type;
        container.append(list);
      }
      const item = document.createElement("li");
      addInlineFormatting(item, (bullet || numbered)[1]);
      list.append(item);
      continue;
    }
    closeList();
    paragraph.push(trimmed);
  }
  flushParagraph();
}

function appendSearchSources(content, search) {
  if (!search?.performed) return;
  const queries = Array.isArray(search.queries) ? search.queries : [];
  const sources = Array.isArray(search.sources) ? search.sources : [];
  if (queries.length) {
    const note = document.createElement("small");
    note.className = "search-query-note";
    note.textContent = "Web search: " + queries.join(" • ");
    content.append(note);
  }
  if (sources.length) {
    const list = document.createElement("div");
    list.className = "grounding-sources";
    const heading = document.createElement("strong");
    heading.textContent = "Sources";
    list.append(heading);
    sources.slice(0, 6).forEach(source => {
      try {
        const url = new URL(source.url);
        if (!["http:", "https:"].includes(url.protocol)) return;
        const link = document.createElement("a");
        link.href = url.href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = source.title || url.hostname;
        list.append(link);
      } catch {}
    });
    content.append(list);
  }
}


const WORKSPACE_SERVICES = {
  drive: { key: "drive", name: "Google Drive", id: "drive.file" },
  docs: { key: "docs", name: "Google Docs", id: "documents" },
  sheets: { key: "sheets", name: "Google Sheets", id: "spreadsheets" },
  slides: { key: "slides", name: "Google Slides", id: "presentations" },
  forms: { key: "forms", name: "Google Forms", id: "forms.body" },
  gmail: { key: "gmail", name: "Gmail", id: "gmail.readonly gmail.compose" },
  calendar: { key: "calendar", name: "Google Calendar", id: "calendar.events" },
  tasks: { key: "tasks", name: "Google Tasks", id: "tasks" }
};
let pendingWorkspaceConnection = null;
function showWorkspaceConnectionRequest(service) {
  pendingWorkspaceConnection = service;
  const modal = $("connectionModal");
  if (!modal) return;
  $("connectionModalTitle").textContent = "AI Assistant wants to connect";
  $("connectionModalMessage").textContent = `AI Assistant wants to connect to ${service.id}|${service.name}`;
  $("connectionApiId").textContent = service.id + " | " + service.name;
  modal.hidden = false;
  $("connectionAllow").focus();
}
function closeWorkspaceConnectionRequest() {
  $("connectionModal").hidden = true;
  pendingWorkspaceConnection = null;
}
function findWorkspaceConnectRequest(prompt) {
  if (!/\bconnect\s+to\b/i.test(prompt)) return null;
  const text = prompt.toLowerCase();
  for (const [key, service] of Object.entries(WORKSPACE_SERVICES)) {
    const aliases = {
      drive: /\b(?:google\s+)?drive\b/,
      docs: /\b(?:google\s+)?docs?(?:ument)?s?\b/,
      sheets: /\b(?:google\s+)?sheets?\b/,
      slides: /\b(?:google\s+)?slides?\b/,
      forms: /\b(?:google\s+)?forms?\b/,
      gmail: /\b(?:google\s+)?gmail\b|\bemail\b/,
      calendar: /\b(?:google\s+)?calendar\b/,
      tasks: /\b(?:google\s+)?tasks?\b/
    };
    if (aliases[key].test(text)) return service;
  }
  return null;
}
document.querySelectorAll(".workspace-connect").forEach(button => {
  button.addEventListener("click", () => showWorkspaceConnectionRequest({
    key: Object.keys(WORKSPACE_SERVICES).find(key => WORKSPACE_SERVICES[key].name === button.dataset.workspaceService) || "",
    name: button.dataset.workspaceService,
    id: button.dataset.apiId
  }));
});
$("connectionCancel")?.addEventListener("click", closeWorkspaceConnectionRequest);
$("connectionModal")?.addEventListener("click", event => {
  if (event.target.id === "connectionModal") closeWorkspaceConnectionRequest();
});
$("connectionAllow")?.addEventListener("click", () => {
  const service = pendingWorkspaceConnection;
  closeWorkspaceConnectionRequest();
  if (!service) return;
  if (!service.key) {
    toast("That Google Workspace service could not be identified.");
    return;
  }
  window.location.href = `/api/workspace/connect/${encodeURIComponent(service.key)}`;
});

let pendingAttachments = [];
const attachmentMimeByExtension = {
  jpg:"image/jpeg", jpeg:"image/jpeg", png:"image/png", webp:"image/webp",
  mp4:"video/mp4", mpeg:"video/mpeg", mov:"video/quicktime", webm:"video/webm",
  mp3:"audio/mpeg", wav:"audio/wav", ogg:"audio/ogg", aac:"audio/aac", flac:"audio/flac", m4a:"audio/mp4",
  pdf:"application/pdf", txt:"text/plain", csv:"text/csv", md:"text/markdown", json:"application/json"
};
function renderPendingAttachments() {
  const container = $("pendingAttachments");
  if (!container) return;
  container.replaceChildren();
  pendingAttachments.forEach((file, index) => {
    const chip = document.createElement("span");
    chip.className = "attachment-chip";
    const label = document.createElement("span");
    label.textContent = file.name;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", "Remove " + file.name);
    remove.onclick = () => { pendingAttachments.splice(index, 1); renderPendingAttachments(); };
    chip.append(label, remove);
    container.append(chip);
  });
}
function readAttachment(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve({ name: file.name, mimeType: file.type, data: result.split(",")[1] || "" });
    };
    reader.onerror = () => reject(new Error("Could not read " + file.name + "."));
    reader.readAsDataURL(file);
  });
}
async function addSelectedAttachments(files) {
  const chosen = Array.from(files || []);
  if (pendingAttachments.length + chosen.length > 5) { toast("Attach up to 5 files per message."); return; }
  let total = pendingAttachments.reduce((sum, item) => sum + item.size, 0);
  for (const file of chosen) {
    if (file.size > 10 * 1024 * 1024 || total + file.size > 18 * 1024 * 1024) {
      toast("Attachments must be 10 MB or smaller each and 18 MB combined."); continue;
    }
    const extension = file.name.split(".").pop().toLowerCase();
    const supportedMimeTypes = Object.values(attachmentMimeByExtension);
    const mimeType = supportedMimeTypes.includes(file.type) ? file.type : attachmentMimeByExtension[extension] || "";
    if (!Object.values(attachmentMimeByExtension).includes(mimeType)) {
      toast("That file type isn't supported. Try an image, video, audio file, PDF, TXT, CSV, Markdown, or JSON."); continue;
    }
    try {
      const attachment = await readAttachment(file);
      attachment.mimeType = mimeType;
      attachment.size = file.size;
      pendingAttachments.push(attachment);
      total += file.size;
    } catch (error) { toast(error.message); }
  }
  renderPendingAttachments();
}
async function sendMessage(text) {
  const prompt=text.trim();
  const attachments = pendingAttachments.slice();
  if((!prompt && !attachments.length)||state.busy)return;
  pendingAttachments = [];
  renderPendingAttachments();
  state.busy=true;activeChatController=new AbortController();setSendButtonWorking(true);$("welcome").style.display="none";
  const attachmentLabel = attachments.length ? "\n\n📎 " + attachments.map(item => item.name).join(", ") : "";
  state.messages.push({role:"user",content:prompt + attachmentLabel});addMessage("user",prompt + attachmentLabel);saveCurrentChat();
  // Check safety before local commands or any AI request.
  try {
    const moderationResponse = await fetch("/api/moderation/check", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: prompt }),
      signal: activeChatController.signal
    });
    const moderationData = await moderationResponse.json().catch(() => ({}));
    if (!moderationResponse.ok) throw new Error(moderationData.error || "Safety check failed.");
    if (moderationData.flagged) {
      const notice = moderationData.message || "Your text has been flagged by our systems.";
      addMessage("assistant", notice, true);
      state.messages.push({ role: "assistant", content: notice });
      saveCurrentChat();
      state.busy = false;
      activeChatController = null;
      setSendButtonWorking(false);
      $("chatInput").focus();
      return;
    }
  } catch (error) {
    state.messages.pop();
    const notice = error.name === "AbortError"
      ? "Generation stopped."
      : "AI Assistant couldn't complete its safety check, so this message wasn't sent. Please try again.";
    addMessage("assistant", notice, true);
    if (error.name !== "AbortError") toast(notice);
    state.busy = false;
    activeChatController = null;
    setSendButtonWorking(false);
    $("chatInput").focus();
    return;
  }
  const workspaceService = attachments.length ? null : findWorkspaceConnectRequest(prompt);
  if (workspaceService) {
    showWorkspaceConnectionRequest(workspaceService);
    const reply = `Connection request displayed for ${workspaceService.name}. No account access is granted until Google OAuth is configured and you authorize it.`;
    addMessage("assistant", reply);
    state.messages.push({ role: "assistant", content: reply });
    saveCurrentChat();
    state.busy = false;
    activeChatController = null;
    setSendButtonWorking(false);
    $("chatInput").focus();
    return;
  }
  const musicCommand = attachments.length ? null : parseMusicCommand(prompt);
  if (musicCommand) {
    const pending = addMessage("assistant", "");
    try {
      const reply = await handleMusicCommand(musicCommand, (icon, title, detail) => showActivity(pending, icon, title, detail));
      pending.querySelector(".message-content").textContent = reply;
      state.messages.push({role:"assistant",content:reply});saveCurrentChat();
    } catch(error) {
      pending.querySelector(".message-content").textContent = error.message;
      pending.querySelector(".message-content").classList.add("message-error");
      state.messages.pop();toast(error.message);
    } finally {
      state.busy=false;activeChatController=null;setSendButtonWorking(false);$("chatInput").focus();
    }
    return;
  }
  const webSearch = shouldSearchWeb(prompt);
  const pending=addMessage("assistant", webSearch ? "" : "Thinking…");
  const activity = (icon, title, detail) => showActivity(pending, icon, title, detail);
  try {
    if (webSearch) await activity("search", "Searching for " + prompt, "Searching the web with Tavily...");
    const response=await fetch("/api/chat",{method:"POST",credentials:"same-origin",cache:"no-store",signal:activeChatController.signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({messages:state.messages,webSearch,attachments})});
    const data=await response.json();
    if(!response.ok) {
      if (data.flagged || data.code === "CONTENT_FLAGGED") {
        throw new Error(data.error || "Your text has been flagged by our systems.");
      }
      const apiName = webSearch ? "Tavily Search / Gemini API" : "Gemini API";
      throw new Error(`*API ${apiName} did not respond. Please try again soon or contact mullenjeremiah123@gmail.com.*`);
    }
    const content = pending.querySelector(".message-content");
    content.replaceChildren();
    const search = data.search || {};
    if (webSearch) {
      if (search.performed && search.sources?.length) {
        for (const source of search.sources.slice(0, 3)) {
          let host = "website";
          try { host = new URL(source.url).hostname; } catch {}
          await activity("globe", "Found website", source.title || host);
        }
        await activity("check-circle", "Search found!", `Found ${search.sources.length} source(s).`);
      } else {
        await activity("x-circle", "Search not found", "No usable web sources were returned.");
      }
    }
    content.replaceChildren();
    const answer = document.createElement("div");
    answer.className = "formatted-answer";
    renderFormattedText(answer, data.reply);
    content.append(answer);
    appendSearchSources(content, search);
    speakAssistantReply(data.reply);
    state.messages.push({role:"assistant",content:data.reply});saveCurrentChat();
  } catch(error) {
    if (error.name === "AbortError") {
      const content = pending.querySelector(".message-content");
      content.textContent = "Generation stopped.";
      content.classList.add("message-error");
      state.messages.pop();
      return;
    }
    const content = pending.querySelector(".message-content");
    content.replaceChildren();
    const errorText = document.createElement("span");
    const apiFailure = error instanceof TypeError || /failed to fetch|network|timed out|timeout|Tavily Search API did not respond|Tavily Search or Gemini did not respond/i.test(error.message);
    errorText.textContent = apiFailure
      ? `API ${webSearch ? "Tavily Search / Gemini" : "Gemini"} did not respond. Please try again soon or contact mullenjeremiah123@gmail.com.`
      : error.message;
    if (apiFailure) errorText.style.fontStyle = "italic";
    content.append(errorText);
    content.classList.add("message-error");
    toast(errorText.textContent);
    state.messages.pop();
  } finally {state.busy=false;activeChatController=null;setSendButtonWorking(false);$("chatInput").focus();}
}
$("sendButton").addEventListener("click", e => { if (state.busy) { e.preventDefault(); e.stopPropagation(); activeChatController?.abort(); } });
$("voiceInputButton").addEventListener("click", startVoiceInput);
$("voiceOutputButton").addEventListener("click", () => {
  if (!("speechSynthesis" in window)) { toast("Spoken replies aren't supported in this browser."); return; }
  voiceRepliesEnabled = !voiceRepliesEnabled;
  if (!voiceRepliesEnabled) window.speechSynthesis.cancel();
  updateVoiceButtons();
  toast(voiceRepliesEnabled ? "Spoken replies enabled." : "Spoken replies disabled.");
});
updateVoiceButtons();

$("chatForm").addEventListener("submit",e=>{e.preventDefault();const input=$("chatInput");const text=input.value;input.value="";sendMessage(text);});
$("attachmentPlus").addEventListener("click", () => { $("attachmentMenu").hidden = !$("attachmentMenu").hidden; });
document.querySelectorAll("[data-attachment-kind]").forEach(button => button.addEventListener("click", () => {
  const kind = button.dataset.attachmentKind;
  const accepts = {
    image: "image/jpeg,image/png,image/webp",
    video: "video/mp4,video/mpeg,video/quicktime,video/webm",
    audio: "audio/mpeg,audio/wav,audio/ogg,audio/aac,audio/flac,audio/mp4",
    file: "application/pdf,text/plain,text/csv,text/markdown,application/json"
  };
  $("attachmentInput").accept = accepts[kind] || "";
  $("attachmentInput").click();
  $("attachmentMenu").hidden = true;
}));
$("attachmentInput").addEventListener("change", async event => {
  await addSelectedAttachments(event.target.files);
  event.target.value = "";
});
document.addEventListener("click", event => {
  if (!event.target.closest(".attachment-menu-wrap")) $("attachmentMenu").hidden = true;
});
$("chatInput").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();$("chatForm").requestSubmit();}});
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>switchView(b.dataset.view)));
document.querySelectorAll("[data-prompt]").forEach(b=>b.addEventListener("click",()=>{switchView("chat");$("chatInput").value=b.dataset.prompt;$("chatInput").focus();}));
$("newChat").onclick=newChat;$("openSidebar").onclick=()=>$("sidebar").classList.add("open");$("closeSidebar").onclick=()=>$("sidebar").classList.remove("open");
$("settingsButton").onclick=()=>toast("Account settings will be enabled with the authentication setup.");
$("profileButton").onclick=()=>signedInUser ? signOut() : (showAuthGate(true), loadGoogleSignIn());

$("youtubeSearchForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const query = $("youtubeQuery").value.trim();
  if (query.length < 2) return;
  const button = $("youtubeSearchButton");
  button.disabled = true;
  button.textContent = "Searching…";
  $("youtubeResults").replaceChildren();
  const searchStatus = document.createElement("p");
  searchStatus.className = "search-status";
  searchStatus.textContent = "🔎 Searching YouTube…";
  $("youtubeResults").append(searchStatus);
  try {
    const response = await fetch(`/api/youtube/search?q=${encodeURIComponent(query)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "YouTube search failed.");
    const results = $("youtubeResults");
    results.replaceChildren();
    if (!data.items?.length) {
      const empty = document.createElement("p");
      empty.className = "youtube-empty";
      empty.textContent = "No embeddable videos were found. Try another search.";
      results.append(empty);
      return;
    }
    data.items.forEach(video => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "youtube-result";
      const thumb = document.createElement("img");
      thumb.src = video.thumbnail;
      thumb.alt = "";
      thumb.loading = "lazy";
      const info = document.createElement("span");
      info.className = "youtube-result-info";
      const title = document.createElement("strong");
      title.textContent = video.title;
      const channel = document.createElement("small");
      channel.textContent = video.channelTitle;
      info.append(title, channel);
      const play = document.createElement("span");
      play.className = "youtube-result-play";
      play.textContent = "▶";
      item.append(thumb, info, play);
      item.addEventListener("click", () => {
        const result = enqueueYouTubeVideo(video);
        toast(result.started ? `Now playing: ${video.title}` : `Added to queue (#${result.position}): ${video.title}`);
      });
      results.append(item);
    });
  } catch (error) {
    $("youtubeResults").textContent = error.message;
    toast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Search YouTube";
  }
});

function playYouTubeVideo(video) {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(video.videoId)) {
    toast("That YouTube video ID is not valid.");
    return;
  }
  currentVideo = video;
  $("trackTitle").textContent = video.title;
  $("trackSubtitle").textContent = video.channelTitle;
  $("youtubeWatchLink").href = `https://www.youtube.com/watch?v=${video.videoId}`;
  if (ytPlayer && ytApiReady) {
    ytPlayer.loadVideoById(video.videoId);
  } else {
    // Keep the selected video; the player's onReady handler starts it when the API finishes loading.
    loadYouTubeIframeAPI();
  }
  $("miniPlayer").classList.remove("player-hidden");
  $("playerReopen").hidden = true;
  updateQueueDisplay();
}
$("playerClose").onclick=()=>{
  $("miniPlayer").classList.add("player-hidden");
  $("playerReopen").hidden=false;
};
$("playerReopen").onclick=()=>{
  $("miniPlayer").classList.remove("player-hidden");
  $("playerReopen").hidden=true;
};

let signedInUser = null;
function showAuthGate(show) {
  $("authGate").hidden = !show;
  document.body.classList.toggle("auth-locked", show);
}
function showLoginStatus(email) {
  let status = $("loginStatus");
  if (!status) {
    status = document.createElement("div");
    status.id = "loginStatus";
    status.className = "login-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    document.body.append(status);
  }
  status.replaceChildren();
  const spinner = document.createElement("span");
  spinner.className = "login-spinner";
  const message = document.createElement("strong");
  message.textContent = `Logging into ${email}`;
  status.append(spinner, message);
  status.hidden = false;
  document.body.classList.add("auth-locked");
}
function hideLoginStatus() {
  const status = $("loginStatus");
  if (status) status.hidden = true;
  document.body.classList.remove("auth-locked");
}
function updateProfile(user) {
  signedInUser = user || null;
  const row = $("profileButton");
  if (!row) return;
  const avatar = row.querySelector(".avatar");
  const labels = row.querySelector("div:nth-child(2)");
  if (avatar) {
    avatar.textContent = user?.picture ? "" : (user?.name?.[0] || "U").toUpperCase();
    avatar.style.backgroundImage = user?.picture ? `url("${user.picture.replace(/["\\\\]/g, "")}")` : "none";
    avatar.style.backgroundSize = "cover";
    avatar.style.backgroundPosition = "center";
  }
  if (labels) {
    labels.querySelector("strong").textContent = user?.name || "Guest";
    labels.querySelector("small").textContent = user?.email || "Not signed in";
  }
}
async function loadGoogleSignIn() {
  const errorBox = $("authError");
  try {
    const response = await fetch("/api/auth/config");
    const config = await response.json();
    if (!config.clientId) {
      if (errorBox) errorBox.textContent = "Google sign-in needs GOOGLE_CLIENT_ID and SESSION_SECRET in the server settings.";
      return;
    }
    const waitForGoogle = () => new Promise((resolve, reject) => {
      let attempts = 0;
      const timer = setInterval(() => {
        if (window.google?.accounts?.id) { clearInterval(timer); resolve(); }
        else if (++attempts > 80) { clearInterval(timer); reject(new Error("Google sign-in could not load. Refresh the page and try again.")); }
      }, 100);
    });
    await waitForGoogle();
    google.accounts.id.initialize({
      client_id: config.clientId,
      callback: window.handleGoogleCredential,
      ux_mode: "popup",
      auto_select: false,
      cancel_on_tap_outside: true
    });
    $("googleSignInButton").replaceChildren();
    google.accounts.id.renderButton($("googleSignInButton"), {
      theme: "filled_black", size: "large", shape: "pill", text: "continue_with", width: 280
    });
  } catch (error) {
    if (errorBox) errorBox.textContent = error.message;
  }
}
window.handleGoogleCredential = async (response) => {
  const errorBox = $("authError");
  if (errorBox) errorBox.textContent = "";
  if (!response?.credential) {
    if (errorBox) errorBox.textContent = "Google did not return a sign-in credential. Please try again.";
    showAuthGate(true);
    return;
  }

  try {
    const result = await fetch("/api/auth/google", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credential: response.credential })
    });
    const data = await result.json().catch(() => ({}));
    if (!result.ok) throw new Error(data.error || `Google sign-in failed (HTTP ${result.status}).`);

    showLoginStatus(data.user?.email || "your Google account");
    const sessionResponse = await fetch("/api/me", { credentials: "same-origin", cache: "no-store" });
    const sessionData = await sessionResponse.json().catch(() => ({}));
    if (!sessionResponse.ok || !sessionData.authenticated || !sessionData.user) {
      throw new Error("Google verified your account, but the website did not receive your login session. Please try again.");
    }

    updateProfile(sessionData.user);
    showAuthGate(false);
    hideLoginStatus();
    toast("Signed in successfully.");
  } catch (error) {
    hideLoginStatus();
    showAuthGate(true);
    if (errorBox) errorBox.textContent = error.message || "Google sign-in failed. Please try again.";
  }
};
async function checkAuthentication() {
  try {
    const response = await fetch("/api/me");
    const data = await response.json();
    if (data.authenticated && data.user) {
      updateProfile(data.user);
      showAuthGate(false);
    } else {
      updateProfile(null);
      showAuthGate(true);
      loadGoogleSignIn();
    }
  } catch {
    showAuthGate(true);
    const errorBox = $("authError");
    if (errorBox) errorBox.textContent = "Could not connect to the sign-in service. Refresh and try again.";
  }
}
async function signOut() {
  try {
    await fetch("/api/auth/logout", { method: "POST" });
    updateProfile(null);
    showAuthGate(true);
    loadGoogleSignIn();
    toast("You have signed out.");
  } catch {
    toast("Sign-out failed. Please try again.");
  }
}


async function loadGithubStatus() {
  const stateLabel = $("githubState");
  const button = $("githubConnectButton");
  const description = $("githubDescription");
  if (!stateLabel || !button) return;
  stateLabel.textContent = "Checking connection…";
  button.disabled = true;
  try {
    const response = await fetch("/api/extensions/github/status", { method: "GET", credentials: "same-origin", cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Could not check GitHub connection.");
    if (data.connected && data.account) {
      stateLabel.textContent = "Connected as @" + data.account.login;
      stateLabel.className = "integration-state connected";
      description.textContent = "Your GitHub account is securely connected. You can disconnect it at any time.";
      button.textContent = "Disconnect GitHub";
      button.dataset.connected = "true";
    } else {
      stateLabel.textContent = "Not connected";
      stateLabel.className = "integration-state";
      description.textContent = "Connect GitHub to let AI Assistant securely identify your account.";
      button.textContent = "Connect GitHub";
      button.dataset.connected = "false";
    }
  } catch (error) {
    stateLabel.textContent = "Connection status unavailable";
    stateLabel.className = "integration-state";
    description.textContent = error.message;
    button.textContent = "Try again";
    button.dataset.connected = "false";
  } finally {
    button.disabled = false;
  }
}
$("githubConnectButton")?.addEventListener("click", async () => {
  const button = $("githubConnectButton");
  if (button.dataset.connected === "true") {
    button.disabled = true;
    try {
      button.textContent = "Disconnecting…";
      const response = await fetch("/api/extensions/github/disconnect", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: "{}"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.connected !== false) throw new Error(data.error || "Could not disconnect GitHub.");
      button.dataset.connected = "false";
      await loadGithubStatus();
      if (button.dataset.connected === "true") throw new Error("GitHub still appears connected. Refresh the page and try again.");
      toast("GitHub disconnected.");
    } catch (error) {
      toast(error.message);
      button.disabled = false;
    }
    return;
  }
  window.location.assign("/api/extensions/github/connect");
});
function handleGithubRedirect() {
  const params = new URLSearchParams(window.location.search);
  const result = params.get("github");
  if (!result) return;
  if (result === "connected") toast("GitHub connected successfully.");
  else if (result === "setup") toast("GitHub connection needs server configuration.");
  else toast("GitHub connection was not completed. Please try again.");
  params.delete("github");
  const query = params.toString();
  history.replaceState({}, "", window.location.pathname + (query ? "?" + query : "") + window.location.hash);
  loadGithubStatus();
}

function handleWorkspaceRedirect() {
  const params = new URLSearchParams(window.location.search);
  const result = params.get("workspace");
  if (!result) return;
  if (result === "connected") toast("Google Workspace service connected successfully.");
  else if (result === "setup") toast("Google Workspace is not ready yet. Check its connection settings.");
  else toast("Google Workspace connection was not completed. Check Google OAuth settings and try again.");
  params.delete("workspace");
  const query = params.toString();
  history.replaceState({}, "", window.location.pathname + (query ? "?" + query : "") + window.location.hash);
}
async function checkHealth(){
  try{const r=await fetch("/api/health");const d=await r.json();$("systemStatus").textContent=d.aiConfigured?"AI ready":"AI setup needed";}
  catch{$("systemStatus").textContent="Server unavailable";}
}
try{state.chats=JSON.parse(localStorage.getItem("ai-assistant-chats")||"[]");if(!Array.isArray(state.chats))state.chats=[];}catch{state.chats=[];}
updateHistory();
const savedActiveChat=localStorage.getItem("ai-assistant-active-chat");
if(savedActiveChat&&state.chats.some(chat=>chat.id===savedActiveChat))loadChat(savedActiveChat);
else if(state.chats.length)loadChat(state.chats[state.chats.length-1].id);
checkHealth();checkAuthentication();handleGithubRedirect();handleWorkspaceRedirect();