// Logik Papan Pendahulu Sedunia (tiada I/O - mudah diuji dengan node).
// Markah = jumlah harta terkumpul (Game.lifetime). Ia hanya naik, jadi kita had kenaikan
// ikut masa supaya orang tak boleh hantar markah tipu berbilion sekali gus.
const crypto = require("crypto");

const MAX_RATE = 5000;          // RM/saat maksimum yang munasabah (pendapatan tertinggi ~RM800/s + boost)
const SLACK = 10000;            // kelonggaran kecil (tip, roda, tempahan)
const FIRST_CAP = 50000000;     // markah pertama paling tinggi (RM50J) - pemain lama masih boleh masuk
const MIN_GAP_MS = 30000;       // hantar paling kerap sekali setiap 30 saat
const MAX_SCORE = 1e13;
const BAD = ["babi", "pukimak", "puki", "kimak", "sial", "bodoh", "lancau", "pantat", "butoh", "bangsat",
  "keparat", "fuck", "shit", "bitch", "nigga", "nigger"];

function cleanName(raw) {
  if (typeof raw !== "string") return null;
  const n = raw.replace(/\s+/g, " ").trim();
  if (n.length < 3 || n.length > 16) return null;
  if (!/^[A-Za-z0-9 _.\-]+$/.test(n)) return null;
  const low = n.toLowerCase().replace(/[^a-z]/g, "");
  if (BAD.some((w) => low.includes(w))) return null;
  return n;
}

function validId(s, len) {
  return typeof s === "string" && s.length === len && /^[0-9a-f]+$/.test(s);
}

function hashSecret(secret) {
  return crypto.createHash("sha256").update(secret).digest("hex");
}

// prev = null (pemain baru) atau {h, score, last}. Pulangkan {ok, status, error?, score?}
function decide(prev, body, now) {
  if (!body || !validId(body.id, 16) || !validId(body.secret, 32)) return { ok: false, status: 400, error: "id" };
  const name = cleanName(body.name);
  if (!name) return { ok: false, status: 400, error: "nama" };
  const claimed = Number(body.score);
  if (!Number.isFinite(claimed) || claimed < 0 || claimed > MAX_SCORE) return { ok: false, status: 400, error: "markah" };
  const h = hashSecret(body.secret);
  if (!prev) {
    return { ok: true, status: 200, name, h, score: Math.round(Math.min(claimed, FIRST_CAP) * 100) / 100 };
  }
  if (prev.h !== h) return { ok: false, status: 403, error: "bukan pemilik" };
  if (now - prev.last < MIN_GAP_MS) return { ok: false, status: 429, error: "terlalu kerap" };
  const allowed = prev.score + ((now - prev.last) / 1000) * MAX_RATE + SLACK;
  const score = Math.max(prev.score, Math.min(claimed, allowed));
  return { ok: true, status: 200, name, h, score: Math.round(score * 100) / 100 };
}

module.exports = { cleanName, validId, hashSecret, decide, MAX_RATE, SLACK, FIRST_CAP, MIN_GAP_MS };
