console.log("✅ script.js loaded");
console.log("Chart available?", typeof Chart);

// -------------------------
// State
// -------------------------
let allData = [];
let ratingsChart = null;
let sleepChart = null;
let habitChart = null;
let hoursChart = null;
const ratingsVisibleSeries = new Set(["Overall"]);

const IS_DASHBOARD =
  document.getElementById("ratingsChart") !== null;

// -------------------------
// Session / Persistent Login
// -------------------------
// V1: store a minimal Supabase session snapshot in localStorage.
// No passwords stored. No backend changes.
const SESSION_STORAGE_KEY = "habitdash_session_v1";

function _sessionToStorable(session) {
  if (!session) return null;
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at,
    user: session.user ? { id: session.user.id, email: session.user.email } : null,
  };
}

function saveSessionToLocalStorage(session) {
  try {
    const payload = _sessionToStorable(session);
    if (!payload) return;
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
  } catch (e) {
    console.warn("⚠️ Could not save session to localStorage", e);
  }
}

function loadSessionFromLocalStorage() {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) {
    console.warn("⚠️ Could not read session from localStorage", e);
    return null;
  }
}

function clearSessionFromLocalStorage() {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch (e) {
    console.warn("⚠️ Could not clear session from localStorage", e);
  }
}

// Try to ensure Supabase has an active session.
// 1) If Supabase already has one, keep localStorage in sync.
// 2) Else if localStorage has one, restore via setSession().
async function ensureSession() {
  // First: see if Supabase already has a session
  const { data: existing } = await supabaseClient.auth.getSession();
  if (existing?.session) {
    saveSessionToLocalStorage(existing.session);
    return existing.session;
  }

  // Second: try to restore from our localStorage snapshot
  const saved = loadSessionFromLocalStorage();
  if (saved?.access_token && saved?.refresh_token) {
    const { data: restored, error } = await supabaseClient.auth.setSession({
      access_token: saved.access_token,
      refresh_token: saved.refresh_token,
    });

    if (!error && restored?.session) {
      saveSessionToLocalStorage(restored.session);
      return restored.session;
    }
  }

  return null;
}

// Keep localStorage synced as Supabase refreshes tokens / signs out
try {
  supabaseClient.auth.onAuthStateChange((_event, session) => {
    if (session) saveSessionToLocalStorage(session);
    else clearSessionFromLocalStorage();
  });
} catch (e) {
  // If auth listeners aren’t available for some reason, fail silently.
  console.warn("⚠️ auth.onAuthStateChange unavailable", e);
}

// -------------------------
// Time Allocation config (logic only)
// -------------------------
const HOURS_CHART_CONFIG = {
  stacked: false,
  weekly: false,
  workGoal: 8,
  personalGoal: 2,
};

window.HOURS_CHART_CONFIG = HOURS_CHART_CONFIG;

// -------------------------
// Chart theme helper
// -------------------------
function getChartTheme() {
  const isDark = document.body.classList.contains("dark");
  const isJournal = document.body.classList.contains("journal");
  const palette = isJournal
    ? {
        overall: "#2f312d",
        physical: "#9a6048",
        mental: "#5f7258",
        energy: "#ad8951",
        overallSoft: "#77756d",
        physicalSoft: "#c29a84",
        mentalSoft: "#94a28d",
        energySoft: "#c9ae7b",
        wake: "#61746a",
        bed: "#9a6048",
        wakeSoft: "#89958a",
        bedSoft: "#c29a84",
        work: "#4d5b50",
        personal: "#9a6b4c",
        workGoal: "#89958a",
        personalGoal: "#c1a681",
        habits: ["#5f7258", "#9a6048", "#4d5b50", "#ad8951", "#77756d", "#7b6651", "#6a7871", "#8b7056"],
      }
    : {
        overall: "#3b82f6",
        physical: "#f97316",
        mental: "#22c55e",
        energy: "#a855f7",
        overallSoft: "#93c5fd",
        physicalSoft: "#fdba74",
        mentalSoft: "#86efac",
        energySoft: "#d8b4fe",
        wake: "#0ea5e9",
        bed: "#ef4444",
        wakeSoft: "#7dd3fc",
        bedSoft: "#fca5a5",
        work: "#3b82f6",
        personal: "#10b981",
        workGoal: "#93c5fd",
        personalGoal: "#6ee7b7",
        habits: null,
      };
  return {
    textColor: isDark ? "#f9fafb" : isJournal ? "#403d36" : "#374151",
    gridColor: isDark ? "rgba(255,255,255,0.15)" : isJournal ? "rgba(83, 73, 58, 0.16)" : "#e5e7eb",
    isJournal,
    palette,
  };
}

// -------------------------
// Average marker label plugin
// Draws value text next to the right-side average markers
// -------------------------
const averageLabelPlugin = {
  id: "averageLabelPlugin",
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    ctx.save();

    chart.data.datasets.forEach((ds, i) => {
      if (!ds || !ds._isAverageMarker) return;

      const meta = chart.getDatasetMeta(i);
      if (!chart.isDatasetVisible(i) || meta.hidden) return;

      const lastPoint = meta?.data?.[meta.data.length - 1];
      if (!lastPoint) return;

      const labelText = ds._labelText;
      if (!labelText) return;

      ctx.fillStyle = ds.borderColor || "#000";
      ctx.font = "12px sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";

      ctx.fillText(labelText, lastPoint.x + 8, lastPoint.y);
    });

    ctx.restore();
  },
};

