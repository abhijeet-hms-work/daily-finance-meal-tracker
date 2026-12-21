const state = {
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
  emis: [],
  emiPayments: [],
  emiMonthly: {},
  payables: [],
  payablePayments: [],
  activeTab: "meals",
  selectedDate: toIsoDate(new Date()),
  viewYear: new Date().getFullYear(),
  viewMonth: new Date().getMonth(), // 0-indexed
  expViewYear: new Date().getFullYear(),
  expViewMonth: new Date().getMonth(),
  emiViewYear: new Date().getFullYear(),
  emiViewMonth: new Date().getMonth(),
  payViewYear: new Date().getFullYear(),
  payViewMonth: new Date().getMonth(),
  expCategory: "Personal",
  draftBreakfast: false,
  draftLunch: false,
  draftDinner: false
};

function toIsoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseIsoDate(str) {
  const [y, m, d] = str.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function formatPrettyDate(str) {
  const d = parseIsoDate(str);
  const todayStr = toIsoDate(new Date());
  const prefix = str === todayStr ? "Today · " : "";
  return (
    prefix +
    d.toLocaleDateString("en-IN", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric"
    })
  );
}

function formatMonthTitle(year, month) {
  return new Date(year, month, 1).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric"
  });
}

function formatCurrency(amount) {
  return `${state.settings.currency || "₹"}${Number(amount || 0).toLocaleString("en-IN")}`;
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add("hidden"), 2200);
}

async function checkAuth() {
  const res = await fetch("/api/auth/status");
  const data = await res.json();
  if (data.authenticated) {
    document.getElementById("login-screen").classList.add("hidden");
    document.getElementById("app-shell").classList.remove("hidden");
    await fetchData();
  } else {
    document.getElementById("app-shell").classList.add("hidden");
    document.getElementById("login-screen").classList.remove("hidden");
  }
}

async function fetchData() {
  const res = await fetch("/api/data");
  if (res.status === 401) {
    document.getElementById("app-shell").classList.add("hidden");
    document.getElementById("login-screen").classList.remove("hidden");
    return;
  }
  const data = await res.json();
  state.settings = data.settings;
  state.entries = data.entries || {};
  state.payments = data.payments || [];
  state.expenses = data.expenses || [];
  state.emis = data.emis || [];
  state.emiPayments = data.emiPayments || [];
  state.emiMonthly = data.emiMonthly || {};
  state.payables = data.payables || [];
  state.payablePayments = data.payablePayments || [];
  const expDateInput = document.getElementById("exp-date");
  if (expDateInput && !expDateInput.value) {
    expDateInput.value = toIsoDate(new Date());
  }
  renderAll();
}

function formatEntryShort(e) {
  if (!e || e.meals === 0) return "Office";
  const parts = [];
  if (e.breakfast) parts.push("B");
  if (e.lunch) parts.push("L");
  if (e.dinner) parts.push("D");
  if (parts.length === 0) return `${e.meals}×`;
  return parts.join("·");
}

function formatEntryLabel(e) {
  if (!e || e.meals === 0) return "0 Meals (Office)";
  const parts = [];
  if (e.breakfast) parts.push("Breakfast");
  if (e.lunch) parts.push("Lunch");
  if (e.dinner) parts.push("Dinner");
  if (parts.length === 0) return `${e.meals} Meal${e.meals > 1 ? "s" : ""}`;
  return parts.join(" + ");
}

