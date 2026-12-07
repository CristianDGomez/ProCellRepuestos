"use strict";
// ProCellRepuestos - servidor local (sin dependencias externas)
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const BACKUP_DIR = path.join(ROOT, "backups");
const DB_FILE = path.join(DATA_DIR, "db.json");
const ROLES = ["ADMIN", "VENDEDOR", "DEPOSITO", "SOCIO"];

const PERMS = {
  sale: ["ADMIN", "VENDEDOR"],
  entry: ["ADMIN", "DEPOSITO"],
  adjust: ["ADMIN", "DEPOSITO"],
  productSave: ["ADMIN"],
  productDelete: ["ADMIN"],
  settings: ["ADMIN"],
  fx: ["ADMIN"],
  userAdd: ["ADMIN"],
  userDelete: ["ADMIN"],
  importRows: ["ADMIN"],
  clearAll: ["ADMIN"],
  clearHistory: ["ADMIN"]
};

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8"
};

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

/* ---------- utilidades ---------- */
const uid = () => crypto.randomUUID();
const round2 = n => Math.round(n * 100) / 100;
const nowDate = () => new Date().toLocaleDateString("es-AR");
const nowTime = () => new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
const str = (v, max = 200) => String(v ?? "").trim().slice(0, max);
const num = (v, d = 0) => {
  const n = parseFloat(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : d;
};
const int = (v, d = 0) => Math.round(num(v, d));
const fail = msg => ({ error: msg });

/* ---------- base de datos (archivo JSON) ---------- */
function defaultDB() {
  return {
    rev: 1,
    settings: {
      fx: 1200, freightPct: 0, insurancePct: 0, otherPct: 0, defaultMargin: 40,
      formula: "venta", roundTo: 100, storeName: "ProCellRepuestos",
      remitoPrefix: "R", nextRemito: 1, paperMm: 80
    },
    users: [
      { id: uid(), name: "Administrador", user: "admin", pin: "1234", role: "ADMIN" },
      { id: uid(), name: "Vendedor", user: "vendedor", pin: "1111", role: "VENDEDOR" },
      { id: uid(), name: "Depósito", user: "deposito", pin: "2222", role: "DEPOSITO" },
      { id: uid(), name: "Socio", user: "socio", pin: "3333", role: "SOCIO" }
    ],
    products: [],
    movements: [],
    remitos: []
  };
}

function writeFileDB(d) {
  const tmp = DB_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(d, null, 2), "utf8");
  fs.renameSync(tmp, DB_FILE);
}

function readDB() {
  if (!fs.existsSync(DB_FILE)) {
    const d = defaultDB();
    writeFileDB(d);
    return d;
  }
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
}

let db = readDB();

function commit() {
  db.rev = (db.rev || 0) + 1;
  writeFileDB(db);
}

// Copia de seguridad diaria (se sobrescribe cada 30 min durante el día; se guardan 90 días)
function backup() {
  try {
    if (!fs.existsSync(DB_FILE)) return;
    const day = new Date().toISOString().slice(0, 10);
    fs.copyFileSync(DB_FILE, path.join(BACKUP_DIR, `db-${day}.json`));
    const files = fs.readdirSync(BACKUP_DIR)
      .filter(f => /^db-\d{4}-\d{2}-\d{2}\.json$/.test(f))
      .sort();
    files.slice(0, Math.max(0, files.length - 90))
      .forEach(f => fs.unlinkSync(path.join(BACKUP_DIR, f)));
  } catch (e) {
    console.error("Backup falló:", e.message);
  }
}

/* ---------- precios (la misma fórmula que el cliente) ---------- */
function costPuesto(p) {
  const pct = (Number(p.freightPct) || 0) + (Number(p.insurancePct) || 0) + (Number(p.otherPct) || 0);
  return (Number(p.costUSD) || 0) * (1 + pct / 100);
}
function priceUSD(p) {
  const c = costPuesto(p);
  const m = Math.max(0, Number(p.marginPct) || 0);
  if (db.settings.formula === "costo") return c * (1 + m / 100);
  return c / (1 - Math.min(m, 95) / 100);
}
function priceARS(p) {
  const raw = priceUSD(p) * (Number(db.settings.fx) || 1200);
  const r = Number(db.settings.roundTo) || 1;
  return r > 1 ? Math.ceil(raw / r) * r : Math.round(raw);
}

