// ======================================================
// ZWISCHENZEIT
// Scriptable iOS Widget
// Home Screen: Small / Medium
// Lock Screen: Inline / Circular / Rectangular
//
// Widget parameter:
// "suyeon" on Suyeon's phone
// "mika" on Mika's phone
// ======================================================

const CONFIG = {
  me: "suyeon",

  people: {
    suyeon: {
      name: "Suyeon",
      city: "Sydney",
      tz: "Australia/Sydney",
      lat: -33.87,
      lon: 151.21,
      wakeEarly: "07:00",
      wake: "09:00",
      bed: "00:30"
    },

    mika: {
      name: "Mika",
      city: "Karlsruhe",
      tz: "Europe/Berlin",
      lat: 49.01,
      lon: 8.4,
      wakeEarly: "08:00",
      wake: "10:00",
      bed: "00:00"
    }
  },

  leave: "2027-01-11",
  meet: "2027-12-20",

  // Paste your GitHub Pages address here.
  appUrl: "",

  weatherCacheMinutes: 15
};

const MAYBE = {
  suyeon: "Maybe up",
  mika: "Up… or snoozing"
};

// ======================================================
// WEATHER: OPEN-METEO (incl. real sunrise / sunset)
// ======================================================

// "2026-11-26T05:41" -> minutes since local midnight
function clockMin(s) {
  const m = /T(\d{2}):(\d{2})/.exec(String(s || ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

async function loadWeather() {
  const fm = FileManager.local();

  const path = fm.joinPath(
    fm.libraryDirectory(),
    "zwischenzeit-weather.json"
  );

  let cached = {
    at: 0,
    wx: {}
  };

  try {
    if (fm.fileExists(path)) {
      cached = JSON.parse(fm.readString(path));
    }
  } catch (e) {}

  const cacheAge = Date.now() - (cached.at || 0);
  const cacheValid =
    cacheAge < CONFIG.weatherCacheMinutes * 60000;

  if (
    cacheValid &&
    cached.wx &&
    cached.wx.suyeon &&
    cached.wx.mika &&
    cached.wx.suyeon.sr != null &&
    cached.wx.mika.sr != null
  ) {
    return cached.wx;
  }

  const wx = { ...(cached.wx || {}) };
  let updated = false;

  await Promise.all(
    Object.entries(CONFIG.people).map(async ([key, p]) => {
      try {
        const url =
          "https://api.open-meteo.com/v1/forecast" +
          `?latitude=${p.lat}` +
          `&longitude=${p.lon}` +
          "&current=temperature_2m,weather_code,is_day" +
          "&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset" +
          "&forecast_days=1" +
          "&timezone=auto";

        const req = new Request(url);
        req.timeoutInterval = 12;

        const j = await req.loadJSON();

        if (!j.current || !j.daily) {
          throw new Error("Invalid weather response");
        }

        wx[key] = {
          t: Number(j.current.temperature_2m),
          code: Number(j.current.weather_code),
          day: Boolean(j.current.is_day),
          hi: Number(j.daily.temperature_2m_max[0]),
          lo: Number(j.daily.temperature_2m_min[0]),
          sr: clockMin(j.daily.sunrise[0]),
          ss: clockMin(j.daily.sunset[0])
        };

        updated = true;

      } catch (e) {
        // Keep previously cached weather if offline.
      }
    })
  );

  if (updated) {
    try {
      fm.writeString(
        path,
        JSON.stringify({
          at: Date.now(),
          wx
        })
      );
    } catch (e) {}
  }

  return wx;
}

const WX = await loadWeather();

// ======================================================
// TIME HELPERS
// ======================================================

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function parts(tz, d = new Date()) {
  const o = {};

  const f = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hourCycle: "h23"
  });

  for (const p of f.formatToParts(d)) {
    o[p.type] = p.value;
  }

  return {
    y: +o.year,
    mo: +o.month,
    d: +o.day,
    h: +o.hour % 24,
    mi: +o.minute,
    s: +o.second,
    wd: WD.indexOf(o.weekday)
  };
}

function off(tz, d = new Date()) {
  const p = parts(tz, d);

  return Math.round(
    (
      Date.UTC(
        p.y,
        p.mo - 1,
        p.d,
        p.h,
        p.mi,
        p.s
      ) -
      Math.floor(d.getTime() / 1000) * 1000
    ) / 60000
  );
}

const toM = (s) => {
  const [a, b] = s.split(":").map(Number);
  return a * 60 + b;
};

const pad = (n) => String(n).padStart(2, "0");

// keep minutes inside 0..1439
const mod1440 = (m) => ((Math.round(m) % 1440) + 1440) % 1440;

const fmtM = (m) => {
  m = mod1440(m);

  return (
    pad(Math.floor(m / 60)) +
    ":" +
    pad(m % 60)
  );
};

const inW = (t, a, b) =>
  a <= b
    ? t >= a && t < b
    : t >= a || t < b;

function status(key, t) {
  const r = CONFIG.people[key];

  if (inW(t, toM(r.wake), toM(r.bed))) {
    return "a";
  }

  if (inW(t, toM(r.wakeEarly), toM(r.wake))) {
    return "m";
  }

  return "s";
}

const label = (key, st) =>
  st === "a"
    ? "Awake"
    : st === "m"
      ? MAYBE[key]
      : "Asleep";

const dn = (s) => {
  const [a, b, c] = s.split("-").map(Number);
  return Date.UTC(a, b - 1, c) / 864e5;
};

const todayDn = (tz) => {
  const z = parts(tz);
  return Date.UTC(z.y, z.mo - 1, z.d) / 864e5;
};

// ======================================================
// WEATHER INFORMATION
// ======================================================

function weatherInfo(code, day) {
  if (code === 0) {
    return {
      icon: day ? "☀️" : "🌙",
      label: "Clear",
      kind: "clear"
    };
  }

  if (code === 1) {
    return {
      icon: day ? "🌤️" : "🌙",
      label: "Mostly clear",
      kind: "part"
    };
  }

  if (code === 2) {
    return {
      icon: "⛅",
      label: "Partly cloudy",
      kind: "part"
    };
  }

  if (code === 3) {
    return {
      icon: "☁️",
      label: "Cloudy",
      kind: "cloud"
    };
  }

  if (code === 45 || code === 48) {
    return {
      icon: "🌫️",
      label: "Fog",
      kind: "fog"
    };
  }

  if (code >= 51 && code <= 57) {
    return {
      icon: "🌦️",
      label: "Drizzle",
      kind: "rain"
    };
  }

  if (code >= 61 && code <= 67) {
    return {
      icon: "🌧️",
      label: "Rain",
      kind: "rain"
    };
  }

  if (code >= 71 && code <= 77) {
    return {
      icon: "❄️",
      label: "Snow",
      kind: "snow"
    };
  }

  if (code >= 80 && code <= 82) {
    return {
      icon: "🌧️",
      label: "Showers",
      kind: "rain"
    };
  }

  if (code === 85 || code === 86) {
    return {
      icon: "🌨️",
      label: "Snow showers",
      kind: "snow"
    };
  }

  if (code >= 95) {
    return {
      icon: "⛈️",
      label: "Thunderstorm",
      kind: "storm"
    };
  }

  return {
    icon: "☁️",
    label: "Cloudy",
    kind: "cloud"
  };
}

function weatherMini(key) {
  const w = WX[key];

  const city = key === "suyeon" ? "SYD" : "KAR";

  if (!w) {
    return `${city} —`;
  }

  const info = weatherInfo(w.code, w.day);

  return `${city} ${info.icon}${Math.round(w.t)}°`;
}

function weatherDetail(key) {
  const w = WX[key];

  if (!w) {
    return "Weather unavailable";
  }

  const info = weatherInfo(w.code, w.day);

  return (
    `${info.icon} ${Math.round(w.t)}° ${info.label}` +
    ` · H ${Math.round(w.hi)}° L ${Math.round(w.lo)}°`
  );
}

// ======================================================
// SKY: FOLLOWS THE REAL SUNRISE AND SUNSET
// ======================================================

function sunOf(key) {
  const w = WX[key];

  return w && w.sr != null && w.ss != null
    ? { sr: w.sr, ss: w.ss }
    : { sr: 360, ss: 1200 };
}

// t = minutes since that city's local midnight
function sky(key, t) {
  const { sr, ss } = sunOf(key);

  if (t >= sr - 45 && t < sr + 60) {
    return ["#ff9f7a", "#ffe1cc", false]; // dawn
  }

  if (t >= sr + 60 && t < ss - 90) {
    return ["#58a6ff", "#d6ecff", false]; // day
  }

  if (t >= ss - 90 && t < ss + 45) {
    return ["#ff7a59", "#3a3f7a", true]; // dusk
  }

  return ["#141a3a", "#2d3468", true]; // night
}

function mixHex(a, b, t) {
  return (
    "#" +
    [1, 3, 5]
      .map((i) =>
        Math.round(
          parseInt(a.substring(i, i + 2), 16) * (1 - t) +
          parseInt(b.substring(i, i + 2), 16) * t
        )
          .toString(16)
          .padStart(2, "0")
      )
      .join("")
  );
}

function skyFor(key, t) {
  const [c1, c2, dark] = sky(key, t);
  const w = WX[key];

  if (!w) {
    return [c1, c2, dark];
  }

  const kind = weatherInfo(w.code, w.day).kind;

  const amount = {
    part: 0.15,
    cloud: 0.4,
    fog: 0.5,
    rain: 0.5,
    snow: 0.4,
    storm: 0.6
  }[kind] || 0;

  return [
    mixHex(c1, "#7d8699", amount),
    mixHex(c2, "#7d8699", amount),
    dark
  ];
}

// ======================================================
// WHO IS WHO
// ======================================================

const param = (args.widgetParameter || "")
  .trim()
  .toLowerCase();

const meKey = CONFIG.people[param]
  ? param
  : CONFIG.me;

const youKey = Object.keys(CONFIG.people)
  .find((k) => k !== meKey);

const me = CONFIG.people[meKey];
const you = CONFIG.people[youKey];

const now = new Date();

const zy = parts(you.tz, now);
const zm = parts(me.tz, now);

const youMin = zy.h * 60 + zy.mi;
const meMin = zm.h * 60 + zm.mi;

const youSt = status(youKey, youMin);
const meSt = status(meKey, meMin);

// ======================================================
// COUNTDOWN
// ======================================================

const today = todayDn("Australia/Sydney");

const leftLeave = dn(CONFIG.leave) - today;

const leftMeet =
  dn(CONFIG.meet) -
  todayDn("Europe/Berlin");

const countdown =
  leftLeave > 0
    ? `Leaves in ${leftLeave}d`
    : leftLeave === 0
      ? "Gute Reise today"
      : `Reunion in ${leftMeet}d`;

const countdownLong =
  leftLeave > 0
    ? `Mika leaves Sydney in ${leftLeave} days`
    : leftLeave === 0
      ? "Mika flies today. Gute Reise"
      : `Reunion in ${leftMeet} days`;

// ======================================================
// BOTH AWAKE WINDOW
// ======================================================

function bothAwake() {
  const gap =
    off(me.tz, now) -
    off(you.tz, now);

  const ok = [];

  for (let i = 0; i < 96; i++) {
    const m = i * 15;

    ok.push(
      status(meKey, m) === "a" &&
      // FIXED: the other city's time must be wrapped into 0..1439
      status(youKey, mod1440(m - gap)) === "a"
    );
  }

  let runs = [];
  let st = -1;

  for (let i = 0; i <= 96; i++) {
    if (i < 96 && ok[i]) {
      if (st < 0) st = i;
    } else if (st >= 0) {
      runs.push([st, i]);
      st = -1;
    }
  }

  if (
    runs.length > 1 &&
    runs[0][0] === 0 &&
    runs[runs.length - 1][1] === 96
  ) {
    const l = runs.pop();
    runs[0] = [
      l[0],
      runs[0][1] + 96
    ];
  }

  if (!runs.length) return null;

  runs.sort(
    (a, b) =>
      (b[1] - b[0]) -
      (a[1] - a[0])
  );

  const [s, e] = runs[0];

  return {
    me: `${fmtM(s * 15)}–${fmtM(e * 15)}`,
    you: `${fmtM(s * 15 - gap)}–${fmtM(e * 15 - gap)}`
  };
}

// ======================================================
// STATIC WEATHER EFFECTS ON THE SKY GRAPHIC
// ======================================================

function drawWeatherEffect(ctx, key, w, hgt) {
  const data = WX[key];

  if (!data) return;

  const kind = weatherInfo(
    data.code,
    data.day
  ).kind;

  const x0 = w - 58;

  // Rain
  if (kind === "rain" || kind === "storm") {
    ctx.setStrokeColor(
      new Color("#ffffff", 0.8)
    );

    ctx.setLineWidth(1.5);

    for (let i = 0; i < 5; i++) {
      const x = x0 + i * 9;
      const y = 7 + (i % 2) * 5;

      const p = new Path();

      p.move(new Point(x, y));
      p.addLine(new Point(x - 4, y + 8));

      ctx.addPath(p);
      ctx.strokePath();
    }
  }

  // Snow
  if (kind === "snow") {
    ctx.setFillColor(
      new Color("#ffffff", 0.9)
    );

    for (let i = 0; i < 6; i++) {
      const x = x0 + (i % 3) * 11;
      const y = 6 + Math.floor(i / 3) * 13;
      const size = 3 + (i % 2);

      ctx.fillEllipse(
        new Rect(x, y, size, size)
      );
    }
  }

  // Fog
  if (kind === "fog") {
    ctx.setStrokeColor(
      new Color("#ffffff", 0.6)
    );

    ctx.setLineWidth(2);

    for (let i = 0; i < 3; i++) {
      const p = new Path();
      const y = 7 + i * 7;

      p.move(new Point(x0, y));
      p.addLine(new Point(x0 + 35, y));

      ctx.addPath(p);
      ctx.strokePath();
    }
  }

  // Clouds
  if (kind === "cloud" || kind === "part") {
    ctx.setFillColor(
      new Color("#ffffff", 0.5)
    );

    ctx.fillEllipse(
      new Rect(x0 + 3, 10, 15, 10)
    );

    ctx.fillEllipse(
      new Rect(x0 + 12, 5, 17, 15)
    );

    ctx.fillEllipse(
      new Rect(x0 + 23, 10, 14, 10)
    );
  }

  // Lightning
  if (kind === "storm") {
    ctx.setStrokeColor(
      new Color("#ffd23f")
    );

    ctx.setLineWidth(2);

    const p = new Path();

    p.move(new Point(x0 + 24, 18));
    p.addLine(new Point(x0 + 17, 27));
    p.addLine(new Point(x0 + 24, 26));
    p.addLine(new Point(x0 + 19, hgt - 5));

    ctx.addPath(p);
    ctx.strokePath();
  }
}

// ======================================================
// DRAWING: SUN / MOON FOLLOW THE REAL SUNRISE / SUNSET
// ======================================================

// t = minutes since that city's local midnight
function arcImage(
  t,
  c1,
  w = 300,
  hgt = 90,
  key = youKey
) {
  const ctx = new DrawContext();

  ctx.size = new Size(w, hgt);
  ctx.opaque = false;
  ctx.respectScreenScale = true;

  const { sr, ss } = sunOf(key);

  const sun = t >= sr && t < ss;

  // progress along the arc: sunrise->sunset by day, sunset->next sunrise by night
  const prog = sun
    ? (t - sr) / (ss - sr)
    : ((t - ss + 1440) % 1440) / (1440 - (ss - sr));

  const x0 = 14;
  const x1 = w - 14;
  const yb = hgt - 10;
  const yc = -hgt * 0.25;
  const xm = w / 2;

  const path = new Path();

  path.move(new Point(x0, yb));
  path.addQuadCurve(
    new Point(x1, yb),
    new Point(xm, yc)
  );

  ctx.addPath(path);

  ctx.setStrokeColor(
    new Color("#ffffff", 0.45)
  );

  ctx.setLineWidth(1.5);
  ctx.strokePath();

  const x =
    (1 - prog) ** 2 * x0 +
    2 * (1 - prog) * prog * xm +
    prog * prog * x1;

  const y =
    (1 - prog) ** 2 * yb +
    2 * (1 - prog) * prog * yc +
    prog * prog * yb;

  if (sun) {
    ctx.setFillColor(
      new Color("#ffd23f", 0.3)
    );

    ctx.fillEllipse(
      new Rect(x - 20, y - 20, 40, 40)
    );

    ctx.setFillColor(
      new Color("#ffd23f")
    );

    ctx.fillEllipse(
      new Rect(x - 12, y - 12, 24, 24)
    );

  } else {
    ctx.setFillColor(
      new Color("#f4f1ff")
    );

    ctx.fillEllipse(
      new Rect(x - 11, y - 11, 22, 22)
    );

    ctx.setFillColor(
      new Color(c1)
    );

    ctx.fillEllipse(
      new Rect(x - 5, y - 15, 20, 20)
    );
  }

  // Static weather details over the sky.
  drawWeatherEffect(
    ctx,
    key,
    w,
    hgt
  );

  return ctx.getImage();
}

// ======================================================
// CLOCK: LIVE TIMER ANCHORED AT THAT CITY'S MIDNIGHT
// ======================================================
// The timer counts up from the city's local midnight, so the elapsed
// time equals the time of day and keeps running between widget refreshes.
// In the first hour after midnight iOS shows only M:SS or MM:SS,
// so "00:" (or "00:0") is written in front of it.

function midnightOf(z) {
  return new Date(
    now.getTime() - ((z.h * 60 + z.mi) * 60 + z.s) * 1000
  );
}

function addClock(stack, z, size, color) {
  const font = Font.semiboldRoundedSystemFont(size);

  const timer = (parent) => {
    const d = parent.addDate(midnightOf(z));
    d.applyTimerStyle();
    d.font = font;
    d.textColor = color;
    d.lineLimit = 1;
    d.minimumScaleFactor = 0.5;
    d.leftAlignText();
    return d;
  };

  if (z.h === 0) {
    const row = stack.addStack();
    row.layoutHorizontally();
    row.centerAlignContent();
    row.spacing = 0;

    const pre = row.addText(z.mi < 10 ? "00:0" : "00:");
    pre.font = font;
    pre.textColor = color;

    timer(row);
    return row;
  }

  return timer(stack);
}

function txt(
  stack,
  s,
  font,
  color,
  opacity = 1
) {
  const t = stack.addText(s);

  t.font = font;
  t.textColor = color;
  t.textOpacity = opacity;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.7;

  return t;
}

// ======================================================
// BUILD WIDGET
// ======================================================

const family = config.widgetFamily || "medium";

const w = new ListWidget();

if (CONFIG.appUrl) {
  w.url = CONFIG.appUrl;
}

// Ask iOS to refresh when the clock format changes:
// at the next full hour, and at minute 10 after midnight. Otherwise in 15 minutes.
function secsToFormatChange(z) {
  const toHour = (60 - z.mi) * 60 - z.s;

  if (z.h === 0 && z.mi < 10) {
    return Math.min(toHour, (10 - z.mi) * 60 - z.s);
  }

  return toHour;
}

const refreshIn = Math.min(
  15 * 60,
  secsToFormatChange(zy) + 5,
  secsToFormatChange(zm) + 5
);

w.refreshAfterDate = new Date(
  now.getTime() + refreshIn * 1000
);

// ------------------------------------------------------
// LOCK SCREEN: INLINE
// (one line of text only, so it can't hold a live timer)
// ------------------------------------------------------

if (family === "accessoryInline") {
  const wx = WX[youKey];

  const weather = wx
    ? `${weatherInfo(wx.code, wx.day).icon} ${Math.round(wx.t)}°`
    : "";

  w.addText(
    `${you.name} ${fmtM(youMin)} ${weather} · ${label(youKey, youSt).toLowerCase()}`
  );

// ------------------------------------------------------
// LOCK SCREEN: CIRCULAR
// ------------------------------------------------------

} else if (family === "accessoryCircular") {
  w.addAccessoryWidgetBackground = true;

  const s = w.addStack();

  s.layoutVertically();
  s.centerAlignContent();

  const wx = WX[youKey];

  const weather = wx
    ? `${weatherInfo(wx.code, wx.day).icon} ${Math.round(wx.t)}°`
    : "—";

  txt(
    s,
    you.name,
    Font.mediumSystemFont(10),
    Color.white()
  );

  addClock(
    s,
    zy,
    13,
    Color.white()
  );

  txt(
    s,
    weather,
    Font.systemFont(9),
    Color.white(),
    0.9
  );

// ------------------------------------------------------
// LOCK SCREEN: RECTANGULAR
// ------------------------------------------------------

} else if (family === "accessoryRectangular") {

  const wx = WX[youKey];

  const weather = wx
    ? `${weatherInfo(wx.code, wx.day).icon} ${Math.round(wx.t)}°`
    : "Weather unavailable";

  const head = w.addStack();

  head.layoutHorizontally();
  head.centerAlignContent();
  head.spacing = 0;

  txt(
    head,
    `${you.name} · `,
    Font.semiboldRoundedSystemFont(15),
    Color.white()
  );

  addClock(
    head,
    zy,
    15,
    Color.white()
  );

  txt(
    w,
    `${label(youKey, youSt)} · ${weather}`,
    Font.systemFont(13),
    Color.white(),
    0.85
  );

  txt(
    w,
    countdown,
    Font.systemFont(13),
    Color.white(),
    0.85
  );

// ------------------------------------------------------
// HOME SCREEN: SMALL / MEDIUM
// ------------------------------------------------------

} else {
  const [c1, c2, dark] = skyFor(
    youKey,
    youMin
  );

  const ink = dark
    ? Color.white()
    : new Color("#15131c");

  const g = new LinearGradient();

  g.colors = [
    new Color(c1),
    new Color(c2)
  ];

  g.locations = [0, 1];

  w.backgroundGradient = g;

  w.setPadding(12, 14, 12, 14);

  // ----------------------------------------------------
  // SMALL WIDGET
  // ----------------------------------------------------

  if (family === "small") {

    w.addImage(
      arcImage(
        youMin,
        c1,
        300,
        52,
        youKey
      )
    ).centerAlignImage();

    w.addSpacer(1);

    txt(
      w,
      `${you.name} in ${you.city}`,
      Font.semiboldSystemFont(13),
      ink
    );

    addClock(
      w,
      zy,
      30,
      ink
    );

    txt(
      w,
      label(youKey, youSt),
      Font.mediumSystemFont(12),
      ink,
      0.85
    );

    // Both cities' weather.
    txt(
      w,
      `${weatherMini(youKey)} · ${weatherMini(meKey)}`,
      Font.systemFont(8),
      ink,
      0.9
    );

    w.addSpacer();

    txt(
      w,
      countdown,
      Font.systemFont(11),
      ink,
      0.75
    );

  // ----------------------------------------------------
  // MEDIUM WIDGET
  // ----------------------------------------------------

  } else {

    const row = w.addStack();

    row.layoutHorizontally();

    // Left: other person's city.
    const left = row.addStack();

    left.layoutVertically();

    left.addImage(
      arcImage(
        youMin,
        c1,
        300,
        56,
        youKey
      )
    );

    txt(
      left,
      `${you.name} in ${you.city}`,
      Font.semiboldSystemFont(14),
      ink
    );

    addClock(
      left,
      zy,
      34,
      ink
    );

    txt(
      left,
      label(youKey, youSt),
      Font.mediumSystemFont(12),
      ink,
      0.85
    );

    txt(
      left,
      weatherDetail(youKey),
      Font.systemFont(9),
      ink,
      0.9
    );

    // Right: this phone's city.
    row.addSpacer(12);

    const right = row.addStack();

    right.layoutVertically();

    right.addSpacer(4);

    txt(
      right,
      me.name,
      Font.semiboldSystemFont(13),
      ink
    );

    addClock(
      right,
      zm,
      14,
      ink
    );

    txt(
      right,
      label(meKey, meSt),
      Font.systemFont(12),
      ink,
      0.8
    );

    txt(
      right,
      weatherDetail(meKey),
      Font.systemFont(9),
      ink,
      0.9
    );

    right.addSpacer(8);

    const both = bothAwake();

    txt(
      right,
      "Both awake",
      Font.semiboldSystemFont(12),
      ink,
      0.8
    );

    txt(
      right,
      both ? both.me : "not today",
      Font.semiboldRoundedSystemFont(14),
      ink
    );

    if (both) {
      txt(
        right,
        `${both.you} ${you.city}`,
        Font.systemFont(10),
        ink,
        0.75
      );
    }

    right.addSpacer();

    txt(
      right,
      countdownLong,
      Font.systemFont(10),
      ink,
      0.75
    );
  }
}

// ======================================================
// PRESENT WIDGET
// ======================================================

if (
  config.runsInWidget ||
  config.runsInAccessoryWidget
) {
  Script.setWidget(w);

} else {
  await w.presentMedium();
}

Script.complete();