async function saveEntry(breakfast, lunch, dinner) {
  if (state.selectedDate > toIsoDate(new Date())) {
    showToast("Cannot mark future dates");
    return;
  }
  const note = document.getElementById("day-note").value.trim();

  const res = await fetch(`/api/entries/${state.selectedDate}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ breakfast, lunch, dinner, note })
  });

  if (!res.ok) {
    showToast("Could not save entry");
    return;
  }

  const saved = await res.json();
  state.entries[state.selectedDate] = saved;
  renderAll();
  showToast(`Saved: ${formatEntryLabel(saved)} (${formatCurrency(saved.total)})`);
}

async function clearSelectedDay() {
  const res = await fetch(`/api/entries/${state.selectedDate}`, { method: "DELETE" });
  if (!res.ok) {
    showToast("Could not clear entry");
    return;
  }
  delete state.entries[state.selectedDate];
  renderAll();
  showToast("Cleared entry");
}

function selectDate(dateStr) {
  const todayStr = toIsoDate(new Date());
  if (dateStr > todayStr) {
    showToast("Cannot select future dates");
    return;
  }
  state.selectedDate = dateStr;
  const d = parseIsoDate(dateStr);
  state.viewYear = d.getFullYear();
  state.viewMonth = d.getMonth();
  renderAll();
}

function shiftSelectedDate(deltaDays) {
  const d = parseIsoDate(state.selectedDate);
  d.setDate(d.getDate() + deltaDays);
  const nextStr = toIsoDate(d);
  if (nextStr > toIsoDate(new Date())) return;
  selectDate(nextStr);
}

function renderAll() {
  renderHeaderAndStats();
  renderLogger();
  renderCalendar();
  renderLogTable();
  renderPayments();
  renderExpenses();
  renderEmis();
  renderPayables();
}

function renderHeaderAndStats() {
  document.getElementById("app-title").textContent = `${state.settings.maidName} · Meal Tracker`;

  const monthPrefix = `${state.viewYear}-${String(state.viewMonth + 1).padStart(2, "0")}`;
  const monthName = formatMonthTitle(state.viewYear, state.viewMonth);

  let monthAmount = 0;
  let monthMeals = 0;
  let cookedDays = 0;
  let officeDays = 0;

  for (const entry of Object.values(state.entries)) {
    if (entry.date.startsWith(monthPrefix)) {
      monthAmount += entry.total;
      monthMeals += entry.meals;
      if (entry.meals > 0) cookedDays += 1;
      else officeDays += 1;
    }
  }

  const allTimeAccrued = Object.values(state.entries).reduce((sum, e) => sum + e.total, 0);
  const allTimePaid = state.payments.reduce((sum, p) => sum + p.amount, 0);
  const balanceDue = allTimeAccrued - allTimePaid;

  document.getElementById("stat-month-label").textContent = monthName;
  document.getElementById("stat-month-amount").textContent = formatCurrency(monthAmount);
  document.getElementById("stat-month-meals").textContent =
    `${monthMeals} meal${monthMeals === 1 ? "" : "s"} · ${cookedDays} day${cookedDays === 1 ? "" : "s"} cooked`;
  document.getElementById("stat-office-days").textContent = String(officeDays);
  document.getElementById("stat-balance-due").textContent = formatCurrency(balanceDue);
  document.getElementById("stat-balance-sub").textContent =
    `Accrued ${formatCurrency(allTimeAccrued)} · Paid ${formatCurrency(allTimePaid)}`;

  const bRate = state.settings.breakfastRate ?? 50;
  const lRate = state.settings.lunchRate ?? 100;
  const dRate = state.settings.dinnerRate ?? 100;
  document.getElementById("stat-rate").textContent =
    `${formatCurrency(bRate)} / ${formatCurrency(lRate)} / ${formatCurrency(dRate)}`;
  document.getElementById("stat-two-rate").textContent = "Breakfast · Lunch · Dinner";
}

function renderLogger() {
  const todayStr = toIsoDate(new Date());
  const entry = state.entries[state.selectedDate];
  const datePicker = document.getElementById("date-picker");
  datePicker.max = todayStr;
  datePicker.value = state.selectedDate;
  document.getElementById("btn-next-day").disabled = state.selectedDate >= todayStr;
  document.getElementById("selected-date-pretty").textContent = formatPrettyDate(state.selectedDate);

  document.getElementById("day-note").value = entry ? entry.note || "" : "";

  const bRate = state.settings.breakfastRate ?? 50;
  const lRate = state.settings.lunchRate ?? 100;
  const dRate = state.settings.dinnerRate ?? 100;
  document.getElementById("price-breakfast").textContent = formatCurrency(bRate);
  document.getElementById("price-lunch").textContent = formatCurrency(lRate);
  document.getElementById("price-dinner").textContent = formatCurrency(dRate);

  state.draftBreakfast = Boolean(entry && entry.breakfast);
  state.draftLunch = Boolean(entry && entry.lunch);
  state.draftDinner = Boolean(entry && entry.dinner);

  const isOffice = Boolean(entry && entry.meals === 0);
  document.getElementById("btn-meal-office").classList.toggle("active", isOffice);
  document.getElementById("btn-meal-breakfast").classList.toggle("active", state.draftBreakfast);
  document.getElementById("btn-meal-lunch").classList.toggle("active", state.draftLunch);
  document.getElementById("btn-meal-dinner").classList.toggle("active", state.draftDinner);

  const statusEl = document.getElementById("day-status");
  const clearBtn = document.getElementById("btn-clear-day");
  if (entry) {
    statusEl.textContent = `Logged: ${formatEntryLabel(entry)} · ${formatCurrency(entry.total)}`;
    clearBtn.classList.remove("hidden");
  } else {
    statusEl.textContent = "Not logged yet — tap Breakfast, Lunch, Dinner, or Office";
    clearBtn.classList.add("hidden");
  }
}

function renderCalendar() {
  const year = state.viewYear;
  const month = state.viewMonth;
  document.getElementById("calendar-month-title").textContent = formatMonthTitle(year, month);

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayStr = toIsoDate(new Date());

  const grid = document.getElementById("calendar-grid");
  grid.innerHTML = "";

  for (let i = 0; i < firstDay; i++) {
    const empty = document.createElement("div");
    empty.className = "cal-cell empty";
    grid.appendChild(empty);
  }

  const now = new Date();
  const isCurrentOrFutureMonth =
    year > now.getFullYear() || (year === now.getFullYear() && month >= now.getMonth());
  document.getElementById("btn-next-month").disabled = isCurrentOrFutureMonth;

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const isFuture = dateStr > todayStr;
    const entry = state.entries[dateStr];

    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "cal-cell";
    if (dateStr === todayStr) cell.classList.add("today");
    if (dateStr === state.selectedDate) cell.classList.add("selected");
    if (isFuture) {
      cell.classList.add("future");
      cell.disabled = true;
    } else if (entry) {
      cell.classList.add(`meals-${entry.meals}`);
    }

    const num = document.createElement("span");
    num.className = "cal-day-num";
    num.textContent = String(day);

    const badge = document.createElement("span");
    badge.className = "cal-badge";
    if (isFuture) {
      badge.textContent = "";
    } else if (entry) {
      badge.textContent =
        entry.meals === 0 ? "Office" : `${formatEntryShort(entry)} ${formatCurrency(entry.total)}`;
    } else {
      badge.textContent = "—";
      badge.style.color = "#cbd5e1";
    }

    cell.appendChild(num);
    cell.appendChild(badge);
    if (!isFuture) {
      cell.addEventListener("click", () => selectDate(dateStr));
    }
    grid.appendChild(cell);
  }
}

function renderLogTable() {
  const monthPrefix = `${state.viewYear}-${String(state.viewMonth + 1).padStart(2, "0")}`;
  document.getElementById("log-month-label").textContent = formatMonthTitle(
    state.viewYear,
    state.viewMonth
  );

  const entries = Object.values(state.entries)
    .filter((e) => e.date.startsWith(monthPrefix))
    .sort((a, b) => b.date.localeCompare(a.date));

  document.getElementById("log-count").textContent =
    `${entries.length} entr${entries.length === 1 ? "y" : "ies"}`;

  const tbody = document.getElementById("log-tbody");
  tbody.innerHTML = "";

  if (entries.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="4" class="empty-cell">No entries logged for this month yet.</td></tr>';
    return;
  }

  for (const e of entries) {
    const tr = document.createElement("tr");
    const mealLabel = formatEntryLabel(e);

    tr.innerHTML = `
      <td>${e.date}</td>
      <td><span class="pill pill-${e.meals}">${mealLabel}</span></td>
      <td><strong>${formatCurrency(e.total)}</strong></td>
      <td class="muted">${escapeHtml(e.note || "")}</td>
    `;
    tr.addEventListener("click", () => selectDate(e.date));
    tbody.appendChild(tr);
  }
}

function renderPayments() {
  const container = document.getElementById("payments-list");
  container.innerHTML = "";

  if (state.payments.length === 0) {
    container.innerHTML = '<p class="muted">No payments recorded yet.</p>';
    return;
  }

  for (const p of state.payments) {
    const item = document.createElement("div");
    item.className = "payment-item";
    item.innerHTML = `
      <div>
        <div class="payment-amount">${formatCurrency(p.amount)}</div>
        <div class="muted">${p.date}${p.note ? " · " + escapeHtml(p.note) : ""}</div>
      </div>
      <button type="button" class="payment-del" data-id="${p.id}">Delete</button>
    `;
    item.querySelector(".payment-del").addEventListener("click", async () => {
      await fetch(`/api/payments/${p.id}`, { method: "DELETE" });
      state.payments = state.payments.filter((x) => x.id !== p.id);
      renderAll();
      showToast("Payment removed");
    });
    container.appendChild(item);
  }
}

function escapeHtml(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Event Listeners
document.getElementById("date-picker").addEventListener("change", (e) => {
  if (e.target.value) selectDate(e.target.value);
});

document.getElementById("btn-prev-day").addEventListener("click", () => shiftSelectedDate(-1));
document.getElementById("btn-next-day").addEventListener("click", () => shiftSelectedDate(1));
document.getElementById("btn-today").addEventListener("click", () => selectDate(toIsoDate(new Date())));

document.getElementById("btn-prev-month").addEventListener("click", () => {
  state.viewMonth -= 1;
  if (state.viewMonth < 0) {
    state.viewMonth = 11;
    state.viewYear -= 1;
  }
  renderAll();
});

document.getElementById("btn-next-month").addEventListener("click", () => {
  const now = new Date();
  if (
    state.viewYear > now.getFullYear() ||
    (state.viewYear === now.getFullYear() && state.viewMonth >= now.getMonth())
  ) {
    return;
  }
  state.viewMonth += 1;
  if (state.viewMonth > 11) {
    state.viewMonth = 0;
    state.viewYear += 1;
  }
  renderAll();
});

document.getElementById("btn-current-month").addEventListener("click", () => {
  const now = new Date();
  state.viewYear = now.getFullYear();
  state.viewMonth = now.getMonth();
  renderAll();
});

document.getElementById("btn-meal-office").addEventListener("click", () => {
  saveEntry(false, false, false);
});

document.getElementById("btn-meal-breakfast").addEventListener("click", () => {
  saveEntry(!state.draftBreakfast, state.draftLunch, state.draftDinner);
});

document.getElementById("btn-meal-lunch").addEventListener("click", () => {
  saveEntry(state.draftBreakfast, !state.draftLunch, state.draftDinner);
});

document.getElementById("btn-meal-dinner").addEventListener("click", () => {
  saveEntry(state.draftBreakfast, state.draftLunch, !state.draftDinner);
});

document.getElementById("btn-save-day").addEventListener("click", () => {
  saveEntry(state.draftBreakfast, state.draftLunch, state.draftDinner);
});

document.getElementById("btn-clear-day").addEventListener("click", clearSelectedDay);

document.getElementById("btn-export").addEventListener("click", () => {
  if (state.activeTab === "expenses") {
    const monthPrefix = `${state.expViewYear}-${String(state.expViewMonth + 1).padStart(2, "0")}`;
    window.location.href = `/api/export/expenses-csv?month=${monthPrefix}`;
  } else if (state.activeTab === "emis") {
    const monthPrefix = `${state.emiViewYear}-${String(state.emiViewMonth + 1).padStart(2, "0")}`;
    window.location.href = `/api/export/emis-csv?month=${monthPrefix}`;
  } else if (state.activeTab === "payables") {
    const monthPrefix = `${state.payViewYear}-${String(state.payViewMonth + 1).padStart(2, "0")}`;
    window.location.href = `/api/export/payables-csv?month=${monthPrefix}`;
  } else {
    const monthPrefix = `${state.viewYear}-${String(state.viewMonth + 1).padStart(2, "0")}`;
    window.location.href = `/api/export/csv?month=${monthPrefix}`;
  }
});

// Tabs
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.activeTab = btn.dataset.tab;
    document.querySelectorAll(".tab-btn").forEach((b) => {
      const isActive = b.dataset.tab === state.activeTab;
      b.classList.toggle("active", isActive);
      b.setAttribute("aria-selected", String(isActive));
    });
    document.getElementById("tab-meals").classList.toggle("hidden", state.activeTab !== "meals");
    document.getElementById("tab-expenses").classList.toggle("hidden", state.activeTab !== "expenses");
    document.getElementById("tab-emis").classList.toggle("hidden", state.activeTab !== "emis");
    document.getElementById("tab-payables").classList.toggle("hidden", state.activeTab !== "payables");
  });
});

// Expense Bucket
function renderExpenses() {
  const todayStr = toIsoDate(new Date());
  const expDateInput = document.getElementById("exp-date");
  expDateInput.max = todayStr;
  if (!expDateInput.value || expDateInput.value > todayStr) {
    expDateInput.value = todayStr;
  }

  const year = state.expViewYear;
  const month = state.expViewMonth;
  const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;
  const monthTitle = formatMonthTitle(year, month);

  const now = new Date();
  document.getElementById("btn-exp-next-month").disabled =
    year > now.getFullYear() || (year === now.getFullYear() && month >= now.getMonth());

  const monthItems = state.expenses
    .filter((e) => e.date.startsWith(monthPrefix))
    .sort((a, b) => b.date.localeCompare(a.date));

  const monthTotal = monthItems.reduce((sum, e) => sum + e.amount, 0);
  const personalTotal = monthItems
    .filter((e) => e.category === "Personal")
    .reduce((sum, e) => sum + e.amount, 0);

  const todayItems = state.expenses.filter((e) => e.date === todayStr);
  const todayTotal = todayItems.reduce((sum, e) => sum + e.amount, 0);

  const maidMonthTotal = Object.values(state.entries)
    .filter((e) => e.date.startsWith(monthPrefix))
    .reduce((sum, e) => sum + e.total, 0);

  document.getElementById("exp-month-label").textContent = monthTitle;
  document.getElementById("exp-month-total").textContent = formatCurrency(monthTotal);
  document.getElementById("exp-month-count").textContent =
    `${monthItems.length} item${monthItems.length === 1 ? "" : "s"} spent`;

  document.getElementById("exp-today-total").textContent = formatCurrency(todayTotal);
  document.getElementById("exp-today-count").textContent =
    `${todayItems.length} item${todayItems.length === 1 ? "" : "s"} today`;

  document.getElementById("exp-personal-total").textContent = formatCurrency(personalTotal);
  document.getElementById("exp-combined-total").textContent = formatCurrency(maidMonthTotal + monthTotal);
  document.getElementById("exp-combined-sub").textContent =
    `Maid ${formatCurrency(maidMonthTotal)} + Bucket ${formatCurrency(monthTotal)}`;

  document.getElementById("exp-list-month-title").textContent = monthTitle;

  // Category breakdown
  const byCat = {};
  for (const item of monthItems) {
    const cat = item.category || "Personal";
    byCat[cat] = (byCat[cat] || 0) + item.amount;
  }
  const breakdownEl = document.getElementById("exp-category-breakdown");
  const catEntries = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  if (catEntries.length === 0) {
    breakdownEl.innerHTML = '<span class="muted">No category breakdown for this month yet.</span>';
  } else {
    breakdownEl.innerHTML =
      '<span class="stat-label" style="margin-bottom:4px;">Monthly Breakdown</span>' +
      catEntries
        .map(
          ([cat, amt]) =>
            `<div class="breakdown-row"><span>${escapeHtml(cat)}</span><strong>${formatCurrency(amt)}</strong></div>`
        )
        .join("");
  }

  // Table
  const tbody = document.getElementById("exp-tbody");
  tbody.innerHTML = "";
  if (monthItems.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="5" class="empty-cell">No expenses logged for this month yet.</td></tr>';
    return;
  }

  for (const item of monthItems) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${item.date}</td>
      <td><span class="cat-badge">${escapeHtml(item.category || "Personal")}</span></td>
      <td>${escapeHtml(item.reason)}</td>
      <td><strong>${formatCurrency(item.amount)}</strong></td>
      <td><button type="button" class="payment-del" data-id="${item.id}">Delete</button></td>
    `;
    tr.querySelector(".payment-del").addEventListener("click", async () => {
      await fetch(`/api/expenses/${item.id}`, { method: "DELETE" });
      state.expenses = state.expenses.filter((x) => x.id !== item.id);
      renderAll();
      showToast("Expense removed");
    });
    tbody.appendChild(tr);
  }
}