/* ---------- vistas según rol (los costos nunca salen del servidor salvo para ADMIN) ---------- */
function productView(p, role) {
  const pub = {
    id: p.id, sku: p.sku, barcode: p.barcode || "", name: p.name, category: p.category,
    stock: p.stock, minStock: p.minStock,
    priceUSD: round2(priceUSD(p)), priceARS: priceARS(p)
  };
  if (role !== "ADMIN") return pub;
  return { ...p, ...pub, costPuestoUSD: round2(costPuesto(p)) };
}

function movementView(m, role) {
  if (role === "ADMIN") return m;
  if (m.type === "IN") {
    const { unitUSD, totalUSD, totalARS, ...rest } = m;
    return rest;
  }
  return m;
}

function stateFor(user) {
  const admin = user.role === "ADMIN";
  const s = db.settings;
  const settings = admin
    ? { ...s }
    : { fx: s.fx, roundTo: s.roundTo, formula: s.formula, storeName: s.storeName, remitoPrefix: s.remitoPrefix, paperMm: s.paperMm };
  const history = user.role !== "SOCIO";
  return {
    rev: db.rev,
    me: { id: user.id, name: user.name, role: user.role },
    settings,
    products: db.products.map(p => productView(p, user.role)),
    users: admin ? db.users.map(u => ({ id: u.id, name: u.name, user: u.user, role: u.role })) : [],
    movements: history ? db.movements.map(m => movementView(m, user.role)) : [],
    remitos: history ? db.remitos : []
  };
}

/* ---------- operaciones (toda escritura pasa por acá) ---------- */
function addMovement(m) {
  db.movements.unshift({
    id: uid(), ts: Date.now(), date: nowDate(), time: nowTime(),
    remito: "", fx: db.settings.fx, note: "", ...m
  });
}

function productFields(d, sku, barcode, name) {
  const s = db.settings;
  return {
    sku, barcode, name,
    category: str(d.category, 80) || "General",
    stock: Math.max(0, int(d.stock, 0)),
    minStock: Math.max(0, int(d.minStock, 2)),
    costUSD: Math.max(0, num(d.costUSD, 0)),
    freightPct: Math.max(0, num(d.freightPct, s.freightPct)),
    insurancePct: Math.max(0, num(d.insurancePct, s.insurancePct)),
    otherPct: Math.max(0, num(d.otherPct, s.otherPct)),
    marginPct: Math.max(0, num(d.marginPct, s.defaultMargin)),
    competitorARS: Math.max(0, num(d.competitorARS, 0))
  };
}

function doSale(op, user) {
  const items = Array.isArray(op.items) ? op.items : [];
  if (!items.length) return fail("El carrito está vacío");

  const need = {};
  for (const it of items) {
    if (it.svc) {
      if (!str(it.desc) || !(num(it.price) > 0)) return fail("Servicio inválido: revisá descripción y precio");
      continue;
    }
    const p = db.products.find(x => x.sku === String(it.sku));
    if (!p) return fail(`Producto no encontrado: ${str(it.sku)}`);
    const q = int(it.qty, 0);
    if (q <= 0) return fail("Cantidad inválida");
    need[p.sku] = (need[p.sku] || 0) + q;
    if (need[p.sku] > p.stock) return fail(`Sin stock suficiente: ${p.name} (quedan ${p.stock})`);
  }

  const s = db.settings;
  const number = `${s.remitoPrefix}-${String(s.nextRemito).padStart(5, "0")}`;
  const client = str(op.client, 120) || "Consumidor final";
  const payment = str(op.payment, 60) || "Efectivo ARS";

  const rItems = items.map(it => {
    if (it.svc) {
      const price = Math.round(num(it.price));
      const qty = Math.max(1, int(it.qty, 1));
      return { svc: true, sku: "SERVICIO", name: str(it.desc, 120), qty, unitUSD: 0, unitARS: price, subUSD: 0, subARS: price * qty };
    }
    const p = db.products.find(x => x.sku === String(it.sku));
    const qty = int(it.qty, 1);
    const u = priceUSD(p);
    const a = priceARS(p);
    return { sku: p.sku, name: p.name, qty, unitUSD: u, unitARS: a, subUSD: u * qty, subARS: a * qty };
  });

  for (const it of rItems) {
    if (it.svc) {
      addMovement({ type: "SRV", remito: number, sku: "SERVICIO", name: it.name, delta: 0, unitUSD: 0, totalUSD: 0, totalARS: it.subARS, note: client, user: user.name });
      continue;
    }
    const p = db.products.find(x => x.sku === it.sku);
    p.stock -= it.qty;
    addMovement({ type: "OUT", remito: number, sku: p.sku, name: p.name, delta: -it.qty, unitUSD: it.unitUSD, totalUSD: it.subUSD, totalARS: it.subARS, note: client, user: user.name });
  }

  const remito = {
    id: uid(), number,
    date: nowDate(), time: nowTime(),
    user: user.name, client, payment, fx: s.fx,
    items: rItems,
    totalUSD: rItems.reduce((a, i) => a + i.subUSD, 0),
    totalARS: rItems.reduce((a, i) => a + i.subARS, 0)
  };
  db.remitos.unshift(remito);
  s.nextRemito += 1;
  return { remito };
}

