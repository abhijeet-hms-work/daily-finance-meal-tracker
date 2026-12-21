const fs = require("fs");
const { DATA_DIR, DB_FILE } = require("./config");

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

function writeDb(data) {
  ensureDb();
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmpFile, DB_FILE);
}

module.exports = {
  ensureDb,
  readDb,
  writeDb
};
