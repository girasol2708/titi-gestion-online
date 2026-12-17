/**
 * Titi Formental - Gestión (Maqueta)
 * Maqueta interna: datos guardados solo en este navegador (localStorage).
 * Sin dependencias externas. Sin backend.
 */
(() => {
  'use strict';

  // --------------------------------------------------
  // CONSTANTES Y UTILIDADES
  // --------------------------------------------------
  const STORAGE_KEY = 'titi_gestion_maqueta_v1';

  const BUSINESS = {
    name: 'Peluquería Titi Formental Unisex',
    address: 'Asunción, Ciudad Nueva 1222, Paraguay',
    whatsapp: '+595 991 534837',
    whatsappNumber: '595991534837',
    mapUrl: 'https://www.google.com/maps/search/?api=1&query=Peluquer%C3%ADa+Titi+Formental+Unisex%2C+Asunci%C3%B3n%2C+Ciudad+Nueva%2C+1222'
  };

  function uid(prefix) {
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function barberDisplayName(b) {
    if (!b) return 'Sin nombre';
    const fn = String(b.firstName || '').trim();
    const ln = String(b.lastName || '').trim();
    const full = (fn + ' ' + ln).trim();
    return full || String(b.name || '').trim() || 'Sin nombre';
  }

  function barberInitials(b) {
    const name = barberDisplayName(b);
    const parts = name.split(/\s+/).filter(Boolean);
    const a = parts[0] ? parts[0][0] : 'U';
    const b2 = parts.length > 1 ? parts[parts.length - 1][0] : '';
    return (a + b2).toUpperCase();
  }

  function syncBarberName(b) {
    b.name = barberDisplayName(b);
    return b;
  }

  function migrateData(data) {
    if (!data || typeof data !== 'object') return data;
    if (Array.isArray(data.barbers)) {
      data.barbers = data.barbers.map((b) => {
        const n = Object.assign({}, b);
        if (!n.firstName && n.name) {
          const parts = String(n.name).trim().split(/\s+/).filter(Boolean);
          n.firstName = parts.shift() || '';
          n.lastName = parts.join(' ');
        }
        if (n.firstName === undefined) n.firstName = '';
        if (n.lastName === undefined) n.lastName = '';
        if (n.phone === undefined) n.phone = '';
        if (n.email === undefined) n.email = '';
        if (n.photo === undefined) n.photo = '';
        syncBarberName(n);
        return n;
      });
    }
    if (!Array.isArray(data.records)) data.records = [];
    if (!Array.isArray(data.services)) data.services = [];
    if (!Array.isArray(data.plans)) data.plans = [];
    if (!data.settings) data.settings = { business: Object.assign({}, BUSINESS) };

    // Migración: servicios sin porcentaje individual -> derivar de tipo/config antigua o 50/50
    const oldNormal = data.settings && data.settings.normal ? data.settings.normal : { barberPct: 50, shopPct: 50 };
    const oldDiff = data.settings && data.settings.diferencial ? data.settings.diferencial : { barberPct: 40, shopPct: 60 };
    data.services = data.services.map((svc) => {
      const n = Object.assign({}, svc);
      if (n.barberPct === undefined || n.barberPct === null || n.barberPct === '') {
        const src = n.type === 'diferencial' ? oldDiff : oldNormal;
        n.barberPct = Number(src.barberPct);
        n.shopPct = Number(src.shopPct);
      }
      n.barberPct = clampPercent(n.barberPct);
      n.shopPct = 100 - n.barberPct;
      n.price = Math.round(Number(n.price) || 0);
      // duración y tipo ya no se usan, pero no estorban si quedan
      return n;
    });

    // Migración de registros antiguos (con serviceType / sin porcentajes nuevos)
    data.records = data.records.map((r) => {
      const n = Object.assign({}, r);
      if (n.barberPct === undefined || n.barberPct === null) {
        const pct = n.serviceType === 'diferencial' ? oldDiff : oldNormal;
        n.barberPct = Number(pct.barberPct);
        n.shopPct = Number(pct.shopPct);
      }
      n.barberPct = clampPercent(n.barberPct);
      n.shopPct = 100 - n.barberPct;
      const total = Number(n.price) || 0;
      n.barberAmount = Math.round(total * (n.barberPct / 100));
      n.shopAmount = total - n.barberAmount;

      // Forma de pago: los registros viejos se toman como efectivo
      const pay = String(n.paymentMethod || n.payMethod || '').toLowerCase();
      n.paymentMethod = pay.indexOf('transf') === 0 ? 'transferencia' : 'efectivo';
      // Nombre del cliente (solo tiene sentido en transferencias)
      if (n.clientFirst === undefined) n.clientFirst = n.payerFirst || '';
      if (n.clientLast === undefined) n.clientLast = n.payerLast || '';
      if (!n.clientFirst && !n.clientLast && n.payerName) {
        const parts = String(n.payerName).trim().split(/\s+/).filter(Boolean);
        n.clientFirst = parts.shift() || '';
        n.clientLast = parts.join(' ');
      }
      n.clientFirst = String(n.clientFirst || '');
      n.clientLast = String(n.clientLast || '');
      if (n.paymentMethod !== 'transferencia') { n.clientFirst = ''; n.clientLast = ''; }
      delete n.payMethod;
      delete n.payerName;
      delete n.payerFirst;
      delete n.payerLast;
      delete n.transferStatus;
      return n;
    });

    // Cierres viejos: sin desglose de efectivo/transferencia ni por barbero
    if (Array.isArray(data.closures)) {
      data.closures = data.closures.map((c) => {
        const n = Object.assign({}, c);
        if (n.cash === undefined) n.cash = null;
        if (n.transfer === undefined) n.transfer = null;
        if (!Array.isArray(n.byBarber)) n.byBarber = [];
        return n;
      });
    }

    if (!data.settings.business) data.settings.business = Object.assign({}, BUSINESS);
    return data;
  }

  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function nowISO() {
    return new Date().toISOString();
  }

  function toDate(iso) {
    return new Date(iso);
  }

  function startOfDay(d) {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  }

  function endOfDay(d) {
    const x = new Date(d);
    x.setHours(23, 59, 59, 999);
    return x;
  }

  // Semana: domingo a sábado (el corte/pago se hace el sábado)
  function startOfWeek(d) {
    const x = startOfDay(d);
    const day = x.getDay(); // 0 dom, 1 lun...
    const diff = -day; // domingo = inicio
    x.setDate(x.getDate() + diff);
    return x;
  }

  function endOfWeek(d) {
    const s = startOfWeek(d);
    const e = endOfDay(s);
    e.setDate(e.getDate() + 6); // sábado
    return e;
  }

  function startOfMonth(d) {
    return new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
  }
  function endOfMonth(d) {
    return new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
  }
  function startOfQuarter(d) {
    const q = Math.floor(d.getMonth() / 3) * 3;
    return new Date(d.getFullYear(), q, 1, 0, 0, 0, 0);
  }
  function endOfQuarter(d) {
    const q = Math.floor(d.getMonth() / 3) * 3;
    return new Date(d.getFullYear(), q + 3, 0, 23, 59, 59, 999);
  }
  function startOfSemester(d) {
    const s = d.getMonth() < 6 ? 0 : 6;
    return new Date(d.getFullYear(), s, 1, 0, 0, 0, 0);
  }
  function endOfSemester(d) {
    const s = d.getMonth() < 6 ? 0 : 6;
    return new Date(d.getFullYear(), s + 6, 0, 23, 59, 59, 999);
  }
  function startOfYear(d) {
    return new Date(d.getFullYear(), 0, 1, 0, 0, 0, 0);
  }
  function endOfYear(d) {
    return new Date(d.getFullYear(), 11, 31, 23, 59, 59, 999);
  }

  function getPeriodRange(period, refDate) {
    const d = refDate ? new Date(refDate) : new Date();
    switch (period) {
      case 'day': return { start: startOfDay(d), end: endOfDay(d) };
      case 'week': return { start: startOfWeek(d), end: endOfWeek(d) };
      case 'month': return { start: startOfMonth(d), end: endOfMonth(d) };
      case 'quarter': return { start: startOfQuarter(d), end: endOfQuarter(d) };
      case 'semester': return { start: startOfSemester(d), end: endOfSemester(d) };
      case 'year': return { start: startOfYear(d), end: endOfYear(d) };
      case 'all': return { start: new Date(2000, 0, 1), end: new Date(2100, 0, 1) };
      default: return { start: startOfWeek(d), end: endOfWeek(d) };
    }
  }

  function inRange(iso, start, end) {
    const t = toDate(iso).getTime();
    return t >= start.getTime() && t <= end.getTime();
  }

  function formatMoney(amount) {
    const n = Number(amount) || 0;
    const rounded = Math.round(n);
    const s = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return '₲ ' + (rounded < 0 ? '-' : '') + s;
  }

  function paymentLabel(record) {
    return record && record.paymentMethod === 'transferencia' ? 'Transferencia' : 'Efectivo';
  }

  function paymentPill(record) {
    const isTransfer = record && record.paymentMethod === 'transferencia';
    return el('span', {
      className: 'status-pill ' + (isTransfer ? 'status-pending' : 'status-cash'),
      text: isTransfer ? 'Transferencia' : 'Efectivo'
    });
  }

  function clientDisplayName(record) {
    if (!record || record.paymentMethod !== 'transferencia') return '';
    const name = [record.clientFirst, record.clientLast].filter(Boolean).join(' ').trim();
    return name;
  }

  function formatDateTime(iso) {
    const d = toDate(iso);
    return d.toLocaleString('es-PY', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function formatDate(isoOrDate) {
    const d = typeof isoOrDate === 'string' ? toDate(isoOrDate) : isoOrDate;
    return d.toLocaleDateString('es-PY', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  function formatShortDate(d) {
    return d.toLocaleDateString('es-PY', { day: '2-digit', month: '2-digit' });
  }

  function escapeText(str) {
    return String(str == null ? '' : str);
  }

  function clampPercent(n) {
    const v = Number(n);
    if (Number.isNaN(v)) return 0;
    return Math.min(100, Math.max(0, Math.round(v)));
  }

  function isSaturday(d) {
    return d.getDay() === 6;
  }

  function $(id) { return document.getElementById(id); }

  function clearEl(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach((key) => {
        const val = attrs[key];
        if (key === 'className') node.className = val;
        else if (key === 'text') node.textContent = val;
        else if (key === 'attrs') {
          Object.keys(val).forEach((a) => node.setAttribute(a, val[a]));
        } else if (key === 'dataset') {
          Object.keys(val).forEach((d) => { node.dataset[d] = val[d]; });
        } else if (key === 'onClick') {
          node.addEventListener('click', val);
        } else if (key === 'onChange') {
          node.addEventListener('change', val);
        } else if (key === 'disabled') {
          node.disabled = !!val;
        } else if (key === 'type') {
          node.type = val;
        } else if (key === 'value') {
          node.value = val;
        } else if (key === 'checked') {
          node.checked = !!val;
        } else if (key === 'id') {
          node.id = val;
        } else {
          node.setAttribute(key, val);
        }
      });
    }
    if (children) {
      children.forEach((child) => {
        if (child == null) return;
        if (typeof child === 'string') node.appendChild(document.createTextNode(child));
        else node.appendChild(child);
      });
    }
    return node;
  }

  function toast(message, type) {
    const container = $('toast-container');
    const t = el('div', { className: 'toast ' + (type === 'error' ? 'toast-error' : type === 'warn' ? 'toast-warn' : 'toast-success') });
    t.textContent = message;
    container.appendChild(t);
    setTimeout(() => {
      t.style.opacity = '0';
      t.style.transform = 'translateY(6px)';
      setTimeout(() => { if (t.parentNode) t.parentNode.removeChild(t); }, 200);
    }, 2800);
  }
  // --------------------------------------------------
  // DATOS: SEMILLA Y PERSISTENCIA (no se usa en online, se mantiene por compat)
  // --------------------------------------------------
  function buildSeedData() {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10, 30, 0);
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 15, 10, 0);
    const twoDaysAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 2, 11, 45, 0);

    const barbers = [
      { id: 'b_titi', firstName: 'Adalberto', lastName: 'Formental Hernández', name: 'Adalberto Formental Hernández', role: 'admin', pin: '1234', phone: '+595 991 534837', email: 'titiyarely@gmail.com', photo: 'assets/logo.jpg', active: true },
      { id: 'b_barbero2', firstName: 'Barbero', lastName: 'Demo', name: 'Barbero Demo', role: 'barbero', pin: '0000', phone: '', email: '', photo: '', active: true }
    ];

    const services = [
      { id: 's1', name: 'Corte Degradado', price: 40000, barberPct: 50, shopPct: 50, active: true },
      { id: 's2', name: 'Corte y Barba', price: 60000, barberPct: 50, shopPct: 50, active: true },
      { id: 's3', name: 'Arreglo de Barba', price: 30000, barberPct: 50, shopPct: 50, active: true },
      { id: 's4', name: 'Corte de Cabello', price: 40000, barberPct: 50, shopPct: 50, active: true },
      { id: 's5', name: 'Lavado de Cabello', price: 10000, barberPct: 50, shopPct: 50, active: true },
      { id: 's6', name: 'Color / Iluminación', price: 200000, barberPct: 40, shopPct: 60, active: true },
      { id: 's7', name: 'Alisado', price: 200000, barberPct: 40, shopPct: 60, active: true },
      { id: 's8', name: 'Tinte (barba o pelo)', price: 200000, barberPct: 40, shopPct: 60, active: true }
    ];

    const settings = {
      business: Object.assign({}, BUSINESS)
    };

    const plans = [
      { id: 'p1', name: 'Plan mensual 4 servicios', qty: 4, unitPrice: 30000 }
    ];

    // Registros de ejemplo
    const records = [
      makeRecord(barbers[0], services[1], today.toISOString(), settings, 'transferencia', 'Lucía', 'Gómez'),
      makeRecord(barbers[1], services[0], new Date(today.getTime() - 60 * 60 * 1000).toISOString(), settings, 'efectivo'),
      makeRecord(barbers[0], services[7], new Date(today.getTime() - 2 * 60 * 60 * 1000).toISOString(), settings, 'efectivo'),
      makeRecord(barbers[1], services[3], yesterday.toISOString(), settings, 'transferencia', 'Marcos', 'Benítez'),
      makeRecord(barbers[0], services[2], yesterday.toISOString(), settings, 'efectivo'),
      makeRecord(barbers[1], services[6], twoDaysAgo.toISOString(), settings, 'efectivo')
    ];

    return {
      version: 1,
      barbers: barbers,
      services: services,
      settings: settings,
      plans: plans,
      records: records,
      closures: [],
      session: null
    };
  }

  function makeRecord(barber, service, isoDate, settings, payMethod, clientFirst, clientLast) {
    const barberPct = clampPercent(service.barberPct == null ? 50 : service.barberPct);
    const shopPct = 100 - barberPct;
    const total = Number(service.price) || 0;
    const barberAmount = Math.round(total * (barberPct / 100));
    const shopAmount = total - barberAmount;
    const paymentMethod = payMethod === 'transferencia' ? 'transferencia' : 'efectivo';
    return {
      id: uid('r'),
      date: isoDate,
      barberId: barber.id,
      barberName: barberDisplayName(barber),
      serviceId: service.id,
      serviceName: service.name,
      price: total,
      barberPct: barberPct,
      shopPct: shopPct,
      barberAmount: barberAmount,
      shopAmount: shopAmount,
      paymentMethod: paymentMethod,
      clientFirst: paymentMethod === 'transferencia' ? String(clientFirst || '') : '',
      clientLast: paymentMethod === 'transferencia' ? String(clientLast || '') : ''
    };
  }

  // --------------------------------------------------
  // SUPABASE / DATOS (versión en línea)
  // --------------------------------------------------
  const CFG = window.TITI_CONFIG || {};
  const SB_URL = CFG.SUPABASE_URL || '';
  const SB_KEY = CFG.SUPABASE_ANON_KEY || '';
  if (!window.supabase || !SB_URL || !SB_KEY) {
    console.warn('Falta configuración de Supabase (config.js).');
  }
  const sb = (window.supabase && SB_URL && SB_KEY)
    ? window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
    : null;

  function sbEnsure() {
    if (!sb) throw new Error('Falta configurar Supabase. Revisá app/config.js');
    return sb;
  }

  function mapProfile(row) {
    if (!row) return null;
    return {
      id: row.id,
      name: row.name || row.email || 'Usuario',
      firstName: row.name || row.email || '',
      lastName: '',
      role: row.role === 'admin' ? 'admin' : 'barbero',
      active: row.active !== false,
      phone: row.phone || '',
      email: row.email || '',
      photo: row.photo || '',
    };
  }
  function mapService(row) {
    const barberPct = clampPercent(row.barber_pct == null ? 50 : row.barber_pct);
    return { id: row.id, name: row.name || 'Servicio', price: Math.round(Number(row.price)||0), barberPct, shopPct: 100 - barberPct, active: row.active !== false };
  }
  function mapPlan(row) {
    return { id: row.id, name: row.name || 'Plan', price: Math.round(Number(row.price)||0), services: Math.max(1, Math.round(Number(row.services_count)||1)), unitPrice: Math.round(Number(row.price)||0), qty: Math.max(1, Math.round(Number(row.services_count)||1)), active: row.active !== false };
  }
  function mapRecord(row) {
    return {
      id: row.id,
      date: row.date || row.created_at || new Date().toISOString(),
      barberId: row.barber_id,
      barberName: row.barber_name || '',
      serviceId: row.service_id || '',
      serviceName: row.service_name || '',
      price: Math.round(Number(row.price)||0),
      barberPct: clampPercent(row.barber_pct == null ? 50 : row.barber_pct),
      shopPct: clampPercent(row.shop_pct == null ? (100 - clampPercent(row.barber_pct == null ? 50 : row.barber_pct)) : row.shop_pct),
      barberAmount: Math.round(Number(row.barber_amount)||0),
      shopAmount: Math.round(Number(row.shop_amount)||0),
      paymentMethod: row.payment_method === 'transferencia' ? 'transferencia' : 'efectivo',
      clientFirst: row.client_first || '',
      clientLast: row.client_last || '',
    };
  }
  function mapClosure(row) {
    return {
      id: row.id,
      date: row.date || row.created_at || new Date().toISOString(),
      weekStart: row.week_start || '',
      weekEnd: row.week_end || '',
      weekLabel: row.week_label || '',
      total: Math.round(Number(row.total)||0),
      shop: Math.round(Number(row.shop)||0),
      barber: Math.round(Number(row.barber)||0),
      count: Math.round(Number(row.count)||0),
      cash: Math.round(Number(row.cash)||0),
      transfer: Math.round(Number(row.transfer)||0),
      byBarber: Array.isArray(row.by_barber) ? row.by_barber : [],
    };
  }

  async function getSessionUser() {
    const { data } = await sbEnsure().auth.getSession();
    return data && data.session ? data.session.user : null;
  }

  async function fetchMyProfile() {
    const user = await getSessionUser();
    if (!user) return null;
    const { data, error } = await sbEnsure().from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) {
      // perfil faltante: crear uno básico (RLS permite insert propio)
      const base = { id: user.id, name: (user.user_metadata && user.user_metadata.name) || user.email || 'Usuario', role: (user.user_metadata && user.user_metadata.role) || 'barbero', email: user.email || '', active: true };
      const ins = await sbEnsure().from('profiles').insert(base).select('*').single();
      if (ins.error) throw new Error(ins.error.message);
      return mapProfile(ins.data);
    }
    return mapProfile(data);
  }

  async function loadDataFromServer() {
    sbEnsure();
    const profile = await fetchMyProfile();
    if (!profile) throw new Error('Sin sesión.');
    state.currentUser = profile;

    const [settingsRes, servicesRes, plansRes, recordsRes, closuresRes, profilesRes] = await Promise.all([
      sbEnsure().from('settings').select('*').eq('id', 1).maybeSingle(),
      sbEnsure().from('services').select('*').order('created_at', { ascending: true }),
      sbEnsure().from('plans').select('*').order('created_at', { ascending: true }),
      profile.role === 'admin'
        ? sbEnsure().from('records').select('*').order('date', { ascending: false }).limit(2000)
        : sbEnsure().from('records').select('*').eq('barber_id', profile.id).order('date', { ascending: false }).limit(2000),
      profile.role === 'admin'
        ? sbEnsure().from('closures').select('*').order('date', { ascending: false }).limit(200)
        : Promise.resolve({ data: [], error: null }),
      profile.role === 'admin'
        ? sbEnsure().from('profiles').select('*').order('created_at', { ascending: true })
        : sbEnsure().from('profiles').select('*').eq('id', profile.id),
    ]);

    const err = [settingsRes, servicesRes, plansRes, recordsRes, closuresRes, profilesRes].map(r=>r && r.error).find(Boolean);
    if (err) throw new Error(err.message);

    const biz = settingsRes.data || {};
    const business = {
      name: biz.business_name || (CFG.BUSINESS && CFG.BUSINESS.name) || BUSINESS.name,
      whatsapp: biz.phone || biz.phone_display || (CFG.BUSINESS && CFG.BUSINESS.whatsapp) || '+595 991 534837',
      phone: biz.phone || '+595 991 534837',
      phoneDisplay: biz.phone_display || '0991 534 837',
      address: biz.address || (CFG.BUSINESS && CFG.BUSINESS.address) || BUSINESS.address,
      mapUrl: biz.map_url || (CFG.BUSINESS && CFG.BUSINESS.mapUrl) || BUSINESS.mapUrl,
      instagram: biz.instagram || '',
      facebook: biz.facebook || '',
    };
    state.data = {
      version: 1,
      business,
      settings: { business, schedule: biz.schedule || 'Domingo a sábado · Cierre semanal: sábado', requirePin: false },
      gallery: [
        { id: 'g1', src: 'assets/galeria-1.jpg', caption: 'Espacio de trabajo' },
        { id: 'g2', src: 'assets/galeria-2.jpg', caption: 'Frente de la peluquería' },
        { id: 'g3', src: 'assets/galeria-3.jpg', caption: 'Herramientas listas' },
        { id: 'g4', src: 'assets/galeria-4.jpg', caption: 'Zona de corte' },
        { id: 'g5', src: 'assets/galeria-5.jpg', caption: 'Interior' },
      ],
      plans: (plansRes.data || []).map(mapPlan),
      services: (servicesRes.data || []).map(mapService),
      barbers: (profilesRes.data || []).map(mapProfile),
      records: (recordsRes.data || []).map(mapRecord),
      closures: (closuresRes.data || []).map(mapClosure),
    };
    return state.data;
  }

  // Compatibilidad: muchas acciones llaman saveData() después de mutar state.data.
  // En línea guardamos por operación específica; esta función solo recarga/avisa.
  async function saveData() {
    // No-op intencional: las operaciones en línea se guardan con funciones específicas.
    return true;
  }

  async function api(path, options) {
    // Adaptador mínimo para llamadas que aún queden
    const opts = options || {};
    const method = (opts.method || 'GET').toUpperCase();
    if (path === '/api/me') {
      const p = await fetchMyProfile();
      return { ok: true, user: p };
    }
    if (path === '/api/bootstrap') {
      return { ok: true, needsSetup: false, business: (CFG.BUSINESS || BUSINESS), barbers: [], settings: {}, gallery: [] };
    }
    if (path === '/api/login' && method === 'POST') {
      const email = String((opts.body && opts.body.email) || '').trim();
      const password = String((opts.body && opts.body.password) || '');
      const { data, error } = await sbEnsure().auth.signInWithPassword({ email, password });
      if (error) throw new Error('Correo o contraseña incorrectos.');
      const profile = await fetchMyProfile();
      if (!profile) throw new Error('No se encontró el perfil.');
      if (profile.active === false) { await sbEnsure().auth.signOut(); throw new Error('Este usuario está inactivo.'); }
      return { ok: true, user: profile };
    }
    if (path === '/api/logout' && method === 'POST') {
      await sbEnsure().auth.signOut();
      return { ok: true };
    }
    if (path === '/api/data' && method === 'GET') {
      await loadDataFromServer();
      return { ok: true, data: state.data, user: state.currentUser };
    }
    throw new Error('Acción no disponible en la versión en línea (' + path + ').');
  }

  function buildEmptyClientData() {
    return {
      version: 1,
      business: Object.assign({}, BUSINESS),
      plans: [],
      services: [],
      barbers: [],
      records: [],
      closures: [],
      gallery: [
        { id: 'g1', src: 'assets/galeria-1.jpg', caption: 'Espacio de trabajo' },
        { id: 'g2', src: 'assets/galeria-2.jpg', caption: 'Frente de la peluquería' },
        { id: 'g3', src: 'assets/galeria-3.jpg', caption: 'Herramientas listas' },
        { id: 'g4', src: 'assets/galeria-4.jpg', caption: 'Zona de corte' },
        { id: 'g5', src: 'assets/galeria-5.jpg', caption: 'Interior' },
      ],
      settings: { schedule: 'Domingo a sábado · Cierre semanal: sábado', requirePin: true },
    };
  }

  async function resetData() {
    // En línea no borramos desde la web por seguridad. Se gestiona desde Supabase.
    toast('En la versión en línea los datos se administran desde Supabase.', 'warn');
  }

  // --------------------------------------------------
  // ESTADO
  // --------------------------------------------------
  const state = {
    data: buildEmptyClientData(),
    currentUser: null,
    activeSection: 'section-barbero',
    adminPeriod: 'week',
    barberPeriod: 'today',
    lastRecordId: null,
    needsSetup: false,
  };

  async function restoreSession() {
    try {
      sbEnsure();
      const { data } = await sb.auth.getSession();
      if (data && data.session) {
        await loadDataFromServer();
        state.activeSection = state.currentUser && state.currentUser.role === 'admin' ? 'section-admin' : 'section-barbero';
        return true;
      }
    } catch (e) {
      console.warn('Sin sesión:', e);
    }
    return false;
  }

  // --------------------------------------------------
  // CÁLCULOS
  // --------------------------------------------------
  function getSettings() {
    return state.data.settings;
  }

  function calcAmounts(service, price) {
    const total = Number(price != null ? price : (service && service.price)) || 0;
    const barberPct = clampPercent(service && service.barberPct != null ? service.barberPct : 50);
    const shopPct = 100 - barberPct;
    const barberAmount = Math.round(total * (barberPct / 100));
    const shopAmount = total - barberAmount;
    return {
      barberPct: barberPct,
      shopPct: shopPct,
      barberAmount: barberAmount,
      shopAmount: shopAmount
    };
  }

  function getRecordsFiltered(opts) {
    const o = opts || {};
    return state.data.records.filter((r) => {
      if (o.barberId && r.barberId !== o.barberId) return false;
      if (o.start && o.end) {
        if (!inRange(r.date, o.start, o.end)) return false;
      }
      return true;
    }).sort((a, b) => toDate(b.date) - toDate(a.date));
  }

  function sumRecords(records) {
    return records.reduce((acc, r) => {
      const total = Number(r.price) || 0;
      acc.total += total;
      acc.barber += Number(r.barberAmount) || 0;
      acc.shop += Number(r.shopAmount) || 0;
      acc.count += 1;
      if (r.paymentMethod === 'transferencia') acc.transfer += total;
      else acc.cash += total;
      return acc;
    }, { total: 0, barber: 0, shop: 0, count: 0, cash: 0, transfer: 0 });
  }

  function summaryByBarber(records) {
    const map = new Map();
    records.forEach((r) => {
      const k = r.barberId;
      if (!map.has(k)) {
        map.set(k, { barberId: k, barberName: r.barberName, count: 0, total: 0, barber: 0, shop: 0, cash: 0, transfer: 0 });
      }
      const item = map.get(k);
      item.count += 1;
      item.total += Number(r.price) || 0;
      item.barber += Number(r.barberAmount) || 0;
      item.shop += Number(r.shopAmount) || 0;
      if (r.paymentMethod === 'transferencia') item.transfer += Number(r.price) || 0;
      else item.cash += Number(r.price) || 0;
    });
    // incluir barberos activos sin movimientos
    state.data.barbers.forEach((b) => {
      if (b.active && !map.has(b.id)) {
        map.set(b.id, { barberId: b.id, barberName: b.name, count: 0, total: 0, barber: 0, shop: 0, cash: 0, transfer: 0 });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }

  // --------------------------------------------------
  // RENDER: LOGIN / SETUP
  // --------------------------------------------------
  async function refreshBootstrap() {
    state.needsSetup = false;
    state.bootstrap = { ok:true, needsSetup:false, business: (CFG.BUSINESS||BUSINESS), barbers:[], settings:{}, gallery:[] };
    return state.bootstrap;
  }

  function renderLogin() {
    const sub = $('login-sub');
    const note = $('login-note-text');
    const map = $('login-map-link');
    if (sub) sub.textContent = 'Ingresá con tu correo y tu contraseña.';
    if (note) note.innerHTML = '<strong>En línea:</strong> tus datos se guardan de forma segura. Usá tu correo y contraseña.';
    const email = $('login-email'); if (email) email.value = email.value || '';
    const pass = $('login-password'); if (pass) pass.value = '';
    const err = $('login-error'); if (err) err.textContent = '';
    if (map) map.href = (CFG.BUSINESS && CFG.BUSINESS.mapUrl) || BUSINESS.mapUrl;
  }


  async function handleLoginSubmit(e) {
    e.preventDefault();
    const email = ($('login-email').value || '').trim();
    const password = $('login-password').value || '';
    const errorEl = $('login-error');
    errorEl.textContent = '';

    if (!email) { errorEl.textContent = 'Escribí tu correo.'; return; }
    if (!password) { errorEl.textContent = 'Escribí tu contraseña.'; return; }

    try {
      sbEnsure();
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) { errorEl.textContent = 'Correo o contraseña incorrectos.'; return; }
      await loadDataFromServer();
      if (state.currentUser && state.currentUser.active === false) {
        await sb.auth.signOut();
        errorEl.textContent = 'Este usuario está inactivo. Consultá con el administrador.';
        return;
      }
      state.activeSection = state.currentUser.role === 'admin' ? 'section-admin' : 'section-barbero';
      showApp();
      toast('Hola, ' + (state.currentUser.name || 'bienvenido') + '.', 'success');
    } catch (err) {
      errorEl.textContent = (err && err.message) ? err.message : 'No se pudo entrar.';
    }
  }

  // --------------------------------------------------
  // RENDER: APP SHELL
  // --------------------------------------------------
  function showApp() {
    $('view-login').classList.add('hidden');
    $('view-app').classList.remove('hidden');
    renderApp();
  }

  function showLogin() {
    $('view-app').classList.add('hidden');
    $('view-login').classList.remove('hidden');
    renderLogin();
  }

  function renderUserAvatar(elm, barber) {
    elm.textContent = '';
    elm.style.backgroundImage = '';
    elm.classList.remove('has-photo');
    if (barber && barber.photo) {
      const img = document.createElement('img');
      img.src = barber.photo;
      img.alt = 'Foto de ' + barberDisplayName(barber);
      img.className = 'avatar-img';
      elm.appendChild(img);
      elm.classList.add('has-photo');
    } else {
      elm.textContent = barberInitials(barber);
    }
  }

  function readPhotoFile(file) {
    return new Promise((resolve, reject) => {
      if (!file) { resolve(null); return; }
      if (!file.type || !file.type.startsWith('image/')) { reject(new Error('El archivo debe ser una imagen.')); return; }
      if (file.size > 800 * 1024) { reject(new Error('La foto es muy grande. Usa una imagen de hasta 800 KB.')); return; }
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('No se pudo leer la foto.'));
      reader.readAsDataURL(file);
    });
  }

  function renderApp() {
    const user = state.currentUser;
    if (!user) { showLogin(); return; }

    $('user-name').textContent = barberDisplayName(user);
    $('user-role').textContent = user.role === 'admin' ? 'Administrador' : 'Barbero';
    renderUserAvatar($('user-avatar'), user);

    const isAdmin = user.role === 'admin';
    document.querySelectorAll('.admin-only').forEach((btn) => {
      btn.style.display = isAdmin ? '' : 'none';
    });

    // Si un barbero intenta estar en sección admin
    if (!isAdmin && (state.activeSection === 'section-admin' || state.activeSection === 'section-config')) {
      state.activeSection = 'section-barbero';
    }

    // Nav active
    document.querySelectorAll('.nav-btn[data-section]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.section === state.activeSection);
    });

    // Sections
    document.querySelectorAll('.section').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== state.activeSection);
    });

    renderBarberSection();
    if (isAdmin) {
      renderAdminSection();
      renderConfigSection();
    }
  }

  function switchSection(sectionId) {
    state.activeSection = sectionId;
    renderApp();
  }
  // --------------------------------------------------
  // RENDER: PANEL BARBERO
  // --------------------------------------------------
  function renderBarberSection() {
    const user = state.currentUser;
    if (!user) return;

    $('barber-welcome').textContent = 'Hola, ' + user.name;

    const now = new Date();
    const todayRange = getPeriodRange('day', now);
    const weekRange = getPeriodRange('week', now);

    const todayRecords = getRecordsFiltered({ barberId: user.id, start: todayRange.start, end: todayRange.end });
    const weekRecords = getRecordsFiltered({ barberId: user.id, start: weekRange.start, end: weekRange.end });

    const todaySum = sumRecords(todayRecords);
    const weekSum = sumRecords(weekRecords);

    $('stat-barber-today').textContent = formatMoney(todaySum.barber);
    $('stat-barber-today-count').textContent = todaySum.count + (todaySum.count === 1 ? ' servicio' : ' servicios');
    $('stat-barber-week').textContent = formatMoney(weekSum.barber);
    $('stat-barber-week-count').textContent = weekSum.count + (weekSum.count === 1 ? ' servicio' : ' servicios');
    $('stat-barber-today-total').textContent = formatMoney(todaySum.total);

    renderServiceButtons();
    renderLastRecord();
    renderBarberRecords();
  }

  function renderServiceButtons() {
    const container = $('service-buttons');
    clearEl(container);
    const services = state.data.services.filter((s) => s.active);

    if (services.length === 0) {
      container.appendChild(el('p', { className: 'service-empty', text: 'No hay servicios activos. El administrador puede agregar servicios en Configuración.' }));
      return;
    }

    services.forEach((svc) => {
      const btn = el('button', { className: 'service-btn', type: 'button' });
      btn.addEventListener('click', () => openRegisterModal(svc));

      const top = el('div', { className: 'service-btn-top' });
      const name = el('span', { className: 'service-btn-name', text: svc.name });
      const pct = el('span', { className: 'service-btn-type normal', text: (svc.barberPct ?? 50) + '% barbero' });
      top.appendChild(name);
      top.appendChild(pct);

      const price = el('span', { className: 'service-btn-price', text: formatMoney(svc.price) });
      const meta = el('span', { className: 'service-btn-meta', text: 'Tocá para registrar' });

      btn.appendChild(top);
      btn.appendChild(price);
      btn.appendChild(meta);
      container.appendChild(btn);
    });
  }

  function renderLastRecord() {
    const container = $('last-record');
    clearEl(container);

    const rec = state.data.records.find((r) => r.id === state.lastRecordId);
    if (!rec) {
      container.className = 'last-record empty-state';
      container.appendChild(el('p', { className: 'muted', text: 'Todavía no registraste ningún servicio en esta sesión.' }));
      return;
    }

    container.className = 'last-record';
    const card = el('div', { className: 'last-record-card' });

    const main = el('div', { className: 'last-record-main' });
    const left = el('div');
    left.appendChild(el('p', { className: 'last-record-service', text: rec.serviceName }));
    left.appendChild(el('p', { className: 'last-record-time', text: formatDateTime(rec.date) + ' · ' + rec.barberName }));
    const lastClient = clientDisplayName(rec);
    left.appendChild(el('p', { className: 'last-record-time' }, [
      paymentLabel(rec) + (lastClient ? ' · Cliente: ' + lastClient : '')
    ]));
    const total = el('div', { className: 'last-record-total', text: formatMoney(rec.price) });
    main.appendChild(left);
    main.appendChild(total);

    const split = el('div', { className: 'last-record-split' });
    const box1 = el('div', { className: 'split-box' });
    box1.appendChild(el('span', { className: 'split-label', text: 'Tu parte (' + rec.barberPct + '%)' }));
    box1.appendChild(el('span', { className: 'split-value', text: formatMoney(rec.barberAmount) }));
    const box2 = el('div', { className: 'split-box' });
    box2.appendChild(el('span', { className: 'split-label', text: 'Barbería (' + rec.shopPct + '%)' }));
    box2.appendChild(el('span', { className: 'split-value', text: formatMoney(rec.shopAmount) }));
    split.appendChild(box1);
    split.appendChild(box2);

    card.appendChild(main);
    card.appendChild(split);
    container.appendChild(card);
  }

  function renderBarberRecords() {
    const user = state.currentUser;
    const tbody = $('barber-records-body');
    const empty = $('barber-records-empty');
    clearEl(tbody);

    const range = getPeriodRange(state.barberPeriod, new Date());
    const records = getRecordsFiltered({ barberId: user.id, start: range.start, end: range.end });

    if (records.length === 0) {
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');

    records.forEach((r) => {
      const tr = el('tr');

      tr.appendChild(el('td', { className: 'td-muted', text: formatDateTime(r.date) }));
      const serviceTd = el('td', { className: 'td-strong' });
      serviceTd.appendChild(el('div', { text: r.serviceName }));
      const clientName = clientDisplayName(r);
      if (clientName) serviceTd.appendChild(el('div', { className: 'td-client', text: 'Cliente: ' + clientName }));
      tr.appendChild(serviceTd);
      const payTd = el('td');
      payTd.appendChild(paymentPill(r));
      tr.appendChild(payTd);
      tr.appendChild(el('td', { className: 'td-num', text: formatMoney(r.price) }));
      tr.appendChild(el('td', { className: 'td-num td-gold', text: formatMoney(r.barberAmount) }));
      tr.appendChild(el('td', { className: 'td-num', text: formatMoney(r.shopAmount) }));

      const actionsTd = el('td', { className: 'td-actions' });
      const delBtn = el('button', { className: 'table-btn table-btn-danger', type: 'button', text: 'Borrar', 'aria-label': 'Borrar registro: ' + r.serviceName + ' del ' + formatDateTime(r.date) });
      delBtn.addEventListener('click', () => confirmDeleteRecord(r));
      actionsTd.appendChild(delBtn);
      tr.appendChild(actionsTd);

      tbody.appendChild(tr);
    });
  }
  // --------------------------------------------------
  // MODAL
  // --------------------------------------------------
  let lastModalTrigger = null;
  function getFocusable(container) {
    return Array.from(container.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
      .filter((el) => !el.disabled && el.offsetParent !== null);
  }
  function openModal({ eyebrow, title, bodyNodes, footerNodes }) {
    lastModalTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    $('modal-eyebrow').textContent = eyebrow || '';
    $('modal-title').textContent = title || '';
    const body = $('modal-body');
    const footer = $('modal-footer');
    clearEl(body);
    clearEl(footer);
    (bodyNodes || []).forEach((n) => body.appendChild(n));
    (footerNodes || []).forEach((n) => footer.appendChild(n));
    $('modal-overlay').classList.remove('hidden');
    $('modal-overlay').setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    const modalEl = $('modal-overlay').querySelector('.modal');
    const focusables = getFocusable(modalEl);
    const target = focusables.find((el) => !el.classList.contains('btn-icon')) || focusables[0] || $('modal-close');
    if (target && target.focus) target.focus({ preventScroll: true });
    if (modalEl) modalEl.scrollTop = 0;
  }

  function closeModal() {
    $('modal-overlay').classList.add('hidden');
    $('modal-overlay').setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    clearEl($('modal-body'));
    clearEl($('modal-footer'));
    if (lastModalTrigger && document.contains(lastModalTrigger)) {
      lastModalTrigger.focus();
      lastModalTrigger = null;
    }
  }

  function confirmDialog({ eyebrow, title, message, confirmLabel, confirmClass, onConfirm }) {
    const msg = el('p', { className: 'modal-note', text: message });
    const cancel = el('button', { className: 'btn btn-ghost', type: 'button', text: 'Cancelar' });
    cancel.addEventListener('click', closeModal);
    const confirm = el('button', { className: 'btn ' + (confirmClass || 'btn-primary'), type: 'button', text: confirmLabel || 'Confirmar' });
    confirm.addEventListener('click', async () => {
      closeModal();
      onConfirm();
    });
    openModal({ eyebrow: eyebrow || 'Confirmar', title: title, bodyNodes: [msg], footerNodes: [cancel, confirm] });
  }
  // --------------------------------------------------
  // REGISTRAR SERVICIO
  // --------------------------------------------------
  async function openRegisterModal(service) {
    const user = state.currentUser;
    if (!user) return;

    const calc = calcAmounts(service, service.price);

    const info = el('div', { className: 'last-record-card' });
    const main = el('div', { className: 'last-record-main' });
    const left = el('div');
    left.appendChild(el('p', { className: 'last-record-service', text: service.name }));
    left.appendChild(el('p', { className: 'last-record-time', text: 'Porcentaje de este servicio: ' + calc.barberPct + '% barbero / ' + calc.shopPct + '% barbería' }));
    const total = el('div', { className: 'last-record-total', text: formatMoney(service.price) });
    main.appendChild(left);
    main.appendChild(total);

    const split = el('div', { className: 'last-record-split' });
    const box1 = el('div', { className: 'split-box' });
    box1.appendChild(el('span', { className: 'split-label', text: 'Parte barbero (' + calc.barberPct + '%)' }));
    box1.appendChild(el('span', { className: 'split-value', text: formatMoney(calc.barberAmount) }));
    const box2 = el('div', { className: 'split-box' });
    box2.appendChild(el('span', { className: 'split-label', text: 'Parte barbería (' + calc.shopPct + '%)' }));
    box2.appendChild(el('span', { className: 'split-value', text: formatMoney(calc.shopAmount) }));
    split.appendChild(box1);
    split.appendChild(box2);
    info.appendChild(main);
    info.appendChild(split);

    const note = el('p', { className: 'modal-note', text: 'Se va a guardar con la fecha y hora actual. Podés borrarlo después si te equivocaste.' });

    // Forma de pago
    const payBox = el('div', { className: 'pay-box' });
    payBox.appendChild(el('p', { className: 'field-label', text: '¿Cómo pagó el cliente?' }));
    const payRow = el('div', { className: 'pay-row', attrs: { role: 'group', 'aria-label': 'Forma de pago' } });
    const cashBtn = el('button', { className: 'pay-btn active', type: 'button', text: 'Efectivo' });
    const transBtn = el('button', { className: 'pay-btn', type: 'button', text: 'Transferencia' });
    cashBtn.setAttribute('aria-pressed', 'true');
    transBtn.setAttribute('aria-pressed', 'false');
    payRow.appendChild(cashBtn);
    payRow.appendChild(transBtn);
    payBox.appendChild(payRow);

    // Nombre del cliente (solo para transferencias)
    const clientBox = el('div', { className: 'client-box hidden' });
    const clientGrid = el('div', { className: 'client-grid' });
    const clientFirstField = el('label', { className: 'field' });
    clientFirstField.appendChild(el('span', { className: 'field-label', text: 'Nombre del cliente' }));
    const clientFirstInput = el('input', { className: 'input', attrs: { type: 'text', maxlength: '40', placeholder: 'Ej.: Lucía', autocomplete: 'off' } });
    clientFirstField.appendChild(clientFirstInput);
    const clientLastField = el('label', { className: 'field' });
    clientLastField.appendChild(el('span', { className: 'field-label', text: 'Apellido del cliente' }));
    const clientLastInput = el('input', { className: 'input', attrs: { type: 'text', maxlength: '40', placeholder: 'Ej.: Gómez', autocomplete: 'off' } });
    clientLastField.appendChild(clientLastInput);
    clientGrid.appendChild(clientFirstField);
    clientGrid.appendChild(clientLastField);
    clientBox.appendChild(clientGrid);
    clientBox.appendChild(el('p', { className: 'field-hint', text: 'Se anota junto al servicio para reconocer la transferencia.' }));

    let paymentMethod = 'efectivo';
    const setPayment = (value) => {
      paymentMethod = value;
      const isTransfer = value === 'transferencia';
      cashBtn.classList.toggle('active', !isTransfer);
      transBtn.classList.toggle('active', isTransfer);
      cashBtn.setAttribute('aria-pressed', isTransfer ? 'false' : 'true');
      transBtn.setAttribute('aria-pressed', isTransfer ? 'true' : 'false');
      clientBox.classList.toggle('hidden', !isTransfer);
      if (isTransfer) clientFirstInput.focus();
    };
    cashBtn.addEventListener('click', () => setPayment('efectivo'));
    transBtn.addEventListener('click', () => setPayment('transferencia'));

    const cancel = el('button', { className: 'btn btn-ghost', type: 'button', text: 'Cancelar' });
    cancel.addEventListener('click', closeModal);
    const confirm = el('button', { className: 'btn btn-primary', type: 'button', text: 'Registrar servicio' });
    confirm.addEventListener('click', async () => {
      const isTransfer = paymentMethod === 'transferencia';
      const payload = {
        date: nowISO(),
        barber_id: user.id,
        barber_name: barberDisplayName(user),
        service_id: service.id,
        service_name: service.name,
        price: Math.round(Number(service.price) || 0),
        barber_pct: calc.barberPct,
        shop_pct: calc.shopPct,
        barber_amount: calc.barberAmount,
        shop_amount: calc.shopAmount,
        payment_method: isTransfer ? 'transferencia' : 'efectivo',
        client_first: isTransfer ? clientFirstInput.value.trim() : '',
        client_last: isTransfer ? clientLastInput.value.trim() : ''
      };
      try {
        const { error } = await sbEnsure().from('records').insert(payload);
        if (error) throw error;
        closeModal();
        await loadDataFromServer();
        renderApp();
        toast('Servicio registrado: ' + service.name + (isTransfer ? ' (transferencia)' : ''), 'success');
      } catch (err) {
        console.error(err);
        toast('No se pudo guardar el servicio. Revisá tu conexión.', 'error');
      }
    });

    openModal({
      eyebrow: 'Registrar servicio',
      title: service.name,
      bodyNodes: [info, payBox, clientBox, note],
      footerNodes: [cancel, confirm]
    });
  }
  // --------------------------------------------------
  // ELIMINAR / CORREGIR REGISTROS
  // --------------------------------------------------
  async function confirmDeleteRecord(record) {
    confirmDialog({
      eyebrow: 'Borrar registro',
      title: '¿Borrar este servicio?',
      message: 'Se va a eliminar "' + record.serviceName + '" (' + formatMoney(record.price) + ') de ' + formatDateTime(record.date) + '. Esta acción no se puede deshacer.',
      confirmLabel: 'Sí, borrar',
      confirmClass: 'btn-danger',
      onConfirm: async () => {
        try {
          const { error } = await sbEnsure().from('records').delete().eq('id', record.id);
          if (error) throw error;
          if (state.lastRecordId === record.id) state.lastRecordId = null;
          await loadDataFromServer();
          renderApp();
          toast('Registro eliminado.', 'success');
        } catch (err) {
          console.error(err);
          toast('No se pudo borrar el registro.', 'error');
        }
      }
    });
  }


  // --------------------------------------------------
  // RENDER: PANEL ADMIN
  // --------------------------------------------------
  function periodLabel(period) {
    const map = { day: 'Hoy', week: 'Esta semana', month: 'Este mes', quarter: 'Este trimestre', semester: 'Este semestre', year: 'Este año' };
    return map[period] || 'Período';
  }

  function renderAdminSection() {
    renderAdminPeriodTabs();
    renderAdminSummary();
    renderAdminBarberSummary();
    renderAdminRecords();
    renderClosures();
  }

  function renderAdminPeriodTabs() {
    document.querySelectorAll('.period-tab[data-period]').forEach((btn) => {
      const active = btn.dataset.period === state.adminPeriod;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  function renderAdminSummary() {
    const range = getPeriodRange(state.adminPeriod, new Date());
    const records = getRecordsFiltered({ start: range.start, end: range.end });
    const sum = sumRecords(records);
    const set = (id, val) => { const n = $(id); if (n) n.textContent = val; };
    set('adm-total-income', formatMoney(sum.total));
    set('adm-total-count', sum.count + (sum.count === 1 ? ' servicio' : ' servicios'));
    set('adm-total-shop', formatMoney(sum.shop));
    set('adm-total-barbers', formatMoney(sum.barber));
    set('adm-total-diff', String(sum.count));
    set('adm-total-diff-count', (sum.count === 1 ? 'servicio en el período' : 'servicios en el período'));
  }

  function openBarberServicesModal(barberId, barberName) {
    const range = getPeriodRange(state.adminPeriod, new Date());
    const records = getRecordsFiltered({ barberId: barberId, start: range.start, end: range.end });
    const sum = sumRecords(records);
    const periodText = periodLabel(state.adminPeriod);
    const rangeText = formatDate(range.start.toISOString()) + ' al ' + formatDate(range.end.toISOString());

    const body = el('div', { className: 'form-stack' });
    body.appendChild(el('p', {
      className: 'modal-note',
      text: periodText + ' (' + rangeText + '). ' + sum.count + (sum.count === 1 ? ' servicio registrado.' : ' servicios registrados.')
    }));

    if (records.length === 0) {
      body.appendChild(el('p', { className: 'muted', text: 'Este barbero no tiene servicios en este período.' }));
    } else {
      const wrap = el('div', { className: 'table-wrap' });
      const table = el('table', { className: 'table' });
      const thead = el('thead');
      const headRow = el('tr');
      ['Fecha y hora', 'Servicio y cliente', 'Pago', 'Total', 'Su parte', 'Barbería'].forEach((h) => {
        headRow.appendChild(el('th', { text: h }));
      });
      thead.appendChild(headRow);
      table.appendChild(thead);

      const tb = el('tbody');
      records.forEach((r) => {
        const tr = el('tr');
        tr.appendChild(el('td', { className: 'td-muted', text: formatDateTime(r.date) }));
        const serviceTd = el('td', { className: 'td-strong' });
        serviceTd.appendChild(el('div', { text: r.serviceName }));
        const clientName = clientDisplayName(r);
        if (clientName) serviceTd.appendChild(el('div', { className: 'td-client', text: 'Cliente: ' + clientName }));
        tr.appendChild(serviceTd);
        const payTd = el('td');
        payTd.appendChild(paymentPill(r));
        tr.appendChild(payTd);
        tr.appendChild(el('td', { className: 'td-num', text: formatMoney(r.price) }));
        tr.appendChild(el('td', { className: 'td-num td-gold', text: formatMoney(r.barberAmount) }));
        tr.appendChild(el('td', { className: 'td-num', text: formatMoney(r.shopAmount) }));
        tb.appendChild(tr);
      });
      table.appendChild(tb);
      wrap.appendChild(table);
      body.appendChild(wrap);

      const totals = el('div', { className: 'last-record-split' });
      const mk = (label, value, gold) => {
        const box = el('div', { className: 'split-box' });
        box.appendChild(el('span', { className: 'split-label', text: label }));
        box.appendChild(el('span', { className: 'split-value' + (gold ? ' td-gold' : ''), text: value }));
        return box;
      };
      totals.appendChild(mk('Total generado', formatMoney(sum.total)));
      totals.appendChild(mk('Su parte', formatMoney(sum.barber), true));
      totals.appendChild(mk('Barbería', formatMoney(sum.shop)));
      totals.appendChild(mk('Efectivo / Transferencia', formatMoney(sum.cash) + ' / ' + formatMoney(sum.transfer)));
      body.appendChild(totals);
    }

    const closeBtn = el('button', { className: 'btn btn-primary', type: 'button', text: 'Cerrar' });
    closeBtn.addEventListener('click', closeModal);

    openModal({
      eyebrow: 'Trabajo del barbero',
      title: barberName,
      bodyNodes: [body],
      footerNodes: [closeBtn]
    });
  }

  function renderAdminBarberSummary() {
    const tbody = $('adm-barber-summary-body');
    const empty = $('adm-barber-summary-empty');
    clearEl(tbody);
    const range = getPeriodRange(state.adminPeriod, new Date());
    const records = getRecordsFiltered({ start: range.start, end: range.end });
    const rows = summaryByBarber(records);
    const hasAny = rows.some((r) => r.count > 0);
    if (!hasAny) { empty.classList.remove('hidden'); return; }
    empty.classList.add('hidden');
    rows.forEach((row) => {
      const tr = el('tr');
      tr.appendChild(el('td', { className: 'td-strong', text: row.barberName }));

      const countTd = el('td', { className: 'td-num' });
      if (row.count > 0) {
        const btn = el('button', {
          className: 'table-link-btn',
          type: 'button',
          text: String(row.count),
          'aria-label': 'Ver los ' + row.count + (row.count === 1 ? ' servicio' : ' servicios') + ' de ' + row.barberName
        });
        btn.addEventListener('click', () => openBarberServicesModal(row.barberId, row.barberName));
        countTd.appendChild(btn);
      } else {
        countTd.textContent = '0';
      }
      tr.appendChild(countTd);

      tr.appendChild(el('td', { className: 'td-num', text: formatMoney(row.total) }));
      tr.appendChild(el('td', { className: 'td-num td-gold', text: formatMoney(row.barber) }));
      tr.appendChild(el('td', { className: 'td-num', text: formatMoney(row.shop) }));
      tbody.appendChild(tr);
    });
  }

  function renderAdminFilters() {
    const barberSelect = $('adm-filter-barber');
    const previous = barberSelect.value || 'all';
    clearEl(barberSelect);
    barberSelect.appendChild(el('option', { value: 'all', text: 'Todos' }));
    state.data.barbers.forEach((b) => {
      barberSelect.appendChild(el('option', { value: b.id, text: barberDisplayName(b) + (b.active ? '' : ' (inactivo)') }));
    });
    if ([...barberSelect.options].some((o) => o.value === previous)) barberSelect.value = previous;
  }

  function renderAdminRecords() {
    renderAdminFilters();

    const tbody = $('adm-records-body');
    const empty = $('adm-records-empty');
    clearEl(tbody);

    const range = getPeriodRange(state.adminPeriod, new Date());
    const barberId = $('adm-filter-barber').value || 'all';

    const records = getRecordsFiltered({
      start: range.start,
      end: range.end,
      barberId: barberId === 'all' ? '' : barberId
    });

    if (records.length === 0) {
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');

    records.forEach((r) => {
      const tr = el('tr');
      tr.appendChild(el('td', { className: 'td-muted', text: formatDateTime(r.date) }));
      tr.appendChild(el('td', { text: r.barberName }));
      const serviceTd = el('td', { className: 'td-strong' });
      serviceTd.appendChild(el('div', { text: r.serviceName }));
      const clientName = clientDisplayName(r);
      if (clientName) serviceTd.appendChild(el('div', { className: 'td-client', text: 'Cliente: ' + clientName }));
      tr.appendChild(serviceTd);
      const payTd = el('td');
      payTd.appendChild(paymentPill(r));
      tr.appendChild(payTd);
      tr.appendChild(el('td', { className: 'td-num', text: formatMoney(r.price) }));
      tr.appendChild(el('td', { className: 'td-num td-gold', text: formatMoney(r.barberAmount) }));
      tr.appendChild(el('td', { className: 'td-num', text: formatMoney(r.shopAmount) }));

      const actions = el('td', { className: 'td-actions' });
      const delBtn = el('button', { className: 'table-btn table-btn-danger', type: 'button', text: 'Borrar', 'aria-label': 'Borrar registro: ' + r.serviceName + ' de ' + r.barberName + ' del ' + formatDateTime(r.date) });
      delBtn.addEventListener('click', () => confirmDeleteRecord(r));
      actions.appendChild(delBtn);
      tr.appendChild(actions);

      tbody.appendChild(tr);
    });
  }

  function renderClosures() {
    const tbody = $('adm-closures-body');
    const empty = $('adm-closures-empty');
    clearEl(tbody);
    const closures = (state.data.closures || []).slice().sort((a, b) => toDate(b.date) - toDate(a.date));
    if (closures.length === 0) { empty.classList.remove('hidden'); return; }
    empty.classList.add('hidden');
    closures.forEach((c) => {
      const tr = el('tr');
      tr.appendChild(el('td', { className: 'td-muted', text: formatDateTime(c.date) }));
      tr.appendChild(el('td', { text: c.weekLabel || '-' }));
      tr.appendChild(el('td', { className: 'td-num td-strong', text: formatMoney(c.total) }));
      tr.appendChild(el('td', { className: 'td-num', text: c.cash == null ? '—' : formatMoney(c.cash) }));
      tr.appendChild(el('td', { className: 'td-num', text: c.transfer == null ? '—' : formatMoney(c.transfer) }));
      tr.appendChild(el('td', { className: 'td-num', text: formatMoney(c.shop) }));
      tr.appendChild(el('td', { className: 'td-num td-gold', text: formatMoney(c.barber) }));
      tr.appendChild(el('td', { className: 'td-num', text: String(c.count) }));
      tbody.appendChild(tr);
    });
  }

  async function handleCloseWeek() {
    const now = new Date();
    const range = getPeriodRange('week', now);
    const records = getRecordsFiltered({ start: range.start, end: range.end });
    const sum = sumRecords(records);
    const rows = summaryByBarber(records).filter((row) => row.count > 0);
    const weekLabel = formatDate(range.start.toISOString()) + ' al ' + formatDate(range.end.toISOString());
    const isSaturday = now.getDay() === 6;

    const statBox = (label, value, extraClass) => {
      const box = el('div', { className: 'split-box' });
      box.appendChild(el('span', { className: 'split-label', text: label }));
      box.appendChild(el('span', { className: 'split-value' + (extraClass ? ' ' + extraClass : ''), text: value }));
      return box;
    };

    const body = el('div', { className: 'form-stack' });
    body.appendChild(el('p', { className: 'modal-note', text: (isSaturday ? 'Hoy es sábado. ' : 'Hoy no es sábado, pero podés cerrar igual. ') + 'Semana: ' + weekLabel + '.' }));

    // Totales de la semana
    const stats = el('div', { className: 'last-record-split' });
    stats.appendChild(statBox('Total de la semana', formatMoney(sum.total)));
    stats.appendChild(statBox('Servicios registrados', String(sum.count)));
    body.appendChild(stats);

    // Cómo entró el dinero
    const payStats = el('div', { className: 'last-record-split' });
    payStats.appendChild(statBox('Efectivo', formatMoney(sum.cash)));
    payStats.appendChild(statBox('Transferencia', formatMoney(sum.transfer)));
    body.appendChild(payStats);

    // Reparto barbería / barberos
    const splitStats = el('div', { className: 'last-record-split' });
    splitStats.appendChild(statBox('Parte barbería', formatMoney(sum.shop)));
    splitStats.appendChild(statBox('Parte barberos', formatMoney(sum.barber), 'td-gold'));
    body.appendChild(splitStats);

    // Detalle por barbero
    if (rows.length > 0) {
      const listWrap = el('div', { className: 'close-barbers' });
      listWrap.appendChild(el('p', { className: 'field-label', text: 'Detalle por barbero' }));
      rows.forEach((row) => {
        const effPct = row.total > 0 ? Math.round((row.barber / row.total) * 100) : 0;
        const item = el('div', { className: 'close-barber' });
        const head = el('div', { className: 'close-barber-head' });
        head.appendChild(el('span', { className: 'close-barber-name', text: row.barberName }));
        head.appendChild(el('span', { className: 'close-barber-count', text: row.count + (row.count === 1 ? ' servicio' : ' servicios') }));
        item.appendChild(head);

        const grid = el('div', { className: 'close-barber-grid' });
        const cell = (label, value, gold) => {
          const box = el('div', { className: 'close-barber-cell' });
          box.appendChild(el('span', { text: label }));
          box.appendChild(el('b', { className: gold ? 'td-gold' : '', text: value }));
          return box;
        };
        grid.appendChild(cell('Total generado', formatMoney(row.total)));
        grid.appendChild(cell('Su parte (' + effPct + '%)', formatMoney(row.barber), true));
        grid.appendChild(cell('Barbería', formatMoney(row.shop)));
        item.appendChild(grid);

        item.appendChild(el('p', {
          className: 'close-barber-pay',
          text: 'Efectivo ' + formatMoney(row.cash) + ' · Transferencia ' + formatMoney(row.transfer)
        }));
        listWrap.appendChild(item);
      });
      body.appendChild(listWrap);
    } else {
      body.appendChild(el('p', { className: 'modal-note', text: 'No hay servicios registrados en esta semana.' }));
    }

    const cancel = el('button', { className: 'btn btn-ghost', type: 'button', text: 'Cancelar' });
    cancel.addEventListener('click', closeModal);
    const confirm = el('button', { className: 'btn btn-primary', type: 'button', text: 'Guardar cierre semanal' });
    confirm.addEventListener('click', async () => {
      const payload = {
        date: nowISO(),
        week_start: range.start.toISOString().slice(0,10),
        week_end: range.end.toISOString().slice(0,10),
        week_label: weekLabel,
        total: sum.total,
        shop: sum.shop,
        barber: sum.barber,
        count: sum.count,
        cash: sum.cash,
        transfer: sum.transfer,
        by_barber: rows.map((row) => ({
          barberId: row.barberId,
          barberName: row.barberName,
          count: row.count,
          total: row.total,
          barber: row.barber,
          shop: row.shop,
          cash: row.cash,
          transfer: row.transfer
        })),
        created_by: state.currentUser ? state.currentUser.id : null
      };
      try {
        const { error } = await sbEnsure().from('closures').insert(payload);
        if (error) throw error;
        closeModal();
        await loadDataFromServer();
        renderApp();
        toast('Cierre semanal guardado.', 'success');
      } catch (err) {
        console.error(err);
        toast('No se pudo guardar el cierre.', 'error');
      }
    });
    openModal({ eyebrow: 'Cierre semanal', title: 'Cerrar semana', bodyNodes: [body], footerNodes: [cancel, confirm] });
  }
  // --------------------------------------------------
  // RENDER: CONFIGURACIÓN
  // --------------------------------------------------
  function renderConfigSection() {
    renderBarbersConfig();
    renderServicesConfig();
    renderPlansConfig();
    renderBusinessInfo();
  }

  function renderBarbersConfig() {
    const tbody = $('cfg-barbers-body');
    clearEl(tbody);

    state.data.barbers.forEach((b) => {
      const tr = el('tr');

      const profileTd = el('td');
      const profileWrap = el('div', { className: 'profile-cell' });
      const avatar = el('span', { className: 'avatar-sm' });
      renderUserAvatar(avatar, b);
      const nameBox = el('div');
      nameBox.appendChild(el('div', { className: 'td-strong', text: barberDisplayName(b) }));
      if (state.currentUser && state.currentUser.id === b.id) {
        nameBox.appendChild(el('div', { className: 'td-muted', text: 'Tu perfil' }));
      }
      profileWrap.appendChild(avatar);
      profileWrap.appendChild(nameBox);
      profileTd.appendChild(profileWrap);
      tr.appendChild(profileTd);

      const contactTd = el('td');
      contactTd.appendChild(el('div', { className: 'td-muted', text: b.phone ? b.phone : 'Sin teléfono' }));
      contactTd.appendChild(el('div', { className: 'td-muted', text: b.email ? b.email : 'Sin email' }));
      tr.appendChild(contactTd);

      const roleTd = el('td');
      roleTd.appendChild(el('span', { className: 'status-pill ' + (b.role === 'admin' ? 'status-confirmed' : 'status-cash'), text: b.role === 'admin' ? 'Admin' : 'Barbero' }));
      tr.appendChild(roleTd);

      const statusTd = el('td');
      const label = el('label', { className: 'toggle' });
      const chk = el('input', { type: 'checkbox', checked: b.active, 'aria-label': 'Perfil activo: ' + barberDisplayName(b) });
      chk.addEventListener('change', async () => {
        if (b.role === 'admin' && !chk.checked) {
          const otherAdmins = state.data.barbers.filter((x) => x.role === 'admin' && x.active && x.id !== b.id);
          if (otherAdmins.length === 0) { chk.checked = true; toast('Tiene que haber al menos un administrador activo.', 'warn'); return; }
        }
        try {
          const { error } = await sbEnsure().from('profiles').update({ active: chk.checked }).eq('id', b.id);
          if (error) throw error;
          b.active = chk.checked;
          if (state.currentUser && state.currentUser.id === b.id && !b.active) { toast('Tu usuario fue desactivado. Se cerró la sesión.', 'warn'); await logout(); return; }
          renderApp();
        } catch (err) { console.error(err); chk.checked = !chk.checked; toast('No se pudo cambiar el estado.', 'error'); }
      });
      label.appendChild(chk);
      label.appendChild(el('span', { text: b.active ? 'Activo' : 'Inactivo' }));
      statusTd.appendChild(label);
      tr.appendChild(statusTd);

      const actions = el('td', { className: 'td-actions' });
      const editBtn = el('button', { className: 'table-btn', type: 'button', text: 'Editar', 'aria-label': 'Editar perfil: ' + barberDisplayName(b) });
      editBtn.addEventListener('click', () => openEditBarberModal(b, { self: state.currentUser && state.currentUser.id === b.id }));
      actions.appendChild(editBtn);
      const delBtn = el('button', { className: 'table-btn table-btn-danger', type: 'button', text: 'Eliminar', 'aria-label': 'Eliminar perfil: ' + barberDisplayName(b) });
      delBtn.addEventListener('click', () => {
        if (b.role === 'admin') {
          const otherAdmins = state.data.barbers.filter((x) => x.role === 'admin' && x.id !== b.id);
          if (otherAdmins.length === 0) {
            toast('No podés eliminar al único administrador.', 'warn');
            return;
          }
        }
        confirmDialog({
          eyebrow: 'Barberos',
          title: '¿Desactivar a ' + barberDisplayName(b) + '?',
          message: 'En la versión en línea no se borra la cuenta (por seguridad). Se va a desactivar para que no pueda entrar. La cuenta/contraseña se administra en Supabase.',
          confirmLabel: 'Sí, desactivar',
          confirmClass: 'btn-danger',
          onConfirm: async () => {
            try {
              const { error } = await sbEnsure().from('profiles').update({ active: false }).eq('id', b.id);
              if (error) throw error;
              const wasCurrent = state.currentUser && state.currentUser.id === b.id;
              await loadDataFromServer();
              if (wasCurrent) { await logout(); return; }
              renderApp();
              toast('Barbero desactivado.', 'success');
            } catch (err) { console.error(err); toast('No se pudo desactivar.', 'error'); }
          }
        });
      });
      actions.appendChild(delBtn);
      tr.appendChild(actions);

      tbody.appendChild(tr);
    });
  }

    function openChangePasswordModal() {
    const wrap = el('div', { className: 'form-stack' });
    wrap.appendChild(el('p', { className: 'muted small', text: 'Cambiá tu contraseña de acceso. Debe tener al menos 8 caracteres. Esto no afecta a otros usuarios.' }));

    const mkField = (labelText, inputEl) => { const f = el('label', { className: 'field' }); f.appendChild(el('span', { className: 'field-label', text: labelText })); f.appendChild(inputEl); return f; };
    const p1 = el('input', { className: 'input', attrs: { type: 'password', minlength: '8', autocomplete: 'new-password', placeholder: 'Mínimo 8 caracteres' } });
    const p2 = el('input', { className: 'input', attrs: { type: 'password', minlength: '8', autocomplete: 'new-password', placeholder: 'Repetí la contraseña' } });
    wrap.appendChild(mkField('Nueva contraseña', p1));
    wrap.appendChild(mkField('Confirmar contraseña', p2));
    const err = el('p', { className: 'form-error', attrs: { role: 'alert' } });
    wrap.appendChild(err);

    const cancel = el('button', { className: 'btn btn-ghost', type: 'button', text: 'Cancelar' });
    cancel.addEventListener('click', closeModal);
    const save = el('button', { className: 'btn btn-primary', type: 'button', text: 'Guardar contraseña' });
    save.addEventListener('click', async () => {
      err.textContent = '';
      const a = p1.value;
      const b = p2.value;
      if (!a || a.length < 8) { err.textContent = 'La contraseña debe tener al menos 8 caracteres.'; return; }
      if (a !== b) { err.textContent = 'Las contraseñas no coinciden.'; return; }
      save.disabled = true; save.textContent = 'Guardando...';
      try {
        const { error } = await sbEnsure().auth.updateUser({ password: a });
        if (error) throw error;
        closeModal();
        toast('Contraseña actualizada.', 'success');
      } catch (e) {
        console.error(e);
        err.textContent = (e && e.message) ? ('No se pudo cambiar: ' + e.message) : 'No se pudo cambiar la contraseña.';
        save.disabled = false; save.textContent = 'Guardar contraseña';
      }
    });

    openModal({ eyebrow: 'Mi cuenta', title: 'Cambiar mi contraseña', bodyNodes: [wrap], footerNodes: [cancel, save] });
  }

  async function openEditBarberModal(barber, options) {
    const opts = options || {};
    const isSelf = !!opts.self;
    const current = state.data.barbers.find((x) => x.id === barber.id);
    if (!current) return;

    const wrap = el('div', { className: 'form-stack' });

    const grid = el('div', { className: 'form-grid' });
    const mkField = (labelText, inputEl) => { const f = el('label', { className: 'field' }); f.appendChild(el('span', { className: 'field-label', text: labelText })); f.appendChild(inputEl); return f; };
    const firstInput = el('input', { className: 'input', attrs: { type: 'text', maxlength: '60' }, value: current.firstName || current.name || '' });
    const phoneInput = el('input', { className: 'input', attrs: { type: 'tel', maxlength: '30', placeholder: 'Ej.: +595 991 000000' }, value: current.phone || '' });
    const emailInput = el('input', { className: 'input', attrs: { type: 'email', maxlength: '120', placeholder: 'correo@ejemplo.com', ...(isSelf ? {} : {}) }, value: current.email || '' });
    const roleSelect = el('select', { className: 'input' });
    roleSelect.appendChild(el('option', { value: 'barbero', text: 'Barbero', selected: current.role !== 'admin' }));
    roleSelect.appendChild(el('option', { value: 'admin', text: 'Administrador', selected: current.role === 'admin' }));
    // Solo admin puede cambiar rol; el correo de acceso se administra en Supabase Auth
    if (state.currentUser?.role !== 'admin') roleSelect.disabled = true;

    grid.appendChild(mkField('Nombre (o seudónimo)', firstInput));
    grid.appendChild(mkField('Teléfono', phoneInput));
    grid.appendChild(mkField('Correo (solo referencia)', emailInput));
    grid.appendChild(mkField('Rol', roleSelect));
    wrap.appendChild(grid);
    wrap.appendChild(el('p', { className: 'muted small', text: 'La contraseña/correo de acceso se cambia en Supabase (Authentication > Users). Acá se guarda el nombre, teléfono y rol del perfil.' }));
    const err = el('p', { className: 'form-error', attrs: { role: 'alert' } });
    wrap.appendChild(err);

    const cancel = el('button', { className: 'btn btn-ghost', type: 'button', text: 'Cancelar' });
    cancel.addEventListener('click', closeModal);
    const save = el('button', { className: 'btn btn-primary', type: 'button', text: 'Guardar cambios' });
    save.addEventListener('click', async () => {
      const firstName = firstInput.value.trim();
      const phone = phoneInput.value.trim();
      const email = emailInput.value.trim();
      const role = roleSelect.value === 'admin' ? 'admin' : 'barbero';
      if (!firstName) { err.textContent = 'Escribí el nombre o seudónimo.'; return; }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = 'El email no parece válido.'; return; }
      if (current.role === 'admin' && role !== 'admin') {
        const otherAdmins = state.data.barbers.filter((x) => x.role === 'admin' && x.active && x.id !== current.id);
        if (otherAdmins.length === 0) { err.textContent = 'Tiene que haber al menos un administrador activo.'; return; }
      }
      try {
        const payload = { name: firstName, phone, email, role };
        const { error } = await sbEnsure().from('profiles').update(payload).eq('id', current.id);
        if (error) throw error;
        closeModal();
        await loadDataFromServer();
        renderApp();
        toast(isSelf ? 'Tu perfil fue actualizado.' : 'Perfil actualizado.', 'success');
      } catch (e2) {
        console.error(e2);
        err.textContent = 'No se pudo guardar. Revisá tu conexión o permisos.';
      }
    });

    openModal({ eyebrow: 'Perfil', title: isSelf ? 'Mi perfil' : 'Editar perfil', bodyNodes: [wrap], footerNodes: [cancel, save] });
  }

  function renderServicesConfig() {
    const tbody = $('cfg-services-body');
    clearEl(tbody);

    state.data.services.forEach((svc) => {
      const tr = el('tr');
      tr.appendChild(el('td', { className: 'td-strong', text: svc.name }));
      tr.appendChild(el('td', { className: 'td-num', text: formatMoney(svc.price) }));
      tr.appendChild(el('td', { className: 'td-num', text: clampPercent(svc.barberPct ?? 50) + '%' }));
      tr.appendChild(el('td', { className: 'td-num', text: (100 - clampPercent(svc.barberPct ?? 50)) + '%' }));

      const activeTd = el('td');
      const label = el('label', { className: 'toggle' });
      const chk = el('input', { type: 'checkbox', checked: svc.active, 'aria-label': 'Servicio activo: ' + svc.name });
      chk.addEventListener('change', async () => {
        try {
          const { error } = await sbEnsure().from('services').update({ active: chk.checked }).eq('id', svc.id);
          if (error) throw error;
          svc.active = chk.checked;
        } catch (err) { console.error(err); chk.checked = !chk.checked; toast('No se pudo actualizar el servicio.', 'error'); }
      });
      label.appendChild(chk);
      label.appendChild(el('span', { text: svc.active ? 'Sí' : 'No' }));
      activeTd.appendChild(label);
      tr.appendChild(activeTd);

      const actions = el('td', { className: 'td-actions' });
      const editBtn = el('button', { className: 'table-btn', type: 'button', text: 'Editar', 'aria-label': 'Editar servicio: ' + svc.name });
      editBtn.addEventListener('click', () => openEditServiceModal(svc));
      actions.appendChild(editBtn);
      const delBtn = el('button', { className: 'table-btn table-btn-danger', type: 'button', text: 'Eliminar', 'aria-label': 'Eliminar servicio: ' + svc.name });
      delBtn.addEventListener('click', () => {
        confirmDialog({
          eyebrow: 'Servicios',
          title: '¿Eliminar "' + svc.name + '"?',
          message: 'Se va a quitar este servicio del catálogo. Los registros anteriores se conservan.',
          confirmLabel: 'Sí, eliminar',
          confirmClass: 'btn-danger',
          onConfirm: async () => {
            try {
              const { error } = await sbEnsure().from('services').delete().eq('id', svc.id);
              if (error) throw error;
              await loadDataFromServer();
              renderApp();
              toast('Servicio eliminado.', 'success');
            } catch (err) { console.error(err); toast('No se pudo eliminar (puede tener registros asociados). Podés desactivarlo.', 'error'); }
          }
        });
      });
      actions.appendChild(delBtn);
      tr.appendChild(actions);

      tbody.appendChild(tr);
    });
  }

  async function openEditServiceModal(svc) {
    const wrap = el('div', { className: 'form-stack' });

    const nameField = el('label', { className: 'field' });
    nameField.appendChild(el('span', { className: 'field-label', text: 'Nombre' }));
    const nameInput = el('input', { className: 'input', attrs: { type: 'text', maxlength: '50' }, value: svc.name });
    nameField.appendChild(nameInput);

    const priceField = el('label', { className: 'field' });
    priceField.appendChild(el('span', { className: 'field-label', text: 'Precio (₲)' }));
    const priceInput = el('input', { className: 'input', attrs: { type: 'number', min: '1', step: '1000' }, value: String(svc.price) });
    priceField.appendChild(priceInput);

    const barberPctField = el('label', { className: 'field' });
    barberPctField.appendChild(el('span', { className: 'field-label', text: '% para el barbero' }));
    const barberPctInput = el('input', { className: 'input', attrs: { type: 'number', min: '0', max: '100', step: '1' }, value: String(svc.barberPct ?? 50) });
    barberPctField.appendChild(barberPctInput);

    const shopPctField = el('label', { className: 'field' });
    shopPctField.appendChild(el('span', { className: 'field-label', text: '% para la barbería' }));
    const shopPctInput = el('input', { className: 'input', attrs: { type: 'number', min: '0', max: '100', step: '1' }, value: String(100 - clampPercent(svc.barberPct ?? 50)) });
    shopPctField.appendChild(shopPctInput);

    const hint = el('p', { className: 'field-hint', text: 'Si cambiás uno, el otro se ajusta para sumar 100%.' });
    // Solo se ajusta el campo contrario: no reescribimos el que la persona está escribiendo.
    const syncPct = (source) => {
      const input = source === 'barber' ? barberPctInput : shopPctInput;
      const other = source === 'barber' ? shopPctInput : barberPctInput;
      const raw = input.value.trim();
      if (raw === '' || Number.isNaN(Number(raw))) return;
      other.value = String(100 - clampPercent(raw));
    };
    barberPctInput.addEventListener('input', () => syncPct('barber'));
    shopPctInput.addEventListener('input', () => syncPct('shop'));

    const err = el('p', { className: 'form-error', attrs: { role: 'alert' } });

    wrap.appendChild(nameField);
    wrap.appendChild(priceField);
    wrap.appendChild(barberPctField);
    wrap.appendChild(shopPctField);
    wrap.appendChild(hint);
    wrap.appendChild(err);

    const cancel = el('button', { className: 'btn btn-ghost', type: 'button', text: 'Cancelar' });
    cancel.addEventListener('click', closeModal);
    const save = el('button', { className: 'btn btn-primary', type: 'button', text: 'Guardar' });
    save.addEventListener('click', async () => {
      const name = nameInput.value.trim();
      const priceRaw = priceInput.value.trim();
      const price = Number(priceRaw);
      const barberPctRaw = barberPctInput.value.trim();
      const barberPctNum = Number(barberPctRaw);
      if (!name) { err.textContent = 'Escribí el nombre del servicio.'; nameInput.focus(); return; }
      if (priceRaw === '' || Number.isNaN(price) || price <= 0) { err.textContent = 'Ingresá un precio mayor a 0.'; priceInput.focus(); return; }
      if (barberPctRaw === '' || Number.isNaN(barberPctNum)) { err.textContent = 'Ingresá el % para el barbero (0 a 100).'; barberPctInput.focus(); return; }
      if (barberPctNum < 0 || barberPctNum > 100) { err.textContent = 'El % para el barbero tiene que estar entre 0 y 100.'; barberPctInput.focus(); return; }
      const barberPct = clampPercent(barberPctNum);
      try {
        const { error } = await sbEnsure().from('services').update({ name, price: Math.round(price), barber_pct: barberPct }).eq('id', svc.id);
        if (error) throw error;
        closeModal();
        await loadDataFromServer();
        renderApp();
        toast('Servicio actualizado.', 'success');
      } catch (e2) { console.error(e2); err.textContent = 'No se pudo guardar el servicio.'; }
    });

    openModal({ eyebrow: 'Servicios', title: 'Editar servicio', bodyNodes: [wrap], footerNodes: [cancel, save] });
  }

  async function handleAddService(e) {
    e.preventDefault();
    const name = $('new-svc-name').value.trim();
    const priceRaw = $('new-svc-price').value.trim();
    const barberPctRaw = $('new-svc-barber-pct').value.trim();
    const shopPctRaw = $('new-svc-shop-pct').value.trim();
    const price = Number(priceRaw);
    const msg = $('service-form-msg');
    msg.textContent = '';
    msg.className = 'form-msg';

    if (!name) { msg.textContent = 'Escribí el nombre del servicio.'; msg.classList.add('error'); return; }
    if (!priceRaw || Number.isNaN(price) || price <= 0) { msg.textContent = 'Ingresá un precio válido mayor a 0.'; msg.classList.add('error'); return; }
    if (barberPctRaw === '' || Number.isNaN(Number(barberPctRaw))) { msg.textContent = 'Ingresá el % para el barbero (0 a 100).'; msg.classList.add('error'); return; }
    if (Number(barberPctRaw) < 0 || Number(barberPctRaw) > 100) { msg.textContent = 'El % para el barbero tiene que estar entre 0 y 100.'; msg.classList.add('error'); return; }
    if (shopPctRaw !== '' && (Number.isNaN(Number(shopPctRaw)) || Number(shopPctRaw) < 0 || Number(shopPctRaw) > 100)) {
      msg.textContent = 'El % para la barbería tiene que estar entre 0 y 100.';
      msg.classList.add('error');
      return;
    }
    const barberPct = clampPercent(Number(barberPctRaw));
    const shopPct = 100 - barberPct;

    try {
      const { error } = await sbEnsure().from('services').insert({ name, price: Math.round(price), barber_pct: barberPct, active: true });
      if (error) throw error;
      $('new-svc-name').value = '';
      $('new-svc-price').value = '';
      $('new-svc-barber-pct').value = '';
      $('new-svc-shop-pct').value = '';
      await loadDataFromServer();
      renderApp();
      toast('Servicio agregado: ' + name, 'success');
    } catch (err) {
      console.error(err);
      msg.textContent = 'No se pudo guardar el servicio. Revisá tu conexión.';
      msg.classList.add('error');
    }
  }

  function renderPlansConfig() {
    const container = $('plans-list');
    clearEl(container);
    const plans = state.data.plans || [];

    if (plans.length === 0) {
      container.appendChild(el('p', { className: 'muted', text: 'No hay planes cargados.' }));
      return;
    }

    plans.forEach((p) => {
      const item = el('div', { className: 'plan-item' });
      const left = el('div');
      left.appendChild(el('p', { className: 'plan-name', text: p.name }));
      left.appendChild(el('p', { className: 'plan-meta', text: p.qty + ' servicios · ' + formatMoney(p.unitPrice) + ' por servicio' }));
      const right = el('div');
      right.appendChild(el('p', { className: 'plan-total', text: formatMoney(p.qty * p.unitPrice) }));
      const actions = el('div', { className: 'plan-actions' });
      const del = el('button', { className: 'table-btn table-btn-danger', type: 'button', text: 'Quitar', 'aria-label': 'Quitar plan: ' + p.name });
      del.addEventListener('click', async () => {
        try {
          const { error } = await sbEnsure().from('plans').delete().eq('id', p.id);
          if (error) throw error;
          await loadDataFromServer();
          renderApp();
          toast('Plan eliminado.', 'success');
        } catch (err) { console.error(err); toast('No se pudo eliminar el plan.', 'error'); }
      });
      actions.appendChild(del);
      right.appendChild(actions);
      item.appendChild(left);
      item.appendChild(right);
      container.appendChild(item);
    });
  }

  function renderBusinessInfo() {
    const b = state.data.settings.business || BUSINESS;
    $('biz-name').textContent = b.name;
    $('biz-address').textContent = b.address;
    $('biz-whatsapp').textContent = b.whatsapp;
    const map = $('biz-map');
    map.href = b.mapUrl;
  }
  // --------------------------------------------------
  // ACCIONES: CONFIG
  // --------------------------------------------------
    async function handleAddBarber(e) {
    e.preventDefault();
    // En versión online las cuentas (correo/contraseña) se crean en Supabase por seguridad.
    const msg = $('barber-form-msg');
    if (msg) {
      msg.textContent = 'Para agregar un barbero nuevo: creá su usuario en Supabase (Authentication > Users). Después va a aparecer acá para editar su nombre y rol.';
      msg.className = 'form-msg error';
    }
  }

async function handleAddPlan(e) {
    e.preventDefault();
    const name = $('new-plan-name').value.trim();
    const qtyRaw = $('new-plan-qty').value.trim();
    const unitRaw = $('new-plan-unit').value.trim();
    const qty = Number(qtyRaw);
    const unit = Number(unitRaw);
    const msg = $('plan-form-msg');
    msg.textContent = '';
    msg.className = 'form-msg';

    if (!name) { msg.textContent = 'Escribí el nombre del plan.'; msg.classList.add('error'); return; }
    if (!qtyRaw || Number.isNaN(qty) || qty <= 0) { msg.textContent = 'La cantidad debe ser mayor a 0.'; msg.classList.add('error'); return; }
    if (!unitRaw || Number.isNaN(unit) || unit <= 0) { msg.textContent = 'Ingresá un precio por servicio mayor a 0.'; msg.classList.add('error'); return; }

    try {
      const { error } = await sbEnsure().from('plans').insert({ name, price: Math.round(unit), services_count: Math.round(qty), active: true });
      if (error) throw error;
      $('new-plan-name').value = '';
      $('new-plan-qty').value = '';
      $('new-plan-unit').value = '';
      await loadDataFromServer();
      renderApp();
      toast('Plan agregado.', 'success');
    } catch (err) { console.error(err); msg.textContent = 'No se pudo guardar el plan.'; msg.classList.add('error'); }

  }

  // --------------------------------------------------
  // SESIÓN / EVENTOS / INIT
  // --------------------------------------------------
  async function logout() {
    try { await sbEnsure().auth.signOut(); } catch (e) { /* igual cerramos local */ }
    state.currentUser = null;
    state.lastRecordId = null;
    state.data = buildEmptyClientData();
    showLogin();
  }

  function bindEvents() {
    // Login
    const loginForm = $('login-form');
    if (loginForm) loginForm.addEventListener('submit', handleLoginSubmit);

    // Logout
    $('btn-logout').addEventListener('click', async () => {
      await logout();
      toast('Sesión cerrada.', 'success');
    });

    // Mi perfil (cualquier usuario logueado)
    $('btn-my-profile').addEventListener('click', () => {
      if (!state.currentUser) return;
      const fresh = state.data.barbers.find((b) => b.id === state.currentUser.id);
      if (fresh) openEditBarberModal(fresh, { self: true });
    });

    // Cambiar mi contraseña (Supabase Auth)
    const cpBtn = $('btn-change-password');
    if (cpBtn) cpBtn.addEventListener('click', () => { if (state.currentUser) openChangePasswordModal(); });

    // Nav
    document.querySelectorAll('.nav-btn[data-section]').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchSection(btn.dataset.section);
      });
    });

    // Barber period filter
    $('barber-filter-period').addEventListener('change', (e) => {
      state.barberPeriod = e.target.value;
      renderBarberRecords();
    });

    // Admin period tabs
    document.querySelectorAll('.period-tab[data-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.adminPeriod = btn.dataset.period;
        renderAdminSection();
      });
    });

    // Admin filters
    $('adm-filter-barber').addEventListener('change', renderAdminRecords);

    // Close week
    $('btn-close-week').addEventListener('click', handleCloseWeek);

    // Config forms
    $('form-add-barber').addEventListener('submit', handleAddBarber);
    $('form-add-service').addEventListener('submit', handleAddService);
    $('form-add-plan').addEventListener('submit', handleAddPlan);

    // (versión en línea: sin QR y sin respaldo local)

    // Al escribir un porcentaje se completa el otro para sumar 100%
    const linkPct = (fromId, toId) => {
      const from = $(fromId);
      const to = $(toId);
      if (!from || !to) return;
      from.addEventListener('input', () => {
        const raw = from.value.trim();
        if (raw === '' || Number.isNaN(Number(raw))) return;
        to.value = String(100 - clampPercent(raw));
      });
    };
    linkPct('new-svc-barber-pct', 'new-svc-shop-pct');
    linkPct('new-svc-shop-pct', 'new-svc-barber-pct');

    // Modal close
    $('modal-close').addEventListener('click', closeModal);
    $('modal-overlay').addEventListener('click', (e) => {
      if (e.target === $('modal-overlay')) closeModal();
    });
    document.addEventListener('keydown', (e) => {
      const overlay = $('modal-overlay');
      if (overlay.classList.contains('hidden')) return;
      if (e.key === 'Escape') {
        closeModal();
        return;
      }
      if (e.key === 'Tab') {
        const focusables = getFocusable(overlay.querySelector('.modal'));
        if (focusables.length === 0) { e.preventDefault(); return; }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
  }

  async function init() {
    bindEvents();
    try {
      await refreshBootstrap();
      const hasSession = await restoreSession();
      if (hasSession && state.currentUser) {
        showApp();
        return;
      }
    } catch (e) {
      console.error('Error al iniciar:', e);
      const sub = $('login-sub');
      if (sub) sub.textContent = 'No se pudo conectar. Revisá tu internet y la configuración de Supabase (app/config.js).';
    }
    showLogin();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