document.querySelectorAll(".exp-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    state.expCategory = chip.dataset.category;
    document.querySelectorAll(".exp-chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.category === state.expCategory);
    });
  });
});

document.getElementById("form-expense").addEventListener("submit", async (e) => {
  e.preventDefault();
  const date = document.getElementById("exp-date").value;
  const amount = Number(document.getElementById("exp-amount").value);
  const reason = document.getElementById("exp-reason").value.trim();

  if (date > toIsoDate(new Date())) {
    showToast("Cannot log future dates");
    return;
  }

  const res = await fetch("/api/expenses", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ date, amount, reason, category: state.expCategory })
  });

  if (!res.ok) {
    showToast("Could not save expense");
    return;
  }

  const saved = await res.json();
  state.expenses.unshift(saved);
  document.getElementById("exp-amount").value = "";
  document.getElementById("exp-reason").value = "";
  renderAll();
  showToast(`Added ${formatCurrency(saved.amount)} to bucket`);
});

document.getElementById("btn-exp-prev-month").addEventListener("click", () => {
  state.expViewMonth -= 1;
  if (state.expViewMonth < 0) {
    state.expViewMonth = 11;
    state.expViewYear -= 1;
  }
  renderExpenses();
});

document.getElementById("btn-exp-next-month").addEventListener("click", () => {
  const now = new Date();
  if (
    state.expViewYear > now.getFullYear() ||
    (state.expViewYear === now.getFullYear() && state.expViewMonth >= now.getMonth())
  ) {
    return;
  }
  state.expViewMonth += 1;
  if (state.expViewMonth > 11) {
    state.expViewMonth = 0;
    state.expViewYear += 1;
  }
  renderExpenses();
});

document.getElementById("btn-exp-curr-month").addEventListener("click", () => {
  const now = new Date();
  state.expViewYear = now.getFullYear();
  state.expViewMonth = now.getMonth();
  renderExpenses();
});

// Modals
function openModal(id) {
  document.getElementById(id).classList.remove("hidden");
}
function closeModal(id) {
  document.getElementById(id).classList.add("hidden");
}

document.querySelectorAll(".modal-close").forEach((el) => {
  el.addEventListener("click", () => closeModal(el.dataset.close));
});

document.getElementById("btn-settings").addEventListener("click", () => {
  document.getElementById("setting-maid-name").value = state.settings.maidName;
  document.getElementById("setting-breakfast-rate").value = state.settings.breakfastRate ?? 50;
  document.getElementById("setting-lunch-rate").value = state.settings.lunchRate ?? 100;
  document.getElementById("setting-dinner-rate").value = state.settings.dinnerRate ?? 100;
  openModal("modal-settings");
});

document.getElementById("form-settings").addEventListener("submit", async (e) => {
  e.preventDefault();
  const maidName = document.getElementById("setting-maid-name").value.trim();
  const breakfastRate = Number(document.getElementById("setting-breakfast-rate").value);
  const lunchRate = Number(document.getElementById("setting-lunch-rate").value);
  const dinnerRate = Number(document.getElementById("setting-dinner-rate").value);
  const res = await fetch("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ maidName, breakfastRate, lunchRate, dinnerRate })
  });
  if (res.ok) {
    state.settings = await res.json();
    closeModal("modal-settings");
    renderAll();
    showToast("Settings updated");
  }
});

document.getElementById("btn-add-payment").addEventListener("click", () => {
  document.getElementById("payment-date").value = toIsoDate(new Date());
  document.getElementById("payment-amount").value = "";
  document.getElementById("payment-note").value = "";
  openModal("modal-payment");
});

document.getElementById("form-payment").addEventListener("submit", async (e) => {
  e.preventDefault();
  const date = document.getElementById("payment-date").value;
  const amount = Number(document.getElementById("payment-amount").value);
  const note = document.getElementById("payment-note").value.trim();
  const res = await fetch("/api/payments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ date, amount, note })
  });
  if (res.ok) {
    const payment = await res.json();
    state.payments.unshift(payment);
    closeModal("modal-payment");
    renderAll();
    showToast("Payment recorded");
  }
});

