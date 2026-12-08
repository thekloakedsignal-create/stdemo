import http from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

const VLLM_BASE_URL = (process.env.VLLM_BASE_URL || "https://3dt9tbv9v5-8000.proxy.us2.featherless.cloud/v1").replace(/\/+$/, "");
const VLLM_MODEL = process.env.VLLM_MODEL || "RoseG/StreetChat-v3.36ti";
const VLLM_API_KEY = process.env.VLLM_API_KEY || "";

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
      const html = await readFile(join(__dirname, "public", "index.html"));
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end(html);
    }

    if (req.method === "POST" && req.url === "/api/chat") {
      const body = await readBody(req);
      const { messages } = JSON.parse(body || "{}");
      if (!Array.isArray(messages) || messages.length === 0) {
        return sendJson(res, 400, { error: "messages array required" });
      }
      if (!VLLM_API_KEY) {
        return sendJson(res, 500, { error: "VLLM_API_KEY is not set on the server" });
      }

      const upstream = await fetch(`${VLLM_BASE_URL}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "authorization": `Bearer ${VLLM_API_KEY}`
        },
        // temp 0.3, no penalties, no system prompt — exactly what the client sends, nothing added
        body: JSON.stringify({ model: VLLM_MODEL, messages, temperature: 0.3 }),
        signal: AbortSignal.timeout(180000) // cold model loads can be slow
      });

      const text = await upstream.text();
      if (!upstream.ok) {
        return sendJson(res, upstream.status, { error: `vLLM ${upstream.status}: ${text.slice(0, 500)}` });
      }

      const data = JSON.parse(text);
      return sendJson(res, 200, { reply: data.choices?.[0]?.message?.content ?? "" });
    }

    sendJson(res, 404, { error: "not found" });
  } catch (err) {
    sendJson(res, 500, { error: String(err?.message || err) });
  }
});

function sendJson(res, status, obj) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => { data += c; if (data.length > 1_000_000) req.destroy(); });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

server.listen(PORT, "0.0.0.0", () => {
  console.log(`chat UI:    http://localhost:${PORT}`);
  console.log(`upstream:   ${VLLM_BASE_URL} (model: ${VLLM_MODEL})`);
  console.log(`api key:    ${VLLM_API_KEY ? "set" : "MISSING — set VLLM_API_KEY"}`);
});