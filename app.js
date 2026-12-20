/**
 * Titi Formental - Gestión en línea (Supabase)
 * Frontend estático: Auth y datos en Supabase con RLS.
 */
(() => {
  'use strict';

  // --------------------------------------------------
  // CONSTANTES Y UTILIDADES
  // --------------------------------------------------
  const CFG = window.TITI_CONFIG || {};
  const SB_URL = CFG.SUPABASE_URL || '';
  const SB_KEY = CFG.SUPABASE_ANON_KEY || '';

  function buildEmptyClientData() {
    const business = {
      name: (CFG.BUSINESS && CFG.BUSINESS.name) || BUSINESS.name,
      whatsapp: (CFG.BUSINESS && CFG.BUSINESS.whatsapp) || BUSINESS.whatsapp,
      phone: (CFG.BUSINESS && CFG.BUSINESS.whatsapp) || BUSINESS.whatsapp,
      phoneDisplay: (CFG.BUSINESS && CFG.BUSINESS.whatsapp) || BUSINESS.whatsapp,
      address: (CFG.BUSINESS && CFG.BUSINESS.address) || BUSINESS.address,
      mapUrl: (CFG.BUSINESS && CFG.BUSINESS.mapUrl) || BUSINESS.mapUrl,
      instagram: '', facebook: '',
    };
    return {
      version: 1,
      business,
      settings: { business, schedule: 'Domingo a sábado · Cierre semanal: sábado', requirePin: false },
      gallery: [
        { id: 'g1', src: 'assets/galeria-1.jpg', caption: 'Espacio de trabajo' },
        { id: 'g2', src: 'assets/galeria-2.jpg', caption: 'Frente de la peluquería' },
        { id: 'g3', src: 'assets/galeria-3.jpg', caption: 'Herramientas listas' },
        { id: 'g4', src: 'assets/galeria-4.jpg', caption: 'Zona de corte' },
        { id: 'g5', src: 'assets/galeria-5.jpg', caption: 'Interior' },
      ],
      services: [],
      barbers: [],
      records: [],
      closures: [],
      bookings: [],
    };
  }

  function escapeHTML(str) {
    return String(str == null ? '' : str)
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  }
  function fmtDateLong(d){ return toDate(d).toLocaleDateString('es-PY',{weekday:'long',year:'numeric',month:'long',day:'numeric'}); }
  function formatDateTime(v){ const d=toDate(v); return d.toLocaleDateString('es-PY',{day:'2-digit',month:'2-digit',year:'numeric'})+' '+d.toLocaleTimeString('es-PY',{hour:'2-digit',minute:'2-digit'}); }
  function todayRange(){ const now=new Date(); const start=new Date(now.getFullYear(),now.getMonth(),now.getDate(),0,0,0,0); const end=new Date(now.getFullYear(),now.getMonth(),now.getDate(),23,59,59,999); return {start,end}; }
  function weekRangeSunSat(ref){ const d=toDate(ref||new Date()); const day=d.getDay(); const start=new Date(d.getFullYear(),d.getMonth(),d.getDate()-day,0,0,0,0); const end=new Date(start); end.setDate(start.getDate()+6); end.setHours(23,59,59,999); return {start,end}; }
  function weekLabelSunSat(range){ const s=range.start; const e=range.end; const fmt=(x)=>x.toLocaleDateString('es-PY',{day:'2-digit',month:'2-digit'}); return fmt(s)+' al '+fmt(e); }
  function renderPaymentBadge(r){ const m=r && r.paymentMethod==='transferencia'; const cls=m?'status-transfer':'status-cash'; const label=m?'Transferencia':'Efectivo'; const extra=m && (r.clientFirst||r.clientLast)?('<div class="td-muted">'+escapeHTML(((r.clientFirst||'')+' '+(r.clientLast||'')).trim())+'</div>') : ''; return '<span class="status-pill '+cls+'">'+label+'</span>'+extra; }

  const state = {
    data: buildEmptyClientData(),
    currentUser: null,
    activeSection: 'section-barbero',
    adminPeriod: 'week',
    barberPeriod: 'today',
    lastRecordId: null,
    selectedConfigBarberId: null,
    myBookingsError: '',
  };


  const BUSINESS = {
    name: 'Peluquería Titi Formental Unisex',
    address: 'Asunción, Ciudad Nueva 1222, Paraguay',
    whatsapp: '+595 991 534837',
    whatsappNumber: '595991534837',
    mapUrl: 'https://www.google.com/maps/search/?api=1&query=Peluquer%C3%ADa+Titi+Formental+Unisex%2C+Asunci%C3%B3n%2C+Ciudad+Nueva%2C+1222'
  };

  function barberDisplayName(b) {
    if (!b) return 'Sin nombre';
    const fn = String(b.firstName || '').trim();
    const ln = String(b.lastName || '').trim();
    const full = (fn + ' ' + ln).trim();
    return full || String(b.name || '').trim() || 'Sin nombre';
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

  function paymentPill(record) {
    const isTransfer = record && record.paymentMethod === 'transferencia';
    return el('span', {
      className: 'status-pill ' + (isTransfer ? 'status-pending' : 'status-cash'),
      text: isTransfer ? 'Transferencia' : 'Efectivo'
    });
  }

    function formatDate(isoOrDate) {
    const d = typeof isoOrDate === 'string' ? toDate(isoOrDate) : isoOrDate;
    return d.toLocaleDateString('es-PY', { day: '2-digit', month: '2-digit', year: 'numeric' });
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
        else if (key === 'html') node.innerHTML = val;
        else if (key === 'attrs') {
          Object.keys(val).forEach((a) => node.setAttribute(a, val[a]));
        } else if (key === 'dataset') {
          Object.keys(val).forEach((d) => { node.dataset[d] = val[d]; });
        } else if (key === 'onClick') node.addEventListener('click', val);
        else if (key === 'onChange') node.addEventListener('change', val);
        else if (key === 'disabled') node.disabled = !!val;
        else if (key === 'checked') node.checked = !!val;
        else if (key === 'type') node.type = val;
        else if (key === 'value') node.value = val;
        else if (key === 'id') node.id = val;
        else if (key.startsWith('aria-') || key === 'role' || key === 'title' || key === 'for' || key === 'name' || key === 'placeholder' || key === 'src' || key === 'alt' || key === 'href' || key === 'target' || key === 'rel') node.setAttribute(key, val);
        else if (typeof val === 'function' && key.startsWith('on')) node.addEventListener(key.slice(2).toLowerCase(), val);
        else node[key] = val;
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

  let _lastModalTrigger = null;
  function getFocusable(container){
    if(!container) return [];
    return Array.from(container.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])'))
      .filter(elm => !elm.disabled && elm.offsetParent !== null);
  }
  function openModal({eyebrow,title,bodyNodes,footerNodes}){
    const overlay = $('modal-overlay');
    _lastModalTrigger = document.activeElement;
    $('modal-eyebrow').textContent = eyebrow || '';
    $('modal-title').textContent = title || '';
    const body = $('modal-body'); const foot = $('modal-footer');
    body.innerHTML=''; foot.innerHTML='';
    (bodyNodes||[]).forEach(n=>body.appendChild(n));
    (footerNodes||[]).forEach(n=>foot.appendChild(n));
    overlay.classList.remove('hidden');
    overlay.setAttribute('aria-hidden','false');
    const focusables = getFocusable(overlay.querySelector('.modal'));
    (focusables[0]||$('modal-close')).focus();
  }
  function closeModal(){
    const overlay = $('modal-overlay');
    if(!overlay) return;
    overlay.classList.add('hidden');
    overlay.setAttribute('aria-hidden','true');
    if(_lastModalTrigger && typeof _lastModalTrigger.focus==='function') _lastModalTrigger.focus();
  }
  function confirmDialog({eyebrow,title,message,confirmLabel,confirmClass,onConfirm}){
    const body = el('p',{ className:'muted', text: message||'' });
    const cancel = el('button',{ className:'btn btn-ghost', type:'button', text:'Cancelar' });
    cancel.addEventListener('click', closeModal);
    const ok = el('button',{ className:'btn '+(confirmClass||'btn-primary'), type:'button', text: confirmLabel||'Confirmar' });
    ok.addEventListener('click', async ()=>{ closeModal(); if(onConfirm) await onConfirm(); });
    openModal({eyebrow:eyebrow||'Confirmar', title:title||'Confirmar', bodyNodes:[body], footerNodes:[cancel, ok]});
  }
  function clientDisplayName(r){
    const n = ((r && r.clientFirst)||'').trim();
    const a = ((r && r.clientLast)||'').trim();
    return (n + ' ' + a).trim();
  }

  const MAX_PRICE = 1000000000;
  function isValidPriceValue(n) {
    return typeof n === 'number' && Number.isFinite(n) && Number.isInteger(n) && n > 0 && n <= MAX_PRICE;
  }
  function safeHttpUrl(url, fallback) {
    try {
      const raw = String(url == null ? '' : url).trim();
      if (!raw) return fallback || '#';
      const parsed = new URL(raw);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href;
    } catch (e) { /* URL inválida: usar fallback */ }
    return fallback || '#';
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
  // SUPABASE / DATOS (versión en línea)
  // --------------------------------------------------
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
      show_in_booking: row.show_in_booking !== false,
    };
  }
  function mapService(row) {
    const barberPct = clampPercent(row.barber_pct == null ? 50 : row.barber_pct);
    const dur = Math.round(Number(row.duration_min));
    return { id: row.id, barberId: row.barber_id || null, name: row.name || 'Servicio', price: Math.round(Number(row.price)||0), barberPct, shopPct: 100 - barberPct, durationMin: (Number.isFinite(dur) && dur >= 5 && dur <= 480) ? dur : 30, active: row.active !== false, show_in_booking: row.show_in_booking !== false };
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
      deletedAt: row.deleted_at || '',
      deletedBy: row.deleted_by || '',
      deletedByName: row.deleted_by_name || '',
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
      // Perfil faltante: crear SIEMPRE como barbero activo (nunca confiar en metadata para el rol)
      const metaName = (user.user_metadata && typeof user.user_metadata.name === 'string') ? user.user_metadata.name.trim() : '';
      const emailName = String(user.email || '').split('@')[0] || 'Usuario';
      const baseName = (metaName || emailName).slice(0, 60) || 'Usuario';
      const base = { id: user.id, name: baseName, role: 'barbero', email: user.email || '', active: true };
      const ins = await sbEnsure().from('profiles').insert(base).select('*').single();
      if (ins.error) throw new Error(ins.error.message);
      return mapProfile(ins.data);
    }
    return mapProfile(data);
  }

  async function fetchAllRows(buildQuery) {
    const pageSize = 500;
    const rows = [];
    let from = 0;
    while (true) {
      const { data, error } = await buildQuery().range(from, from + pageSize - 1);
      if (error) return { data: null, error };
      const batch = data || [];
      rows.push(...batch);
      if (batch.length < pageSize) break;
      from += pageSize;
    }
    return { data: rows, error: null };
  }

  const MY_BOOKINGS_SELECT_ADMIN = 'id,booking_date,start_time,duration_min,service_name,barber_id,client_name,client_phone,note,deposit_confirmed,status,source,created_at';
  const MY_BOOKINGS_SELECT_BARBER = 'id,booking_date,start_time,service_name,client_name,status,created_at';

  function fetchMyBookings(user) {
    const isAdmin = !!(user && user.role === 'admin');
    return sbEnsure().from('bookings')
      .select(isAdmin ? MY_BOOKINGS_SELECT_ADMIN : MY_BOOKINGS_SELECT_BARBER)
      .eq('barber_id', user.id)
      .order('booking_date', { ascending: false })
      .order('start_time', { ascending: false })
      .limit(200);
  }

  async function loadDataFromServer() {
    sbEnsure();
    const profile = await fetchMyProfile();
    if (!profile) throw new Error('Sin sesión.');
    if (profile.active === false) {
      await sbEnsure().auth.signOut();
      throw new Error('Este usuario está inactivo. Consultá con el administrador.');
    }
    state.currentUser = profile;

    const [settingsRes, servicesRes, recordsRes, closuresRes, profilesRes, myBookingsRes] = await Promise.all([
      sbEnsure().from('settings').select('*').eq('id', 1).maybeSingle(),
      profile.role === 'admin'
        ? sbEnsure().from('services').select('*').order('created_at', { ascending: true })
        : sbEnsure().from('services').select('*').eq('barber_id', profile.id).order('created_at', { ascending: true }),
      profile.role === 'admin'
        ? fetchAllRows(() => sbEnsure().from('records').select('*').order('date', { ascending: false }).order('id', { ascending: false }))
        : fetchAllRows(() => sbEnsure().from('records').select('*').eq('barber_id', profile.id).order('date', { ascending: false }).order('id', { ascending: false })),
      profile.role === 'admin'
        ? fetchAllRows(() => sbEnsure().from('closures').select('*').order('date', { ascending: false }).order('id', { ascending: false }))
        : Promise.resolve({ data: [], error: null }),
      profile.role === 'admin'
        ? sbEnsure().from('profiles').select('*').order('created_at', { ascending: true })
        : Promise.resolve({ data: [profile], error: null }),
      fetchMyBookings(profile),
    ]);

    const firstErr = [settingsRes, servicesRes, recordsRes, closuresRes, profilesRes].map(r => r && r.error).find(Boolean);
    if (firstErr) throw firstErr;

    const myBookingsFailed = !!(myBookingsRes && myBookingsRes.error);
    if (myBookingsFailed) console.warn('No se pudieron cargar tus reservas web:', myBookingsRes.error);
    state.myBookingsError = myBookingsFailed ? ((myBookingsRes.error && myBookingsRes.error.message) || 'No se pudieron cargar tus reservas web.') : '';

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
      services: (servicesRes.data || []).map(mapService),
      barbers: (profilesRes.data || []).map(mapProfile),
      records: (recordsRes.data || []).map(mapRecord),
      closures: (closuresRes.data || []).map(mapClosure),
      bookings: (!myBookingsFailed && myBookingsRes && Array.isArray(myBookingsRes.data)) ? myBookingsRes.data : [],
    };
  }

  // --------------------------------------------------
  // CÁLCULOS
  // --------------------------------------------------
  function buildRecord(barber, service, paymentMethod, clientFirst, clientLast) {
    const amounts = calcAmounts(service, service.price);
    return {
      barberId: barber.id,
      barberName: barberDisplayName(barber),
      serviceId: service.id,
      serviceName: service.name,
      price: Math.round(Number(service.price) || 0),
      barberPct: amounts.barberPct,
      shopPct: amounts.shopPct,
      barberAmount: amounts.barberAmount,
      shopAmount: amounts.shopAmount,
      paymentMethod: paymentMethod === 'transferencia' ? 'transferencia' : 'efectivo',
      clientFirst: clientFirst || '',
      clientLast: clientLast || '',
      date: nowISO(),
    };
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
      if (o.includeDeleted) return true;
      return !r.deletedAt;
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

  function renderLogin() {
    const sub = $('login-sub');
    const note = $('login-note-text');
    const map = $('login-map-link');
    if (sub) sub.textContent = 'Ingresá con tu correo y tu contraseña.';
    if (note) note.innerHTML = '<strong>En línea:</strong> tus datos se guardan de forma segura. Usá tu correo y contraseña.';
    const email = $('login-email'); if (email) email.value = email.value || '';
    const pass = $('login-password'); if (pass) pass.value = '';
    const err = $('login-error'); if (err) err.textContent = '';
    if (map) map.href = safeHttpUrl((CFG.BUSINESS && CFG.BUSINESS.mapUrl) || BUSINESS.mapUrl, '#');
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

  function renderUserAvatar(avatarEl, profile) {
    if (!avatarEl) return;
    const isUserAvatar = avatarEl.id === 'user-avatar' || avatarEl.classList.contains('user-avatar');
    const baseClass = isUserAvatar ? 'user-avatar' : 'avatar-sm';
    const showInitials = () => {
      avatarEl.innerHTML = '';
      avatarEl.className = baseClass;
      if (!profile) { avatarEl.textContent = ''; return; }
      const initials = (profile.name || '').match(/\b(\w)/g) || [];
      avatarEl.textContent = (initials.length ? initials.slice(0, 2).join('') : '—').toUpperCase();
    };
    if (profile && profile.photo) {
      avatarEl.innerHTML = '';
      avatarEl.className = baseClass + ' has-photo';
      avatarEl.textContent = '';
      const img = document.createElement('img');
      img.className = 'avatar-img';
      img.alt = '';
      img.loading = 'lazy';
      img.src = profile.photo;
      img.onerror = () => { if (img.parentNode === avatarEl) showInitials(); };
      avatarEl.appendChild(img);
      return;
    }
    showInitials();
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

    // Si un barbero intenta estar en una sección de admin
    if (!isAdmin && (state.activeSection === 'section-admin' || state.activeSection === 'section-config' || state.activeSection === 'section-maintenance' || state.activeSection === 'section-reservas')) {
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
    renderMyBookingsSection();
    if (isAdmin) {
      renderAdminSection();
      renderConfigSection();
      renderMaintenanceSection();
      renderReservasSection();
    }
  }

  function switchSection(sectionId) {
    state.activeSection = sectionId;
    renderApp();
    if (sectionId === 'section-mis-reservas' && state.currentUser) refreshMyBookings();
  }
  // --------------------------------------------------
  // RENDER: PANEL BARBERO
  // --------------------------------------------------
  function renderBarberSection() {
    const user = state.currentUser;
    if (!user) return;

    const period = state.barberPeriod || 'today';
    const range = period === 'week' ? weekRangeSunSat() : todayRange();
    const todayLabel = fmtDateLong(new Date());
    const periodLabel = period === 'week' ? ('Semana: ' + weekLabelSunSat(range)) : ('Hoy: ' + todayLabel);

    const myServices = state.data.services.filter((s) => s.active && s.barberId === user.id);

    const set = (id,val)=>{ const n=$(id); if(n) n.textContent = val; };
    const weekSum = sumRecords(getRecordsFiltered({ barberId: user.id, start: weekRangeSunSat().start, end: weekRangeSunSat().end }));
    const todaySum = sumRecords(getRecordsFiltered({ barberId: user.id, start: todayRange().start, end: todayRange().end }));
    set('barber-welcome', 'Hola, ' + (user.name || ''));
    set('stat-barber-today', formatMoney(todaySum.barber));
    set('stat-barber-today-count', String(todaySum.count) + (todaySum.count === 1 ? ' servicio' : ' servicios'));
    set('stat-barber-week', formatMoney(weekSum.barber));
    set('stat-barber-week-count', String(weekSum.count) + (weekSum.count === 1 ? ' servicio' : ' servicios'));
    set('stat-barber-today-total', formatMoney(todaySum.total));

    const grid = $('service-buttons') || $('service-grid');
    if (grid) {
      grid.innerHTML = '';
      if (myServices.length === 0) {
        const empty = el('div', { className: 'empty-state' });
        empty.appendChild(el('p', { className: 'empty-state-title', text: 'Todavía no tenés servicios asignados' }));
        empty.appendChild(el('p', { className: 'empty-state-text', text: 'Pedile al administrador que configure tus servicios y porcentajes.' }));
        grid.appendChild(empty);
      } else {
        myServices.forEach((svc) => {
          const calc = calcAmounts(svc, svc.price);
          const btn = el('button', { className: 'service-btn', type: 'button', attrs: { 'data-service-id': svc.id } });
          btn.appendChild(el('span', { className: 'service-name', text: svc.name }));
          btn.appendChild(el('span', { className: 'service-price', text: formatMoney(svc.price) }));
          btn.appendChild(el('span', { className: 'service-meta', text: 'Vos ganás: ' + formatMoney(calc.barberAmount) + ' (' + calc.barberPct + '%) · Barbería: ' + formatMoney(calc.shopAmount) }));
          btn.appendChild(el('span', { className: 'service-cta', text: 'Registrar servicio' }));
          btn.addEventListener('click', () => openRegisterModal(svc));
          grid.appendChild(btn);
        });
      }
    }

    renderLastRecord();
    renderBarberRecords();
    renderBarberBookingsPreview();
  }

  function renderLastRecord() {
    const box = $('last-record');
    if (!box) return;
    clearEl(box);
    const user = state.currentUser;
    if (!user) return;
    let r = null;
    if (state.lastRecordId) {
      const found = state.data.records.find(x => x.id === state.lastRecordId && x.barberId === user.id) || null;
      if (found && !found.deletedAt) r = found;
    }
    if (!r) {
      const mine = getRecordsFiltered({ barberId: user.id }); // excluye borrados
      r = mine[0] || null;
    }
    if (!r) {
      box.classList.add('empty-state');
      box.appendChild(el('p', { className: 'empty-state-title', text: 'Todavía no registraste servicios' }));
      box.appendChild(el('p', { className: 'empty-state-text', text: 'Cuando toques un servicio, va a aparecer acá.' }));
      return;
    }
    box.classList.remove('empty-state');
    box.appendChild(el('div', { className: 'last-record-main', html:
      '<p class="last-record-name">' + escapeHTML(r.serviceName) + '</p>' +
      '<p class="last-record-date">' + escapeHTML(formatDateTime(r.date)) + '</p>'
    }));
    const split = el('div', { className: 'last-record-split' });
    const mk = (label,value,gold)=>{ const b=el('div',{className:'split-box'}); b.appendChild(el('span',{className:'split-label',text:label})); b.appendChild(el('span',{className:'split-value'+(gold?' td-gold':''),text:value})); return b; };
    split.appendChild(mk('Total', formatMoney(r.price)));
    split.appendChild(mk('Tu parte', formatMoney(r.barberAmount), true));
    split.appendChild(mk('Barbería', formatMoney(r.shopAmount)));
    box.appendChild(split);
  }

  function renderBarberRecords() {
    const user = state.currentUser;
    if(!user) return;
    const filter = $('barber-filter-period');
    const period = (filter && filter.value) ? filter.value : (state.barberPeriod || 'today');
    state.barberPeriod = period;
    const range = period === 'week' ? weekRangeSunSat() : todayRange();
    const records = getRecordsFiltered({ barberId: user.id, start: range.start, end: range.end });
    const tbody = $('barber-records-body');
    if(!tbody) return;
    tbody.innerHTML = '';
    const empty = $('barber-records-empty');
    if (empty) empty.classList.toggle('hidden', records.length !== 0);
    records.forEach((r) => {
      const tr = el('tr');
      if (state.lastRecordId === r.id) tr.classList.add('row-highlight');
      tr.appendChild(el('td', { text: formatDateTime(r.date) }));
      tr.appendChild(el('td', { html: '<span class="td-strong">' + escapeHTML(r.serviceName) + '</span>' }));
      tr.appendChild(el('td', { html: renderPaymentBadge(r) }));
      tr.appendChild(el('td', { className: 'td-money', text: formatMoney(r.price) }));
      tr.appendChild(el('td', { className: 'td-money positive', text: formatMoney(r.barberAmount) }));
      tr.appendChild(el('td', { className: 'td-money muted-money', text: formatMoney(r.shopAmount) }));
      const tdAction = el('td', { className: 'td-actions' });
      const del = el('button', { className: 'btn btn-ghost btn-small btn-danger-text', type: 'button', text: 'Borrar' });
      del.addEventListener('click', () => confirmDeleteRecord(r));
      tdAction.appendChild(del);
      tr.appendChild(tdAction);
      tbody.appendChild(tr);
    });
  }

  // --------------------------------------------------
  // RESERVAS WEB DEL BARBERO (panel y "Mis reservas")
  // --------------------------------------------------
  function bookingDateLabel(d) {
    const p = String(d || '').slice(0, 10).split('-');
    return p.length === 3 ? (p[2] + '/' + p[1] + '/' + p[0]) : (d || '-');
  }

  function bookingTimeLabel(t) {
    const s = String(t || '').slice(0, 5);
    return s || '-';
  }

  function bookingStatusInfo(status) {
    const map = {
      confirmada: { label: 'Confirmada', cls: 'status-confirmed' },
      cancelada: { label: 'Cancelada', cls: 'status-cancelled' },
      completada: { label: 'Completada', cls: 'status-confirmed' },
      no_asistio: { label: 'No asistió', cls: 'status-pending' }
    };
    return map[status] || { label: status || '-', cls: 'status-cash' };
  }

  function sortBookingsByDateDesc(list) {
    return (list || []).slice().sort((a, b) => {
      const ka = String(a.booking_date || '') + ' ' + String(a.start_time || '');
      const kb = String(b.booking_date || '') + ' ' + String(b.start_time || '');
      return kb.localeCompare(ka);
    });
  }

  function sortBookingsByCreatedDesc(list) {
    return (list || []).slice().sort((a, b) => {
      const ca = String(a.created_at || '');
      const cb = String(b.created_at || '');
      if (ca !== cb) return cb.localeCompare(ca);
      const ka = String(a.booking_date || '') + ' ' + String(a.start_time || '');
      const kb = String(b.booking_date || '') + ' ' + String(b.start_time || '');
      return kb.localeCompare(ka);
    });
  }

  function myBookingsErrorText() {
    return state.myBookingsError ? ('No se pudieron cargar tus reservas web: ' + state.myBookingsError) : '';
  }

  function isAdminUser() {
    return !!(state.currentUser && state.currentUser.role === 'admin');
  }

  // El barbero no administrador ve menos datos que el administrador.
  const BOOKING_COLS_BARBER = ['Fecha', 'Hora', 'Servicio', 'Cliente', 'Acción'];
  const BOOKING_COLS_ADMIN = ['Fecha', 'Hora', 'Servicio', 'Cliente', 'Teléfono', 'Seña', 'Estado', 'Nota', 'Acción'];

  function renderBookingsHead(headEl, isAdmin) {
    if (!headEl) return;
    headEl.innerHTML = '';
    (isAdmin ? BOOKING_COLS_ADMIN : BOOKING_COLS_BARBER).forEach((label) => {
      const th = document.createElement('th');
      th.textContent = label;
      headEl.appendChild(th);
    });
  }

  function appendBookingRow(tbody, bk, isAdmin, msgId) {
    const tr = document.createElement('tr');
    const add = (text, cls) => {
      const td = document.createElement('td');
      if (cls) td.className = cls;
      td.textContent = text;
      tr.appendChild(td);
    };
    add(bookingDateLabel(bk.booking_date), 'td-num');
    add(bookingTimeLabel(bk.start_time), 'td-num');
    add(bk.service_name || '-', 'td-strong');
    add(bk.client_name || '-');
    if (isAdmin) {
      add(bk.client_phone || '-');
      add(bk.deposit_confirmed ? 'Sí' : 'No', 'td-muted');
      const st = bookingStatusInfo(bk.status);
      const tdStatus = document.createElement('td');
      tdStatus.appendChild(el('span', { className: 'status-pill ' + st.cls, text: st.label }));
      tr.appendChild(tdStatus);
      add(bk.note || '-', 'td-muted');
    }
    const tdAction = document.createElement('td');
    if (bk.status === 'confirmada') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-danger btn-small';
      btn.textContent = 'Cancelar';
      btn.addEventListener('click', () => cancelBooking(bk, btn, msgId));
      tdAction.appendChild(btn);
    } else {
      tdAction.className = 'td-muted';
      tdAction.textContent = isAdmin ? '—' : bookingStatusInfo(bk.status).label;
    }
    tr.appendChild(tdAction);
    tbody.appendChild(tr);
  }

  function appendBookingEmptyRow(tbody, colSpan, text) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = colSpan;
    td.className = 'muted';
    td.textContent = text;
    tr.appendChild(td);
    tbody.appendChild(tr);
  }

  function renderBarberBookingsPreview() {
    const tbody = $('barber-bookings-body');
    if (!tbody) return;
    const admin = isAdminUser();
    renderBookingsHead($('barber-bookings-head'), admin);
    tbody.innerHTML = '';
    const msg = $('barber-bookings-msg');
    if (msg) msg.textContent = myBookingsErrorText();
    const list = sortBookingsByCreatedDesc(state.data.bookings).slice(0, 5);
    if (!list.length) {
      appendBookingEmptyRow(tbody, admin ? BOOKING_COLS_ADMIN.length : BOOKING_COLS_BARBER.length,
        state.myBookingsError ? 'No se pudieron cargar las reservas.' : 'Todavía no tenés reservas web.');
      return;
    }
    list.forEach((bk) => appendBookingRow(tbody, bk, admin, 'barber-bookings-msg'));
  }

  function renderMyBookingsSection() {
    const tbody = $('my-bookings-body');
    if (!tbody) return;
    const admin = isAdminUser();
    renderBookingsHead($('my-bookings-head'), admin);
    tbody.innerHTML = '';
    const msg = $('my-bookings-msg');
    if (msg) msg.textContent = myBookingsErrorText();
    const summary = $('my-bookings-summary');
    const list = sortBookingsByDateDesc(state.data.bookings);
    if (summary) {
      if (state.myBookingsError) {
        summary.textContent = 'No se pudo obtener el listado de reservas.';
      } else if (!list.length) {
        summary.textContent = 'Todavía no tenés reservas asociadas a tu perfil.';
      } else {
        const confirmadas = list.filter((b) => b.status === 'confirmada').length;
        summary.textContent = 'Tenés ' + list.length + (list.length === 1 ? ' reserva asociada' : ' reservas asociadas') + ' a tu perfil'
          + (confirmadas ? ' · ' + confirmadas + (confirmadas === 1 ? ' confirmada' : ' confirmadas') : '') + '.';
      }
    }
    if (!list.length) {
      appendBookingEmptyRow(tbody, admin ? BOOKING_COLS_ADMIN.length : BOOKING_COLS_BARBER.length,
        state.myBookingsError ? 'No se pudieron cargar las reservas.' : 'Todavía no tenés reservas web asociadas a tu perfil.');
      return;
    }
    list.forEach((bk) => appendBookingRow(tbody, bk, admin, 'my-bookings-msg'));
  }

  async function refreshMyBookings() {
    const user = state.currentUser;
    if (!user) return;
    const btn = $('my-bookings-refresh');
    if (btn) btn.disabled = true;
    const msg = $('my-bookings-msg');
    if (msg) msg.textContent = 'Actualizando reservas...';
    try {
      const res = await fetchMyBookings(user);
      if (res.error) throw res.error;
      state.data.bookings = res.data || [];
      state.myBookingsError = '';
    } catch (e) {
      console.error('Error actualizando mis reservas:', e);
      state.myBookingsError = (e && e.message) ? e.message : 'Error al cargar.';
    } finally {
      if (btn) btn.disabled = false;
    }
    renderBarberBookingsPreview();
    renderMyBookingsSection();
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

  function periodLabel(period){
    const map = { day:'Hoy', week:'Semana (dom-sáb)', month:'Mes', quarter:'Trimestre', semester:'Semestre', year:'Año' };
    return map[period] || 'Período';
  }

  function openRegisterModal(service) {
    const user = state.currentUser;
    if(!user) return;
    const calc = calcAmounts(service, service.price);
    const wrap = el('div', { className: 'form-stack' });
    wrap.appendChild(el('p', { className: 'modal-note', text: 'Servicio: ' + service.name + ' · Precio: ' + formatMoney(service.price) }));
    const payField = el('label', { className: 'field' });
    payField.appendChild(el('span', { className: 'field-label', text: 'Forma de pago' }));
    const sel = el('select', { className: 'input', attrs: { id: 'reg-payment-method' } });
    [['efectivo','Efectivo'],['transferencia','Transferencia']].forEach(([v,l])=>{ const o=el('option',{text:l}); o.value=v; sel.appendChild(o); });
    payField.appendChild(sel);
    wrap.appendChild(payField);

    const clientWrap = el('div', { className: 'form-grid', attrs: { id:'reg-client-wrap', style:'display:none;' } });
    const f1 = el('label',{className:'field'}); f1.appendChild(el('span',{className:'field-label',text:'Nombre del cliente'}));
    const first = el('input',{className:'input', attrs:{type:'text', id:'reg-client-first', maxlength:'40', placeholder:'Nombre'}});
    f1.appendChild(first);
    const f2 = el('label',{className:'field'}); f2.appendChild(el('span',{className:'field-label',text:'Apellido del cliente'}));
    const last = el('input',{className:'input', attrs:{type:'text', id:'reg-client-last', maxlength:'40', placeholder:'Apellido'}});
    f2.appendChild(last);
    clientWrap.appendChild(f1); clientWrap.appendChild(f2);
    wrap.appendChild(clientWrap);
    const err = el('p',{className:'form-error', attrs:{role:'alert'}});
    wrap.appendChild(err);

    const totals = el('div', { className: 'last-record-split' });
    const mk = (label,value,gold)=>{ const b=el('div',{className:'split-box'}); b.appendChild(el('span',{className:'split-label',text:label})); b.appendChild(el('span',{className:'split-value'+(gold?' td-gold':''),text:value})); return b; };
    totals.appendChild(mk('Vos ganás', formatMoney(calc.barberAmount), true));
    totals.appendChild(mk('Barbería', formatMoney(calc.shopAmount)));
    wrap.appendChild(totals);

    sel.addEventListener('change', ()=>{ clientWrap.style.display = sel.value === 'transferencia' ? '' : 'none'; });

    const cancel = el('button',{className:'btn btn-ghost', type:'button', text:'Cancelar'});
    cancel.addEventListener('click', closeModal);
    const save = el('button',{className:'btn btn-primary', type:'button', text:'Registrar'});
    save.addEventListener('click', async ()=>{
      err.textContent = '';
      const paymentMethod = sel.value;
      const isTransfer = paymentMethod === 'transferencia';
      if (paymentMethod !== 'efectivo' && paymentMethod !== 'transferencia') {
        err.textContent = 'Elegí una forma de pago válida.'; return;
      }
      if (!service || !service.id || service.barberId !== user.id || service.active === false) {
        err.textContent = 'Este servicio ya no está disponible. Cerrá y recargá la página.'; return;
      }
      const clientFirst = isTransfer ? first.value.trim() : '';
      const clientLast = isTransfer ? last.value.trim() : '';
      if (isTransfer && (!clientFirst || !clientLast)) {
        err.textContent = 'Para transferencia, cargá nombre y apellido del cliente.'; return;
      }
      if (clientFirst.length > 40 || clientLast.length > 40) {
        err.textContent = 'El nombre del cliente es demasiado largo (máximo 40 caracteres).'; return;
      }
      try {
        save.disabled = true;
        const rec = buildRecord(user, service, paymentMethod, clientFirst, clientLast);
        const { error } = await sbEnsure().from('records').insert({
          barber_id: rec.barberId,
          barber_name: rec.barberName,
          service_id: rec.serviceId,
          service_name: rec.serviceName,
          price: rec.price,
          barber_pct: rec.barberPct,
          shop_pct: rec.shopPct,
          barber_amount: rec.barberAmount,
          shop_amount: rec.shopAmount,
          payment_method: rec.paymentMethod,
          client_first: rec.clientFirst || '',
          client_last: rec.clientLast || '',
          date: rec.date
        });
        if(error) throw error;
        closeModal();
        state.lastRecordId = null;
        await loadDataFromServer();
        const mine = state.data.records.filter(r=>r.barberId===user.id);
        if(mine[0]) state.lastRecordId = mine[0].id;
        renderApp();
        toast('Servicio registrado: ' + service.name, 'success');
      } catch(e2) {
        console.error(e2);
        const msg = (e2 && (e2.message || e2.error_description || e2.details)) ? (e2.message || e2.error_description || e2.details) : 'Revisá tu conexión.';
        err.textContent = 'No se pudo guardar: ' + msg;
        save.disabled = false;
      }
    });
    openModal({eyebrow:'Registrar servicio', title: service.name, bodyNodes:[wrap], footerNodes:[cancel, save]});
  }

  function confirmDeleteRecord(r){
    const isAdmin = !!(state.currentUser && state.currentUser.role === 'admin');
    const isDeleted = !!r.deletedAt;
    if (isDeleted && isAdmin) {
      confirmDialog({
        eyebrow:'Borrar definitivamente',
        title:'¿Eliminar este registro para siempre?',
        message:'Se eliminará definitivamente "' + (r.serviceName||'Servicio') + '" de ' + formatMoney(r.price) + '. No quedará en la contabilidad ni en el historial.',
        confirmLabel:'Eliminar definitivamente',
        confirmClass:'btn-danger',
        onConfirm: async ()=>{
          try{
            const { error } = await sbEnsure().from('records').delete().eq('id', r.id);
            if(error) throw error;
            await loadDataFromServer();
            renderApp();
            toast('Registro eliminado definitivamente.', 'success');
          }catch(e){ console.error(e); toast('No se pudo eliminar definitivamente: ' + ((e&&e.message)||'error'), 'error'); }
        }
      });
      return;
    }
    confirmDialog({
      eyebrow:'Borrar registro',
      title:'¿Borrar este servicio?',
      message:'Se marcará como borrado "' + (r.serviceName||'Servicio') + '" de ' + formatMoney(r.price) + '. No se sumará a la contabilidad y el administrador podrá verlo.',
      confirmLabel:'Borrar',
      confirmClass:'btn-danger',
      onConfirm: async ()=>{
        try{
          const who = state.currentUser || {};
          const { error } = await sbEnsure().from('records').update({
            deleted_at: new Date().toISOString(),
            deleted_by: who.id || null,
            deleted_by_name: barberDisplayName(who) || ''
          }).eq('id', r.id);
          if(error) throw error;
          if (state.lastRecordId === r.id) state.lastRecordId = null;
          await loadDataFromServer();
          renderApp();
          toast('Registro borrado. Quedó anotado para el administrador.', 'success');
        }catch(e){ console.error(e); toast('No se pudo borrar el registro: ' + ((e&&e.message)||'error'), 'error'); }
      }
    });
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
      barberId: barberId === 'all' ? '' : barberId,
      includeDeleted: true
    });

    if (records.length === 0) {
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');

    records.forEach((r) => {
      const tr = el('tr');
      if (r.deletedAt) tr.classList.add('row-deleted');
      tr.appendChild(el('td', { className: 'td-muted', text: formatDateTime(r.date) }));
      tr.appendChild(el('td', { text: r.barberName }));
      const serviceTd = el('td', { className: 'td-strong' });
      serviceTd.appendChild(el('div', { text: r.serviceName }));
      const clientName = clientDisplayName(r);
      if (clientName) serviceTd.appendChild(el('div', { className: 'td-client', text: 'Cliente: ' + clientName }));
      if (r.deletedAt) {
        const who = r.deletedByName ? (' por ' + r.deletedByName) : '';
        serviceTd.appendChild(el('div', { className: 'td-client td-deleted-note', text: 'BORRADO' + who + ' · ' + formatDateTime(r.deletedAt) }));
      }
      tr.appendChild(serviceTd);
      const payTd = el('td');
      payTd.appendChild(paymentPill(r));
      tr.appendChild(payTd);
      tr.appendChild(el('td', { className: 'td-num', text: formatMoney(r.price) }));
      tr.appendChild(el('td', { className: 'td-num td-gold', text: formatMoney(r.barberAmount) }));
      tr.appendChild(el('td', { className: 'td-num', text: formatMoney(r.shopAmount) }));

      const actions = el('td', { className: 'td-actions' });
      const delBtn = el('button', { className: 'table-btn table-btn-danger', type: 'button', text: r.deletedAt ? 'Eliminar definitivo' : 'Borrar', 'aria-label': (r.deletedAt ? 'Eliminar definitivamente' : 'Borrar registro') + ': ' + r.serviceName + ' de ' + r.barberName + ' del ' + formatDateTime(r.date) });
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
      if (confirm.disabled) return;
      confirm.disabled = true;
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
        confirm.disabled = false;
        toast('No se pudo guardar el cierre: ' + ((err && err.message) ? err.message : 'error'), 'error');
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
      if (state.currentUser && state.currentUser.id === b.id) nameBox.appendChild(el('div', { className: 'td-muted', text: 'Tu perfil' }));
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
        chk.disabled = true;
        try {
          const { error } = await sbEnsure().from('profiles').update({ active: chk.checked }).eq('id', b.id);
          if (error) throw error;
          b.active = chk.checked;
          if (state.currentUser && state.currentUser.id === b.id && !b.active) { toast('Tu usuario fue desactivado. Se cerró la sesión.', 'warn'); await logout(); return; }
          renderApp();
        } catch (err) { console.error(err); chk.checked = !chk.checked; chk.disabled = false; toast('No se pudo cambiar el estado: ' + ((err && err.message) ? err.message : 'error'), 'error'); }
      });
      label.appendChild(chk);
      label.appendChild(el('span', { text: b.active ? 'Activo' : 'Inactivo' }));
      statusTd.appendChild(label);
      tr.appendChild(statusTd);

      const actions = el('td', { className: 'td-actions' });
      const editBtn = el('button', { className: 'table-btn', type: 'button', text: 'Editar', 'aria-label': 'Editar perfil: ' + barberDisplayName(b) });
      editBtn.addEventListener('click', () => openEditBarberModal(b, { self: state.currentUser && state.currentUser.id === b.id }));
      actions.appendChild(editBtn);
      const delBtn = el('button', { className: 'table-btn ' + (b.active ? 'table-btn-danger' : ''), type: 'button', text: b.active ? 'Desactivar' : 'Reactivar', 'aria-label': (b.active ? 'Desactivar: ' : 'Reactivar: ') + barberDisplayName(b) });
      delBtn.addEventListener('click', () => {
        if (!b.active) {
          confirmDialog({
            eyebrow: 'Barberos',
            title: '¿Reactivar a ' + barberDisplayName(b) + '?',
            message: 'Va a poder volver a entrar con su cuenta de Supabase.',
            confirmLabel: 'Sí, reactivar',
            onConfirm: async () => {
              try {
                const { error } = await sbEnsure().from('profiles').update({ active: true }).eq('id', b.id);
                if (error) throw error;
                await loadDataFromServer();
                renderApp();
                toast('Barbero reactivado.', 'success');
              } catch (err) { console.error(err); toast('No se pudo reactivar: ' + ((err && err.message) ? err.message : 'error'), 'error'); }
            }
          });
          return;
        }
        if (b.role === 'admin') {
          const otherAdmins = state.data.barbers.filter((x) => x.role === 'admin' && x.active && x.id !== b.id);
          if (otherAdmins.length === 0) { toast('No podés desactivar al único administrador activo.', 'warn'); return; }
        }
        confirmDialog({
          eyebrow: 'Barberos',
          title: '¿Desactivar a ' + barberDisplayName(b) + '?',
          message: 'Se va a desactivar para que no pueda entrar. La cuenta/contraseña se administra en Supabase.',
          confirmLabel: 'Sí, desactivar',
          confirmClass: 'btn-danger',
          onConfirm: async () => {
            try {
              const wasCurrent = !!(state.currentUser && state.currentUser.id === b.id);
              const { error } = await sbEnsure().from('profiles').update({ active: false }).eq('id', b.id);
              if (error) throw error;
              if (wasCurrent) { await logout(); toast('Tu usuario fue desactivado. Se cerró la sesión.', 'warn'); return; }
              await loadDataFromServer();
              renderApp();
              toast('Barbero desactivado.', 'success');
            } catch (err) { console.error(err); toast('No se pudo desactivar: ' + ((err && err.message) ? err.message : 'error'), 'error'); }
          }
        });
      });
      actions.appendChild(delBtn);
      tr.appendChild(actions);
      tbody.appendChild(tr);
    });
  }

  function getSelectedConfigBarber() {
    const barbers = state.data.barbers.slice();
    if (barbers.length === 0) return null;
    if (!state.selectedConfigBarberId || !barbers.some((bb) => bb.id === state.selectedConfigBarberId)) {
      state.selectedConfigBarberId = barbers[0].id;
    }
    return barbers.find((bb) => bb.id === state.selectedConfigBarberId) || barbers[0];
  }

  function renderServicesConfig() {
    const sel = $('cfg-service-barber');
    const tbody = $('cfg-services-body');
    clearEl(tbody);

    const barbers = state.data.barbers.slice();
    if (sel) {
      clearEl(sel);
      if (barbers.length === 0) {
        sel.appendChild(el('option', { value: '', text: 'No hay barberos' }));
      } else {
        if (!state.selectedConfigBarberId || !barbers.some((bb) => bb.id === state.selectedConfigBarberId)) {
          state.selectedConfigBarberId = barbers[0].id;
        }
        barbers.forEach((bb) => {
          const opt = el('option', { value: bb.id, text: barberDisplayName(bb) + (bb.active ? '' : ' (inactivo)') });
          if (bb.id === state.selectedConfigBarberId) opt.selected = true;
          sel.appendChild(opt);
        });
        sel.onchange = () => { state.selectedConfigBarberId = sel.value; renderServicesConfig(); };
      }
    }

    const barber = getSelectedConfigBarber();
    if (!barber) {
      const tr = el('tr', { className: 'empty-row' });
      tr.appendChild(el('td', { attrs: { colspan: '8' }, text: 'Primero creá un barbero (en Supabase) y después configurá sus servicios.' }));
      tbody.appendChild(tr);
      return;
    }

    const services = state.data.services.filter((sv) => sv.barberId === barber.id);
    if (services.length === 0) {
      const tr = el('tr', { className: 'empty-row' });
      tr.appendChild(el('td', { attrs: { colspan: '8' }, text: 'Este barbero no tiene servicios configurados. Agregá uno abajo.' }));
      tbody.appendChild(tr);
      return;
    }

    services.forEach((svc) => {
      const tr = el('tr');
      tr.appendChild(el('td', { html: '<span class="td-strong">' + escapeHTML(svc.name) + '</span>' }));
      tr.appendChild(el('td', { className: 'td-money', text: formatMoney(svc.price) }));
      tr.appendChild(el('td', { text: String(svc.durationMin || 30) + ' min' }));
      tr.appendChild(el('td', { text: String(svc.barberPct) + '%' }));
      tr.appendChild(el('td', { className: 'td-muted', text: String(svc.shopPct) + '%' }));
      const gains = calcAmounts(svc, svc.price);
      tr.appendChild(el('td', { className: 'td-money positive', text: formatMoney(gains.barberAmount) }));

      const tdActive = el('td');
      const label = el('label', { className: 'toggle' });
      const chk = el('input', { type: 'checkbox', checked: svc.active });
      chk.addEventListener('change', async () => {
        chk.disabled = true;
        try {
          const { error } = await sbEnsure().from('services').update({ active: chk.checked }).eq('id', svc.id);
          if (error) throw error;
          svc.active = chk.checked;
          renderApp();
        } catch (err) { console.error(err); chk.checked = !chk.checked; chk.disabled = false; toast('No se pudo actualizar el servicio: ' + ((err && err.message) ? err.message : 'error'), 'error'); }
      });
      label.appendChild(chk);
      label.appendChild(el('span', { text: svc.active ? 'Activo' : 'Inactivo' }));
      tdActive.appendChild(label);
      tr.appendChild(tdActive);

      const actions = el('td', { className: 'td-actions' });
      const editBtn = el('button', { className: 'table-btn', type: 'button', text: 'Editar' });
      editBtn.addEventListener('click', () => openEditServiceModal(svc));
      actions.appendChild(editBtn);
      const delBtn = el('button', { className: 'table-btn table-btn-danger', type: 'button', text: 'Borrar' });
      delBtn.addEventListener('click', () => {
        confirmDialog({
          eyebrow: 'Servicios',
          title: '¿Eliminar "' + svc.name + '"?',
          message: 'Se va a quitar este servicio de la lista de ' + barberDisplayName(barber) + '. Los registros anteriores se conservan.',
          confirmLabel: 'Sí, eliminar',
          confirmClass: 'btn-danger',
          onConfirm: async () => {
            try {
              const { error } = await sbEnsure().from('services').delete().eq('id', svc.id);
              if (error) throw error;
              await loadDataFromServer();
              renderApp();
              toast('Servicio eliminado.', 'success');
            } catch (err) { console.error(err); toast('No se pudo eliminar: ' + ((err && err.message) || 'error') + '. Podés desactivarlo.', 'error'); }
          }
        });
      });
      actions.appendChild(delBtn);
      tr.appendChild(actions);
      tbody.appendChild(tr);
    });
  }

  function openEditServiceModal(svc) {
    const wrap = el('div', { className: 'form-stack' });
    const nameField = el('label', { className: 'field' });
    nameField.appendChild(el('span', { className: 'field-label', text: 'Nombre del servicio' }));
    const nameInput = el('input', { className: 'input', attrs: { type: 'text', maxlength: '50' } });
    nameInput.value = svc.name || '';
    nameField.appendChild(nameInput);

    const priceField = el('label', { className: 'field' });
    priceField.appendChild(el('span', { className: 'field-label', text: 'Precio (₲)' }));
    const priceInput = el('input', { className: 'input', attrs: { type: 'number', min: '0', step: '1000' } });
    priceInput.value = String(Number(svc.price) || 0);
    priceField.appendChild(priceInput);

    const durationField = el('label', { className: 'field' });
    durationField.appendChild(el('span', { className: 'field-label', text: 'Duración (min)' }));
    const durationInput = el('input', { className: 'input', attrs: { type: 'number', min: '5', max: '480', step: '5' } });
    durationInput.value = String(svc.durationMin || 30);
    durationField.appendChild(durationInput);

    const pctGrid = el('div', { className: 'form-grid' });
    const barberPctField = el('label', { className: 'field' });
    barberPctField.appendChild(el('span', { className: 'field-label', text: '% para el barbero' }));
    const barberPctInput = el('input', { className: 'input', attrs: { type: 'number', min: '0', max: '100', step: '1' } });
    barberPctInput.value = String(svc.barberPct != null ? svc.barberPct : 50);
    barberPctField.appendChild(barberPctInput);
    const shopPctField = el('label', { className: 'field' });
    shopPctField.appendChild(el('span', { className: 'field-label', text: '% para la barbería' }));
    const shopPctInput = el('input', { className: 'input', attrs: { type: 'number', min: '0', max: '100', step: '1' } });
    shopPctInput.value = String(100 - (svc.barberPct != null ? svc.barberPct : 50));
    shopPctField.appendChild(shopPctInput);
    pctGrid.appendChild(barberPctField);
    pctGrid.appendChild(shopPctField);

    const hint = el('p', { className: 'field-hint', text: 'Ejemplo: 50 y 50 = mitad y mitad. Siempre suman 100%.' });
    const preview = el('p', { className: 'muted small' });
    const err = el('p', { className: 'form-error', attrs: { role: 'alert' } });
    function refreshSplitPreview() {
      const price = Number(priceInput.value) || 0;
      const barberPct = clampPercent(barberPctInput.value);
      const shopPct = 100 - barberPct;
      if (document.activeElement !== shopPctInput) shopPctInput.value = String(shopPct);
      const barberAmount = Math.round(price * (barberPct / 100));
      const shopAmount = price - barberAmount;
      preview.textContent = 'Con este precio: barbero ' + formatMoney(barberAmount) + ' (' + barberPct + '%) · barbería ' + formatMoney(shopAmount) + ' (' + shopPct + '%).';
    }
    barberPctInput.addEventListener('input', () => { err.textContent = ''; refreshSplitPreview(); });
    shopPctInput.addEventListener('input', () => { err.textContent = ''; const shop = clampPercent(shopPctInput.value); barberPctInput.value = String(100 - shop); refreshSplitPreview(); });
    priceInput.addEventListener('input', refreshSplitPreview);
    refreshSplitPreview();

    wrap.appendChild(nameField); wrap.appendChild(priceField); wrap.appendChild(durationField); wrap.appendChild(pctGrid); wrap.appendChild(hint); wrap.appendChild(preview); wrap.appendChild(err);

    const cancel = el('button', { className: 'btn btn-ghost', type: 'button', text: 'Cancelar' });
    cancel.addEventListener('click', closeModal);
    const save = el('button', { className: 'btn btn-primary', type: 'button', text: 'Guardar cambios' });
    save.addEventListener('click', async () => {
      const name = nameInput.value.trim();
      const priceRaw = priceInput.value.trim();
      const price = Number(priceRaw);
      const durationRaw = durationInput.value.trim();
      const durationMin = Number(durationRaw);
      const barberPctNum = Number(barberPctInput.value.trim());
      if (!name) { err.textContent = 'Escribí el nombre del servicio.'; nameInput.focus(); return; }
      if (name.length > 50) { err.textContent = 'El nombre del servicio no puede superar los 50 caracteres.'; nameInput.focus(); return; }
      if (!priceRaw || !isValidPriceValue(price)) { err.textContent = 'Ingresá un precio válido (entero, mayor a 0 y hasta 1.000.000.000).'; priceInput.focus(); return; }
      if (durationRaw === '' || !Number.isInteger(durationMin) || durationMin < 5 || durationMin > 480) { err.textContent = 'La duración tiene que ser un número entero entre 5 y 480 minutos.'; durationInput.focus(); return; }
      if (!Number.isFinite(barberPctNum) || barberPctNum < 0 || barberPctNum > 100) { err.textContent = 'El % para el barbero tiene que estar entre 0 y 100.'; barberPctInput.focus(); return; }
      const barberPct = clampPercent(barberPctNum);
      save.disabled = true;
      try {
        const { error } = await sbEnsure().from('services').update({ name, price, duration_min: durationMin, barber_pct: barberPct }).eq('id', svc.id);
        if (error) throw error;
        closeModal();
        await loadDataFromServer();
        renderApp();
        toast('Servicio actualizado.', 'success');
      } catch (e2) {
        console.error(e2);
        err.textContent = 'No se pudo guardar el servicio: ' + ((e2 && e2.message) ? e2.message : 'Revisá tu conexión.');
        save.disabled = false;
      }
    });
    openModal({ eyebrow: 'Servicios', title: 'Editar servicio', bodyNodes: [wrap], footerNodes: [cancel, save] });
  }

  async function handleAddService(e) {
    e.preventDefault();
    const barber = getSelectedConfigBarber();
    const name = $('new-svc-name').value.trim();
    const priceRaw = $('new-svc-price').value.trim();
    const durationRaw = $('new-svc-duration').value.trim();
    const durationMin = Number(durationRaw);
    const barberPctRaw = $('new-svc-barber-pct').value.trim();
    const shopPctRaw = $('new-svc-shop-pct').value.trim();
    const price = Number(priceRaw);
    const msg = $('service-form-msg');
    msg.textContent = '';
    msg.className = 'form-msg';
    if (!state.currentUser || state.currentUser.role !== 'admin') { msg.textContent = 'Solo el administrador puede configurar servicios.'; msg.classList.add('error'); return; }
    if (!barber) { msg.textContent = 'Primero elegí un barbero.'; msg.classList.add('error'); return; }
    if (!name) { msg.textContent = 'Escribí el nombre del servicio.'; msg.classList.add('error'); return; }
    if (name.length > 50) { msg.textContent = 'El nombre del servicio no puede superar los 50 caracteres.'; msg.classList.add('error'); return; }
    if (!priceRaw || !isValidPriceValue(price)) { msg.textContent = 'Ingresá un precio válido (entero, mayor a 0 y hasta 1.000.000.000).'; msg.classList.add('error'); return; }
    if (durationRaw === '' || !Number.isInteger(durationMin) || durationMin < 5 || durationMin > 480) { msg.textContent = 'La duración tiene que ser un número entero entre 5 y 480 minutos.'; msg.classList.add('error'); return; }
    const barberPctNum = Number(barberPctRaw);
    if (barberPctRaw === '' || !Number.isFinite(barberPctNum)) { msg.textContent = 'Ingresá el % para el barbero (0 a 100).'; msg.classList.add('error'); return; }
    if (barberPctNum < 0 || barberPctNum > 100) { msg.textContent = 'El % para el barbero tiene que estar entre 0 y 100.'; msg.classList.add('error'); return; }
    if (shopPctRaw !== '' && (!Number.isFinite(Number(shopPctRaw)) || Number(shopPctRaw) < 0 || Number(shopPctRaw) > 100)) { msg.textContent = 'El % para la barbería tiene que estar entre 0 y 100.'; msg.classList.add('error'); return; }
    const barberPct = clampPercent(barberPctNum);
    const submitBtn = e.currentTarget ? e.currentTarget.querySelector('button[type="submit"]') : null;
    if (submitBtn) submitBtn.disabled = true;
    try {
      const { error } = await sbEnsure().from('services').insert({ barber_id: barber.id, name, price, duration_min: durationMin, barber_pct: barberPct, active: true, show_in_booking: true });
      if (error) throw error;
      $('new-svc-name').value = '';
      $('new-svc-price').value = '';
      $('new-svc-duration').value = '30';
      $('new-svc-barber-pct').value = '';
      $('new-svc-shop-pct').value = '';
      await loadDataFromServer();
      renderApp();
      toast('Servicio agregado a ' + barberDisplayName(barber) + ': ' + name, 'success');
    } catch (err) {
      console.error(err);
      msg.textContent = 'No se pudo guardar el servicio: ' + ((err && err.message) ? err.message : 'Revisá tu conexión.');
      msg.classList.add('error');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  // --------------------------------------------------
  // MANTENIMIENTO (SOLO ADMIN)
  // --------------------------------------------------
  function pad2(n){ return String(n).padStart(2, '0'); }
  function fileStamp(d){
    const x = d || new Date();
    return x.getFullYear() + '-' + pad2(x.getMonth() + 1) + '-' + pad2(x.getDate()) + '_' + pad2(x.getHours()) + pad2(x.getMinutes());
  }
  function todayYMD(){
    const d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function dateInputToCutoffISO(value){
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!m) return '';
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
    if (isNaN(d.getTime())) return '';
    if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return '';
    return d.toISOString();
  }
  function csvCell(value){
    let str = value == null ? '' : String(value);
    // Evitar que Excel/Sheets interpreten fórmulas escritas en nombres o clientes
    if (/^[=+\-@\t\r]/.test(str) || /^\s+[=+\-@]/.test(str)) str = "'" + str;
    if (/[";\r\n]/.test(str)) str = '"' + str.replace(/"/g, '""') + '"';
    return str;
  }
  function csvText(rows){
    return '\uFEFF' + rows.map((row) => row.map(csvCell).join(';')).join('\r\n') + '\r\n';
  }
  function downloadTextFile(filename, content, mime){
    const blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function exportRecordsCsv(){
    const records = state.data.records
      .filter((r) => !r.deletedAt)
      .slice()
      .sort((a, b) => toDate(b.date) - toDate(a.date));
    const rows = [[
      'Fecha y hora', 'Barbero', 'Servicio', 'Cliente', 'Forma de pago',
      'Total (Gs)', '% barbero', 'Parte barbero (Gs)', 'Parte barbería (Gs)'
    ]];
    records.forEach((r) => {
      const isTransfer = r.paymentMethod === 'transferencia';
      rows.push([
        formatDateTime(r.date),
        r.barberName || '',
        r.serviceName || '',
        isTransfer ? clientDisplayName(r) : '',
        isTransfer ? 'Transferencia' : 'Efectivo',
        Number(r.price) || 0,
        Number(r.barberPct) || 0,
        Number(r.barberAmount) || 0,
        Number(r.shopAmount) || 0
      ]);
    });
    downloadTextFile('titi-registros-' + fileStamp() + '.csv', csvText(rows), 'text/csv;charset=utf-8');
    toast('Registros exportados: ' + records.length + '.', 'success');
  }

  function exportClosuresCsv(){
    const closures = (state.data.closures || [])
      .slice()
      .sort((a, b) => toDate(b.date) - toDate(a.date));
    const rows = [[
      'Fecha de cierre', 'Semana', 'Total (Gs)', 'Efectivo (Gs)', 'Transferencia (Gs)',
      'Parte barbería (Gs)', 'Parte barberos (Gs)', 'Servicios'
    ]];
    closures.forEach((c) => {
      rows.push([
        formatDateTime(c.date),
        c.weekLabel || '',
        Number(c.total) || 0,
        c.cash == null ? '' : Number(c.cash) || 0,
        c.transfer == null ? '' : Number(c.transfer) || 0,
        Number(c.shop) || 0,
        Number(c.barber) || 0,
        Number(c.count) || 0
      ]);
    });
    downloadTextFile('titi-cierres-' + fileStamp() + '.csv', csvText(rows), 'text/csv;charset=utf-8');
    toast('Cierres exportados: ' + closures.length + '.', 'success');
  }

  async function exportBookingsCsv(){
    const res = await fetchAllRows(() => sbEnsure()
      .from('bookings')
      .select('id,booking_date,start_time,duration_min,service_name,barber_id,client_name,client_phone,note,deposit_confirmed,status,source,created_at')
      .order('booking_date', { ascending: false })
      .order('start_time', { ascending: false }));
    if (res.error) {
      console.error(res.error);
      toast('No se pudieron exportar las reservas web.', 'error');
      return;
    }
    const bookings = res.data || [];
    const barberName = (id) => {
      const b = (state.data.barbers || []).find((x) => x.id === id);
      return b ? (b.name || '') : '';
    };
    const statusLabel = { confirmada: 'Confirmada', cancelada: 'Cancelada', completada: 'Completada', no_asistio: 'No asistió' };
    const rows = [[
      'Fecha', 'Hora', 'Duración (min)', 'Barbero', 'Servicio', 'Cliente', 'Teléfono',
      'Nota', 'Seña confirmada', 'Estado', 'Origen', 'Creado'
    ]];
    bookings.forEach((bk) => {
      rows.push([
        bk.booking_date || '',
        String(bk.start_time || '').slice(0, 5),
        Number(bk.duration_min) || 0,
        barberName(bk.barber_id),
        bk.service_name || '',
        bk.client_name || '',
        bk.client_phone || '',
        bk.note || '',
        bk.deposit_confirmed ? 'Sí' : 'No',
        statusLabel[bk.status] || bk.status || '',
        bk.source || '',
        formatDateTime(bk.created_at || bk.booking_date)
      ]);
    });
    downloadTextFile('titi-reservas-web-' + fileStamp() + '.csv', csvText(rows), 'text/csv;charset=utf-8');
    toast('Reservas web exportadas: ' + bookings.length + '.', 'success');
  }

  function buildBackup(){
    const u = state.currentUser || {};
    return {
      app: 'Titi Gestión en línea',
      version: 1,
      exported_at: new Date().toISOString(),
      exported_by: { id: u.id || '', name: u.name || '', email: u.email || '' },
      business: state.data.business || (state.data.settings && state.data.settings.business) || null,
      settings: state.data.settings || null,
      services: state.data.services || [],
      profiles: (state.data.barbers || []).map((b) => ({
        id: b.id, name: b.name, role: b.role, active: b.active, phone: b.phone, email: b.email
      })),
      records: state.data.records || [],
      closures: state.data.closures || [],
      // Datos de la página de reservas (se cargan antes de descargar el respaldo)
      booking_settings: reservasData.settings || null,
      booking_holidays: reservasData.holidays || [],
      booking_gallery: (reservasData.gallery || []).map((g) => ({
        id: g.id, image_url: g.image_url, caption: g.caption,
        sort_order: g.sort_order, active: g.active, storage_path: g.storage_path || null
      })),
      bookings: reservasData.bookings || []
    };
  }
  function exportBackup(){
    const backup = buildBackup();
    downloadTextFile('titi-respaldo-' + fileStamp() + '.json', JSON.stringify(backup, null, 2), 'application/json;charset=utf-8');
    return backup;
  }

  function getCutoffInfo(dateValue, items){
    const value = String(dateValue || '');
    if (!value) return { valid: false, reason: 'empty', count: 0, iso: '' };
    if (value > todayYMD()) return { valid: false, reason: 'future', count: 0, iso: '' };
    const iso = dateInputToCutoffISO(value);
    if (!iso) return { valid: false, reason: 'empty', count: 0, iso: '' };
    const cutoff = new Date(iso);
    const count = (items || []).filter((it) => toDate(it.date) < cutoff).length;
    return { valid: true, reason: '', count: count, iso: iso };
  }

  // Reservas web: la fecha de corte es un día (date), no un instante, para que
  // "anteriores al 20/12" no incluya las reservas del propio 20/12.
  let bookingsCutoffCache = { date: '', count: 0, loading: false, seq: 0 };

  function getBookingCutoffInfo(dateValue){
    const value = String(dateValue || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return { valid: false, reason: 'empty', count: 0, iso: '' };
    if (value > todayYMD()) return { valid: false, reason: 'future', count: 0, iso: '' };
    return { valid: true, reason: '', count: 0, iso: value };
  }

  function applyBookingsCutoff(date, count){
    const info = $('maint-bookings-before-info');
    const btn = $('maint-purge-bookings-before');
    if (info) {
      if (count === 0) info.textContent = 'No hay reservas web anteriores al ' + formatDate(date) + '.';
      else info.textContent = (count === 1
        ? 'Se borraría 1 reserva web anterior al '
        : 'Se borrarían ' + count + ' reservas web anteriores al ') + formatDate(date) + '.';
    }
    if (btn) btn.disabled = count === 0;
  }

  async function refreshBookingsCutoff(force){
    const input = $('maint-bookings-before');
    const info = $('maint-bookings-before-info');
    const btn = $('maint-purge-bookings-before');
    if (!input || !info || !btn) return;
    input.max = todayYMD();
    const meta = getBookingCutoffInfo(input.value);
    if (!meta.valid) {
      info.textContent = meta.reason === 'future'
        ? 'La fecha no puede ser posterior a hoy.'
        : 'Elegí una fecha para ver cuántas reservas se borrarían (se borran las anteriores a ese día, sin incluirlo).';
      btn.disabled = true;
      return;
    }
    if (!force && bookingsCutoffCache.date === meta.iso && !bookingsCutoffCache.loading) {
      applyBookingsCutoff(meta.iso, bookingsCutoffCache.count);
      return;
    }
    const seq = ++bookingsCutoffCache.seq;
    bookingsCutoffCache = { date: meta.iso, count: 0, loading: true, seq };
    btn.disabled = true;
    info.textContent = 'Contando reservas...';
    try {
      const count = await rpcCount('admin_count_bookings_before', { p_before: meta.iso });
      if (seq !== bookingsCutoffCache.seq) return;
      bookingsCutoffCache = { date: meta.iso, count: count, loading: false, seq: seq };
      applyBookingsCutoff(meta.iso, count);
    } catch (e) {
      console.error(e);
      if (seq !== bookingsCutoffCache.seq) return;
      bookingsCutoffCache = { date: '', count: 0, loading: false, seq: seq };
      info.textContent = 'No se pudo contar las reservas. Revisá que hayas ejecutado la migración de mantenimiento de reservas.';
      btn.disabled = true;
    }
  }

  function renderMaintenanceSection(){
    const user = state.currentUser;
    if (!user || user.role !== 'admin') return;
    const today = todayYMD();
    const trash = state.data.records.filter((r) => r.deletedAt).length;
    const inactive = state.data.services.filter((sv) => !sv.active).length;
    const setText = (id, v) => { const n = $(id); if (n) n.textContent = String(v); };
    setText('maint-trash-count', trash);
    setText('maint-inactive-services-count', inactive);
    const trashBtn = $('maint-purge-trash');
    if (trashBtn) trashBtn.disabled = trash === 0;
    const inactiveBtn = $('maint-purge-inactive-services');
    if (inactiveBtn) inactiveBtn.disabled = inactive === 0;

    const recInput = $('maint-records-before');
    const recInfo = $('maint-records-before-info');
    const recBtn = $('maint-purge-records-before');
    if (recInput) recInput.max = today;
    const rec = getCutoffInfo(recInput ? recInput.value : '', state.data.records);
    if (recInfo) {
      if (rec.reason === 'future') recInfo.textContent = 'La fecha no puede ser posterior a hoy.';
      else if (!rec.valid) recInfo.textContent = 'Elegí una fecha para ver cuántos registros se borrarían (se borran los anteriores a ese día, sin incluirlo).';
      else recInfo.textContent = (rec.count === 1
        ? 'Se borraría 1 registro anterior al '
        : 'Se borrarían ' + rec.count + ' registros anteriores al ') + formatDate(rec.iso) + ' (incluye los de la papelera).';
    }
    if (recBtn) recBtn.disabled = !rec.valid || rec.count === 0;

    const cloInput = $('maint-closures-before');
    const cloInfo = $('maint-closures-before-info');
    const cloBtn = $('maint-purge-closures-before');
    if (cloInput) cloInput.max = today;
    const clo = getCutoffInfo(cloInput ? cloInput.value : '', state.data.closures || []);
    if (cloInfo) {
      if (clo.reason === 'future') cloInfo.textContent = 'La fecha no puede ser posterior a hoy.';
      else if (!clo.valid) cloInfo.textContent = 'Elegí una fecha para ver cuántos cierres se borrarían (se borran los anteriores a ese día, sin incluirlo).';
      else cloInfo.textContent = (clo.count === 1
        ? 'Se borraría 1 cierre anterior al '
        : 'Se borrarían ' + clo.count + ' cierres anteriores al ') + formatDate(clo.iso) + '.';
    }
    if (cloBtn) cloBtn.disabled = !clo.valid || clo.count === 0;
    refreshBookingsCutoff();
  }

  async function rpcCount(fnName, args){
    const res = args ? await sbEnsure().rpc(fnName, args) : await sbEnsure().rpc(fnName);
    if (res.error) throw res.error;
    return Number(res.data) || 0;
  }

  function openPurgeConfirm(opts){
    const wrap = el('div', { className: 'form-stack' });
    wrap.appendChild(el('p', { className: 'modal-note', text: opts.summary || '' }));
    wrap.appendChild(el('p', { className: 'muted small', text: 'Antes de borrar se descarga un respaldo completo (JSON). Para confirmar, escribí BORRAR y tu contraseña actual.' }));

    const f1 = el('label', { className: 'field' });
    f1.appendChild(el('span', { className: 'field-label', text: 'Tu contraseña actual' }));
    const passInput = el('input', { className: 'input', attrs: { type: 'password', autocomplete: 'current-password', placeholder: 'Contraseña' } });
    f1.appendChild(passInput);

    const f2 = el('label', { className: 'field' });
    f2.appendChild(el('span', { className: 'field-label', text: 'Escribí BORRAR para confirmar' }));
    const wordInput = el('input', { className: 'input', attrs: { type: 'text', autocomplete: 'off', autocapitalize: 'characters', placeholder: 'BORRAR' } });
    f2.appendChild(wordInput);

    const err = el('p', { className: 'form-error', attrs: { role: 'alert' } });
    wrap.appendChild(f1); wrap.appendChild(f2); wrap.appendChild(err);

    const cancel = el('button', { className: 'btn btn-ghost', type: 'button', text: 'Cancelar' });
    cancel.addEventListener('click', closeModal);
    const ok = el('button', { className: 'btn btn-danger', type: 'button', text: opts.confirmLabel || 'Borrar' });
    ok.addEventListener('click', async () => {
      if (ok.disabled) return;
      err.textContent = '';
      const pass = passInput.value || '';
      const word = wordInput.value.trim();
      if (!pass) { err.textContent = 'Escribí tu contraseña actual.'; passInput.focus(); return; }
      if (word !== 'BORRAR') { err.textContent = 'Escribí exactamente BORRAR para confirmar.'; wordInput.focus(); return; }
      const email = (state.currentUser && state.currentUser.email) || '';
      if (!email) { err.textContent = 'No se pudo obtener tu correo.'; return; }
      ok.disabled = true;
      cancel.disabled = true;
      // El respaldo incluye también las reservas web: hay que cargarlas antes de borrar.
      const loaded = await ensureReservasLoaded(true);
      if (!loaded) {
        err.textContent = 'No se pudieron cargar las reservas web para el respaldo; no se borró nada.';
        ok.disabled = false; cancel.disabled = false;
        return;
      }
      // Respaldo automático antes de cualquier borrado (se dispara en el clic, sin esperar la red)
      try { exportBackup(); } catch (eBackup) {
        console.error(eBackup);
        err.textContent = 'No se pudo generar el respaldo; no se borró nada.';
        ok.disabled = false; cancel.disabled = false;
        return;
      }
      try {
        const verify = await sbEnsure().auth.signInWithPassword({ email: email, password: pass });
        if (verify.error) {
          err.textContent = 'La contraseña actual no es correcta.';
          ok.disabled = false; cancel.disabled = false; passInput.focus();
          return;
        }
        const n = await opts.run();
        closeModal();
        await loadDataFromServer();
        renderApp();
        const msg = $('maint-msg');
        if (msg) { msg.textContent = (opts.doneMessage || 'Depuración completada') + ': ' + n + (n === 1 ? ' eliminado.' : ' eliminados.'); msg.className = 'form-msg ok'; }
        toast((opts.doneMessage || 'Depuración completada') + ': ' + n + (n === 1 ? ' eliminado.' : ' eliminados.'), 'success');
      } catch (e) {
        console.error(e);
        err.textContent = 'No se pudo completar: ' + ((e && e.message) ? e.message : 'Revisá tu conexión.');
        ok.disabled = false; cancel.disabled = false;
      }
    });
    openModal({ eyebrow: 'Mantenimiento', title: opts.title || 'Confirmar depuración', bodyNodes: [wrap], footerNodes: [cancel, ok] });
    passInput.focus();
  }

  function handlePurgeTrash(){
    if (!state.currentUser || state.currentUser.role !== 'admin') return;
    const trash = state.data.records.filter((r) => r.deletedAt).length;
    if (!trash) { toast('La papelera está vacía.', 'warn'); return; }
    openPurgeConfirm({
      title: '¿Vaciar la papelera?',
      summary: (trash === 1
        ? 'Se eliminará definitivamente 1 registro borrado'
        : 'Se eliminarán definitivamente ' + trash + ' registros borrados') + ' de la papelera. No se pueden recuperar.',
      confirmLabel: 'Vaciar papelera',
      run: () => rpcCount('admin_purge_soft_deleted_records'),
      doneMessage: 'Papelera vaciada'
    });
  }

  function handlePurgeRecordsBefore(){
    if (!state.currentUser || state.currentUser.role !== 'admin') return;
    const input = $('maint-records-before');
    const info = getCutoffInfo(input ? input.value : '', state.data.records);
    if (!info.valid) { toast(info.reason === 'future' ? 'La fecha no puede ser posterior a hoy.' : 'Elegí una fecha válida.', 'warn'); if (input) input.focus(); return; }
    if (!info.count) { toast('No hay registros anteriores a esa fecha.', 'warn'); return; }
    const count = info.count;
    openPurgeConfirm({
      title: '¿Borrar registros anteriores?',
      summary: (count === 1
        ? 'Se eliminará 1 registro con fecha anterior al '
        : 'Se eliminarán ' + count + ' registros con fecha anterior al ') + formatDate(info.iso) + '. Incluye registros activos y de la papelera.',
      confirmLabel: 'Borrar registros',
      run: () => rpcCount('admin_purge_records_before', { p_before: info.iso }),
      doneMessage: 'Registros anteriores eliminados'
    });
  }

  function handlePurgeClosuresBefore(){
    if (!state.currentUser || state.currentUser.role !== 'admin') return;
    const input = $('maint-closures-before');
    const info = getCutoffInfo(input ? input.value : '', state.data.closures || []);
    if (!info.valid) { toast(info.reason === 'future' ? 'La fecha no puede ser posterior a hoy.' : 'Elegí una fecha válida.', 'warn'); if (input) input.focus(); return; }
    if (!info.count) { toast('No hay cierres anteriores a esa fecha.', 'warn'); return; }
    const count = info.count;
    openPurgeConfirm({
      title: '¿Borrar cierres anteriores?',
      summary: (count === 1
        ? 'Se eliminará 1 cierre semanal con fecha anterior al '
        : 'Se eliminarán ' + count + ' cierres semanales con fecha anterior al ') + formatDate(info.iso) + '.',
      confirmLabel: 'Borrar cierres',
      run: () => rpcCount('admin_purge_closures_before', { p_before: info.iso }),
      doneMessage: 'Cierres anteriores eliminados'
    });
  }

  function handlePurgeInactiveServices(){
    if (!state.currentUser || state.currentUser.role !== 'admin') return;
    const inactive = state.data.services.filter((sv) => !sv.active).length;
    if (!inactive) { toast('No hay servicios inactivos.', 'warn'); return; }
    openPurgeConfirm({
      title: '¿Borrar servicios inactivos?',
      summary: (inactive === 1
        ? 'Se eliminará 1 servicio inactivo'
        : 'Se eliminarán ' + inactive + ' servicios inactivos') + ' de la lista. Los registros anteriores conservan el nombre del servicio.',
      confirmLabel: 'Borrar inactivos',
      run: () => rpcCount('admin_purge_inactive_services'),
      doneMessage: 'Servicios inactivos eliminados'
    });
  }

  async function handlePurgeBookingsBefore(){
    if (!state.currentUser || state.currentUser.role !== 'admin') return;
    const input = $('maint-bookings-before');
    const meta = getBookingCutoffInfo(input ? input.value : '');
    if (!meta.valid) {
      toast(meta.reason === 'future' ? 'La fecha no puede ser posterior a hoy.' : 'Elegí una fecha válida.', 'warn');
      if (input) input.focus();
      return;
    }
    const loaded = await ensureReservasLoaded(true);
    if (!loaded) { toast('No se pudieron cargar las reservas web; no se borró nada.', 'error'); return; }
    let count;
    try {
      count = await rpcCount('admin_count_bookings_before', { p_before: meta.iso });
    } catch (e) {
      console.error(e);
      toast('No se pudo contar las reservas. Revisá la migración de mantenimiento.', 'error');
      return;
    }
    if (!count) { toast('No hay reservas web anteriores a esa fecha.', 'warn'); return; }
    openPurgeConfirm({
      title: '¿Borrar reservas web antiguas?',
      summary: (count === 1
        ? 'Se eliminará definitivamente 1 reserva web con fecha anterior al '
        : 'Se eliminarán definitivamente ' + count + ' reservas web con fecha anterior al ')
        + formatDate(meta.iso) + '. No se tocan las reservas de ese día ni las futuras. Antes se descarga un respaldo con las reservas.',
      confirmLabel: 'Borrar reservas',
      run: async () => {
        const n = await rpcCount('admin_purge_bookings_before', { p_before: meta.iso });
        reservasLoaded = false;
        bookingsCutoffCache.date = '';
        return n;
      },
      doneMessage: 'Reservas web anteriores eliminadas'
    });
  }

  function openChangePasswordModal(){
    const wrap = el('div',{className:'form-stack'});
    wrap.appendChild(el('p',{className:'muted',text:'Cambiá tu propia contraseña. Ingresá la actual y la nueva (mínimo 8 caracteres).'}));
    const makeField = (label, placeholder, autocomplete) => {
      const f = el('label',{className:'field'});
      f.appendChild(el('span',{className:'field-label',text:label}));
      const input = el('input',{className:'input', attrs:{type:'password', autocomplete:autocomplete, placeholder:placeholder}});
      f.appendChild(input);
      return { field: f, input: input };
    };
    const cur = makeField('Contraseña actual','Tu contraseña actual','current-password');
    const n1 = makeField('Nueva contraseña','Mínimo 8 caracteres','new-password');
    const n2 = makeField('Repetir contraseña','Repetí la contraseña nueva','new-password');
    const err = el('p',{className:'form-error', attrs:{role:'alert'}});
    wrap.appendChild(cur.field); wrap.appendChild(n1.field); wrap.appendChild(n2.field); wrap.appendChild(err);
    const cancel = el('button',{className:'btn btn-ghost', type:'button', text:'Cancelar'}); cancel.addEventListener('click', closeModal);
    const save = el('button',{className:'btn btn-primary', type:'button', text:'Guardar contraseña'});
    save.addEventListener('click', async ()=>{
      err.textContent='';
      const actual = cur.input.value || '', a = n1.input.value || '', b = n2.input.value || '';
      if(!actual){ err.textContent='Escribí tu contraseña actual.'; cur.input.focus(); return; }
      if(a.length<8){ err.textContent='La nueva contraseña debe tener al menos 8 caracteres.'; n1.input.focus(); return; }
      if(a!==b){ err.textContent='Las contraseñas nuevas no coinciden.'; n2.input.focus(); return; }
      if(a===actual){ err.textContent='La nueva contraseña debe ser distinta de la actual.'; n1.input.focus(); return; }
      try{
        save.disabled=true;
        const { data: userData, error: userErr } = await sbEnsure().auth.getUser();
        if(userErr) throw userErr;
        const email = (userData && userData.user && userData.user.email) || (state.currentUser && state.currentUser.email) || '';
        if(!email) throw new Error('No se pudo obtener tu correo.');
        const verify = await sbEnsure().auth.signInWithPassword({ email: email, password: actual });
        if(verify.error){
          err.textContent='La contraseña actual no es correcta.';
          save.disabled=false;
          cur.input.focus();
          return;
        }
        const { error } = await sbEnsure().auth.updateUser({ password: a });
        if(error) throw error;
        closeModal();
        toast('Contraseña actualizada.', 'success');
      }catch(e){
        console.error(e);
        err.textContent='No se pudo cambiar la contraseña: ' + ((e && e.message) ? e.message : 'Revisá tu conexión.');
        save.disabled=false;
      }
    });
    openModal({eyebrow:'Mi cuenta', title:'Cambiar contraseña', bodyNodes:[wrap], footerNodes:[cancel, save]});
  }

  function openEditBarberModal(b, opts){
    const isSelf = !!(opts && opts.self);
    const canChangeRole = !isSelf && !!(state.currentUser && state.currentUser.role === 'admin');
    const canEditPhoto = !!(state.currentUser && state.currentUser.role === 'admin');
    const wrap = el('div',{className:'form-stack'});
    const nameField = el('label',{className:'field'});
    nameField.appendChild(el('span',{className:'field-label',text:'Nombre / seudónimo'}));
    const nameInput = el('input',{className:'input', attrs:{type:'text', maxlength:'40'}});
    nameInput.value = b.name || '';
    nameField.appendChild(nameInput);

    const phoneField = el('label',{className:'field'});
    phoneField.appendChild(el('span',{className:'field-label',text:'Teléfono (opcional)'}));
    const phoneInput = el('input',{className:'input', attrs:{type:'text', maxlength:'30'}});
    phoneInput.value = b.phone || '';
    phoneField.appendChild(phoneInput);

    const roleField = el('label',{className:'field'});
    roleField.appendChild(el('span',{className:'field-label',text:'Rol'}));
    const roleSel = el('select',{className:'input'});
    [['barbero','Barbero'],['admin','Administrador']].forEach(([v,l])=>{ const o=el('option',{text:l}); o.value=v; if(b.role===v) o.selected=true; roleSel.appendChild(o); });
    if(!canChangeRole) roleSel.disabled = true;
    roleField.appendChild(roleSel);

    // Foto de perfil: el administrador puede subir, cambiar o quitar la foto.
    const initialPhoto = b.photo || '';
    const photoField = el('div',{className:'field'});
    photoField.appendChild(el('span',{className:'field-label',text:'Foto de perfil (opcional)'}));
    const photoRow = el('div',{className:'photo-edit-row'});
    const photoPreview = el('span',{className:'avatar-lg'});
    const photoControls = el('div',{className:'photo-edit-controls'});
    let pendingFile = null;
    let pendingObjectUrl = null;
    let removePhoto = false;

    const photoInitials = () => {
      const initials = (b.name || '').match(/\b(\w)/g) || [];
      return (initials.length ? initials.slice(0,2).join('') : '—').toUpperCase();
    };
    const renderPhotoPreview = () => {
      photoPreview.innerHTML = '';
      photoPreview.className = 'avatar-lg';
      let src = '';
      if (pendingFile) src = pendingObjectUrl || '';
      else if (!removePhoto) src = initialPhoto;
      if (src) {
        photoPreview.className = 'avatar-lg has-photo';
        const img = document.createElement('img');
        img.className = 'avatar-img';
        img.alt = '';
        img.src = src;
        img.onerror = () => { photoPreview.innerHTML = ''; photoPreview.className = 'avatar-lg'; photoPreview.textContent = photoInitials(); };
        photoPreview.appendChild(img);
      } else {
        photoPreview.textContent = photoInitials();
      }
    };
    renderPhotoPreview();
    photoRow.appendChild(photoPreview);

    if (canEditPhoto) {
      const fileInput = el('input',{type:'file', accept:'image/*', className:'input input-file'});
      fileInput.style.display = 'none';
      const changeBtn = el('button',{className:'btn btn-ghost btn-small', type:'button', text: initialPhoto ? 'Cambiar foto' : 'Subir foto'});
      const removeBtn = el('button',{className:'btn btn-danger btn-small', type:'button', text:'Quitar foto'});
      const undoBtn = el('button',{className:'btn btn-ghost btn-small', type:'button', text:'Deshacer'});
      const photoHint = el('p',{className:'muted small', text:''});
      const btnRow = el('div',{className:'maint-inline'});
      btnRow.appendChild(changeBtn);
      btnRow.appendChild(removeBtn);
      btnRow.appendChild(undoBtn);
      const refreshControls = () => {
        const hasPhoto = !!(pendingFile || (initialPhoto && !removePhoto));
        removeBtn.hidden = !hasPhoto;
        undoBtn.hidden = !removePhoto;
        if (pendingFile) photoHint.textContent = 'Nueva foto lista. Se guardará al tocar "Guardar cambios".';
        else if (removePhoto) photoHint.textContent = 'La foto se quitará al tocar "Guardar cambios".';
        else if (initialPhoto) photoHint.textContent = 'Podés cambiar o quitar la foto cuando quieras.';
        else photoHint.textContent = 'Sin foto. Podés subir una imagen (JPG, PNG o WebP).';
      };
      refreshControls();
      changeBtn.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', () => {
        const f = fileInput.files && fileInput.files[0];
        if (!f) return;
        if (f.type && !f.type.startsWith('image/')) {
          photoHint.textContent = 'Elegí un archivo de imagen.';
          fileInput.value = '';
          return;
        }
        if (pendingObjectUrl) URL.revokeObjectURL(pendingObjectUrl);
        pendingFile = f;
        pendingObjectUrl = URL.createObjectURL(f);
        removePhoto = false;
        renderPhotoPreview();
        refreshControls();
      });
      removeBtn.addEventListener('click', () => {
        if (pendingObjectUrl) { URL.revokeObjectURL(pendingObjectUrl); pendingObjectUrl = null; }
        pendingFile = null;
        fileInput.value = '';
        removePhoto = true;
        renderPhotoPreview();
        refreshControls();
      });
      undoBtn.addEventListener('click', () => {
        if (pendingObjectUrl) { URL.revokeObjectURL(pendingObjectUrl); pendingObjectUrl = null; }
        pendingFile = null;
        fileInput.value = '';
        removePhoto = false;
        renderPhotoPreview();
        refreshControls();
      });
      photoControls.appendChild(fileInput);
      photoControls.appendChild(btnRow);
      photoControls.appendChild(photoHint);
      photoRow.appendChild(photoControls);
    } else {
      photoControls.appendChild(el('p',{className:'muted small', text:'Solo un administrador puede cambiar o quitar tu foto.'}));
      photoRow.appendChild(photoControls);
    }
    photoField.appendChild(photoRow);

    // Funciones para guardar/borrar la foto en el modal (se declaran acá para usar pendingFile).
    const uploadPendingBarberPhoto = async (barber) => {
      const file = pendingFile;
      if (!file) return { url: initialPhoto, path: null };
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g,'') || 'jpg';
      const path = 'barberos/' + barber.id + '-' + Date.now() + '.' + ext;
      const up = await sbEnsure().storage.from('booking-gallery').upload(path, file, { upsert: true, contentType: file.type || 'image/jpeg' });
      if (up.error) throw up.error;
      const pub = sbEnsure().storage.from('booking-gallery').getPublicUrl(path);
      const url = pub && pub.data && pub.data.publicUrl ? pub.data.publicUrl : '';
      if (!url) throw new Error('No se pudo obtener la URL pública de la foto.');
      return { url, path };
    };

    const err = el('p',{className:'form-error', attrs:{role:'alert'}});
    wrap.appendChild(nameField); wrap.appendChild(phoneField); wrap.appendChild(roleField); wrap.appendChild(photoField); wrap.appendChild(err);

    const cancel = el('button',{className:'btn btn-ghost', type:'button', text:'Cancelar'}); cancel.addEventListener('click', closeModal);
    const save = el('button',{className:'btn btn-primary', type:'button', text:'Guardar cambios'});
    save.addEventListener('click', async ()=>{
      err.textContent = '';
      const name = nameInput.value.trim();
      const phone = phoneInput.value.trim();
      const role = canChangeRole ? roleSel.value : b.role;
      if(!name){ err.textContent='El nombre no puede quedar vacío.'; return; }
      if(name.length > 40){ err.textContent='El nombre no puede superar los 40 caracteres.'; return; }
      if(phone.length > 30){ err.textContent='El teléfono no puede superar los 30 caracteres.'; return; }
      if(canChangeRole && role!=='barbero' && role!=='admin'){ err.textContent='Elegí un rol válido.'; return; }
      if(canChangeRole && b.role==='admin' && role!=='admin'){
        const otherAdmins = state.data.barbers.filter(x=>x.role==='admin' && x.active && x.id!==b.id);
        if(otherAdmins.length===0){ err.textContent='Tiene que haber al menos un administrador activo.'; return; }
      }
      let uploadedPath = null;
      try{
        save.disabled=true;
        const payload = { name: name, phone: phone };
        if(canChangeRole) payload.role = role;
        if(canEditPhoto){
          if(pendingFile){
            const resPhoto = await uploadPendingBarberPhoto(b);
            uploadedPath = resPhoto.path;
            payload.photo = resPhoto.url;
          } else if(removePhoto){
            payload.photo = '';
          }
        }
        const { error } = await sbEnsure().from('profiles').update(payload).eq('id', b.id);
        if(error) throw error;
        if(canEditPhoto && payload.photo !== undefined && payload.photo !== initialPhoto){
          if(initialPhoto) await deleteBarberPhotoFile(initialPhoto);
        }
        if(pendingObjectUrl){ URL.revokeObjectURL(pendingObjectUrl); pendingObjectUrl = null; }
        closeModal();
        await loadDataFromServer();
        renderApp();
        toast('Perfil actualizado.', 'success');
      }catch(e){
        console.error(e);
        if(uploadedPath){ try { await sbEnsure().storage.from('booking-gallery').remove([uploadedPath]); } catch(_) {} }
        err.textContent='No se pudo guardar el perfil: ' + ((e && e.message) ? e.message : 'Revisá tu conexión.');
        save.disabled=false;
      }
    });
    openModal({eyebrow:'Barberos', title:'Editar perfil', bodyNodes:[wrap], footerNodes:[cancel, save]});
  }

  function renderBusinessInfo() {
    const b = state.data.settings.business || BUSINESS;
    $('biz-name').textContent = b.name || '';
    $('biz-address').textContent = b.address || '';
    $('biz-whatsapp').textContent = b.whatsapp || '';
    const map = $('biz-map');
    if (map) map.href = safeHttpUrl(b.mapUrl, '#');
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

  // --------------------------------------------------
  // CÓDIGO QR DE RESERVAS
  // --------------------------------------------------
  function bookingPublicUrl() {
    const url = String((CFG.BOOKING_PUBLIC_URL || '')).trim();
    return url || 'https://peluqueria-titi-formental.vercel.app/';
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if (!ok) throw new Error('No se pudo copiar.');
  }

  async function shareQrLink(url, title, msgId) {
    const msg = $(msgId);
    if (msg) msg.textContent = '';
    try {
      if (navigator.share) {
        await navigator.share({
          title: title + ' · Peluquería Titi Formental',
          text: 'Escaneá el código QR o abrí este enlace:',
          url: url
        });
        if (msg) msg.textContent = 'Enlace compartido.';
        return;
      }
      await copyText(url);
      if (msg) msg.textContent = 'Enlace copiado. Pegalo en WhatsApp o donde quieras compartirlo.';
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      try {
        await copyText(url);
        if (msg) msg.textContent = 'Enlace copiado. Pegalo donde quieras compartirlo.';
      } catch (err) {
        if (msg) msg.textContent = 'No se pudo copiar. Podés copiar el enlace que aparece arriba.';
      }
    }
  }

  function setupQrSection() {
    const url = bookingPublicUrl();
    const urlEl = $('qr-url-reservas');
    if (urlEl) {
      urlEl.textContent = url;
      urlEl.href = url;
    }
    const shareBtn = $('qr-share-reservas');
    if (shareBtn) shareBtn.addEventListener('click', () => shareQrLink(url, 'Página de reservas', 'qr-msg-reservas'));
  }

  function bindEvents() {
    // Login
    const loginForm = $('login-form');
    if (loginForm) loginForm.addEventListener('submit', handleLoginSubmit);

    // Logout
    const btnLogout = $('btn-logout');
    if (btnLogout) btnLogout.addEventListener('click', async () => {
      await logout();
      toast('Sesión cerrada.', 'success');
    });

    // Mi perfil (cualquier usuario logueado)
    const btnMyProfile = $('btn-my-profile');
    if (btnMyProfile) btnMyProfile.addEventListener('click', () => {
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

    const btnMyBookingsAll = $('barber-bookings-see-all');
    if (btnMyBookingsAll) btnMyBookingsAll.addEventListener('click', () => switchSection('section-mis-reservas'));
    const btnMyBookingsRefresh = $('my-bookings-refresh');
    if (btnMyBookingsRefresh) btnMyBookingsRefresh.addEventListener('click', refreshMyBookings);

    setupQrSection();

    // Barber period filter
    const barberFilter = $('barber-filter-period');
    if (barberFilter) barberFilter.addEventListener('change', (e) => {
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
    const admFilterBarber = $('adm-filter-barber');
    if (admFilterBarber) admFilterBarber.addEventListener('change', renderAdminRecords);

    // Close week
    const btnCloseWeek = $('btn-close-week');
    if (btnCloseWeek) btnCloseWeek.addEventListener('click', handleCloseWeek);

    // Config forms
    const formAddService = $('form-add-service');
    if (formAddService) formAddService.addEventListener('submit', handleAddService);

    // Mantenimiento (admin)
    const expRecords = $('maint-export-records');
    if (expRecords) expRecords.addEventListener('click', exportRecordsCsv);
    const expClosures = $('maint-export-closures');
    if (expClosures) expClosures.addEventListener('click', exportClosuresCsv);
    const expBookings = $('maint-export-bookings');
    if (expBookings) expBookings.addEventListener('click', exportBookingsCsv);
    const expBackup = $('maint-export-backup');
    if (expBackup) expBackup.addEventListener('click', async () => {
      const ok = await ensureReservasLoaded(true);
      if (!ok) toast('El respaldo no pudo incluir las reservas web. Revisá la conexión.', 'warn');
      exportBackup();
      toast('Respaldo completo descargado.', 'success');
    });
    const recBefore = $('maint-records-before');
    if (recBefore) recBefore.addEventListener('input', renderMaintenanceSection);
    if (recBefore) recBefore.addEventListener('change', renderMaintenanceSection);
    const cloBefore = $('maint-closures-before');
    if (cloBefore) cloBefore.addEventListener('input', renderMaintenanceSection);
    if (cloBefore) cloBefore.addEventListener('change', renderMaintenanceSection);
    const bookingsBefore = $('maint-bookings-before');
    if (bookingsBefore) bookingsBefore.addEventListener('input', () => refreshBookingsCutoff(true));
    if (bookingsBefore) bookingsBefore.addEventListener('change', () => refreshBookingsCutoff(true));
    const purgeTrash = $('maint-purge-trash');
    if (purgeTrash) purgeTrash.addEventListener('click', handlePurgeTrash);
    const purgeRecBefore = $('maint-purge-records-before');
    if (purgeRecBefore) purgeRecBefore.addEventListener('click', handlePurgeRecordsBefore);
    const purgeCloBefore = $('maint-purge-closures-before');
    if (purgeCloBefore) purgeCloBefore.addEventListener('click', handlePurgeClosuresBefore);
    const purgeInactive = $('maint-purge-inactive-services');
    if (purgeInactive) purgeInactive.addEventListener('click', handlePurgeInactiveServices);
    const purgeBookings = $('maint-purge-bookings-before');
    if (purgeBookings) purgeBookings.addEventListener('click', handlePurgeBookingsBefore);

    const resSave = $('res-save-settings');
    if (resSave) resSave.addEventListener('click', () => saveReservasSettings('res-settings-msg'));
    const resSaveDeposit = $('res-save-deposit');
    if (resSaveDeposit) resSaveDeposit.addEventListener('click', () => saveReservasSettings('res-deposit-msg'));
    const resAddHol = $('res-add-holiday');
    if (resAddHol) resAddHol.addEventListener('click', addReservaHoliday);
    const resUpGal = $('res-upload-gallery');
    if (resUpGal) resUpGal.addEventListener('click', uploadReservaGallery);
    const resBookingsRetry = $('res-bookings-retry');
    if (resBookingsRetry) resBookingsRetry.addEventListener('click', retryReservasLoad);
    const resServicesShowAll = $('res-services-show-all');
    if (resServicesShowAll) resServicesShowAll.addEventListener('click', () => setReservasServicesVisibility(true));
    const resServicesHideAll = $('res-services-hide-all');
    if (resServicesHideAll) resServicesHideAll.addEventListener('click', () => setReservasServicesVisibility(false));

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
    document.addEventListener('click', (e) => {
      if (e.target && e.target.closest && e.target.closest('#modal-close')) {
        e.preventDefault();
        closeModal();
      }
    });
    const modalOverlay = $('modal-overlay');
    if (modalOverlay) {
      modalOverlay.addEventListener('click', (e) => {
        if (e.target === modalOverlay) closeModal();
      });
    }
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


  // --------------------------------------------------
  // RESERVAS WEB (admin)
  // --------------------------------------------------
  let reservasLoaded = false;
  let reservasLoading = false;
  let reservasLoadFailed = false;
  let reservasData = { settings: null, holidays: [], gallery: [], bookings: [] };
  let reservasServicesBarberId = null;

  // Perfiles que tienen al menos un servicio cargado (pueden ser admin o barbero: p. ej. Titi).
  function reservasBarbersWithServices() {
    const serviceBarberIds = new Set((state.data.services || []).map((s) => s && s.barberId).filter(Boolean));
    return (state.data.barbers || [])
      .filter((b) => b && serviceBarberIds.has(b.id))
      .slice()
      .sort((a, b) => {
        const aTiti = /titi/i.test(a.name || '') ? 0 : 1;
        const bTiti = /titi/i.test(b.name || '') ? 0 : 1;
        return aTiti - bTiti || (a.name || '').localeCompare(b.name || '');
      });
  }

  async function ensureReservasLoaded(force) {
    if (reservasLoading) return false;
    if (reservasLoaded && !force) return true;
    if (reservasLoadFailed && !force) return false;
    reservasLoading = true;
    reservasLoadFailed = false;
    try {
      let [sRes, hRes, gRes, bRes] = await Promise.all([
        sbEnsure().from('booking_settings').select('*').eq('id', 1).maybeSingle(),
        sbEnsure().from('booking_holidays').select('day,label').order('day', { ascending: true }),
        sbEnsure().from('booking_gallery').select('id,image_url,caption,sort_order,active,created_at,storage_path').order('sort_order', { ascending: true }).order('created_at', { ascending: false }),
        sbEnsure().from('bookings').select('id,booking_date,start_time,duration_min,service_name,barber_id,client_name,client_phone,note,deposit_confirmed,status,source,created_at,receipt_url,receipt_status,receipt_ocr_ok,receipt_amount,receipt_uploaded_at').order('booking_date', { ascending: false }).order('start_time', { ascending: false }).limit(300)
      ]);
      if (bRes.error && /receipt_|column .* does not exist/i.test(String(bRes.error.message || ''))) {
        // La migración del comprobante todavía no está aplicada: seguimos mostrando las reservas.
        bRes = await sbEnsure().from('bookings').select('id,booking_date,start_time,duration_min,service_name,barber_id,client_name,client_phone,note,deposit_confirmed,status,source,created_at').order('booking_date', { ascending: false }).order('start_time', { ascending: false }).limit(300);
      }
      if (sRes.error) throw sRes.error;
      if (hRes.error) throw hRes.error;
      if (gRes.error) throw gRes.error;
      if (bRes.error) throw bRes.error;
      reservasData.settings = sRes.data || {};
      reservasData.holidays = hRes.data || [];
      reservasData.gallery = gRes.data || [];
      reservasData.bookings = bRes.data || [];
      reservasLoaded = true;
      reservasLoadFailed = false;
      return true;
    } catch (e) {
      console.error('Error cargando reservas web:', e);
      reservasLoadFailed = true;
      const msg = $('res-settings-msg');
      if (msg) msg.textContent = 'No se pudo cargar la configuración de reservas: ' + (e.message || e) + '. Revisá que hayas ejecutado las migraciones SQL (v2, v2-1 y v2-2).';
      return false;
    } finally {
      reservasLoading = false;
    }
  }

  async function retryReservasLoad() {
    if (reservasLoading) return;
    await ensureReservasLoaded(true);
    if (state.activeSection === 'section-reservas') renderReservasSection();
  }

  function renderReservasSection() {
    if (!state.currentUser || state.currentUser.role !== 'admin') return;
    // Cargar una sola vez; si falla, no se reintenta automáticamente (se usa el botón Reintentar).
    if (!reservasLoaded && !reservasLoading && !reservasLoadFailed) {
      ensureReservasLoaded().then(() => {
        if (state.activeSection === 'section-reservas') renderReservasSection();
      });
    }
    renderReservasSettings();
    renderReservasBarbers();
    renderReservasServices();
    renderReservasHolidays();
    renderReservasGallery();
    renderReservasBookings();
  }

  function renderReservasSettings() {
    const s = reservasData.settings || {};
    const setVal = (id, v) => { const n = $(id); if (n && document.activeElement !== n) n.value = (v === null || v === undefined) ? '' : v; };
    setVal('res-address', s.address_text || 'Avenida Silvio Pettirossi / Pai Pérez, Barrio Nueva Asunción, Asunción');
    setVal('res-maps', s.maps_url || 'https://maps.app.goo.gl/yAqzt8ioTiZiUU7h9');
    setVal('res-whatsapp', s.whatsapp || '595991534837');
    setVal('res-deposit-amount', s.deposit_amount ?? 50000);
    setVal('res-deposit-alias', s.deposit_alias || '');
    setVal('res-deposit-holder', s.deposit_holder_name || '');
    setVal('res-receipt-rule', s.receipt_rule || 'alias_monto');
    setVal('res-receipt-ocr-fallback', s.receipt_ocr_fallback || 'revision');
    setVal('res-deposit-instructions', s.deposit_instructions || '');
    setVal('res-weekday-open', (s.weekday_open || '08:30').slice(0,5));
    setVal('res-weekday-close', (s.weekday_close || '19:30').slice(0,5));
    setVal('res-sunday-open', (s.sunday_open || '09:00').slice(0,5));
    setVal('res-sunday-close', (s.sunday_close || '14:00').slice(0,5));
    setVal('res-late-minutes', s.late_minutes ?? 5);
    setVal('res-slot-step', s.slot_step_min ?? 15);
  }

  async function saveReservasSettings(msgId) {
    const msg = $(msgId) || $('res-settings-msg');
    const otherMsg = $(msgId === 'res-deposit-msg' ? 'res-settings-msg' : 'res-deposit-msg');
    const setMsg = (text) => {
      if (msg) msg.textContent = text;
      if (otherMsg) otherMsg.textContent = '';
    };
    setMsg('Guardando...');
    const payload = {
      id: 1,
      address_text: ($('res-address').value || '').trim(),
      maps_url: ($('res-maps').value || '').trim(),
      whatsapp: String(($('res-whatsapp').value || '')).replace(/\D+/g, ''),
      deposit_amount: Math.max(0, parseInt($('res-deposit-amount').value, 10) || 0),
      deposit_alias: ($('res-deposit-alias').value || '').trim(),
      deposit_holder_name: ($('res-deposit-holder').value || '').trim(),
      deposit_instructions: ($('res-deposit-instructions').value || '').trim(),
      receipt_rule: $('res-receipt-rule') ? $('res-receipt-rule').value : 'alias_monto',
      receipt_ocr_fallback: $('res-receipt-ocr-fallback') ? $('res-receipt-ocr-fallback').value : 'revision',
      weekday_open: $('res-weekday-open').value || '08:30',
      weekday_close: $('res-weekday-close').value || '19:30',
      sunday_open: $('res-sunday-open').value || '09:00',
      sunday_close: $('res-sunday-close').value || '14:00',
      late_minutes: Math.max(0, Math.min(60, parseInt($('res-late-minutes').value, 10) || 0)),
      slot_step_min: Math.max(5, Math.min(60, parseInt($('res-slot-step').value, 10) || 15))
    };
    if (payload.whatsapp.length < 6) { setMsg('El WhatsApp debe tener al menos 6 números.'); return; }
    if (!payload.address_text) { setMsg('Escribí la dirección del negocio.'); return; }
    if (payload.maps_url && !/^https?:\/\//i.test(payload.maps_url)) { setMsg('El enlace de Google Maps debe empezar con https://'); return; }
    if (payload.weekday_open >= payload.weekday_close || payload.sunday_open >= payload.sunday_close) { setMsg('La hora de cierre debe ser mayor que la de apertura.'); return; }
    const usesAlias = payload.receipt_rule === 'alias_monto' || payload.receipt_rule === 'alias_monto_nombre' || payload.receipt_rule === 'alias';
    const usesAmount = payload.receipt_rule === 'alias_monto' || payload.receipt_rule === 'alias_monto_nombre' || payload.receipt_rule === 'monto';
    if (usesAlias && !payload.deposit_alias) { setMsg('Cargá el alias / dato de pago para la regla de verificación elegida.'); return; }
    if (usesAmount && !(payload.deposit_amount > 0)) { setMsg('Cargá el monto de la seña (mayor que 0) para la regla de verificación elegida.'); return; }
    if (payload.receipt_rule === 'alias_monto_nombre' && !payload.deposit_holder_name) { setMsg('Para la regla "Alias + monto + nombre" cargá el nombre del destinatario.'); return; }
    try {
      const { error } = await sbEnsure().from('booking_settings').upsert(payload, { onConflict: 'id' });
      if (error) throw error;
      reservasData.settings = Object.assign({}, reservasData.settings, payload);
      setMsg('Configuración guardada.');
    } catch (e) {
      console.error(e);
      const em = String((e && e.message) || e);
      if (/receipt_rule|receipt_ocr_fallback|deposit_holder_name|column .* does not exist/i.test(em)) {
        setMsg('Falta aplicar en Supabase la migración del comprobante (supabase-migration-comprobante-sena.sql).');
      } else {
        setMsg('No se pudo guardar: ' + em);
      }
    }
  }

  function renderReservasBarbers() {
    const tbody = $('res-barbers-body');
    if (!tbody) return;
    tbody.innerHTML = '';
    // Se muestran los perfiles que tienen algún servicio cargado (pueden ser admin o barbero: p. ej. Titi).
    const barbers = reservasBarbersWithServices();
    if (!barbers.length) {
      const tr = document.createElement('tr'); const td = document.createElement('td'); td.colSpan=3; td.className='muted'; td.textContent='No hay barberos.'; tr.appendChild(td); tbody.appendChild(tr); return;
    }
    barbers.forEach(b => {
      const tr = document.createElement('tr');
      const tdName = document.createElement('td'); tdName.textContent = b.name || '(Sin nombre)'; tr.appendChild(tdName);

      const tdPhoto = document.createElement('td');
      const wrap = document.createElement('div'); wrap.className = 'res-barber-photo-cell';
      if (b.photo) {
        const img = document.createElement('img'); img.src = b.photo; img.alt = b.name || 'Barbero'; img.loading = 'lazy'; wrap.appendChild(img);
      } else {
        const none = document.createElement('span'); none.className = 'muted small'; none.textContent = 'Sin foto'; wrap.appendChild(none);
      }
      const actionsWrap = document.createElement('div'); actionsWrap.className = 'res-barber-photo-actions';
      const file = document.createElement('input'); file.type='file'; file.accept='image/*'; file.style.maxWidth='180px';
      file.addEventListener('change', () => uploadBarberPhoto(b, file));
      actionsWrap.appendChild(file);
      if (b.photo) {
        const delPhoto = document.createElement('button');
        delPhoto.type = 'button'; delPhoto.className = 'btn btn-danger btn-small'; delPhoto.textContent = 'Quitar foto';
        delPhoto.addEventListener('click', () => removeBarberPhoto(b, delPhoto));
        actionsWrap.appendChild(delPhoto);
      }
      wrap.appendChild(actionsWrap);
      tdPhoto.appendChild(wrap); tr.appendChild(tdPhoto);

      const tdShow = document.createElement('td');
      const label = document.createElement('label'); label.style.display='inline-flex'; label.style.alignItems='center'; label.style.gap='8px';
      const chk = document.createElement('input'); chk.type='checkbox'; chk.checked = (b.show_in_booking !== false);
      chk.addEventListener('change', async () => {
        chk.disabled = true;
        try {
          const { error } = await sbEnsure().from('profiles').update({ show_in_booking: chk.checked }).eq('id', b.id);
          if (error) throw error;
          b.show_in_booking = chk.checked;
          renderReservasServices();
        } catch(e) { console.error(e); alert('No se pudo guardar: ' + (e.message||e)); chk.checked = !chk.checked; }
        finally { chk.disabled = false; }
      });
      label.appendChild(chk); label.appendChild(document.createTextNode('Mostrar en reservas'));
      tdShow.appendChild(label); tr.appendChild(tdShow);

      tbody.appendChild(tr);
    });
  }

  function barberPhotoStoragePath(url) {
    const m = String(url || '').match(/\/storage\/v1\/object\/public\/booking-gallery\/(.+)$/);
    if (!m) return null;
    let p = m[1].split('?')[0];
    try { p = decodeURIComponent(p); } catch (e) {}
    return p.startsWith('barberos/') ? p : null;
  }

  async function deleteBarberPhotoFile(url) {
    const p = barberPhotoStoragePath(url);
    if (!p) return;
    try { await sbEnsure().storage.from('booking-gallery').remove([p]); } catch (e) { /* si falla, no bloquea */ }
  }

  async function uploadBarberPhoto(barber, fileInput) {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    if (file.type && !file.type.startsWith('image/')) { fileInput.value = ''; alert('Elegí un archivo de imagen.'); return; }
    fileInput.disabled = true;
    try {
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g,'') || 'jpg';
      const path = 'barberos/' + barber.id + '-' + Date.now() + '.' + ext;
      const up = await sbEnsure().storage.from('booking-gallery').upload(path, file, { upsert: true, contentType: file.type || 'image/jpeg' });
      if (up.error) throw up.error;
      const pub = sbEnsure().storage.from('booking-gallery').getPublicUrl(path);
      const url = pub && pub.data && pub.data.publicUrl ? pub.data.publicUrl : '';
      if (!url) throw new Error('No se pudo obtener la URL pública.');
      const { error } = await sbEnsure().from('profiles').update({ photo: url }).eq('id', barber.id);
      if (error) throw error;
      const oldUrl = barber.photo || '';
      barber.photo = url;
      if (oldUrl && oldUrl !== url) await deleteBarberPhotoFile(oldUrl);
      if (state.currentUser && state.currentUser.id === barber.id) {
        state.currentUser.photo = url;
        renderUserAvatar($('user-avatar'), state.currentUser);
      }
      renderReservasBarbers();
      renderReservasServices();
    } catch (e) {
      console.error(e);
      alert('No se pudo subir la foto: ' + (e.message || e));
    } finally {
      fileInput.disabled = false;
      fileInput.value = '';
    }
  }

  async function removeBarberPhoto(barber, btn) {
    if (!confirm('¿Quitar la foto de ' + (barber.name || 'este barbero') + '? Se dejará de ver en la web de reservas.')) return;
    const oldUrl = barber.photo || '';
    if (btn) btn.disabled = true;
    try {
      const { error } = await sbEnsure().from('profiles').update({ photo: '' }).eq('id', barber.id);
      if (error) throw error;
      barber.photo = '';
      if (oldUrl) await deleteBarberPhotoFile(oldUrl);
      if (state.currentUser && state.currentUser.id === barber.id) {
        state.currentUser.photo = '';
        renderUserAvatar($('user-avatar'), state.currentUser);
      }
      renderReservasBarbers();
      renderReservasServices();
    } catch (e) {
      console.error(e);
      alert('No se pudo quitar la foto: ' + (e.message || e));
      if (btn) btn.disabled = false;
    }
  }

  function renderReservasServices() {
    const tbody = $('res-services-body');
    if (!tbody) return;
    tbody.innerHTML = '';
    const tabsEl = $('res-services-tabs');
    const countEl = $('res-services-count');
    const noticeEl = $('res-services-notice');
    const btnShowAll = $('res-services-show-all');
    const btnHideAll = $('res-services-hide-all');
    const barbers = reservasBarbersWithServices();
    const validBarberIds = new Set(barbers.map((b) => b.id));
    const allServices = (state.data.services || []).filter((s) => s && validBarberIds.has(s.barberId));

    if (!allServices.length) {
      if (tabsEl) tabsEl.innerHTML = '';
      if (countEl) countEl.textContent = '';
      if (noticeEl) { noticeEl.hidden = true; noticeEl.textContent = ''; }
      if (btnShowAll) btnShowAll.disabled = true;
      if (btnHideAll) btnHideAll.disabled = true;
      const tr = document.createElement('tr');
      const td = document.createElement('td'); td.colSpan = 2; td.className = 'muted'; td.textContent = 'No hay servicios.'; tr.appendChild(td); tbody.appendChild(tr);
      return;
    }

    if (!reservasServicesBarberId || !validBarberIds.has(reservasServicesBarberId)) {
      reservasServicesBarberId = barbers[0].id;
    }
    const activeBarber = barbers.find((b) => b.id === reservasServicesBarberId) || barbers[0];

    // Pestañas por barbero, con la cantidad de servicios visibles en cada uno.
    if (tabsEl) {
      tabsEl.innerHTML = '';
      barbers.forEach((b) => {
        const list = allServices.filter((s) => s.barberId === b.id);
        const visible = list.filter((s) => s.show_in_booking !== false).length;
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'res-barber-tab' + (b.id === activeBarber.id ? ' active' : '');
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', b.id === activeBarber.id ? 'true' : 'false');
        tab.setAttribute('aria-label', (b.name || 'Barbero') + ': ' + visible + ' de ' + list.length + ' servicios visibles en reservas');
        tab.title = 'Ver los servicios de ' + (b.name || 'este barbero');
        const avatar = document.createElement('span');
        avatar.className = 'res-barber-avatar';
        if (b.photo) {
          const img = document.createElement('img');
          img.src = b.photo;
          img.alt = '';
          img.loading = 'lazy';
          avatar.appendChild(img);
        } else {
          avatar.textContent = (b.name || '?').trim().charAt(0).toUpperCase();
        }
        const nameSpan = document.createElement('span');
        nameSpan.className = 'res-barber-name';
        nameSpan.textContent = b.name || 'Barbero';
        const countSpan = document.createElement('span');
        countSpan.className = 'res-barber-count';
        countSpan.textContent = String(visible);
        tab.appendChild(avatar);
        tab.appendChild(nameSpan);
        tab.appendChild(countSpan);
        tab.addEventListener('click', () => {
          if (reservasServicesBarberId === b.id) return;
          reservasServicesBarberId = b.id;
          renderReservasServices();
        });
        tabsEl.appendChild(tab);
      });
    }

    const services = allServices
      .filter((s) => s.barberId === activeBarber.id)
      .slice()
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    const visibleCount = services.filter((s) => s.show_in_booking !== false).length;

    if (countEl) {
      countEl.textContent = (activeBarber.name || 'Barbero') + ' · ' + visibleCount + ' de ' + services.length + (services.length === 1 ? ' servicio visible' : ' servicios visibles');
    }
    if (noticeEl) {
      const hidden = activeBarber.show_in_booking === false;
      noticeEl.hidden = !hidden;
      noticeEl.textContent = hidden ? 'Este barbero no aparece en la web; sus servicios tampoco se verán.' : '';
    }
    if (btnShowAll) btnShowAll.disabled = services.length === 0 || visibleCount === services.length;
    if (btnHideAll) btnHideAll.disabled = services.length === 0 || visibleCount === 0;

    if (!services.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td'); td.colSpan = 2; td.className = 'muted'; td.textContent = 'Este barbero no tiene servicios.'; tr.appendChild(td); tbody.appendChild(tr);
      return;
    }

    services.forEach(svc => {
      const tr = document.createElement('tr');
      const tdN = document.createElement('td'); tdN.textContent = svc.name || ''; tr.appendChild(tdN);
      const tdShow = document.createElement('td');
      const label = document.createElement('label'); label.className = 'res-check-label';
      const chk = document.createElement('input'); chk.type='checkbox'; chk.checked = (svc.show_in_booking !== false);
      chk.addEventListener('change', async () => {
        chk.disabled = true;
        try {
          const { error } = await sbEnsure().from('services').update({ show_in_booking: chk.checked }).eq('id', svc.id);
          if (error) throw error;
          svc.show_in_booking = chk.checked;
          renderReservasServices();
        } catch(e) { console.error(e); alert('No se pudo guardar: ' + (e.message||e)); chk.checked = !chk.checked; chk.disabled = false; }
      });
      label.appendChild(chk); label.appendChild(document.createTextNode('Mostrar en reservas'));
      tdShow.appendChild(label); tr.appendChild(tdShow);
      tbody.appendChild(tr);
    });
  }

  async function setReservasServicesVisibility(visible) {
    const barbers = reservasBarbersWithServices();
    const active = barbers.find((b) => b.id === reservasServicesBarberId);
    if (!active) return;
    const services = (state.data.services || []).filter((s) => s && s.barberId === active.id);
    const pending = services.filter((s) => (s.show_in_booking !== false) !== visible);
    if (!pending.length) return;
    const btnShowAll = $('res-services-show-all');
    const btnHideAll = $('res-services-hide-all');
    if (btnShowAll) btnShowAll.disabled = true;
    if (btnHideAll) btnHideAll.disabled = true;
    try {
      const ids = pending.map((s) => s.id);
      const { error } = await sbEnsure().from('services').update({ show_in_booking: visible }).in('id', ids);
      if (error) throw error;
      pending.forEach((s) => { s.show_in_booking = visible; });
    } catch (e) {
      console.error(e);
      alert('No se pudo guardar: ' + (e.message || e));
    }
    renderReservasServices();
  }

  function renderReservasHolidays() {
    const tbody = $('res-holidays-body');
    if (!tbody) return;
    tbody.innerHTML = '';
    const items = reservasData.holidays || [];
    if (!items.length) { const tr=document.createElement('tr'); const td=document.createElement('td'); td.colSpan=3; td.className='muted'; td.textContent='No hay feriados cargados.'; tr.appendChild(td); tbody.appendChild(tr); return; }
    items.forEach(h => {
      const tr = document.createElement('tr');
      const tdD = document.createElement('td'); tdD.textContent = (function(d){ if(!d) return ''; var p=String(d).slice(0,10).split('-'); return p.length===3 ? (p[2]+'/'+p[1]+'/'+p[0]) : d; })(h.day); tr.appendChild(tdD);
      const tdL = document.createElement('td'); tdL.textContent = h.label || 'Feriado'; tr.appendChild(tdL);
      const tdA = document.createElement('td');
      const btn = document.createElement('button'); btn.className='btn-danger btn-small'; btn.type='button'; btn.textContent='Quitar';
      btn.addEventListener('click', async () => {
        if (!confirm('¿Quitar el feriado ' + (function(d){ if(!d) return ''; var p=String(d).slice(0,10).split('-'); return p.length===3 ? (p[2]+'/'+p[1]+'/'+p[0]) : d; })(h.day) + '?')) return;
        btn.disabled = true;
        try {
          const { error } = await sbEnsure().from('booking_holidays').delete().eq('day', h.day);
          if (error) throw error;
          reservasData.holidays = (reservasData.holidays||[]).filter(x=>x.day!==h.day);
          renderReservasHolidays();
        } catch(e) { console.error(e); alert('No se pudo quitar: ' + (e.message||e)); btn.disabled=false; }
      });
      tdA.appendChild(btn); tr.appendChild(tdA);
      tbody.appendChild(tr);
    });
  }

  async function addReservaHoliday() {
    const msg = $('res-holiday-msg');
    if (msg) msg.textContent = '';
    const day = $('res-holiday-date').value;
    const label = ($('res-holiday-label').value || '').trim() || 'Feriado';
    if (!day) { if (msg) msg.textContent = 'Elegí una fecha.'; return; }
    try {
      const { error } = await sbEnsure().from('booking_holidays').upsert({ day, label }, { onConflict: 'day' });
      if (error) throw error;
      $('res-holiday-date').value = ''; $('res-holiday-label').value = '';
      await ensureReservasLoaded(true);
      renderReservasHolidays();
    } catch(e) { console.error(e); if (msg) msg.textContent = 'No se pudo guardar: ' + (e.message||e); }
  }

  function renderReservasGallery() {
    const wrap = $('res-gallery-list');
    if (!wrap) return;
    wrap.innerHTML = '';
    const items = reservasData.gallery || [];
    if (!items.length) { wrap.innerHTML = '<p class="muted small">No hay fotos en la galería. Subí la primera.</p>'; return; }
    items.forEach(item => {
      const card = document.createElement('div');
      card.style.width='140px';
      const img = document.createElement('img');
      let src = String(item.image_url || '');
      if (src && !/^(https?:|data:|\/\/)/i.test(src)) {
        const base = (window.TITI_CONFIG && window.TITI_CONFIG.BOOKING_PUBLIC_URL) || '';
        if (base) src = base.replace(/\/+$/, '') + '/' + src.replace(/^\/+/, '');
      }
      img.src = src;
      img.alt = item.caption || 'Foto';
      img.onerror = function () {
        if (!img.parentNode) return;
        const ph = document.createElement('div');
        ph.textContent = 'Foto inicial (se verá al publicar la web)';
        ph.style.cssText = 'width:140px;height:140px;display:flex;align-items:center;justify-content:center;text-align:center;padding:8px;box-sizing:border-box;font-size:12px;line-height:1.3;border:1px dashed #555;border-radius:10px;color:#aaa;';
        img.parentNode.insertBefore(ph, img);
        img.style.display = 'none';
      };
      img.style.width='140px'; img.style.height='140px'; img.style.objectFit='cover'; img.style.borderRadius='10px'; img.style.display='block'; img.style.border='1px solid #333';
      const btn = document.createElement('button');
      btn.type='button'; btn.className='btn-danger btn-small'; btn.textContent='Quitar'; btn.style.marginTop='6px'; btn.style.width='100%';
      btn.addEventListener('click', () => deleteReservaGalleryItem(item));
      card.appendChild(img); card.appendChild(btn); wrap.appendChild(card);
    });
  }

  async function uploadReservaGallery() {
    const input = $('res-gallery-file');
    const msg = $('res-gallery-msg');
    if (msg) msg.textContent = '';
    const files = input && input.files ? Array.from(input.files) : [];
    if (!files.length) { if (msg) msg.textContent = 'Elegí una o más fotos.'; return; }
    const btn = $('res-upload-gallery'); if (btn) btn.disabled = true;
    try {
      for (const file of files) {
        const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g,'') || 'jpg';
        const path = 'galeria/' + Date.now() + '-' + Math.random().toString(36).slice(2,8) + '.' + ext;
        const up = await sbEnsure().storage.from('booking-gallery').upload(path, file, { upsert: false, contentType: file.type || 'image/jpeg' });
        if (up.error) throw up.error;
        const pub = sbEnsure().storage.from('booking-gallery').getPublicUrl(path);
        const url = pub && pub.data && pub.data.publicUrl ? pub.data.publicUrl : '';
        if (!url) throw new Error('No se pudo obtener URL pública.');
        const ins = await sbEnsure().from('booking_gallery').insert({ image_url: url, storage_path: path, caption: '', sort_order: 100, active: true });
        if (ins.error) throw ins.error;
      }
      input.value = '';
      await ensureReservasLoaded(true);
      renderReservasGallery();
      if (msg) msg.textContent = 'Fotos subidas.';
    } catch (e) {
      console.error(e);
      if (msg) msg.textContent = 'No se pudo subir: ' + (e.message || e);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function deleteReservaGalleryItem(item) {
    if (!confirm('¿Quitar esta foto de la galería?')) return;
    const msg = $('res-gallery-msg');
    try {
      const { error } = await sbEnsure().from('booking_gallery').delete().eq('id', item.id);
      if (error) throw error;
      // intentar borrar del storage (si falla, no importa)
      if (item.storage_path) {
        try { await sbEnsure().storage.from('booking-gallery').remove([item.storage_path]); } catch(e) {}
      }
      reservasData.gallery = (reservasData.gallery||[]).filter(x=>x.id!==item.id);
      renderReservasGallery();
      if (msg) msg.textContent = 'Foto quitada.';
    } catch(e) {
      console.error(e);
      if (msg) msg.textContent = 'No se pudo quitar: ' + (e.message || e);
    }
  }
  function formatGsAmount(n) {
    const v = Number(n);
    if (!isFinite(v) || v <= 0) return '';
    return 'Gs. ' + Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function buildDepositCell(bk) {
    const td = document.createElement('td');
    td.className = 'deposit-cell';
    const rStatus = bk.receipt_status || (bk.receipt_url ? 'pendiente' : 'sin_comprobante');
    if (rStatus === 'sin_comprobante' && !bk.receipt_url) {
      td.className = '';
      td.textContent = bk.deposit_confirmed ? 'Sí' : 'No';
      return td;
    }
    const badge = document.createElement('span');
    const badgeCls = rStatus === 'verificado' ? 'status-confirmed' : (rStatus === 'rechazado' ? 'status-cancelled' : 'status-pending');
    const badgeTxt = rStatus === 'verificado' ? 'Verificada' : (rStatus === 'rechazado' ? 'Rechazada' : 'Por verificar');
    badge.className = 'status-pill ' + badgeCls;
    badge.textContent = badgeTxt;
    td.appendChild(badge);

    if (bk.receipt_amount) {
      const amt = document.createElement('span');
      amt.className = 'td-muted deposit-note';
      amt.textContent = 'Leído: ' + formatGsAmount(bk.receipt_amount);
      td.appendChild(amt);
    }
    if (rStatus === 'pendiente' && bk.receipt_ocr_ok === false) {
      const warn = document.createElement('span');
      warn.className = 'td-muted deposit-note';
      warn.textContent = 'Lectura dudosa';
      td.appendChild(warn);
    } else if (rStatus === 'pendiente' && bk.receipt_ocr_ok == null) {
      const manual = document.createElement('span');
      manual.className = 'td-muted deposit-note';
      manual.textContent = 'Revisión manual';
      td.appendChild(manual);
    }

    if (bk.receipt_url) {
      const btnView = document.createElement('button');
      btnView.type = 'button';
      btnView.className = 'btn btn-ghost btn-small';
      btnView.textContent = 'Ver comprobante';
      btnView.addEventListener('click', () => viewReceipt(bk, btnView));
      td.appendChild(btnView);

      if (rStatus !== 'verificado') {
        const btnOk = document.createElement('button');
        btnOk.type = 'button';
        btnOk.className = 'btn btn-primary btn-small';
        btnOk.textContent = 'Seña verificada';
        btnOk.addEventListener('click', () => setReceiptStatus(bk, 'verificado', btnOk));
        td.appendChild(btnOk);
      }
      if (rStatus === 'pendiente') {
        const btnNo = document.createElement('button');
        btnNo.type = 'button';
        btnNo.className = 'btn-danger btn-small';
        btnNo.textContent = 'Rechazar';
        btnNo.addEventListener('click', () => setReceiptStatus(bk, 'rechazado', btnNo));
        td.appendChild(btnNo);
      }
    }
    return td;
  }

  async function viewReceipt(bk, btn) {
    if (!bk || !bk.receipt_url) return;
    const msg = $('res-bookings-msg');
    if (btn) btn.disabled = true;
    try {
      const { data, error } = await sbEnsure().storage.from('booking-receipts').createSignedUrl(bk.receipt_url, 600);
      if (error) throw error;
      const url = data && data.signedUrl;
      if (!url) throw new Error('No se generó el enlace');
      window.open(url, '_blank', 'noopener');
    } catch (e) {
      console.error('Ver comprobante:', e);
      if (msg) msg.textContent = 'No se pudo abrir el comprobante: ' + (e.message || e) + '. Revisá que hayas ejecutado la migración del comprobante en Supabase.';
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function setReceiptStatus(bk, status, btn) {
    if (!bk) return;
    const msg = $('res-bookings-msg');
    if (status === 'rechazado' && !confirm('¿Marcar la seña de ' + (bk.client_name || 'el cliente') + ' como rechazada? La reserva sigue agendada; si querés liberar el horario, cancelala después.')) return;
    if (btn) btn.disabled = true;
    try {
      const { error } = await sbEnsure().from('bookings').update({ receipt_status: status }).eq('id', bk.id);
      if (error) throw error;
      bk.receipt_status = status;
      renderReservasBookings();
      if (msg) msg.textContent = status === 'verificado' ? 'Seña marcada como verificada.' : 'Seña marcada como rechazada.';
    } catch (e) {
      console.error('Actualizar seña:', e);
      if (msg) msg.textContent = 'No se pudo actualizar la seña: ' + (e.message || e) + '.';
      if (btn) btn.disabled = false;
    }
  }

  function renderReservasBookings() {
    const tbody = $('res-bookings-body');
    const msg = $('res-bookings-msg');
    const retry = $('res-bookings-retry');
    if (!tbody) return;
    tbody.innerHTML = '';
    if (retry) retry.hidden = !reservasLoadFailed;
    if (reservasLoadFailed) {
      if (msg) msg.textContent = 'No se pudieron cargar las reservas web. Probá de nuevo con «Reintentar».';
      return;
    }
    if (!reservasLoaded) {
      if (msg) msg.textContent = 'Cargando reservas...';
      return;
    }
    if (msg) msg.textContent = '';
    const barberName = (id) => {
      const b = (state.data.barbers || []).find((x) => x.id === id);
      return b ? (b.name || 'Barbero') : 'Barbero';
    };
    const fmtDate = (d) => {
      const p = String(d || '').slice(0, 10).split('-');
      return p.length === 3 ? (p[2] + '/' + p[1] + '/' + p[0]) : (d || '');
    };
    const statusLabel = { confirmada: 'Confirmada', cancelada: 'Cancelada', completada: 'Completada', no_asistio: 'No asistió' };
    const bookings = (reservasData.bookings || []).slice().sort((a, b) => {
      const ka = String(a.booking_date || '') + ' ' + String(a.start_time || '');
      const kb = String(b.booking_date || '') + ' ' + String(b.start_time || '');
      return kb.localeCompare(ka);
    });
    if (!bookings.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 9; td.className = 'muted'; td.textContent = 'Todavía no hay reservas web.';
      tr.appendChild(td); tbody.appendChild(tr);
      return;
    }
    bookings.forEach((bk) => {
      const tr = document.createElement('tr');
      const add = (text, cls) => {
        const td = document.createElement('td');
        if (cls) td.className = cls;
        td.textContent = text;
        tr.appendChild(td);
      };
      add(fmtDate(bk.booking_date));
      add(String(bk.start_time || '').slice(0, 5));
      add(barberName(bk.barber_id));
      add(bk.service_name || '-');
      add(bk.client_name || '-');
      add(bk.client_phone || '-');
      tr.appendChild(buildDepositCell(bk));
      add(statusLabel[bk.status] || bk.status || '-', bk.status === 'confirmada' ? 'td-strong' : 'td-muted');
      const tdAction = document.createElement('td');
      if (bk.status === 'confirmada') {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'btn-danger btn-small'; btn.textContent = 'Cancelar';
        btn.addEventListener('click', () => cancelReservaWeb(bk, btn));
        tdAction.appendChild(btn);
      } else {
        tdAction.className = 'td-muted'; tdAction.textContent = '—';
      }
      tr.appendChild(tdAction);
      tbody.appendChild(tr);
    });
  }

  async function cancelBooking(booking, btn, msgId) {
    if (!booking) return;
    const fecha = bookingDateLabel(booking.booking_date);
    const hora = bookingTimeLabel(booking.start_time);
    if (!confirm('¿Cancelar la reserva de ' + (booking.client_name || 'el cliente') + ' del ' + fecha + ' a las ' + hora + '? El horario vuelve a quedar libre en la web.')) return;
    if (btn) btn.disabled = true;
    const admin = isAdminUser();
    const target = msgId ? $(msgId) : null;
    try {
      if (admin) {
        const { data, error } = await sbEnsure().from('bookings').update({ status: 'cancelada' }).eq('id', booking.id).eq('status', 'confirmada').select('id,status');
        if (error) throw error;
        if (!data || !data.length) throw new Error('La reserva ya no estaba confirmada.');
      } else {
        // El barbero no administrador cancela mediante una función segura de Supabase
        // que solo permite cancelar sus propias reservas confirmadas.
        const { error } = await sbEnsure().rpc('cancel_my_booking', { p_booking_id: booking.id });
        if (error) throw error;
      }
      booking.status = 'cancelada';
      const mine = (state.data.bookings || []).find((b) => b.id === booking.id);
      if (mine) mine.status = 'cancelada';
      const inReservas = (reservasData.bookings || []).find((b) => b.id === booking.id);
      if (inReservas) inReservas.status = 'cancelada';
      renderReservasBookings();
      renderBarberBookingsPreview();
      renderMyBookingsSection();
      if (target) target.textContent = 'Reserva de ' + (booking.client_name || 'el cliente') + ' cancelada. El horario quedó libre en la web.';
    } catch (e) {
      console.error('Error al cancelar reserva:', e);
      let text = (e && e.message) ? e.message : 'Error al cancelar.';
      if (/cancel_my_booking|schema cache|does not exist|function .* not found/i.test(text)) {
        text = 'La cancelación para barberos todavía no está activada. Avisá al administrador.';
      }
      if (target) target.textContent = 'No se pudo cancelar la reserva: ' + text;
      if (btn) btn.disabled = false;
    }
  }

  async function cancelReservaWeb(booking, btn) {
    await cancelBooking(booking, btn, 'res-bookings-msg');
  }

  // ===== PWA: aviso para instalar la app =====
  let deferredInstallPrompt = null;
  const INSTALL_DISMISS_KEY = 'titi_gestion_install_dismissed_at';

  function isStandaloneApp() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
  }

  function isIOSDevice() {
    return /iphone|ipad|ipod/i.test(navigator.userAgent || '') ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function installDismissedRecently() {
    try {
      const ts = parseInt(localStorage.getItem(INSTALL_DISMISS_KEY) || '0', 10);
      return !!ts && (Date.now() - ts) < 7 * 24 * 60 * 60 * 1000;
    } catch (e) { return false; }
  }

  function rememberInstallDismiss() {
    try { localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now())); } catch (e) { /* sin localStorage */ }
  }

  function showInstallBanner(mode) {
    const banner = document.getElementById('installBanner');
    if (!banner || isStandaloneApp()) return;
    const title = document.getElementById('installTitle');
    const text = document.getElementById('installText');
    const action = document.getElementById('installAction');
    if (mode === 'ios') {
      if (title) title.textContent = 'Sumá la gestión a tu iPhone';
      if (text) text.textContent = 'Tocá Compartir (ícono de flecha hacia arriba) y elegí «Agregar a pantalla de inicio».';
      if (action) action.textContent = 'Entendido';
      banner.classList.add('is-ios');
    } else {
      if (title) title.textContent = 'Instalá la app de gestión';
      if (text) text.textContent = 'Accedé más rápido desde tu pantalla principal, sin abrir el navegador.';
      if (action) action.textContent = 'Instalar';
      banner.classList.remove('is-ios');
    }
    banner.hidden = false;
  }

  function hideInstallBanner(remember) {
    const banner = document.getElementById('installBanner');
    if (banner) banner.hidden = true;
    if (remember) rememberInstallDismiss();
  }

  function initPwaInstall() {
    if (isStandaloneApp()) return;
    const banner = document.getElementById('installBanner');
    if (!banner) return;
    const action = document.getElementById('installAction');
    const close = document.getElementById('installClose');
    if (close) close.addEventListener('click', function () { hideInstallBanner(true); });
    if (action) action.addEventListener('click', async function () {
      if (!deferredInstallPrompt) { hideInstallBanner(true); return; }
      const promptEvent = deferredInstallPrompt;
      deferredInstallPrompt = null;
      try {
        promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        hideInstallBanner(!(choice && choice.outcome === 'accepted'));
      } catch (e) { hideInstallBanner(true); }
    });
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (!installDismissedRecently()) showInstallBanner('android');
    });
    window.addEventListener('appinstalled', function () {
      deferredInstallPrompt = null;
      hideInstallBanner(false);
    });
    if (isIOSDevice() && !installDismissedRecently()) {
      setTimeout(function () { showInstallBanner('ios'); }, 1800);
    }
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function (err) {
        console.warn('No se pudo registrar el service worker:', err);
      });
    });
  }

  async function init() {
    bindEvents();
    initPwaInstall();
    try {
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