// EMIs
function renderEmis() {
  const year = state.emiViewYear;
  const month = state.emiViewMonth;
  const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;
  const monthTitle = formatMonthTitle(year, month);

  const now = new Date();
  document.getElementById("btn-emi-next-month").disabled =
    year > now.getFullYear() || (year === now.getFullYear() && month >= now.getMonth());

  const monthlyTarget = state.emis
    .filter((e) => e.emiType !== "flexible")
    .reduce((sum, e) => sum + e.monthlyAmount, 0);
  const fixedCount = state.emis.filter((e) => e.emiType !== "flexible").length;
  const flexCount = state.emis.filter((e) => e.emiType === "flexible").length;

  const monthSheet = state.emiMonthly[monthPrefix] || {};
  const sheetRows = Object.values(monthSheet);
  const paidThisMonth = sheetRows.reduce((sum, r) => sum + (r.paid || 0), 0);
  const monthPrincipal = sheetRows.reduce((sum, r) => sum + (r.actualCut || 0), 0);
  const monthInterest = sheetRows.reduce((sum, r) => sum + (r.interest || 0), 0);

  // Render Monthly EMI Sheet (all 3 EMIs in one table)
  document.getElementById("emi-sheet-month-label").textContent = monthTitle;
  const sheetBody = document.getElementById("emi-sheet-tbody");
  sheetBody.innerHTML = "";

  for (const emi of state.emis) {
    const existing = monthSheet[emi.id];
    const defaultPaid = existing
      ? existing.paid
      : emi.emiType === "fixed" && emi.monthlyAmount > 0
      ? emi.monthlyAmount
      : "";
    const defaultCut = existing ? existing.actualCut : "";
    const defaultInterest =
      existing ? existing.interest : defaultPaid !== "" && defaultCut !== "" ? Math.max(0, defaultPaid - defaultCut) : 0;

    const tr = document.createElement("tr");
    tr.dataset.emiId = emi.id;
    tr.innerHTML = `
      <td>
        <strong>${escapeHtml(emi.name)}</strong>
        <div class="muted" style="font-size:0.75rem;">${emi.emiType === "flexible" ? "Flexible (Self-Pay)" : `Fixed ${formatCurrency(emi.monthlyAmount)}/mo`}</div>
      </td>
      <td><input type="number" class="sheet-paid" min="0" step="1" value="${defaultPaid}" placeholder="0" /></td>
      <td><input type="number" class="sheet-cut" min="0" step="1" value="${defaultCut}" placeholder="0" /></td>
      <td class="emi-interest-cell">${formatCurrency(defaultInterest)}</td>
      <td><input type="text" class="sheet-note" maxlength="200" value="${escapeHtml(existing?.note || "")}" placeholder="Optional note" /></td>
      <td>${existing ? '<button type="button" class="payment-del sheet-clear">Clear</button>' : ""}</td>
    `;

    const paidInput = tr.querySelector(".sheet-paid");
    const cutInput = tr.querySelector(".sheet-cut");
    const interestCell = tr.querySelector(".emi-interest-cell");

    const updateInterest = () => {
      const p = Number(paidInput.value) || 0;
      const c = Number(cutInput.value) || 0;
      interestCell.textContent = formatCurrency(Math.max(0, p - c));
    };
    paidInput.addEventListener("input", updateInterest);
    cutInput.addEventListener("input", updateInterest);

    const clearBtn = tr.querySelector(".sheet-clear");
    if (clearBtn) {
      clearBtn.addEventListener("click", async () => {
        await fetch(`/api/emi-monthly/${monthPrefix}/${emi.id}`, { method: "DELETE" });
        if (state.emiMonthly[monthPrefix]) {
          delete state.emiMonthly[monthPrefix][emi.id];
        }
        renderAll();
        showToast(`Cleared ${emi.name} for ${monthTitle}`);
      });
    }

    sheetBody.appendChild(tr);
  }

  let totalRemaining = 0;
  let totalPrincipalAll = 0;
  let totalInterestAll = 0;

  const grid = document.getElementById("emi-cards-grid");
  grid.innerHTML = "";

  if (state.emis.length === 0) {
    grid.innerHTML =
      '<p class="muted">No EMIs configured yet.</p>';
  } else {
    for (const emi of state.emis) {
      let loggedPrincipal = 0;
      let loggedInterest = 0;

      for (const mObj of Object.values(state.emiMonthly)) {
        if (mObj[emi.id]) {
          loggedPrincipal += mObj[emi.id].actualCut || 0;
          loggedInterest += mObj[emi.id].interest || 0;
        }
      }

      const totalPrincipal = (emi.carriedPaid || 0) + loggedPrincipal;
      const totalInterest = (emi.carriedInterest || 0) + loggedInterest;
      const totalGiven = totalPrincipal + totalInterest;
      const remaining = Math.max(0, emi.totalAmount - totalPrincipal);
      const pct =
        emi.totalAmount > 0 ? Math.min(100, Math.round((totalPrincipal / emi.totalAmount) * 100)) : 0;

      totalRemaining += remaining;
      totalPrincipalAll += totalPrincipal;
      totalInterestAll += totalInterest;

      const monthEntry = monthSheet[emi.id];
      const paidInViewedMonth = monthEntry ? monthEntry.paid : 0;

      const isFlexible = emi.emiType === "flexible";
      const tagHtml = isFlexible
        ? '<span class="emi-flex-tag">Flexible · Pay anytime</span>'
        : `<span class="emi-monthly-tag">${formatCurrency(emi.monthlyAmount)}/mo</span>`;

      const card = document.createElement("div");
      card.className = "emi-card";
      card.innerHTML = `
        <div class="emi-card-top">
          <div class="emi-name">${escapeHtml(emi.name)}</div>
          ${tagHtml}
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width: ${pct}%"></div>
        </div>
        <div class="emi-stats">
          <div><span>Total Loan</span><strong>${formatCurrency(emi.totalAmount)}</strong></div>
          <div><span>Remaining</span><strong>${formatCurrency(remaining)}</strong></div>
          <div><span>Actual Cut (${pct}%)</span><strong>${formatCurrency(totalPrincipal)}</strong></div>
          <div><span>Interest Paid</span><strong>${formatCurrency(totalInterest)}</strong></div>
          <div><span>Total Given</span><strong>${formatCurrency(totalGiven)}</strong></div>
          <div><span>${monthTitle}</span><strong>${formatCurrency(paidInViewedMonth)}</strong></div>
        </div>
        <div class="emi-card-actions">
          <div class="emi-card-links">
            <button type="button" class="link-btn btn-edit-emi">Edit Setup</button>
            <button type="button" class="link-btn danger btn-del-emi">Delete</button>
          </div>
        </div>
      `;

      card.querySelector(".btn-edit-emi").addEventListener("click", () => {
        document.getElementById("modal-emi-title").textContent = `Edit ${emi.name}`;
        document.getElementById("emi-edit-id").value = emi.id;
        document.getElementById("emi-name").value = emi.name;
        setEmiModalType(emi.emiType === "flexible" ? "flexible" : "fixed");
        document.getElementById("emi-total").value = emi.totalAmount;
        document.getElementById("emi-monthly").value = emi.monthlyAmount || "";
        document.getElementById("emi-carried").value = emi.carriedPaid || 0;
        document.getElementById("emi-carried-interest").value = emi.carriedInterest || 0;
        openModal("modal-emi");
      });

      card.querySelector(".btn-del-emi").addEventListener("click", async () => {
        await fetch(`/api/emis/${emi.id}`, { method: "DELETE" });
        state.emis = state.emis.filter((x) => x.id !== emi.id);
        renderAll();
        showToast("EMI removed");
      });

      grid.appendChild(card);
    }
  }

  const maidMonthTotal = Object.values(state.entries)
    .filter((e) => e.date.startsWith(monthPrefix))
    .reduce((sum, e) => sum + e.total, 0);
  const bucketMonthTotal = state.expenses
    .filter((e) => e.date.startsWith(monthPrefix))
    .reduce((sum, e) => sum + e.amount, 0);

  document.getElementById("emi-monthly-target").textContent = formatCurrency(monthlyTarget);
  document.getElementById("emi-count-sub").textContent =
    `${fixedCount} fixed bank · ${flexCount} flexible`;
  document.getElementById("emi-paid-month-label").textContent = `Paid (${monthTitle})`;
  document.getElementById("emi-paid-month").textContent = formatCurrency(paidThisMonth);
  document.getElementById("emi-paid-month-sub").textContent =
    `Cut ${formatCurrency(monthPrincipal)} · Interest ${formatCurrency(monthInterest)}`;
  document.getElementById("emi-total-remaining").textContent = formatCurrency(totalRemaining);
  document.getElementById("emi-total-paid-sub").textContent =
    `Cut ${formatCurrency(totalPrincipalAll)} · Interest ${formatCurrency(totalInterestAll)}`;
  document.getElementById("emi-all-in-total").textContent = formatCurrency(
    maidMonthTotal + bucketMonthTotal + paidThisMonth
  );
  document.getElementById("emi-all-in-sub").textContent =
    `Maid ${formatCurrency(maidMonthTotal)} + Bucket ${formatCurrency(bucketMonthTotal)} + EMI ${formatCurrency(paidThisMonth)}`;
}

