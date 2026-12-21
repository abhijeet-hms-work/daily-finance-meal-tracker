const { APP_EMAIL, APP_PASSWORD } = require("../config");
const { readDb, writeDb } = require("../db");
const { signToken, isAuthenticated, safeCompare, sessionCookieHeader } = require("../auth");
const {
  isValidDate,
  isValidMonth,
  todayIsoDate,
  todayIsoMonth,
  sendJson,
  readJsonBody,
  escapeCsvCell
} = require("../utils");

async function handleApi(req, res, url) {
  const pathname = url.pathname;

  if (req.method === "GET" && pathname === "/api/health") {
    return sendJson(res, 200, {
      status: "ok",
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString()
    });
  }

  if (req.method === "GET" && pathname === "/api/auth/status") {
    return sendJson(res, 200, { authenticated: isAuthenticated(req) });
  }

  if (req.method === "POST" && pathname === "/api/auth/login") {
    const body = await readJsonBody(req);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!safeCompare(email, APP_EMAIL) || !safeCompare(password, APP_PASSWORD)) {
      return sendJson(res, 401, { error: "Invalid email or password" });
    }
    const token = signToken(`${APP_EMAIL}:${Date.now()}`);
    return sendJson(res, 200, { authenticated: true }, { "Set-Cookie": sessionCookieHeader(token) });
  }

  if (req.method === "POST" && pathname === "/api/auth/logout") {
    return sendJson(res, 200, { authenticated: false }, { "Set-Cookie": sessionCookieHeader("", 0) });
  }

  if (!isAuthenticated(req)) {
    return sendJson(res, 401, { error: "Unauthorized" });
  }

  if (req.method === "GET" && pathname === "/api/backup") {
    const db = readDb();
    const filename = `maid-tracker-backup-${todayIsoDate()}.json`;
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`
    });
    return res.end(JSON.stringify(db, null, 2));
  }

  if (req.method === "POST" && pathname === "/api/restore") {
    const body = await readJsonBody(req);
    if (!body || typeof body !== "object" || !body.settings || !body.entries) {
      return sendJson(res, 400, { error: "Invalid backup JSON format" });
    }
    writeDb(body);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && pathname === "/api/data") {
    return sendJson(res, 200, readDb());
  }

  if (req.method === "PUT" && pathname === "/api/settings") {
    const body = await readJsonBody(req);
    const db = readDb();

    for (const key of ["breakfastRate", "lunchRate", "dinnerRate"]) {
      if (body[key] !== undefined) {
        const parsed = Number(body[key]);
        if (Number.isNaN(parsed) || parsed < 0) {
          return sendJson(res, 400, { error: `Invalid ${key}` });
        }
        db.settings[key] = parsed;
      }
    }

    if (body.maidName !== undefined) {
      db.settings.maidName = String(body.maidName).trim() || "Cook / Maid";
    }

    writeDb(db);
    return sendJson(res, 200, db.settings);
  }

  if (pathname.startsWith("/api/entries/")) {
    const date = pathname.slice("/api/entries/".length);
    if (!isValidDate(date)) {
      return sendJson(res, 400, { error: "Date must be YYYY-MM-DD" });
    }

    if (req.method === "PUT") {
      if (date > todayIsoDate()) {
        return sendJson(res, 400, { error: "Cannot mark future dates" });
      }
      const body = await readJsonBody(req);
      const db = readDb();

      const breakfast = Boolean(body.breakfast);
      const lunch = Boolean(body.lunch);
      const dinner = Boolean(body.dinner);

      const bRate =
        body.breakfastRate !== undefined && !Number.isNaN(Number(body.breakfastRate)) && Number(body.breakfastRate) >= 0
          ? Number(body.breakfastRate)
          : db.settings.breakfastRate;
      const lRate =
        body.lunchRate !== undefined && !Number.isNaN(Number(body.lunchRate)) && Number(body.lunchRate) >= 0
          ? Number(body.lunchRate)
          : db.settings.lunchRate;
      const dRate =
        body.dinnerRate !== undefined && !Number.isNaN(Number(body.dinnerRate)) && Number(body.dinnerRate) >= 0
          ? Number(body.dinnerRate)
          : db.settings.dinnerRate;

      const meals = (breakfast ? 1 : 0) + (lunch ? 1 : 0) + (dinner ? 1 : 0);
      const total = (breakfast ? bRate : 0) + (lunch ? lRate : 0) + (dinner ? dRate : 0);

      db.entries[date] = {
        date,
        breakfast,
        lunch,
        dinner,
        meals,
        rates: { breakfast: bRate, lunch: lRate, dinner: dRate },
        total,
        note: body.note !== undefined ? String(body.note).slice(0, 200) : "",
        updatedAt: new Date().toISOString()
      };
      writeDb(db);
      return sendJson(res, 200, db.entries[date]);
    }

    if (req.method === "DELETE") {
      const db = readDb();
      delete db.entries[date];
      writeDb(db);
      return sendJson(res, 200, { ok: true });
    }
  }

  if (req.method === "POST" && pathname === "/api/payments") {
    const body = await readJsonBody(req);
    const parsedAmount = Number(body.amount);
    if (!isValidDate(body.date || "") || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      return sendJson(res, 400, { error: "Valid date and positive amount required" });
    }
    const db = readDb();
    const payment = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      date: body.date,
      amount: parsedAmount,
      note: body.note ? String(body.note).slice(0, 200) : "",
      createdAt: new Date().toISOString()
    };
    db.payments.unshift(payment);
    writeDb(db);
    return sendJson(res, 201, payment);
  }

  if (req.method === "DELETE" && pathname.startsWith("/api/payments/")) {
    const id = pathname.slice("/api/payments/".length);
    const db = readDb();
    db.payments = db.payments.filter((p) => p.id !== id);
    writeDb(db);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && pathname === "/api/expenses") {
    const body = await readJsonBody(req);
    const parsedAmount = Number(body.amount);
    const reason = String(body.reason || "").trim();
    const category = String(body.category || "Personal").trim() || "Personal";
    const date = String(body.date || "");

    if (!isValidDate(date) || date > todayIsoDate()) {
      return sendJson(res, 400, { error: "Valid non-future date required" });
    }
    if (Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      return sendJson(res, 400, { error: "Positive amount required" });
    }
    if (!reason) {
      return sendJson(res, 400, { error: "Reason is required" });
    }

    const db = readDb();
    const expense = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      date,
      amount: parsedAmount,
      reason: reason.slice(0, 200),
      category: category.slice(0, 40),
      createdAt: new Date().toISOString()
    };
    db.expenses.unshift(expense);
    writeDb(db);
    return sendJson(res, 201, expense);
  }

  if (req.method === "DELETE" && pathname.startsWith("/api/expenses/")) {
    const id = pathname.slice("/api/expenses/".length);
    const db = readDb();
    db.expenses = db.expenses.filter((e) => e.id !== id);
    writeDb(db);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && pathname === "/api/export/expenses-csv") {
    const db = readDb();
    const month = url.searchParams.get("month");
    const items = db.expenses
      .filter((e) => (!month ? true : e.date.startsWith(month)))
      .sort((a, b) => a.date.localeCompare(b.date));

    const rows = [["Date", "Category", "Amount", "Reason"]];
    for (const e of items) {
      rows.push([e.date, escapeCsvCell(e.category || "Personal"), e.amount, escapeCsvCell(e.reason)]);
    }

    const csv = rows.map((r) => r.join(",")).join("\n");
    const filename = month ? `expenses-${month}.csv` : "expenses-all.csv";
    res.writeHead(200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`
    });
    return res.end(csv);
  }

  if (req.method === "POST" && pathname === "/api/emis") {
    const body = await readJsonBody(req);
    const name = String(body.name || "").trim();
    const emiType = body.emiType === "flexible" ? "flexible" : "fixed";
    const totalAmount = Number(body.totalAmount);
    const monthlyAmount = emiType === "flexible" ? 0 : Number(body.monthlyAmount);
    const carriedPaid = Number(body.carriedPaid || 0);
    const carriedInterest = Number(body.carriedInterest || 0);

    if (!name) return sendJson(res, 400, { error: "EMI name is required" });
    if (Number.isNaN(totalAmount) || totalAmount < 0) {
      return sendJson(res, 400, { error: "Valid totalAmount required" });
    }
    if (emiType === "fixed" && (Number.isNaN(monthlyAmount) || monthlyAmount < 0)) {
      return sendJson(res, 400, { error: "Valid monthlyAmount required" });
    }
    if (
      Number.isNaN(carriedPaid) ||
      carriedPaid < 0 ||
      Number.isNaN(carriedInterest) ||
      carriedInterest < 0
    ) {
      return sendJson(res, 400, { error: "Valid carried forward amounts required" });
    }

    const db = readDb();
    const emi = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: name.slice(0, 80),
      emiType,
      totalAmount,
      monthlyAmount,
      carriedPaid,
      carriedInterest,
      createdAt: new Date().toISOString()
    };
    db.emis.push(emi);
    writeDb(db);
    return sendJson(res, 201, emi);
  }

  if (req.method === "PUT" && pathname.startsWith("/api/emis/")) {
    const id = pathname.slice("/api/emis/".length);
    const body = await readJsonBody(req);
    const db = readDb();
    const emi = db.emis.find((x) => x.id === id);
    if (!emi) return sendJson(res, 404, { error: "EMI not found" });

    if (body.name !== undefined) {
      const trimmed = String(body.name).trim();
      if (!trimmed) return sendJson(res, 400, { error: "EMI name cannot be empty" });
      emi.name = trimmed.slice(0, 80);
    }
    if (body.emiType !== undefined) {
      emi.emiType = body.emiType === "flexible" ? "flexible" : "fixed";
      if (emi.emiType === "flexible") emi.monthlyAmount = 0;
    }
    if (body.totalAmount !== undefined) {
      const v = Number(body.totalAmount);
      if (Number.isNaN(v) || v < 0) return sendJson(res, 400, { error: "Invalid totalAmount" });
      emi.totalAmount = v;
    }
    if (body.monthlyAmount !== undefined && emi.emiType !== "flexible") {
      const v = Number(body.monthlyAmount);
      if (Number.isNaN(v) || v < 0) return sendJson(res, 400, { error: "Invalid monthlyAmount" });
      emi.monthlyAmount = v;
    }
    if (body.carriedPaid !== undefined) {
      const v = Number(body.carriedPaid);
      if (Number.isNaN(v) || v < 0) return sendJson(res, 400, { error: "Invalid carriedPaid" });
      emi.carriedPaid = v;
    }
    if (body.carriedInterest !== undefined) {
      const v = Number(body.carriedInterest);
      if (Number.isNaN(v) || v < 0) return sendJson(res, 400, { error: "Invalid carriedInterest" });
      emi.carriedInterest = v;
    }

    writeDb(db);
    return sendJson(res, 200, emi);
  }

  if (req.method === "DELETE" && pathname.startsWith("/api/emis/")) {
    const id = pathname.slice("/api/emis/".length);
    const db = readDb();
    db.emis = db.emis.filter((x) => x.id !== id);
    db.emiPayments = db.emiPayments.filter((p) => p.emiId !== id);
    writeDb(db);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname.startsWith("/api/emi-monthly/")) {
    const parts = pathname.slice("/api/emi-monthly/".length).split("/");
    if (parts.length !== 2) {
      return sendJson(res, 400, { error: "Expected /api/emi-monthly/YYYY-MM/emiId" });
    }
    const [month, emiId] = parts;
    if (!isValidMonth(month)) {
      return sendJson(res, 400, { error: "Month must be YYYY-MM" });
    }

    if (req.method === "PUT") {
      if (month > todayIsoMonth()) {
        return sendJson(res, 400, { error: "Cannot log future months" });
      }
      const body = await readJsonBody(req);
      const paid = Number(body.paid);
      const actualCut = Number(body.actualCut);
      const note = String(body.note || "").trim();

      if (Number.isNaN(paid) || paid < 0 || Number.isNaN(actualCut) || actualCut < 0) {
        return sendJson(res, 400, { error: "Paid and actualCut must be non-negative numbers" });
      }
      if (actualCut > paid) {
        return sendJson(res, 400, { error: "Actual cut cannot exceed total paid" });
      }

      const db = readDb();
      const emi = db.emis.find((x) => x.id === emiId);
      if (!emi) return sendJson(res, 404, { error: "EMI not found" });

      if (!db.emiMonthly[month]) db.emiMonthly[month] = {};
      db.emiMonthly[month][emiId] = {
        month,
        emiId,
        paid,
        actualCut,
        interest: paid - actualCut,
        note: note.slice(0, 200),
        updatedAt: new Date().toISOString()
      };
      writeDb(db);
      return sendJson(res, 200, db.emiMonthly[month][emiId]);
    }

    if (req.method === "DELETE") {
      const db = readDb();
      if (db.emiMonthly[month]) {
        delete db.emiMonthly[month][emiId];
        if (Object.keys(db.emiMonthly[month]).length === 0) {
          delete db.emiMonthly[month];
        }
        writeDb(db);
      }
      return sendJson(res, 200, { ok: true });
    }
  }

  if (req.method === "GET" && pathname === "/api/export/emis-csv") {
    const db = readDb();
    const month = url.searchParams.get("month");
    const emiMap = Object.fromEntries(db.emis.map((e) => [e.id, e.name]));
    const rows = [["Month", "EMI Name", "Paid", "Actual Cut", "Interest", "Note"]];

    const months = Object.keys(db.emiMonthly)
      .filter((m) => (!month ? true : m === month))
      .sort();
    for (const m of months) {
      const byEmi = db.emiMonthly[m] || {};
      for (const emiId of Object.keys(byEmi)) {
        const r = byEmi[emiId];
        rows.push([
          m,
          escapeCsvCell(emiMap[emiId] || emiId),
          r.paid,
          r.actualCut,
          r.interest,
          escapeCsvCell(r.note || "")
        ]);
      }
    }

    const csv = rows.map((r) => r.join(",")).join("\n");
    const filename = month ? `emi-sheet-${month}.csv` : "emi-sheet-all.csv";
    res.writeHead(200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`
    });
    return res.end(csv);
  }

  if (req.method === "POST" && pathname === "/api/payables") {
    const body = await readJsonBody(req);
    const personName = String(body.personName || "").trim();
    const principalAmount = Number(body.principalAmount);
    const monthlyInterestRate = Number(body.monthlyInterestRate || 0);
    const carriedPrincipal = Number(body.carriedPrincipal || 0);
    const carriedInterest = Number(body.carriedInterest || 0);
    const note = String(body.note || "").trim();

    if (!personName) return sendJson(res, 400, { error: "Person name is required" });
    if (Number.isNaN(principalAmount) || principalAmount < 0) {
      return sendJson(res, 400, { error: "Valid principalAmount required" });
    }
    if (Number.isNaN(monthlyInterestRate) || monthlyInterestRate < 0) {
      return sendJson(res, 400, { error: "Valid monthlyInterestRate required" });
    }
    if (
      Number.isNaN(carriedPrincipal) ||
      carriedPrincipal < 0 ||
      Number.isNaN(carriedInterest) ||
      carriedInterest < 0
    ) {
      return sendJson(res, 400, { error: "Carried amounts must be non-negative" });
    }

    const db = readDb();
    const payable = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      personName: personName.slice(0, 80),
      principalAmount,
      monthlyInterestRate,
      carriedPrincipal,
      carriedInterest,
      note: note.slice(0, 200),
      createdAt: new Date().toISOString()
    };
    db.payables.push(payable);
    writeDb(db);
    return sendJson(res, 201, payable);
  }

  if (req.method === "PUT" && pathname.startsWith("/api/payables/")) {
    const id = pathname.slice("/api/payables/".length);
    const body = await readJsonBody(req);
    const db = readDb();
    const item = db.payables.find((x) => x.id === id);
    if (!item) return sendJson(res, 404, { error: "Payable not found" });

    if (body.personName !== undefined) {
      const trimmed = String(body.personName).trim();
      if (!trimmed) return sendJson(res, 400, { error: "Person name cannot be empty" });
      item.personName = trimmed.slice(0, 80);
    }
    if (body.principalAmount !== undefined) {
      const v = Number(body.principalAmount);
      if (Number.isNaN(v) || v < 0) return sendJson(res, 400, { error: "Invalid principalAmount" });
      item.principalAmount = v;
    }
    if (body.monthlyInterestRate !== undefined) {
      const v = Number(body.monthlyInterestRate);
      if (Number.isNaN(v) || v < 0) return sendJson(res, 400, { error: "Invalid monthlyInterestRate" });
      item.monthlyInterestRate = v;
    }
    if (body.carriedPrincipal !== undefined) {
      const v = Number(body.carriedPrincipal);
      if (Number.isNaN(v) || v < 0) return sendJson(res, 400, { error: "Invalid carriedPrincipal" });
      item.carriedPrincipal = v;
    }
    if (body.carriedInterest !== undefined) {
      const v = Number(body.carriedInterest);
      if (Number.isNaN(v) || v < 0) return sendJson(res, 400, { error: "Invalid carriedInterest" });
      item.carriedInterest = v;
    }
    if (body.note !== undefined) {
      item.note = String(body.note).slice(0, 200);
    }

    writeDb(db);
    return sendJson(res, 200, item);
  }

  if (req.method === "DELETE" && pathname.startsWith("/api/payables/")) {
    const id = pathname.slice("/api/payables/".length);
    const db = readDb();
    db.payables = db.payables.filter((x) => x.id !== id);
    db.payablePayments = db.payablePayments.filter((p) => p.payableId !== id);
    writeDb(db);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && pathname === "/api/payable-payments") {
    const body = await readJsonBody(req);
    const payableId = String(body.payableId || "");
    const date = String(body.date || "");
    const amount = Number(body.amount);
    const interestPaid = Number(body.interestPaid || 0);
    const principalPaid =
      body.principalPaid !== undefined && body.principalPaid !== ""
        ? Number(body.principalPaid)
        : Math.max(0, amount - interestPaid);
    const note = String(body.note || "").trim();

    if (!isValidDate(date) || date > todayIsoDate()) {
      return sendJson(res, 400, { error: "Valid non-future date required" });
    }
    if (Number.isNaN(amount) || amount <= 0) {
      return sendJson(res, 400, { error: "Positive amount required" });
    }
    if (
      Number.isNaN(principalPaid) ||
      principalPaid < 0 ||
      Number.isNaN(interestPaid) ||
      interestPaid < 0
    ) {
      return sendJson(res, 400, { error: "Principal and interest must be non-negative" });
    }

    const db = readDb();
    const payable = db.payables.find((x) => x.id === payableId);
    if (!payable) return sendJson(res, 404, { error: "Person payable not found" });

    const payment = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      payableId,
      date,
      amount,
      principalPaid,
      interestPaid,
      note: note.slice(0, 200),
      createdAt: new Date().toISOString()
    };
    db.payablePayments.unshift(payment);
    writeDb(db);
    return sendJson(res, 201, payment);
  }

  if (req.method === "DELETE" && pathname.startsWith("/api/payable-payments/")) {
    const id = pathname.slice("/api/payable-payments/".length);
    const db = readDb();
    db.payablePayments = db.payablePayments.filter((p) => p.id !== id);
    writeDb(db);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && pathname === "/api/export/payables-csv") {
    const db = readDb();
    const month = url.searchParams.get("month");
    const nameMap = Object.fromEntries(db.payables.map((p) => [p.id, p.personName]));
    const items = db.payablePayments
      .filter((p) => (!month ? true : p.date.startsWith(month)))
      .sort((a, b) => a.date.localeCompare(b.date));

    const rows = [["Date", "Person", "Total Paid", "Principal Paid", "Interest Paid", "Note"]];
    for (const p of items) {
      rows.push([
        p.date,
        escapeCsvCell(nameMap[p.payableId] || "Person"),
        p.amount,
        p.principalPaid,
        p.interestPaid,
        escapeCsvCell(p.note || "")
      ]);
    }

    const csv = rows.map((r) => r.join(",")).join("\n");
    const filename = month ? `people-payments-${month}.csv` : "people-payments-all.csv";
    res.writeHead(200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`
    });
    return res.end(csv);
  }

  if (req.method === "GET" && pathname === "/api/export/csv") {
    const db = readDb();
    const month = url.searchParams.get("month");
    const dates = Object.keys(db.entries)
      .filter((d) => (!month ? true : d.startsWith(month)))
      .sort();

    const rows = [["Date", "Breakfast", "Lunch", "Dinner", "MealsCount", "TotalAmount", "Note"]];
    for (const d of dates) {
      const e = db.entries[d];
      rows.push([
        e.date,
        e.breakfast ? "Yes" : "No",
        e.lunch ? "Yes" : "No",
        e.dinner ? "Yes" : "No",
        e.meals,
        e.total,
        escapeCsvCell(e.note || "")
      ]);
    }

    const csv = rows.map((r) => r.join(",")).join("\n");
    const filename = month ? `maid-meals-${month}.csv` : "maid-meals-all.csv";
    res.writeHead(200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`
    });
    return res.end(csv);
  }

  return sendJson(res, 404, { error: "Not found" });
}

module.exports = { handleApi };
