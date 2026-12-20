import { createHmac, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";

const here = path.dirname(fileURLToPath(import.meta.url));
const DIST = process.env.STATIC_DIR || path.join(here, "..", "dist");

// Signs the ids the API hands out, so a client cannot invent one. API_SECRET is generated when the app is
// created from the template.
function signer(secret) {
  if (!secret || secret.length < 16) {
    throw new Error("API_SECRET must be set to at least 16 characters");
  }
  return (value) => createHmac("sha256", secret).update(value).digest("base64url").slice(0, 16);
}

export function createApp({ secret = process.env.API_SECRET } = {}) {
  const sign = signer(secret);
  const notes = []; // kept in memory: attach a database for anything that must survive a restart
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "16kb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/api/notes", (_req, res) => {
    res.json({ notes });
  });

  app.post("/api/notes", (req, res) => {
    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!text || text.length > 200) {
      res.status(400).json({ error: "Send text of 1 to 200 characters." });
      return;
    }
    const id = randomUUID();
    const note = { id: `${id}.${sign(id)}`, text };
    notes.push(note);
    if (notes.length > 100) notes.shift();
    res.status(201).json({ note });
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  // The built front end, and its index for every other page (client-side routes).
  if (existsSync(DIST)) {
    app.use(express.static(DIST, { index: false, maxAge: "1h" }));
    app.use((req, res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      res.sendFile(path.join(DIST, "index.html"));
    });
  }
  return app;
}