function setEmiModalType(type) {
  document.getElementById("emi-type").value = type;
  document.querySelectorAll(".emi-type-chip").forEach((c) => {
    c.classList.toggle("active", c.dataset.type === type);
  });
  const monthlyRow = document.getElementById("emi-monthly-row");
  const monthlyInput = document.getElementById("emi-monthly");
  if (type === "flexible") {
    monthlyRow.classList.add("hidden");
    monthlyInput.required = false;
  } else {
    monthlyRow.classList.remove("hidden");
    monthlyInput.required = true;
  }
}

document.querySelectorAll(".emi-type-chip").forEach((chip) => {
  chip.addEventListener("click", () => setEmiModalType(chip.dataset.type));
});

document.getElementById("btn-add-emi").addEventListener("click", () => {
  document.getElementById("modal-emi-title").textContent = "Add EMI";
  document.getElementById("emi-edit-id").value = "";
  document.getElementById("emi-name").value = "";
  setEmiModalType("fixed");
  document.getElementById("emi-total").value = "";
  document.getElementById("emi-monthly").value = "";
  document.getElementById("emi-carried").value = "0";
  document.getElementById("emi-carried-interest").value = "0";
  openModal("modal-emi");
});

document.getElementById("form-emi").addEventListener("submit", async (e) => {
  e.preventDefault();
  const editId = document.getElementById("emi-edit-id").value;
  const emiType = document.getElementById("emi-type").value;
  const payload = {
    name: document.getElementById("emi-name").value.trim(),
    emiType,
    totalAmount: Number(document.getElementById("emi-total").value),
    monthlyAmount: emiType === "flexible" ? 0 : Number(document.getElementById("emi-monthly").value),
    carriedPaid: Number(document.getElementById("emi-carried").value || 0),
    carriedInterest: Number(document.getElementById("emi-carried-interest").value || 0)
  };

  const url = editId ? `/api/emis/${editId}` : "/api/emis";
  const method = editId ? "PUT" : "POST";
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    showToast("Could not save EMI");
    return;
  }

  const saved = await res.json();
  if (editId) {
    state.emis = state.emis.map((x) => (x.id === editId ? saved : x));
    showToast("EMI updated");
  } else {
    state.emis.push(saved);
    showToast("EMI added");
  }
  closeModal("modal-emi");
  renderAll();
});

// Auto-sync Total Given = Actual Cut + Interest
document.getElementById("emi-pay-amount").addEventListener("input", () => {
  const total = Number(document.getElementById("emi-pay-amount").value) || 0;
  const interest = Number(document.getElementById("emi-pay-interest").value) || 0;
  document.getElementById("emi-pay-principal").value = Math.max(0, total - interest);
});

document.getElementById("emi-pay-interest").addEventListener("input", () => {
  const total = Number(document.getElementById("emi-pay-amount").value) || 0;
  const interest = Number(document.getElementById("emi-pay-interest").value) || 0;
  document.getElementById("emi-pay-principal").value = Math.max(0, total - interest);
});

document.getElementById("emi-pay-principal").addEventListener("input", () => {
  const total = Number(document.getElementById("emi-pay-amount").value) || 0;
  const principal = Number(document.getElementById("emi-pay-principal").value) || 0;
  document.getElementById("emi-pay-interest").value = Math.max(0, total - principal);
});

document.getElementById("form-emi-pay").addEventListener("submit", async (e) => {
  e.preventDefault();
  const emiId = document.getElementById("emi-pay-id").value;
  const date = document.getElementById("emi-pay-date").value;
  const amount = Number(document.getElementById("emi-pay-amount").value);
  const principalAmount = Number(document.getElementById("emi-pay-principal").value);
  const interestAmount = Number(document.getElementById("emi-pay-interest").value || 0);
  const note = document.getElementById("emi-pay-note").value.trim();

  if (date > toIsoDate(new Date())) {
    showToast("Cannot log future dates");
    return;
  }

  const res = await fetch("/api/emi-payments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ emiId, date, amount, principalAmount, interestAmount, note })
  });

  if (!res.ok) {
    showToast("Could not record EMI payment");
    return;
  }

  const saved = await res.json();
  state.emiPayments.unshift(saved);
  closeModal("modal-emi-pay");
  renderAll();
  showToast(`Recorded ${formatCurrency(saved.amount)} EMI payment`);
});

document.getElementById("btn-emi-prev-month").addEventListener("click", () => {
  state.emiViewMonth -= 1;
  if (state.emiViewMonth < 0) {
    state.emiViewMonth = 11;
    state.emiViewYear -= 1;
  }
  renderEmis();
});

document.getElementById("btn-emi-next-month").addEventListener("click", () => {
  const now = new Date();
  if (
    state.emiViewYear > now.getFullYear() ||
    (state.emiViewYear === now.getFullYear() && state.emiViewMonth >= now.getMonth())
  ) {
    return;
  }
  state.emiViewMonth += 1;
  if (state.emiViewMonth > 11) {
    state.emiViewMonth = 0;
    state.emiViewYear += 1;
  }
  renderEmis();
});

document.getElementById("btn-emi-curr-month").addEventListener("click", () => {
  const now = new Date();
  state.emiViewYear = now.getFullYear();
  state.emiViewMonth = now.getMonth();
  renderEmis();
});

