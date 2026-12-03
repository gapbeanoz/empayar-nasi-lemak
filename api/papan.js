// Vercel Function: Papan Pendahulu Sedunia Empayar Nasi Lemak.
// GET  /api/papan?id=<id>   -> {top:[{n,s}], me:{rank,s}|null, total}
// POST /api/papan {id, secret, name, score} -> sama seperti GET selepas simpan
// Storan: Upstash Redis (Vercel Marketplace, pelan percuma) melalui REST API - tiada pakej npm.
const { decide, validId } = require("../lib/papan_logic.js");

const BOARD = "enl:board";
const NAMES = "enl:names";
const TOP_N = 50;

function env() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

async function pipeline(cfg, cmds) {
  const r = await fetch(cfg.url + "/pipeline", {
    method: "POST",
    headers: { Authorization: "Bearer " + cfg.token, "Content-Type": "application/json" },
    body: JSON.stringify(cmds),
  });
  if (!r.ok) throw new Error("redis " + r.status);
  const out = await r.json();
  return out.map((x) => {
    if (x.error) throw new Error(x.error);
    return x.result;
  });
}

async function board(cfg, id) {
  const [flat, total, rank, mine] = await pipeline(cfg, [
    ["ZREVRANGE", BOARD, "0", String(TOP_N - 1), "WITHSCORES"],
    ["ZCARD", BOARD],
    ["ZREVRANK", BOARD, id || "-"],
    ["ZSCORE", BOARD, id || "-"],
  ]);
  const ids = [];
  const scores = [];
  for (let i = 0; i < flat.length; i += 2) {
    ids.push(flat[i]);
    scores.push(Number(flat[i + 1]));
  }
  const names = ids.length ? (await pipeline(cfg, [["HMGET", NAMES, ...ids]]))[0] : [];
  return {
    top: ids.map((pid, i) => ({ n: names[i] || "?", s: scores[i], me: pid === id })),
    me: rank === null || rank === undefined ? null : { rank: Number(rank) + 1, s: Number(mine) },
    total: Number(total),
  };
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  const cfg = env();
  if (!cfg) return res.status(503).json({ error: "papan belum aktif" });
  try {
    if (req.method === "GET") {
      const id = validId(req.query.id, 16) ? req.query.id : "";
      return res.status(200).json(await board(cfg, id));
    }
    if (req.method !== "POST") return res.status(405).json({ error: "kaedah" });
    let body = req.body;
    if (typeof body === "string") body = JSON.parse(body || "{}");
    const id = body && validId(body.id, 16) ? body.id : "";
    const [h, last] = id ? await pipeline(cfg, [["HGET", "enl:p:" + id, "h"], ["HGET", "enl:p:" + id, "last"]]) : [null, null];
    let prev = null;
    if (h) {
      const [s] = await pipeline(cfg, [["ZSCORE", BOARD, id]]);
      prev = { h, last: Number(last), score: Number(s || 0) };
    }
    const now = Date.now();
    const d = decide(prev, body, now);
    if (!d.ok && d.status !== 429) return res.status(d.status).json({ error: d.error });
    if (d.ok) {
      await pipeline(cfg, [
        ["ZADD", BOARD, String(d.score), id],
        ["HSET", NAMES, id, d.name],
        ["HSET", "enl:p:" + id, "h", d.h, "last", String(now)],
      ]);
    }
    return res.status(200).json(await board(cfg, id));
  } catch (e) {
    return res.status(500).json({ error: "pelayan" });
  }
};