function runOp(type, op, user) {
  if (!PERMS[type]) return fail("Operación desconocida");
  if (!PERMS[type].includes(user.role)) return fail("Tu rol no permite esta acción");

  switch (type) {
    case "sale":
      return doSale(op, user);

    case "entry": {
      const p = db.products.find(x => x.id === op.productId);
      if (!p) return fail("Producto no encontrado");
      const qty = int(op.qty, 0);
      if (qty <= 0) return fail("Cantidad inválida");
      if (user.role === "ADMIN" && num(op.cost) > 0) p.costUSD = num(op.cost);
      p.stock += qty;
      const unit = p.costUSD;
      addMovement({ type: "IN", sku: p.sku, name: p.name, delta: qty, unitUSD: unit, totalUSD: unit * qty, totalARS: unit * qty * db.settings.fx, note: str(op.note, 120) || "Ingreso de mercadería", user: user.name });
      return {};
    }

    case "adjust": {
      const p = db.products.find(x => x.id === op.productId);
      const d = int(op.delta, 0);
      if (!p || !d) return fail("Ajuste inválido");
      if (p.stock + d < 0) return fail("El stock no puede quedar negativo");
      p.stock += d;
      addMovement({ type: "AJ", sku: p.sku, name: p.name, delta: d, unitUSD: 0, totalUSD: 0, totalARS: 0, note: "Ajuste manual de stock", user: user.name });
      return {};
    }

    case "productSave": {
      const d = op.data || {};
      const sku = str(d.sku, 40).toUpperCase();
      const name = str(d.name, 160);
      const barcode = str(d.barcode, 64);
      if (!sku || !name) return fail("Falta SKU o nombre");
      const existing = op.id ? db.products.find(x => x.id === op.id) : null;
      if (db.products.some(x => x.sku === sku && x !== existing)) return fail("Ya existe un producto con ese SKU");
      if (barcode && db.products.some(x => x.barcode === barcode && x !== existing)) return fail("Ese código de barras ya está asignado");
      const data = productFields(d, sku, barcode, name);
      if (existing) Object.assign(existing, data);
      else db.products.push({ id: uid(), ...data });
      return {};
    }

    case "productDelete": {
      const before = db.products.length;
      db.products = db.products.filter(x => x.id !== op.id);
      if (db.products.length === before) return fail("Producto no encontrado");
      return {};
    }

    case "settings": {
      const d = op.data || {};
      const s = db.settings;
      s.freightPct = Math.max(0, num(d.freightPct, s.freightPct));
      s.insurancePct = Math.max(0, num(d.insurancePct, s.insurancePct));
      s.otherPct = Math.max(0, num(d.otherPct, s.otherPct));
      s.defaultMargin = Math.max(0, num(d.defaultMargin, s.defaultMargin));
      s.formula = d.formula === "costo" ? "costo" : "venta";
      const r = int(d.roundTo, s.roundTo);
      s.roundTo = [1, 10, 100, 1000].includes(r) ? r : s.roundTo;
      s.paperMm = int(d.paperMm, 80) === 58 ? 58 : 80;
      s.storeName = str(d.storeName, 80) || "ProCellRepuestos";
      s.remitoPrefix = (str(d.remitoPrefix, 4) || "R").toUpperCase();
      return {};
    }

    case "fx": {
      const v = num(op.value, 0);
      if (v <= 0) return fail("Cotización inválida");
      db.settings.fx = v;
      return {};
    }

    case "userAdd": {
      const name = str(op.name, 80);
      const uname = str(op.user, 30).toLowerCase();
      const pin = str(op.pin, 6);
      if (!name || !uname) return fail("Falta nombre o usuario");
      if (!/^\d{4,6}$/.test(pin)) return fail("El PIN debe tener entre 4 y 6 números");
      if (!ROLES.includes(op.role)) return fail("Rol inválido");
      if (db.users.some(u => u.user === uname)) return fail("Ese nombre de usuario ya existe");
      db.users.push({ id: uid(), name, user: uname, pin, role: op.role });
      return {};
    }

    case "userDelete": {
      const u = db.users.find(x => x.id === op.id);
      if (!u) return fail("Usuario no encontrado");
      if (u.id === user.id) return fail("No podés quitarte a vos mismo");
      if (u.role === "ADMIN" && db.users.filter(x => x.role === "ADMIN").length <= 1) {
        return fail("Tiene que quedar al menos un administrador");
      }
      db.users = db.users.filter(x => x.id !== u.id);
      for (const [t, uidv] of sessions) if (uidv === u.id) sessions.delete(t);
      return {};
    }

    case "importRows": {
      const rows = Array.isArray(op.rows) ? op.rows.slice(0, 20000) : [];
      let added = 0, updated = 0, errors = 0;
      for (const d of rows) {
        const sku = str(d.sku, 40).toUpperCase();
        const name = str(d.name, 160);
        const barcode = str(d.barcode, 64);
        if (!sku || !name) { errors++; continue; }
        const existing = db.products.find(x => x.sku === sku);
        if (barcode && db.products.some(x => x.barcode === barcode && x !== existing)) { errors++; continue; }
        const data = productFields(d, sku, barcode, name);
        if (existing) { Object.assign(existing, data); updated++; }
        else { db.products.push({ id: uid(), ...data }); added++; }
      }
      return { added, updated, errors };
    }

    case "clearAll":
      db.products = [];
      db.movements = [];
      db.remitos = [];
      db.settings.nextRemito = 1;
      return {};

    case "clearHistory":
      db.movements = [];
      db.remitos = [];
      return {};
  }
  return fail("Operación desconocida");
}