document.getElementById("btn-save-all-emis").addEventListener("click", async () => {
  const monthPrefix = `${state.emiViewYear}-${String(state.emiViewMonth + 1).padStart(2, "0")}`;
  const rows = document.querySelectorAll("#emi-sheet-tbody tr");
  let savedCount = 0;

  for (const tr of rows) {
    const emiId = tr.dataset.emiId;
    const paidRaw = tr.querySelector(".sheet-paid").value;
    const cutRaw = tr.querySelector(".sheet-cut").value;
    const note = tr.querySelector(".sheet-note").value.trim();

    if (paidRaw === "" && cutRaw === "") continue;

    const paid = Number(paidRaw || 0);
    const actualCut = Number(cutRaw || 0);
    if (actualCut > paid) {
      showToast("Actual cut cannot be greater than Paid");
      return;
    }

    const res = await fetch(`/api/emi-monthly/${monthPrefix}/${emiId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paid, actualCut, note })
    });

    if (res.ok) {
      const saved = await res.json();
      if (!state.emiMonthly[monthPrefix]) state.emiMonthly[monthPrefix] = {};
      state.emiMonthly[monthPrefix][emiId] = saved;
      savedCount += 1;
    }
  }

  renderAll();
  showToast(savedCount > 0 ? `Saved ${savedCount} EMI${savedCount > 1 ? "s" : ""} for ${monthPrefix}` : "Enter Paid & Actual Cut to save");
});

document.getElementById("form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("login-email").value.trim();
  const password = document.getElementById("login-password").value;
  const errEl = document.getElementById("login-error");
  errEl.classList.add("hidden");

  const res = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password })
  });

  if (!res.ok) {
    errEl.textContent = "Incorrect email or password. Please try again.";
    errEl.classList.remove("hidden");
    return;
  }

  document.getElementById("login-password").value = "";
  await checkAuth();
});

// People / Payables with Monthly Interest
function renderPayables() {
  const year = state.payViewYear;
  const month = state.payViewMonth;
  const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;
  const monthTitle = formatMonthTitle(year, month);

  const now = new Date();
  document.getElementById("btn-pay-next-month").disabled =
    year > now.getFullYear() || (year === now.getFullYear() && month >= now.getMonth());

  let totalRemaining = 0;
  let totalMonthlyInterest = 0;

  const grid = document.getElementById("payables-grid");
  grid.innerHTML = "";

  if (state.payables.length === 0) {
    grid.innerHTML =
      '<p class="muted">No people added yet. Click "+ Add Person" to track money owed with monthly interest.</p>';
  } else {
    for (const item of state.payables) {
      const pays = state.payablePayments.filter((p) => p.payableId === item.id);
      const loggedPrincipal = pays.reduce((sum, p) => sum + (p.principalPaid || 0), 0);
      const loggedInterest = pays.reduce((sum, p) => sum + (p.interestPaid || 0), 0);

      const totalPrincipalPaid = (item.carriedPrincipal || 0) + loggedPrincipal;
      const totalInterestPaid = (item.carriedInterest || 0) + loggedInterest;
      const remaining = Math.max(0, item.principalAmount - totalPrincipalPaid);
      const monthlyInterestDue = Math.round(remaining * ((item.monthlyInterestRate || 0) / 100));
      const pct =
        item.principalAmount > 0
          ? Math.min(100, Math.round((totalPrincipalPaid / item.principalAmount) * 100))
          : 0;

      totalRemaining += remaining;
      totalMonthlyInterest += monthlyInterestDue;

      const rateBadge =
        item.monthlyInterestRate > 0
          ? `<span class="rate-badge">${item.monthlyInterestRate}% / mo</span>`
          : '<span class="emi-flex-tag">0% Interest-free</span>';

      const card = document.createElement("div");
      card.className = "emi-card";
      card.innerHTML = `
        <div class="emi-card-top">
          <div class="emi-name">${escapeHtml(item.personName)}</div>
          ${rateBadge}
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width: ${pct}%; background: #e11d48;"></div>
        </div>
        <div class="emi-stats">
          <div><span>Borrowed</span><strong>${formatCurrency(item.principalAmount)}</strong></div>
          <div><span>Remaining</span><strong>${formatCurrency(remaining)}</strong></div>
          <div><span>Interest / Month</span><strong>${formatCurrency(monthlyInterestDue)}</strong></div>
          <div><span>Interest Paid</span><strong>${formatCurrency(totalInterestPaid)}</strong></div>
          <div><span>Principal Paid</span><strong>${formatCurrency(totalPrincipalPaid)}</strong></div>
          <div><span>Note</span><strong>${escapeHtml(item.note || "—")}</strong></div>
        </div>
        <div class="emi-card-actions">
          <div class="emi-card-links">
            <button type="button" class="link-btn btn-edit-payable">Edit</button>
            <button type="button" class="link-btn danger btn-del-payable">Delete</button>
          </div>
          <button type="button" class="btn btn-primary btn-small btn-pay-person">Pay</button>
        </div>
      `;

      card.querySelector(".btn-edit-payable").addEventListener("click", () => {
        document.getElementById("modal-payable-title").textContent = `Edit ${item.personName}`;
        document.getElementById("payable-edit-id").value = item.id;
        document.getElementById("payable-name").value = item.personName;
        document.getElementById("payable-principal").value = item.principalAmount;
        document.getElementById("payable-rate").value = item.monthlyInterestRate || 0;
        document.getElementById("payable-carried-p").value = item.carriedPrincipal || 0;
        document.getElementById("payable-carried-i").value = item.carriedInterest || 0;
        document.getElementById("payable-note").value = item.note || "";
        updatePayableRatePreview();
        openModal("modal-payable");
      });

      card.querySelector(".btn-del-payable").addEventListener("click", async () => {
        await fetch(`/api/payables/${item.id}`, { method: "DELETE" });
        state.payables = state.payables.filter((x) => x.id !== item.id);
        state.payablePayments = state.payablePayments.filter((p) => p.payableId !== item.id);
        renderAll();
        showToast("Person removed");
      });

      card.querySelector(".btn-pay-person").addEventListener("click", () => {
        const todayStr = toIsoDate(new Date());
        document.getElementById("modal-payable-pay-title").textContent = `Pay ${item.personName}`;
        document.getElementById("payable-pay-id").value = item.id;
        const payDate = document.getElementById("payable-pay-date");
        payDate.max = todayStr;
        payDate.value = todayStr;
        document.getElementById("payable-pay-amount").value = monthlyInterestDue || "";
        document.getElementById("payable-pay-interest").value = monthlyInterestDue || 0;
        document.getElementById("payable-pay-principal").value = 0;
        document.getElementById("payable-pay-note").value = "";
        openModal("modal-payable-pay");
      });

      grid.appendChild(card);
    }
  }

  const monthPayments = state.payablePayments
    .filter((p) => p.date.startsWith(monthPrefix))
    .sort((a, b) => b.date.localeCompare(a.date));
  const monthPaidTotal = monthPayments.reduce((sum, p) => sum + p.amount, 0);
  const monthPrincipalPaid = monthPayments.reduce((sum, p) => sum + (p.principalPaid || 0), 0);
  const monthInterestPaid = monthPayments.reduce((sum, p) => sum + (p.interestPaid || 0), 0);

  const maidMonthTotal = Object.values(state.entries)
    .filter((e) => e.date.startsWith(monthPrefix))
    .reduce((sum, e) => sum + e.total, 0);
  const bucketMonthTotal = state.expenses
    .filter((e) => e.date.startsWith(monthPrefix))
    .reduce((sum, e) => sum + e.amount, 0);
  const emiMonthTotal = Object.values(state.emiMonthly[monthPrefix] || {}).reduce(
    (sum, r) => sum + (r.paid || 0),
    0
  );

  document.getElementById("pay-total-remaining").textContent = formatCurrency(totalRemaining);
  document.getElementById("pay-count-sub").textContent =
    `${state.payables.length} ${state.payables.length === 1 ? "person" : "people"}`;
  document.getElementById("pay-monthly-interest").textContent = formatCurrency(totalMonthlyInterest);
  document.getElementById("pay-month-paid-label").textContent = `Paid (${monthTitle})`;
  document.getElementById("pay-month-paid").textContent = formatCurrency(monthPaidTotal);
  document.getElementById("pay-month-paid-sub").textContent =
    `Principal ${formatCurrency(monthPrincipalPaid)} · Interest ${formatCurrency(monthInterestPaid)}`;
  document.getElementById("pay-all-in-total").textContent = formatCurrency(
    maidMonthTotal + bucketMonthTotal + emiMonthTotal + monthPaidTotal
  );
  document.getElementById("pay-all-in-sub").textContent =
    `Maid + Bucket + EMI + People (${formatCurrency(monthPaidTotal)})`;

  document.getElementById("pay-hist-month-label").textContent = monthTitle;

  const nameMap = Object.fromEntries(state.payables.map((p) => [p.id, p.personName]));
  const tbody = document.getElementById("pay-hist-tbody");
  tbody.innerHTML = "";

  if (monthPayments.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="7" class="empty-cell">No payments logged for this month yet.</td></tr>';
    return;
  }

  for (const p of monthPayments) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${p.date}</td>
      <td><span class="cat-badge">${escapeHtml(nameMap[p.payableId] || "Person")}</span></td>
      <td><strong>${formatCurrency(p.amount)}</strong></td>
      <td>${formatCurrency(p.principalPaid || 0)}</td>
      <td class="muted">${formatCurrency(p.interestPaid || 0)}</td>
      <td class="muted">${escapeHtml(p.note || "")}</td>
      <td><button type="button" class="payment-del">Delete</button></td>
    `;
    tr.querySelector(".payment-del").addEventListener("click", async () => {
      await fetch(`/api/payable-payments/${p.id}`, { method: "DELETE" });
      state.payablePayments = state.payablePayments.filter((x) => x.id !== p.id);
      renderAll();
      showToast("Payment removed");
    });
    tbody.appendChild(tr);
  }
}

function updatePayableRatePreview() {
  const principal = Number(document.getElementById("payable-principal").value) || 0;
  const rate = Number(document.getElementById("payable-rate").value) || 0;
  const carriedP = Number(document.getElementById("payable-carried-p").value) || 0;
  const rem = Math.max(0, principal - carriedP);
  const monthlyInt = Math.round(rem * (rate / 100));
  document.getElementById("payable-rate-preview").textContent =
    `Monthly interest on ${formatCurrency(rem)}: ${formatCurrency(monthlyInt)}/mo`;
}

["payable-principal", "payable-rate", "payable-carried-p"].forEach((id) => {
  document.getElementById(id).addEventListener("input", updatePayableRatePreview);
});

document.getElementById("btn-add-payable").addEventListener("click", () => {
  document.getElementById("modal-payable-title").textContent = "Add Person";
  document.getElementById("payable-edit-id").value = "";
  document.getElementById("payable-name").value = "";
  document.getElementById("payable-principal").value = "";
  document.getElementById("payable-rate").value = "0";
  document.getElementById("payable-carried-p").value = "0";
  document.getElementById("payable-carried-i").value = "0";
  document.getElementById("payable-note").value = "";
  updatePayableRatePreview();
  openModal("modal-payable");
});

document.getElementById("form-payable").addEventListener("submit", async (e) => {
  e.preventDefault();
  const editId = document.getElementById("payable-edit-id").value;
  const payload = {
    personName: document.getElementById("payable-name").value.trim(),
    principalAmount: Number(document.getElementById("payable-principal").value),
    monthlyInterestRate: Number(document.getElementById("payable-rate").value || 0),
    carriedPrincipal: Number(document.getElementById("payable-carried-p").value || 0),
    carriedInterest: Number(document.getElementById("payable-carried-i").value || 0),
    note: document.getElementById("payable-note").value.trim()
  };

  const url = editId ? `/api/payables/${editId}` : "/api/payables";
  const method = editId ? "PUT" : "POST";
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    showToast("Could not save person");
    return;
  }

  const saved = await res.json();
  if (editId) {
    state.payables = state.payables.map((x) => (x.id === editId ? saved : x));
    showToast("Person updated");
  } else {
    state.payables.push(saved);
    showToast("Person added");
  }
  closeModal("modal-payable");
  renderAll();
});

document.getElementById("payable-pay-amount").addEventListener("input", () => {
  const total = Number(document.getElementById("payable-pay-amount").value) || 0;
  const interest = Number(document.getElementById("payable-pay-interest").value) || 0;
  document.getElementById("payable-pay-principal").value = Math.max(0, total - interest);
});

document.getElementById("payable-pay-interest").addEventListener("input", () => {
  const total = Number(document.getElementById("payable-pay-amount").value) || 0;
  const interest = Number(document.getElementById("payable-pay-interest").value) || 0;
  document.getElementById("payable-pay-principal").value = Math.max(0, total - interest);
});

document.getElementById("payable-pay-principal").addEventListener("input", () => {
  const total = Number(document.getElementById("payable-pay-amount").value) || 0;
  const principal = Number(document.getElementById("payable-pay-principal").value) || 0;
  document.getElementById("payable-pay-interest").value = Math.max(0, total - principal);
});

document.getElementById("form-payable-pay").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payableId = document.getElementById("payable-pay-id").value;
  const date = document.getElementById("payable-pay-date").value;
  const amount = Number(document.getElementById("payable-pay-amount").value);
  const interestPaid = Number(document.getElementById("payable-pay-interest").value || 0);
  const principalPaid = Number(document.getElementById("payable-pay-principal").value || 0);
  const note = document.getElementById("payable-pay-note").value.trim();

  if (date > toIsoDate(new Date())) {
    showToast("Cannot log future dates");
    return;
  }

  const res = await fetch("/api/payable-payments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ payableId, date, amount, principalPaid, interestPaid, note })
  });

  if (!res.ok) {
    showToast("Could not record payment");
    return;
  }

  const saved = await res.json();
  state.payablePayments.unshift(saved);
  closeModal("modal-payable-pay");
  renderAll();
  showToast(`Recorded ${formatCurrency(saved.amount)} payment`);
});

