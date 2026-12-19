// Spark website server: serves ../web and handles accounts (MongoDB).
// Run:  cd server && npm install && node server.js
const fs = require("fs"), path = require("path");
// tiny .env loader so you don't need another dependency
try { for (const line of fs.readFileSync(path.join(__dirname, ".env"), "utf8").split(/\r?\n/)) { const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2]; } } catch {}

const express = require("express"), mongoose = require("mongoose"), bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken"), cookieParser = require("cookie-parser"), rateLimit = require("express-rate-limit");

const { MONGODB_URI, JWT_SECRET } = process.env, PORT = process.env.PORT || 3000, prod = process.env.NODE_ENV === "production";
if (!MONGODB_URI || !JWT_SECRET) { console.error("Set MONGODB_URI and JWT_SECRET (see .env.example)."); process.exit(1); }

const User = mongoose.model("User", new mongoose.Schema({
  username: { type: String, required: true, unique: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
}, { timestamps: true }));

const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "10kb" }), cookieParser());

const sign = u => jwt.sign({ id: u._id }, JWT_SECRET, { expiresIn: "7d" });
const setCookie = (res, u) => res.cookie("spark_token", sign(u), { httpOnly: true, sameSite: "lax", secure: prod, maxAge: 7 * 864e5 });
const publicUser = u => ({ username: u.username, email: u.email });
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, message: { error: "Too many attempts. Try again in a few minutes." } });
const isText = v => typeof v === "string";

const aiLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, message: { error: "Too many AI requests. Please wait a little and try again." } });

app.post("/api/ai", aiLimiter, async (req, res) => {
  const { prompt } = req.body || {};
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 4000) return res.status(400).json({ error: "Prompt must be between 1 and 4000 characters." });
  const { AI_API_URL, AI_API_KEY, AI_MODEL } = process.env;
  if (!AI_API_URL || !AI_API_KEY || !AI_MODEL) return res.status(503).json({ error: "Spark AI has not been configured yet. Set AI_API_URL, AI_API_KEY, and AI_MODEL on the server." });
  try {
    const response = await fetch(AI_API_URL, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + AI_API_KEY }, body: JSON.stringify({ model: AI_MODEL, messages: [{ role: "user", content: prompt }], max_tokens: 600 }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { console.error("AI provider returned", response.status, data.error?.message || "an error"); return res.status(502).json({ error: "The AI provider could not complete the request. Check the server AI settings." }); }
    const answer = data.choices?.[0]?.message?.content;
    if (typeof answer !== "string" || !answer.trim()) return res.status(502).json({ error: "The AI provider returned an unexpected response." });
    res.json({ answer: answer.trim() });
  } catch (error) { console.error("Spark AI request failed:", error.message); res.status(502).json({ error: "Spark could not reach the AI provider. Please try again." }); }
});

app.post("/api/signup", limiter, async (req, res) => {
  const { username, email, password } = req.body || {};
  if (!isText(username) || !/^[A-Za-z0-9_]{3,20}$/.test(username)) return res.status(400).json({ error: "Username must be 3–20 letters, numbers or _." });
  if (!isText(email) || !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: "Enter a valid email." });
  if (!isText(password) || password.length < 8 || password.length > 100) return res.status(400).json({ error: "Password must be at least 8 characters." });
  try {
    const user = await User.create({ username, email, passwordHash: await bcrypt.hash(password, 12) });
    setCookie(res, user); res.status(201).json({ user: publicUser(user) });
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ error: "That username or email is already taken." });
    console.error(e); res.status(500).json({ error: "Server error." });
  }
});

app.post("/api/login", limiter, async (req, res) => {
  const { email, password } = req.body || {};
  if (!isText(email) || !isText(password)) return res.status(400).json({ error: "Enter your email and password." });
  const user = await User.findOne({ email: email.toLowerCase().trim() });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) return res.status(401).json({ error: "Wrong email or password." });
  setCookie(res, user); res.json({ user: publicUser(user) });
});

app.post("/api/logout", (req, res) => { res.clearCookie("spark_token"); res.json({ ok: true }); });

app.get("/api/me", async (req, res) => {
  try {
    const { id } = jwt.verify(req.cookies.spark_token || "", JWT_SECRET);
    const user = await User.findById(id);
    return user ? res.json({ user: publicUser(user) }) : res.status(401).json({ error: "Not logged in." });
  } catch { res.status(401).json({ error: "Not logged in." }); }
});

app.use(express.static(path.join(__dirname, "..", "web")));

mongoose.connect(MONGODB_URI).then(() => app.listen(PORT, () => console.log("Spark is running at http://localhost:" + PORT)))
  .catch(e => { console.error("Could not connect to MongoDB:", e.message); process.exit(1); });