/* ---------- sesiones y HTTP ---------- */
const sessions = new Map(); // token -> userId

function currentUser(req) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  const userId = sessions.get(token);
  if (!userId) return null;
  return db.users.find(u => u.id === userId) || null;
}

function send(res, status, body, type = "application/json; charset=utf-8") {
  const data = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", c => {
      size += c.length;
      if (size > 5e6) { reject(new Error("Datos demasiado grandes")); req.destroy(); }
      else chunks.push(c);
    });
    req.on("end", () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}); }
      catch { reject(new Error("Datos inválidos")); }
    });
    req.on("error", reject);
  });
}

function serveStatic(req, res) {
  let rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (rel === "/") rel = "/index.html";
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, "Prohibido", "text/plain; charset=utf-8");
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, "No encontrado", "text/plain; charset=utf-8");
    send(res, 200, data, MIME[path.extname(file)] || "application/octet-stream");
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  try {
    if (req.method === "GET" && url.pathname === "/api/users") {
      return send(res, 200, db.users.map(u => ({ id: u.id, name: u.name })));
    }

    if (req.method === "POST" && url.pathname === "/api/login") {
      const body = await readBody(req);
      const u = db.users.find(x => x.id === body.id);
      if (!u || u.pin !== str(body.pin, 10)) return send(res, 401, { error: "PIN incorrecto" });
      const token = crypto.randomBytes(24).toString("hex");
      sessions.set(token, u.id);
      return send(res, 200, { token, state: stateFor(u) });
    }

    if (url.pathname.startsWith("/api/")) {
      const user = currentUser(req);
      if (!user) return send(res, 401, { error: "Sesión vencida. Volvé a ingresar." });

      if (req.method === "GET" && url.pathname === "/api/state") {
        const since = url.searchParams.get("rev");
        if (since !== null && Number(since) === db.rev) return send(res, 200, { unchanged: true, rev: db.rev });
        return send(res, 200, stateFor(user));
      }

      if (req.method === "POST" && url.pathname === "/api/op") {
        const body = await readBody(req);
        const result = runOp(String(body.type || ""), body, user);
        if (result.error) return send(res, 400, { error: result.error });
        commit();
        return send(res, 200, { ok: true, rev: db.rev, ...result });
      }

      return send(res, 404, { error: "No existe" });
    }

    if (req.method !== "GET") return send(res, 405, "No permitido", "text/plain; charset=utf-8");
    return serveStatic(req, res);
  } catch (e) {
    console.error(e);
    send(res, 500, { error: "Error del servidor: " + e.message });
  }
});

backup();
setInterval(backup, 30 * 60 * 1000);

server.listen(PORT, HOST, () => {
  console.log("");
  console.log("ProCellRepuestos está activo.");
  console.log(`  En esta PC:          http://localhost:${PORT}`);
  console.log(`  Desde la red WiFi:   http://<IP-de-la-PC>:${PORT}`);
  console.log(`  Desde Tailscale:     http://<IP-Tailscale>:${PORT}`);
  console.log("");
  console.log("No cierres esta ventana mientras quieras usar el sistema.");
});