document.getElementById("btn-pay-prev-month").addEventListener("click", () => {
  state.payViewMonth -= 1;
  if (state.payViewMonth < 0) {
    state.payViewMonth = 11;
    state.payViewYear -= 1;
  }
  renderPayables();
});

document.getElementById("btn-pay-next-month").addEventListener("click", () => {
  const now = new Date();
  if (
    state.payViewYear > now.getFullYear() ||
    (state.payViewYear === now.getFullYear() && state.payViewMonth >= now.getMonth())
  ) {
    return;
  }
  state.payViewMonth += 1;
  if (state.payViewMonth > 11) {
    state.payViewMonth = 0;
    state.payViewYear += 1;
  }
  renderPayables();
});

document.getElementById("btn-pay-curr-month").addEventListener("click", () => {
  const now = new Date();
  state.payViewYear = now.getFullYear();
  state.payViewMonth = now.getMonth();
  renderPayables();
});

checkAuth();
});

document.getElementById("btn-logout").addEventListener("click", async () => {
  await fetch("/api/auth/logout", { method: "POST" });
  document.getElementById("app-shell").classList.add("hidden");
  document.getElementById("login-screen").classList.remove("hidden");
});

document.getElementById("btn-backup-json").addEventListener("click", () => {
  window.location.href = "/api/backup";
});

document.getElementById("input-restore-json").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const json = JSON.parse(text);
    const res = await fetch("/api/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(json)
    });
    if (!res.ok) {
      showToast("Invalid backup file");
      return;
    }
    closeModal("modal-settings");
    await fetchData();
    showToast("Backup restored successfully");
  } catch {
    showToast("Could not read JSON file");
  } finally {
    e.target.value = "";
  }
});

