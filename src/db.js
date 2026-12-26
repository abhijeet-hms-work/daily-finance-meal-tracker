const fs = require("fs");
const { DATA_DIR, DB_FILE, GITHUB_TOKEN, GIST_ID, GIST_FILENAME } = require("./config");

const DEFAULT_EMIS = [
  {
    id: "emi-1",
    name: "EMI 1 (Self-Pay)",
    emiType: "flexible",
    totalAmount: 0,
    monthlyAmount: 0,
    carriedPaid: 0,
    carriedInterest: 0
  },
  {
    id: "emi-2",
    name: "EMI 2 (Bank 1)",
    emiType: "fixed",
    totalAmount: 0,
    monthlyAmount: 0,
    carriedPaid: 0,
    carriedInterest: 0
  },
  {
    id: "emi-3",
    name: "EMI 3 (Bank 2)",
    emiType: "fixed",
    totalAmount: 0,
    monthlyAmount: 0,
    carriedPaid: 0,
    carriedInterest: 0
  }
];

function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const initial = {
      settings: {
        breakfastRate: 50,
        lunchRate: 100,
        dinnerRate: 100,
        maidName: "Cook / Maid",
        currency: "₹"
      },
      entries: {},
      payments: [],
      expenses: [],
      emis: [...DEFAULT_EMIS],
      emiPayments: [],
      emiMonthly: {},
      payables: [],
      payablePayments: []
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2), "utf8");
  }
}

function readDb() {
  ensureDb();
  const db = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  if (!db.settings) db.settings = {};
  if (db.settings.breakfastRate === undefined) db.settings.breakfastRate = 50;
  if (db.settings.lunchRate === undefined) db.settings.lunchRate = 100;
  if (db.settings.dinnerRate === undefined) db.settings.dinnerRate = 100;
  if (!db.settings.maidName) db.settings.maidName = "Cook / Maid";
  if (!db.settings.currency) db.settings.currency = "₹";

  if (!Array.isArray(db.expenses)) db.expenses = [];
  if (!Array.isArray(db.payments)) db.payments = [];
  if (!Array.isArray(db.emis)) db.emis = [];
  if (!Array.isArray(db.emiPayments)) db.emiPayments = [];
  if (!db.emiMonthly || typeof db.emiMonthly !== "object") db.emiMonthly = {};
  if (!Array.isArray(db.payables)) db.payables = [];
  if (!Array.isArray(db.payablePayments)) db.payablePayments = [];
  if (!db.entries) db.entries = {};

  if (db.emis.length === 0) {
    db.emis = DEFAULT_EMIS.map((e) => ({ ...e }));
    writeDb(db);
  }
  return db;
}

let syncChain = Promise.resolve();

function isGistEnabled() {
  return Boolean(GITHUB_TOKEN && GIST_ID);
}

async function initDb() {
  ensureDb();
  if (!isGistEnabled()) return;
  try {
    const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
      headers: {
        Authorization: `Bearer ${GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "daily-finance-meal-tracker"
      }
    });
    if (!res.ok) {
      console.error(`Gist load failed (${res.status}); using local db.json`);
      return;
    }
    const gist = await res.json();
    const file = gist.files && gist.files[GIST_FILENAME];
    if (file && file.content) {
      const parsed = JSON.parse(file.content);
      const tmpFile = `${DB_FILE}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(parsed, null, 2), "utf8");
      fs.renameSync(tmpFile, DB_FILE);
      console.log(`Loaded database from GitHub Gist (${GIST_ID})`);
    }
  } catch (err) {
    console.error("Gist load error:", err.message);
  }
}

function queueGistSync(jsonText) {
  if (!isGistEnabled()) return;
  syncChain = syncChain
    .then(async () => {
      const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${GITHUB_TOKEN}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
          "User-Agent": "daily-finance-meal-tracker"
        },
        body: JSON.stringify({
          files: {
            [GIST_FILENAME]: { content: jsonText }
          }
        })
      });
      if (!res.ok) {
        console.error(`Gist sync failed (${res.status})`);
      }
    })
    .catch((err) => {
      console.error("Gist sync error:", err.message);
    });
}

function writeDb(data) {
  ensureDb();
  const jsonText = JSON.stringify(data, null, 2);
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, jsonText, "utf8");
  fs.renameSync(tmpFile, DB_FILE);
  queueGistSync(jsonText);
}

module.exports = {
  ensureDb,
  initDb,
  readDb,
  writeDb
};