// -------------------------
// Auth guard
// -------------------------
async function requireDashboardAuth() {
  // ✅ NEW: attempt to restore / ensure session before redirecting
  const session = await ensureSession();

  if (!session) {
    window.location.href = "login.html";
    return false;
  }

  const userEmailEl = document.getElementById("userEmail");
  if (userEmailEl) {
    userEmailEl.textContent = session.user.email;
  }

  return session;
}

// -------------------------
// Date helpers
// -------------------------
function normalizeDateOnlyISO(dateLike) {
  if (!dateLike) return "";
  if (dateLike instanceof Date) {
    const y = dateLike.getFullYear();
    const m = String(dateLike.getMonth() + 1).padStart(2, "0");
    const d = String(dateLike.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const s = String(dateLike);
  const dateMatch = s.match(/\d{4}-\d{2}-\d{2}/);
  const dateOnly = dateMatch ? dateMatch[0] : (s.includes("T") ? s.split("T")[0] : s);
  return dateOnly.trim();
}

function isoDateToLocalDate(isoDateOnly) {
  if (!isoDateOnly) return null;
  return new Date(`${isoDateOnly}T00:00:00`);
}

function formatDate(dateString) {
  if (!dateString) return "";
  const [y, m, d] = normalizeDateOnlyISO(dateString).split("-");
  return `${m}/${d}/${y.slice(-2)}`;
}

function formatDateTick(dateString) {
  const date = isoDateToLocalDate(normalizeDateOnlyISO(dateString));
  if (!date || Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function formatTimeFromHours(v) {
  if (v == null || Number.isNaN(v)) return "";
  const h24 = ((Math.floor(v) % 24) + 24) % 24;
  let mins = Math.round((v - Math.floor(v)) * 60);
  let hh = h24;
  if (mins === 60) {
    mins = 0;
    hh = (hh + 1) % 24;
  }
  const ampm = hh >= 12 ? "pm" : "am";
  const h12 = ((hh + 11) % 12) + 1;
  return `${h12}:${String(mins).padStart(2, "0")}${ampm}`;
}

// -------------------------
// Weekly aggregation (hours only) - used by Time Allocation chart
// -------------------------
function aggregateWeeklyHours(data) {
  const weeks = {};

  data.forEach(d => {
    if (d.isPlaceholder || (d.hoursWorked == null && d.hoursPersonal == null)) return;
    const date = isoDateToLocalDate(d.date);
    if (!date) return;

    const monday = new Date(date);
    const day = monday.getDay() || 7;
    monday.setDate(monday.getDate() - day + 1);
    monday.setHours(0, 0, 0, 0);

    const key = monday.toISOString().slice(0, 10);

    if (!weeks[key]) {
      weeks[key] = {
        count: 0,
        work: 0,
        personal: 0,
        label: `Week of ${monday.getMonth() + 1}/${monday.getDate()}`
      };
    }

    weeks[key].count++;
    weeks[key].work += d.hoursWorked;
    weeks[key].personal += d.hoursPersonal;
  });

  const keys = Object.keys(weeks).sort();

  return {
    labels: keys.map(k => weeks[k].label),
    work: keys.map(k => weeks[k].work / weeks[k].count),
    personal: keys.map(k => weeks[k].personal / weeks[k].count),
  };
}

// -------------------------
// Map DB row → internal format
// -------------------------
function mapRow(row) {
  const boolOrNull = (value) => value == null ? null : !!value;

  return {
    date: normalizeDateOnlyISO(row.timestamp),
    rawTimestamp: row.timestamp,

    overallFeeling: row.overall_feeling != null ? Number(row.overall_feeling) : null,
    physicalFeeling: row.physical_feeling != null ? Number(row.physical_feeling) : null,
    mentalFeeling: row.mental_feeling != null ? Number(row.mental_feeling) : null,
    energyFeeling: row.energy != null ? Number(row.energy) : null,

    workoutYes: boolOrNull(row.worked_out),
    journalYes: boolOrNull(row.journaled),
    readYes: boolOrNull(row.read_books),
    drinkYes: boolOrNull(row.drank),
    mediaYes: boolOrNull(row.low_media),
    pianoYes: boolOrNull(row.piano),
    officeYes: boolOrNull(row.office),
    goalYes: boolOrNull(row.hit_goal),

    timeUpHours: parseTimeToHours(row.time_up),
    timeInBedHours: parseTimeToHours(row.time_in_bed),

    hoursWorked: Number(row.hours_worked) || 0,
    hoursPersonal: Number(row.hours_personal) || 0,

    dailyKeyword: row.keyword || "",
    dailySummary: row.summary || "",
  };
}

// -------------------------
// Time parsing
// -------------------------
function parseTimeToHours(str) {
  if (!str) return null;

  let s = String(str).toLowerCase().trim();
  const isPM = s.endsWith("pm") || s.endsWith("p");
  const isAM = s.endsWith("am") || s.endsWith("a");

  s = s.replace(/[ap]m?$/, "").trim();
  const match = s.match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;

  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);

  if (isPM && hours < 12) hours += 12;
  if (isAM && hours === 12) hours = 0;

  let value = hours + minutes / 60;
  if (value < 12) value += 24;

  return value;
}

function getActiveDashboardTimeGoals() {
  const goals = typeof getTimeGoals === "function"
    ? getTimeGoals()
    : { timeBed: "10:30p", timeUp: "7:00a", hoursWorked: 8, hoursPersonal: 2 };

  HOURS_CHART_CONFIG.workGoal = Number(goals.hoursWorked) || 8;
  HOURS_CHART_CONFIG.personalGoal = Number(goals.hoursPersonal) || 2;

  return {
    ...goals,
    timeBedHours: parseTimeToHours(goals.timeBed),
    timeUpHours: parseTimeToHours(goals.timeUp),
  };
}

// -------------------------
// Filters + persistence
// -------------------------
function setupFiltersLegacy() {
  const startEl = document.getElementById("startMonth");
  const endEl = document.getElementById("endMonth");

  // ✅ NEW GUARD
  if (!startEl || !endEl) return;

  startEl.value = localStorage.getItem("filterStart") || "";
  endEl.value = localStorage.getItem("filterEnd") || "";

  document.getElementById("applyFilter")?.addEventListener("click", () => {
    localStorage.setItem("filterStart", startEl.value);
    localStorage.setItem("filterEnd", endEl.value);
    buildCharts(getFilteredData());
  });

  document.getElementById("resetFilter")?.addEventListener("click", () => {
    startEl.value = "";
    endEl.value = "";
    localStorage.removeItem("filterStart");
    localStorage.removeItem("filterEnd");
    buildCharts(allData);
  });
}

function setupFilters() {
  const presetButtons = document.querySelectorAll("[data-range-preset]");
  if (!presetButtons.length) return;

  const setPreset = (preset, shouldBuild = true) => {
    localStorage.setItem("filterPreset", preset);
    localStorage.removeItem("filterStart");
    localStorage.removeItem("filterEnd");
    presetButtons.forEach((button) => {
      const isActive = button.dataset.rangePreset === preset;
      button.classList.toggle("active", isActive);
      button.setAttribute("aria-pressed", isActive ? "true" : "false");
    });
    if (shouldBuild) buildCharts(getFilteredData());
  };

  presetButtons.forEach((button) => {
    button.addEventListener("click", () => {
      setPreset(button.dataset.rangePreset || "1m");
    });
  });

  setPreset(localStorage.getItem("filterPreset") || "1m", false);
}

function getPresetDateRange() {
  const preset = localStorage.getItem("filterPreset") || "1m";
  const endDate = new Date();
  endDate.setHours(23, 59, 59, 999);
  let startDate = null;

  if (preset === "1w") {
    startDate = new Date(endDate);
    startDate.setDate(startDate.getDate() - 6);
  } else if (preset === "1m") {
    startDate = new Date(endDate);
    startDate.setDate(startDate.getDate() - 30);
  } else if (preset === "3m") {
    startDate = new Date(endDate);
    startDate.setDate(startDate.getDate() - 89);
  } else if (preset === "ytd") {
    startDate = new Date(endDate.getFullYear(), 0, 1);
  } else if (preset === "1y") {
    startDate = new Date(endDate);
    startDate.setDate(startDate.getDate() - 364);
  }

  if (startDate) startDate.setHours(0, 0, 0, 0);
  return { preset, startDate, endDate };
}

function getFilteredData() {
  const { preset, startDate, endDate } = getPresetDateRange();
  if (preset === "all") return allData;

  return allData.filter(d => {
    const dDate = isoDateToLocalDate(d.date);
    if (!dDate) return false;
    if (startDate && dDate < startDate) return false;
    if (endDate && dDate > endDate) return false;
    return true;
  });
}

function buildDisplayTimeline(data, range = getPresetDateRange()) {
  const sorted = [...data].sort((a, b) => a.date.localeCompare(b.date));
  if (!range.startDate) return sorted;

  const byDate = new Map();
  sorted.forEach((entry) => {
    const existing = byDate.get(entry.date);
    byDate.set(entry.date, existing ? { ...existing, ...entry } : entry);
  });
  const display = [];
  const cursor = new Date(range.startDate);
  cursor.setHours(0, 0, 0, 0);
  const end = new Date(range.endDate);
  end.setHours(0, 0, 0, 0);

  while (cursor <= end) {
    const date = normalizeDateOnlyISO(cursor);
    display.push(byDate.get(date) || {
      date,
      isPlaceholder: true,
      overallFeeling: null,
      physicalFeeling: null,
      mentalFeeling: null,
      energyFeeling: null,
      timeUpHours: null,
      timeInBedHours: null,
      hoursWorked: null,
      hoursPersonal: null,
    });
    cursor.setDate(cursor.getDate() + 1);
  }

  return display;
}

function buildTrendAverageTimeline(data, range = getPresetDateRange()) {
  const weeklyPresets = new Set(["3m", "ytd", "1y"]);
  const monthlyPreset = range.preset === "all";
  if (!weeklyPresets.has(range.preset) && !monthlyPreset) return data;

  const fields = [
    "overallFeeling", "physicalFeeling", "mentalFeeling", "energyFeeling",
    "timeUpHours", "timeInBedHours", "hoursWorked", "hoursPersonal",
  ];
  const groups = new Map();
  data.forEach((entry) => {
    const date = isoDateToLocalDate(entry.date);
    if (!date) return;

    let bucketStart;
    if (monthlyPreset) {
      bucketStart = new Date(date.getFullYear(), date.getMonth(), 1);
    } else {
      const daysSinceMonday = (date.getDay() + 6) % 7;
      bucketStart = new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysSinceMonday);
      if (range.startDate && bucketStart < range.startDate) {
        bucketStart = new Date(range.startDate.getFullYear(), range.startDate.getMonth(), range.startDate.getDate());
      }
    }

    const key = normalizeDateOnlyISO(bucketStart);
    if (!groups.has(key)) groups.set(key, { date: key, values: Object.fromEntries(fields.map(field => [field, []])) });
    const group = groups.get(key);
    fields.forEach((field) => {
      const value = entry[field];
      if (value != null && Number.isFinite(Number(value))) group.values[field].push(Number(value));
    });
  });

  return [...groups.values()].sort((a, b) => a.date.localeCompare(b.date)).map(group => {
    const result = { date: group.date, isAverageBucket: true };
    fields.forEach((field) => {
      const values = group.values[field];
      result[field] = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    });
    return result;
  });
}

function getMonthKeysForRange(data, range = getPresetDateRange()) {
  if (!range.startDate) {
    return [...new Set(data.map((entry) => entry.date.slice(0, 7)))].sort();
  }

  const keys = [];
  const cursor = new Date(range.startDate.getFullYear(), range.startDate.getMonth(), 1);
  const end = new Date(range.endDate.getFullYear(), range.endDate.getMonth(), 1);

  while (cursor <= end) {
    keys.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`);
    cursor.setMonth(cursor.getMonth() + 1);
  }

  return keys;
}

// -------------------------
// Destroy charts
// -------------------------
function destroyCharts() {
  ratingsChart?.destroy(); ratingsChart = null;
  sleepChart?.destroy(); sleepChart = null;
  habitChart?.destroy(); habitChart = null;
  hoursChart?.destroy(); hoursChart = null;
}

// -------------------------
// BUILD CHARTS
// -------------------------
function buildCharts(data) {
  destroyCharts();
  const theme = getChartTheme();
  const timeGoals = getActiveDashboardTimeGoals();

  const activeRange = getPresetDateRange();
  const actualSorted = [...data].sort((a, b) => a.date.localeCompare(b.date));
  const sorted = buildDisplayTimeline(actualSorted, activeRange);
  const trendData = buildTrendAverageTimeline(sorted, activeRange);
  console.log("Chart range render:", {
    preset: localStorage.getItem("filterPreset") || "1m",
    entries: actualSorted.length,
    firstEntry: actualSorted[0]?.date || null,
    lastEntry: actualSorted[actualSorted.length - 1]?.date || null,
    axisStart: sorted[0]?.date || null,
    axisEnd: sorted[sorted.length - 1]?.date || null,
  });
  window.habitDashboardDebug = {
    allDates: allData.map((entry) => entry.date),
    allRawTimestamps: allData.map((entry) => entry.rawTimestamp),
    filteredDates: actualSorted.map((entry) => entry.date),
    filteredRows: actualSorted,
    axisDates: sorted.map((entry) => entry.date),
  };
  const labels = trendData.map(d => normalizeDateOnlyISO(d.date));
  const n = labels.length;

  // averages
  const avg = arr => {
    const v = arr.filter(x => x != null && !Number.isNaN(x));
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };

  const avgOverall = avg(actualSorted.map(d => d.overallFeeling));
  const avgPhysical = avg(actualSorted.map(d => d.physicalFeeling));
  const avgMental = avg(actualSorted.map(d => d.mentalFeeling));
  const avgEnergy = avg(actualSorted.map(d => d.energyFeeling));

  const avgTimeUp = avg(actualSorted.map(d => d.timeUpHours));
  const avgTimeBed = avg(actualSorted.map(d => d.timeInBedHours));

  const markerData = (value) => {
    if (!n) return [];
    const arr = new Array(n).fill(null);
    arr[n - 1] = value;
    return arr;
  };

  const legendFilter = (legendItem, chartData) => {
    const ds = chartData.datasets?.[legendItem.datasetIndex];
    return !(ds && ds._isAverageMarker);
  };

  const interactiveLegend = (filter) => ({
    position: "bottom",
    align: "start",
    labels: {
      color: theme.textColor,
      filter,
      usePointStyle: true,
      pointStyle: "circle",
      boxWidth: 7,
      boxHeight: 7,
      padding: 10,
    },
  });

  const renderChartToggleLegend = (chart, legendId) => {
    const legend = document.getElementById(legendId);
    if (!legend || !chart) return;

    legend.replaceChildren();

    chart.data.datasets.forEach((dataset, datasetIndex) => {
      if (dataset._isAverageMarker) return;

      const button = document.createElement("button");
      button.type = "button";
      button.className = "chart-legend-btn";
      button.textContent = dataset.label;
      button.style.setProperty("--series-color", dataset.borderColor || dataset.backgroundColor || "#2563eb");

      const setPressedState = () => {
        button.setAttribute("aria-pressed", String(chart.isDatasetVisible(datasetIndex)));
      };

      button.addEventListener("click", () => {
        const nextVisible = !chart.isDatasetVisible(datasetIndex);
        chart.setDatasetVisibility(datasetIndex, nextVisible);

        if (chart === ratingsChart) {
          if (nextVisible) ratingsVisibleSeries.add(dataset.label);
          else ratingsVisibleSeries.delete(dataset.label);
        }

        chart.data.datasets.forEach((candidate, candidateIndex) => {
          if (candidate._averageFor === dataset.label) {
            chart.setDatasetVisibility(candidateIndex, nextVisible);
          }
        });

        chart.update();
        setPressedState();
      });

      setPressedState();
      legend.appendChild(button);
    });
  };

  const dateScale = {
    ticks: {
      color: theme.textColor,
      autoSkip: true,
      maxRotation: 0,
      maxTicksLimit: 6,
      callback(value) {
        const label = this.getLabelForValue(value);
        if (activeRange.preset === "all") {
          const date = isoDateToLocalDate(label);
          return date?.toLocaleDateString("en-US", { month: "short", year: "2-digit" }) || "";
        }
        return formatDateTick(label);
      },
    },
    grid: { color: theme.gridColor },
  };

  const dateTooltip = {
    callbacks: {
      title(items) {
        const item = items?.[0];
        if (!item?.label) return "";
        if (trendData[item.dataIndex]?.isAverageBucket) {
          if (activeRange.preset === "all") {
            const date = isoDateToLocalDate(item.label);
            return date ? date.toLocaleDateString("en-US", { month: "long", year: "numeric" }) + " average" : "";
          }
          return "Week of " + formatDate(item.label);
        }
        return formatDate(item.label);
      },
    },
  };

  /* RATINGS */
  ratingsChart = new Chart(document.getElementById("ratingsChart"), {
    type: "line",
    plugins: [averageLabelPlugin],
    data: {
      labels,
      datasets: [
        { label: "Overall", data: trendData.map(d => d.overallFeeling), borderColor: theme.palette.overall, tension: 0.3, spanGaps: true, pointRadius: 2, hidden: !ratingsVisibleSeries.has("Overall") },
        { label: "Physical", data: trendData.map(d => d.physicalFeeling), borderColor: theme.palette.physical, tension: 0.3, spanGaps: true, pointRadius: 2, hidden: !ratingsVisibleSeries.has("Physical") },
        { label: "Mental", data: trendData.map(d => d.mentalFeeling), borderColor: theme.palette.mental, tension: 0.3, spanGaps: true, pointRadius: 2, hidden: !ratingsVisibleSeries.has("Mental") },
        { label: "Energy", data: trendData.map(d => d.energyFeeling), borderColor: theme.palette.energy, tension: 0.3, spanGaps: true, pointRadius: 2, hidden: !ratingsVisibleSeries.has("Energy") },

        { label: "Avg", data: markerData(avgOverall), borderColor: theme.palette.overallSoft, pointRadius: 4, showLine: false, _isAverageMarker: true, _averageFor: "Overall", _labelText: avgOverall != null ? avgOverall.toFixed(1) : "", hidden: !ratingsVisibleSeries.has("Overall") },
        { label: "Avg", data: markerData(avgPhysical), borderColor: theme.palette.physicalSoft, pointRadius: 4, showLine: false, _isAverageMarker: true, _averageFor: "Physical", _labelText: avgPhysical != null ? avgPhysical.toFixed(1) : "", hidden: !ratingsVisibleSeries.has("Physical") },
        { label: "Avg", data: markerData(avgMental), borderColor: theme.palette.mentalSoft, pointRadius: 4, showLine: false, _isAverageMarker: true, _averageFor: "Mental", _labelText: avgMental != null ? avgMental.toFixed(1) : "", hidden: !ratingsVisibleSeries.has("Mental") },
        { label: "Avg", data: markerData(avgEnergy), borderColor: theme.palette.energySoft, pointRadius: 4, showLine: false, _isAverageMarker: true, _averageFor: "Energy", _labelText: avgEnergy != null ? avgEnergy.toFixed(1) : "", hidden: !ratingsVisibleSeries.has("Energy") },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: { right: 48 } },
      plugins: {
        legend: { display: false },
        tooltip: dateTooltip,
      },
      scales: {
        x: dateScale,
        y: {
          ticks: {
            color: theme.textColor,
            stepSize: 1,
            callback: v => Number(v).toFixed(0),
          },
          grid: { color: theme.gridColor },
        },
      },
    },
  });
  renderChartToggleLegend(ratingsChart, "ratingsChartLegend");

  /* SLEEP */
  sleepChart = new Chart(document.getElementById("sleepChart"), {
    type: "line",
    plugins: [averageLabelPlugin],
    data: {
      labels,
      datasets: [
        { label: "Time Up", data: trendData.map(d => d.timeUpHours), borderColor: theme.palette.wake, tension: 0.3, spanGaps: true, pointRadius: 2 },
        { label: "Time in Bed", data: trendData.map(d => d.timeInBedHours), borderColor: theme.palette.bed, tension: 0.3, spanGaps: true, pointRadius: 2 },

        { label: "Avg", data: markerData(avgTimeUp), borderColor: theme.palette.wakeSoft, pointRadius: 4, showLine: false, _isAverageMarker: true, _labelText: formatTimeFromHours(avgTimeUp) },
        { label: "Avg", data: markerData(avgTimeBed), borderColor: theme.palette.bedSoft, pointRadius: 4, showLine: false, _isAverageMarker: true, _labelText: formatTimeFromHours(avgTimeBed) },
        { label: "Time Up Goal", data: new Array(labels.length).fill(timeGoals.timeUpHours), borderColor: theme.palette.wakeSoft, borderDash: [5, 5], pointRadius: 0, spanGaps: true },
        { label: "Bedtime Goal", data: new Array(labels.length).fill(timeGoals.timeBedHours), borderColor: theme.palette.bedSoft, borderDash: [5, 5], pointRadius: 0, spanGaps: true },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: { right: 48 } },
      plugins: {
        legend: interactiveLegend(legendFilter),
        tooltip: dateTooltip,
      },
      scales: {
        y: {
          min: 20,
          max: 35,
          ticks: {
            color: theme.textColor,
            callback: v => formatTimeFromHours(v),
          },
          grid: { color: theme.gridColor },
        },
        x: dateScale,
      },
    },
  });

  /* HABITS */
  const habitDefs = typeof getEnabledHabitDefinitions === "function"
    ? getEnabledHabitDefinitions()
    : [
        { label: "Workout", dataKey: "workoutYes", chartKey: "workout", color: "#10b981" },
        { label: "Journal", dataKey: "journalYes", chartKey: "journal", color: "#3b82f6" },
        { label: "Read", dataKey: "readYes", chartKey: "read", color: "#6366f1" },
        { label: "Drink", dataKey: "drinkYes", chartKey: "drink", color: "#ef4444" },
        { label: "< 2 hrs Media", dataKey: "mediaYes", chartKey: "media", color: "#f59e0b" },
        { label: "Piano", dataKey: "pianoYes", chartKey: "piano", color: "#a855f7" },
        { label: "Office", dataKey: "officeYes", chartKey: "office", color: "#0ea5e9" },
        { label: "Hit Goal", dataKey: "goalYes", chartKey: "goal", color: "#22c55e" },
      ];
  const monthGroups = {};
  const keys = getMonthKeysForRange(actualSorted);
  keys.forEach((key) => {
    monthGroups[key] = { total: 0 };
    habitDefs.forEach(habit => {
      monthGroups[key][habit.chartKey] = { yes: 0, tracked: 0 };
    });
  });

  actualSorted.forEach(d => {
    const key = d.date.slice(0, 7);
    if (!monthGroups[key]) return;
    const g = monthGroups[key];
    g.total++;
    habitDefs.forEach(habit => {
      if (d[habit.dataKey] == null) return;
      g[habit.chartKey].tracked++;
      if (d[habit.dataKey]) g[habit.chartKey].yes++;
    });
  });

  const pct = (v, t) => (t ? (v / t) * 100 : null);

  habitChart = new Chart(document.getElementById("habitChart"), {
    type: "bar",
    data: {
      // IMPORTANT: Avoid `new Date('YYYY-MM-DD')` here.
      // That string format is commonly parsed as UTC, which can shift into the previous local day/month
      // in negative offsets (e.g., America/Indiana/Indianapolis). Instead, construct the Date from
      // numeric parts so month labels match the actual data dates.
      labels: keys.map(k => {
        const [yy, mm] = k.split("-");
        const dt = new Date(Number(yy), Number(mm) - 1, 1); // local time
        return dt.toLocaleDateString("en-US", { month: "short", year: "numeric" });
      }),
      datasets: habitDefs.map((habit, habitIndex) => ({
        label: habit.label,
        data: keys.map(k => {
          const habitMonth = monthGroups[k][habit.chartKey];
          return pct(habitMonth.yes, habitMonth.tracked);
        }),
        backgroundColor: theme.palette.habits?.[habitIndex % theme.palette.habits.length] || habit.color,
      })),
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        y: { max: 100, ticks: { color: theme.textColor, callback: v => `${v}%` }, grid: { color: theme.gridColor } },
        x: { ticks: { color: theme.textColor }, grid: { color: theme.gridColor } },
      },
    },
  });
  renderChartToggleLegend(habitChart, "habitChartLegend");

  /* TIME ALLOCATION */
  const hoursCanvas = document.getElementById("hoursChart");
  if (hoursCanvas) {
    let workData = trendData.map(d => d.hoursWorked);
    let personalData = trendData.map(d => d.hoursPersonal);
    let hoursLabels = labels;

    if (HOURS_CHART_CONFIG.weekly) {
      const weekly = aggregateWeeklyHours(sorted);
      hoursLabels = weekly.labels;
      workData = weekly.work;
      personalData = weekly.personal;
    }

    hoursChart = new Chart(hoursCanvas, {
      type: "bar",
      data: {
        labels: hoursLabels,
        datasets: [
          { label: "Work Hours", data: workData, backgroundColor: theme.palette.work, stack: HOURS_CHART_CONFIG.stacked ? "time" : undefined },
          { label: "Personal Project Hours", data: personalData, backgroundColor: theme.palette.personal, stack: HOURS_CHART_CONFIG.stacked ? "time" : undefined },
          { label: "Work Goal", type: "line", data: new Array(hoursLabels.length).fill(timeGoals.hoursWorked), borderColor: theme.palette.workGoal, borderDash: [5, 5], pointRadius: 0 },
          { label: "Personal Goal", type: "line", data: new Array(hoursLabels.length).fill(timeGoals.hoursPersonal), borderColor: theme.palette.personalGoal, borderDash: [5, 5], pointRadius: 0 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: interactiveLegend() },
        scales: {
          x: {
            stacked: HOURS_CHART_CONFIG.stacked,
            ticks: HOURS_CHART_CONFIG.weekly ? { color: theme.textColor } : dateScale.ticks,
            grid: { color: theme.gridColor },
          },
          y: { stacked: HOURS_CHART_CONFIG.stacked, min: 0, max: 14, ticks: { color: theme.textColor }, grid: { color: theme.gridColor } },
        },
      },
    });
  }
}

// -------------------------
// Weekly Summary (Data Only)
// -------------------------
function computeWeeklySummary(data) {
  getActiveDashboardTimeGoals();
  // "last 7 completed days" = yesterday back 6 more days (exclude today)
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const endCurrent = new Date(today);
  endCurrent.setDate(endCurrent.getDate() - 1); // yesterday 00:00

  const startCurrent = new Date(endCurrent);
  startCurrent.setDate(startCurrent.getDate() - 6);

  const endPrevious = new Date(startCurrent);
  endPrevious.setDate(endPrevious.getDate() - 1);

  const startPrevious = new Date(endPrevious);
  startPrevious.setDate(startPrevious.getDate() - 6);

  const inRange = (d, start, end) => {
    const dt = isoDateToLocalDate(d.date);
    if (!dt) return false;
    dt.setHours(0, 0, 0, 0);
    return dt >= start && dt <= end;
  };

  const currentDays = data.filter(d => inRange(d, startCurrent, endCurrent));
  const previousDays = data.filter(d => inRange(d, startPrevious, endPrevious));

  const safeAvg = (arr) => {
    const v = arr.filter(x => x != null && !Number.isNaN(x));
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };

  const safeDelta = (cur, prev) => {
    if (cur == null || prev == null || Number.isNaN(cur) || Number.isNaN(prev)) return null;
    return cur - prev;
  };

  const safeCount = (arr, predicate) => arr.reduce((sum, x) => sum + (predicate(x) ? 1 : 0), 0);

  const summarizePeriod = (days, start, end) => {
    const validOverallRatings = days
      .map(d => d.overallFeeling)
      .filter(value => Number.isFinite(value) && value > 0);
    const ratings = {
      overallAvg: safeAvg(validOverallRatings),
      overallCount: validOverallRatings.length,
      physicalAvg: safeAvg(days.map(d => d.physicalFeeling)),
      mentalAvg: safeAvg(days.map(d => d.mentalFeeling)),
      energyAvg: safeAvg(days.map(d => d.energyFeeling)),
    };

    const sleep = {
      avgTimeInBedHours: safeAvg(days.map(d => d.timeInBedHours)),
      avgTimeUpHours: safeAvg(days.map(d => d.timeUpHours)),
    };

    const timeAllocation = {
      avgWorkHoursPerDay: safeAvg(days.map(d => d.hoursWorked)),
      avgPersonalHoursPerDay: safeAvg(days.map(d => d.hoursPersonal)),
      daysMeetingWorkGoal: safeCount(days, d => (d.hoursWorked ?? 0) >= HOURS_CHART_CONFIG.workGoal),
      daysMeetingPersonalGoal: safeCount(days, d => (d.hoursPersonal ?? 0) >= HOURS_CHART_CONFIG.personalGoal),
    };

    // All binary habits currently tracked
    const habits = {
      workouts: safeCount(days, d => !!d.workoutYes),
      journaling: safeCount(days, d => !!d.journalYes),
      reading: safeCount(days, d => !!d.readYes),
      drinking: safeCount(days, d => !!d.drinkYes),
      lowMedia: safeCount(days, d => !!d.mediaYes),
      piano: safeCount(days, d => !!d.pianoYes),
      office: safeCount(days, d => !!d.officeYes),
      hitGoal: safeCount(days, d => !!d.goalYes),
    };

    return {
      window: {
        startISO: normalizeDateOnlyISO(start),
        endISO: normalizeDateOnlyISO(end),
        daysIncluded: days.length,
      },
      ratings,
      sleep: {
        ...sleep,
        avgTimeInBedLabel: formatTimeFromHours(sleep.avgTimeInBedHours),
        avgTimeUpLabel: formatTimeFromHours(sleep.avgTimeUpHours),
      },
      timeAllocation,
      habits,
    };
  };

  const current = summarizePeriod(currentDays, startCurrent, endCurrent);
  const previous = summarizePeriod(previousDays, startPrevious, endPrevious);

  const deltas = {
    ratings: {
      overallAvg: safeDelta(current.ratings.overallAvg, previous.ratings.overallAvg),
      physicalAvg: safeDelta(current.ratings.physicalAvg, previous.ratings.physicalAvg),
      mentalAvg: safeDelta(current.ratings.mentalAvg, previous.ratings.mentalAvg),
      energyAvg: safeDelta(current.ratings.energyAvg, previous.ratings.energyAvg),
    },
    sleep: {
      avgTimeInBedHours: safeDelta(current.sleep.avgTimeInBedHours, previous.sleep.avgTimeInBedHours),
      avgTimeUpHours: safeDelta(current.sleep.avgTimeUpHours, previous.sleep.avgTimeUpHours),
    },
    timeAllocation: {
      avgWorkHoursPerDay: safeDelta(current.timeAllocation.avgWorkHoursPerDay, previous.timeAllocation.avgWorkHoursPerDay),
      avgPersonalHoursPerDay: safeDelta(current.timeAllocation.avgPersonalHoursPerDay, previous.timeAllocation.avgPersonalHoursPerDay),
      daysMeetingWorkGoal: safeDelta(current.timeAllocation.daysMeetingWorkGoal, previous.timeAllocation.daysMeetingWorkGoal),
      daysMeetingPersonalGoal: safeDelta(current.timeAllocation.daysMeetingPersonalGoal, previous.timeAllocation.daysMeetingPersonalGoal),
    },
    habits: {
      workouts: safeDelta(current.habits.workouts, previous.habits.workouts),
      journaling: safeDelta(current.habits.journaling, previous.habits.journaling),
      reading: safeDelta(current.habits.reading, previous.habits.reading),
      drinking: safeDelta(current.habits.drinking, previous.habits.drinking),
      lowMedia: safeDelta(current.habits.lowMedia, previous.habits.lowMedia),
      piano: safeDelta(current.habits.piano, previous.habits.piano),
      office: safeDelta(current.habits.office, previous.habits.office),
      hitGoal: safeDelta(current.habits.hitGoal, previous.habits.hitGoal),
    },
  };

  const weeklySummary = { current, previous, deltas };
  return weeklySummary;
}

function refreshHabitCoach() {
  if (!IS_DASHBOARD || !window.HabitCoach || !window.weeklySummary) return;

  const habitDefinitions = typeof getEnabledHabitDefinitions === "function"
    ? getEnabledHabitDefinitions()
    : [];
  window.habitCoachInsights = window.HabitCoach.buildInsights(
    Array.isArray(window.allData) ? window.allData : [],
    window.weeklySummary,
    habitDefinitions
  );
  window.HabitCoach.render("habit-coach-insights", window.habitCoachInsights);
}

window.refreshHabitCoach = refreshHabitCoach;

function refreshMomentum() {
  if (!IS_DASHBOARD || !window.Momentum) return;
  const enabledHabitDefinitions = typeof getEnabledHabitDefinitions === "function"
    ? getEnabledHabitDefinitions()
    : [];
  const weeklyGoals = typeof getWeeklyHabitGoals === "function"
    ? getWeeklyHabitGoals()
    : {};
  const habitDefinitions = enabledHabitDefinitions.map(habit => ({
    ...habit,
    weeklyGoal: weeklyGoals[habit.id] ?? habit.defaultWeeklyGoal,
  }));
  window.momentumSummary = window.Momentum.buildMomentum(
    Array.isArray(window.allData) ? window.allData : [],
    habitDefinitions
  );
  window.Momentum.render("momentum-panel", window.momentumSummary);
}

window.refreshMomentum = refreshMomentum;

function refreshDailyDevotional() {
  if (!IS_DASHBOARD || !window.DailyDevotional || !Array.isArray(window.allData)) return;
  window.dailyDevotional = window.DailyDevotional.buildDevotional(window.allData, {
    userId: window.dashboardUserId || "local",
  });
  window.DailyDevotional.render("daily-devotional-content", window.dailyDevotional);
}

window.refreshDailyDevotional = refreshDailyDevotional;

// -------------------------
// Load data
// -------------------------
async function fetchAllDailyEntries(client, userId) {
  const rows = [];
  const pageSize = 500;
  let total = null;

  while (true) {
    const { data, error, count } = await client
      .from("daily_entries")
      .select("*", rows.length === 0 ? { count: "exact" } : {})
      .eq("user_id", userId)
      .order("timestamp", { ascending: true })
      .order("id", { ascending: true })
      .range(rows.length, rows.length + pageSize - 1);

    if (error) return { data: null, error };
    if (total === null && typeof count === "number") total = count;
    if (!data?.length) {
      if (total !== null && rows.length < total) {
        return { data: null, error: new Error("Entry history changed while loading. Refresh to try again.") };
      }
      return { data: rows, error: null };
    }
    rows.push(...data);
    if (total !== null ? rows.length >= total : data.length < pageSize) {
      return { data: rows, error: null };
    }
  }
}

window.addEventListener("load", async () => {
  const session = await requireDashboardAuth();
  if (!session) return;

  window.dispatchEvent(new CustomEvent("habitdash:dashboard-ready"));

  const { data, error } = await fetchAllDailyEntries(supabaseClient, session.user.id);

  if (error) return console.error(error);

  allData = data.map(mapRow);
  window.allData = allData;
  window.dashboardUserId = session.user.id;

  if (IS_DASHBOARD) {
    setupFilters();
    buildCharts(getFilteredData());
  }

  // Weekly Summary is computed after data loads. No UI yet.
  window.weeklySummary = computeWeeklySummary(allData);
  refreshHabitCoach();
  refreshMomentum();
  refreshDailyDevotional();
  window.dispatchEvent(new CustomEvent("habitdash:weekly-summary-ready"));
  console.log("📊 weeklySummary", window.weeklySummary);
});

window.addEventListener("habitdash:time-goals-updated", () => {
  if (IS_DASHBOARD && Array.isArray(window.allData)) {
    buildCharts(typeof getFilteredData === "function" ? getFilteredData() : window.allData);
  }
});

window.addEventListener("habitdash:habit-preferences-updated", () => {
  refreshHabitCoach();
  refreshMomentum();
});

window.addEventListener("habitdash:weekly-habit-goals-updated", refreshMomentum);

// -------------------------
// Weekly Summary UI Compatibility Layer
// (prevents renderWeeklySummary crashes)
// -------------------------
if (window.weeklySummary?.current) {
  const c = window.weeklySummary.current;

  window.wsOverall   = c.ratings?.overallAvg ?? null;
  window.wsEnergy    = c.ratings?.energyAvg ?? null;
  window.wsMental    = c.ratings?.mentalAvg ?? null;
  window.wsPhysical  = c.ratings?.physicalAvg ?? null;

  window.wsTimeInBed = c.sleep?.avgTimeInBedHours ?? null;
  window.wsTimeUp    = c.sleep?.avgTimeUpHours ?? null;

  window.wsWorkAvg   = c.timeAllocation?.avgWorkHoursPerDay ?? null;
  window.wsPersonalAvg = c.timeAllocation?.avgPersonalHoursPerDay ?? null;

  window.wsWorkGoalDays     = c.timeAllocation?.daysMeetingWorkGoal ?? 0;
  window.wsPersonalGoalDays = c.timeAllocation?.daysMeetingPersonalGoal ?? 0;

  window.wsWorkout  = c.habits?.workouts ?? 0;
  window.wsJournal  = c.habits?.journaling ?? 0;
  window.wsRead     = c.habits?.reading ?? 0;
  window.wsDrink    = c.habits?.drinking ?? 0;
  window.wsMedia    = c.habits?.lowMedia ?? 0;
  window.wsPiano    = c.habits?.piano ?? 0;
  window.wsOffice   = c.habits?.office ?? 0;
  window.wsGoal     = c.habits?.hitGoal ?? 0;
}

// -------------------------
// Logout
// -------------------------
document.getElementById("logoutBtn")?.addEventListener("click", async () => {
  await supabaseClient.auth.signOut();
  // ✅ NEW: clear persistent session snapshot
  clearSessionFromLocalStorage();
  window.location.href = "login.html";
});