// People / Payables with Monthly Interest
function renderPayables() {
  const year = state.payViewYear;
  const month = state.payViewMonth;
  const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;
  const monthTitle = formatMonthTitle(year, month);

  const now = new Date();
  document.getElementById("btn-pay-next-month").disabled =
    year > now.getFullYear() || (year === now.getFullYear() && month >= now.getMonth());

  let totalRemaining = 0;
  let totalMonthlyInterest = 0;

  const grid = document.getElementById("payables-grid");
  grid.innerHTML = "";

  if (state.payables.length === 0) {
    grid.innerHTML =
      '<p class="muted">No people added yet. Click "+ Add Person" to track money owed with monthly interest.</p>';
  } else {
    for (const item of state.payables) {
      const pays = state.payablePayments.filter((p) => p.payableId === item.id);
      const loggedPrincipal = pays.reduce((sum, p) => sum + (p.principalPaid || 0), 0);
      const loggedInterest = pays.reduce((sum, p) => sum + (p.interestPaid || 0), 0);

      const totalPrincipalPaid = (item.carriedPrincipal || 0) + loggedPrincipal;
      const totalInterestPaid = (item.carriedInterest || 0) + loggedInterest;
      const remaining = Math.max(0, item.principalAmount - totalPrincipalPaid);
      const monthlyInterestDue = Math.round(remaining * ((item.monthlyInterestRate || 0) / 100));
      const pct =
        item.principalAmount > 0
          ? Math.min(100, Math.round((totalPrincipalPaid / item.principalAmount) * 100))
          : 0;

      totalRemaining += remaining;
      totalMonthlyInterest += monthlyInterestDue;

      const rateBadge =
        item.monthlyInterestRate > 0
          ? `<span class="rate-badge">${item.monthlyInterestRate}% / mo</span>`
          : '<span class="emi-flex-tag">0% Interest-free</span>';

      const card = document.createElement("div");
      card.className = "emi-card";
      card.innerHTML = `
        <div class="emi-card-top">
          <div class="emi-name">${escapeHtml(item.personName)}</div>
          ${rateBadge}
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width: ${pct}%; background: #e11d48;"></div>
        </div>
        <div class="emi-stats">
          <div><span>Borrowed</span><strong>${formatCurrency(item.principalAmount)}</strong></div>
          <div><span>Remaining</span><strong>${formatCurrency(remaining)}</strong></div>
          <div><span>Interest / Month</span><strong>${formatCurrency(monthlyInterestDue)}</strong></div>
          <div><span>Interest Paid</span><strong>${formatCurrency(totalInterestPaid)}</strong></div>
          <div><span>Principal Paid</span><strong>${formatCurrency(totalPrincipalPaid)}</strong></div>
          <div><span>Note</span><strong>${escapeHtml(item.note || "—")}</strong></div>
        </div>
        <div class="emi-card-actions">
          <div class="emi-card-links">
            <button type="button" class="link-btn btn-edit-payable">Edit</button>
            <button type="button" class="link-btn danger btn-del-payable">Delete</button>
          </div>
          <button type="button" class="btn btn-primary btn-small btn-pay-person">Pay</button>
        </div>
      `;

      card.querySelector(".btn-edit-payable").addEventListener("click", () => {
        document.getElementById("modal-payable-title").textContent = `Edit ${item.personName}`;
        document.getElementById("payable-edit-id").value = item.id;
        document.getElementById("payable-name").value = item.personName;
        document.getElementById("payable-principal").value = item.principalAmount;
        document.getElementById("payable-rate").value = item.monthlyInterestRate || 0;
        document.getElementById("payable-carried-p").value = item.carriedPrincipal || 0;
        document.getElementById("payable-carried-i").value = item.carriedInterest || 0;
        document.getElementById("payable-note").value = item.note || "";
        updatePayableRatePreview();
        openModal("modal-payable");
      });

      card.querySelector(".btn-del-payable").addEventListener("click", async () => {
        await fetch(`/api/payables/${item.id}`, { method: "DELETE" });
        state.payables = state.payables.filter((x) => x.id !== item.id);
        state.payablePayments = state.payablePayments.filter((p) => p.payableId !== item.id);
        renderAll();
        showToast("Person removed");
      });

      card.querySelector(".btn-pay-person").addEventListener("click", () => {
        const todayStr = toIsoDate(new Date());
        document.getElementById("modal-payable-pay-title").textContent = `Pay ${item.personName}`;
        document.getElementById("payable-pay-id").value = item.id;
        const payDate = document.getElementById("payable-pay-date");
        payDate.max = todayStr;
        payDate.value = todayStr;
        document.getElementById("payable-pay-amount").value = monthlyInterestDue || "";
        document.getElementById("payable-pay-interest").value = monthlyInterestDue || 0;
        document.getElementById("payable-pay-principal").value = 0;
        document.getElementById("payable-pay-note").value = "";
        openModal("modal-payable-pay");
      });

      grid.appendChild(card);
    }
  }

  const monthPayments = state.payablePayments
    .filter((p) => p.date.startsWith(monthPrefix))
    .sort((a, b) => b.date.localeCompare(a.date));
  const monthPaidTotal = monthPayments.reduce((sum, p) => sum + p.amount, 0);
  const monthPrincipalPaid = monthPayments.reduce((sum, p) => sum + (p.principalPaid || 0), 0);
  const monthInterestPaid = monthPayments.reduce((sum, p) => sum + (p.interestPaid || 0), 0);

  const maidMonthTotal = Object.values(state.entries)
    .filter((e) => e.date.startsWith(monthPrefix))
    .reduce((sum, e) => sum + e.total, 0);
  const bucketMonthTotal = state.expenses
    .filter((e) => e.date.startsWith(monthPrefix))
    .reduce((sum, e) => sum + e.amount, 0);
  const emiMonthTotal = Object.values(state.emiMonthly[monthPrefix] || {}).reduce(
    (sum, r) => sum + (r.paid || 0),
    0
  );

  document.getElementById("pay-total-remaining").textContent = formatCurrency(totalRemaining);
  document.getElementById("pay-count-sub").textContent =
    `${state.payables.length} ${state.payables.length === 1 ? "person" : "people"}`;
  document.getElementById("pay-monthly-interest").textContent = formatCurrency(totalMonthlyInterest);
  document.getElementById("pay-month-paid-label").textContent = `Paid (${monthTitle})`;
  document.getElementById("pay-month-paid").textContent = formatCurrency(monthPaidTotal);
  document.getElementById("pay-month-paid-sub").textContent =
    `Principal ${formatCurrency(monthPrincipalPaid)} · Interest ${formatCurrency(monthInterestPaid)}`;
  document.getElementById("pay-all-in-total").textContent = formatCurrency(
    maidMonthTotal + bucketMonthTotal + emiMonthTotal + monthPaidTotal
  );
  document.getElementById("pay-all-in-sub").textContent =
    `Maid + Bucket + EMI + People (${formatCurrency(monthPaidTotal)})`;

  document.getElementById("pay-hist-month-label").textContent = monthTitle;

  const nameMap = Object.fromEntries(state.payables.map((p) => [p.id, p.personName]));
  const tbody = document.getElementById("pay-hist-tbody");
  tbody.innerHTML = "";

  if (monthPayments.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="7" class="empty-cell">No payments logged for this month yet.</td></tr>';
    return;
  }

  for (const p of monthPayments) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${p.date}</td>
      <td><span class="cat-badge">${escapeHtml(nameMap[p.payableId] || "Person")}</span></td>
      <td><strong>${formatCurrency(p.amount)}</strong></td>
      <td>${formatCurrency(p.principalPaid || 0)}</td>
      <td class="muted">${formatCurrency(p.interestPaid || 0)}</td>
      <td class="muted">${escapeHtml(p.note || "")}</td>
      <td><button type="button" class="payment-del">Delete</button></td>
    `;
    tr.querySelector(".payment-del").addEventListener("click", async () => {
      await fetch(`/api/payable-payments/${p.id}`, { method: "DELETE" });
      state.payablePayments = state.payablePayments.filter((x) => x.id !== p.id);
      renderAll();
      showToast("Payment removed");
    });
    tbody.appendChild(tr);
  }
}

function updatePayableRatePreview() {
  const principal = Number(document.getElementById("payable-principal").value) || 0;
  const rate = Number(document.getElementById("payable-rate").value) || 0;
  const carriedP = Number(document.getElementById("payable-carried-p").value) || 0;
  const rem = Math.max(0, principal - carriedP);
  const monthlyInt = Math.round(rem * (rate / 100));
  document.getElementById("payable-rate-preview").textContent =
    `Monthly interest on ${formatCurrency(rem)}: ${formatCurrency(monthlyInt)}/mo`;
}

["payable-principal", "payable-rate", "payable-carried-p"].forEach((id) => {
  document.getElementById(id).addEventListener("input", updatePayableRatePreview);
});

document.getElementById("btn-add-payable").addEventListener("click", () => {
  document.getElementById("modal-payable-title").textContent = "Add Person";
  document.getElementById("payable-edit-id").value = "";
  document.getElementById("payable-name").value = "";
  document.getElementById("payable-principal").value = "";
  document.getElementById("payable-rate").value = "0";
  document.getElementById("payable-carried-p").value = "0";
  document.getElementById("payable-carried-i").value = "0";
  document.getElementById("payable-note").value = "";
  updatePayableRatePreview();
  openModal("modal-payable");
});

document.getElementById("form-payable").addEventListener("submit", async (e) => {
  e.preventDefault();
  const editId = document.getElementById("payable-edit-id").value;
  const payload = {
    personName: document.getElementById("payable-name").value.trim(),
    principalAmount: Number(document.getElementById("payable-principal").value),
    monthlyInterestRate: Number(document.getElementById("payable-rate").value || 0),
    carriedPrincipal: Number(document.getElementById("payable-carried-p").value || 0),
    carriedInterest: Number(document.getElementById("payable-carried-i").value || 0),
    note: document.getElementById("payable-note").value.trim()
  };

  const url = editId ? `/api/payables/${editId}` : "/api/payables";
  const method = editId ? "PUT" : "POST";
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    showToast("Could not save person");
    return;
  }

  const saved = await res.json();
  if (editId) {
    state.payables = state.payables.map((x) => (x.id === editId ? saved : x));
    showToast("Person updated");
  } else {
    state.payables.push(saved);
    showToast("Person added");
  }
  closeModal("modal-payable");
  renderAll();
});

document.getElementById("payable-pay-amount").addEventListener("input", () => {
  const total = Number(document.getElementById("payable-pay-amount").value) || 0;
  const interest = Number(document.getElementById("payable-pay-interest").value) || 0;
  document.getElementById("payable-pay-principal").value = Math.max(0, total - interest);
});

document.getElementById("payable-pay-interest").addEventListener("input", () => {
  const total = Number(document.getElementById("payable-pay-amount").value) || 0;
  const interest = Number(document.getElementById("payable-pay-interest").value) || 0;
  document.getElementById("payable-pay-principal").value = Math.max(0, total - interest);
});

document.getElementById("payable-pay-principal").addEventListener("input", () => {
  const total = Number(document.getElementById("payable-pay-amount").value) || 0;
  const principal = Number(document.getElementById("payable-pay-principal").value) || 0;
  document.getElementById("payable-pay-interest").value = Math.max(0, total - principal);
});

document.getElementById("form-payable-pay").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payableId = document.getElementById("payable-pay-id").value;
  const date = document.getElementById("payable-pay-date").value;
  const amount = Number(document.getElementById("payable-pay-amount").value);
  const interestPaid = Number(document.getElementById("payable-pay-interest").value || 0);
  const principalPaid = Number(document.getElementById("payable-pay-principal").value || 0);
  const note = document.getElementById("payable-pay-note").value.trim();

  if (date > toIsoDate(new Date())) {
    showToast("Cannot log future dates");
    return;
  }

  const res = await fetch("/api/payable-payments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ payableId, date, amount, principalPaid, interestPaid, note })
  });

  if (!res.ok) {
    showToast("Could not record payment");
    return;
  }

  const saved = await res.json();
  state.payablePayments.unshift(saved);
  closeModal("modal-payable-pay");
  renderAll();
  showToast(`Recorded ${formatCurrency(saved.amount)} payment`);
});

document.getElementById("btn-pay-prev-month").addEventListener("click", () => {
  state.payViewMonth -= 1;
  if (state.payViewMonth < 0) {
    state.payViewMonth = 11;
    state.payViewYear -= 1;
  }
  renderPayables();
});

document.getElementById("btn-pay-next-month").addEventListener("click", () => {
  const now = new Date();
  if (
    state.payViewYear > now.getFullYear() ||
    (state.payViewYear === now.getFullYear() && state.payViewMonth >= now.getMonth())
  ) {
    return;
  }
  state.payViewMonth += 1;
  if (state.payViewMonth > 11) {
    state.payViewMonth = 0;
    state.payViewYear += 1;
  }
  renderPayables();
});

document.getElementById("btn-pay-curr-month").addEventListener("click", () => {
  const now = new Date();
  state.payViewYear = now.getFullYear();
  state.payViewMonth = now.getMonth();
  renderPayables();
});

checkAuth();
