import { supabase } from './lib/supabase.js';
import './style.css';

/* ------------------------------------------------------------------ *
 * CairoBites storefront (Vite + vanilla JS + Supabase)
 * ------------------------------------------------------------------ */

const app = document.querySelector('#app');

// Must match the delivery fee used by public.place_order() in the SQL migration.
const DELIVERY_FEE = 25;
const CATEGORIES = ['All', 'Burgers', 'Pizza', 'Pasta', 'Sandwiches', 'Desserts', 'Drinks'];
const STATUSES = ['Pending', 'Confirmed', 'Preparing', 'Ready','completed' ,'Delivered', 'Cancelled'];
const PAGES = ['menu', 'cart', 'checkout', 'orders', 'account', 'staff'];
const CART_KEY = 'cairobites_cart_v1';
const DETAILS_KEY = 'cairobites_details_v1';

const PLACEHOLDER_IMG = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#e9f7f5"/>' +
  '<text x="200" y="175" font-size="90" text-anchor="middle">🍽️</text></svg>'
);

// Shown only if the database is unreachable / not set up yet. Ordering is disabled in that mode.
const FALLBACK_MENU = [
  { id: 1, name: 'Classic Beef Burger', category: 'Burgers', description: 'Juicy beef, cheddar, lettuce and house sauce.', price: 185, image_url: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=900&q=85' },
  { id: 2, name: 'Crispy Chicken Burger', category: 'Burgers', description: 'Crispy chicken, fresh lettuce and creamy sauce.', price: 165, image_url: 'https://images.unsplash.com/photo-1606755962773-d324e0a13086?auto=format&fit=crop&w=900&q=85' },
  { id: 3, name: 'Margherita Pizza', category: 'Pizza', description: 'Tomato, mozzarella and basil.', price: 220, image_url: 'https://images.unsplash.com/photo-1574060329753-3b5f7f5d7c3f?auto=format&fit=crop&w=900&q=85' },
  { id: 4, name: 'Pepperoni Pizza', category: 'Pizza', description: 'Pepperoni, mozzarella and tomato sauce.', price: 275, image_url: 'https://images.unsplash.com/photo-1628840042765-356cda07504e?auto=format&fit=crop&w=900&q=85' },
  { id: 5, name: 'Creamy Alfredo Pasta', category: 'Pasta', description: 'Creamy sauce, parmesan and herbs.', price: 195, image_url: 'https://images.unsplash.com/photo-1645112411341-6c4fd023714a?auto=format&fit=crop&w=900&q=85' },
  { id: 6, name: 'Chicken Club', category: 'Sandwiches', description: 'Chicken, cheese, tomato and toasted bread.', price: 155, image_url: 'https://images.unsplash.com/photo-1553909489-cd47e0ef937f?auto=format&fit=crop&w=900&q=85' },
  { id: 7, name: 'Chocolate Brownie', category: 'Desserts', description: 'Warm brownie with rich chocolate.', price: 95, image_url: 'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?auto=format&fit=crop&w=900&q=85' },
  { id: 8, name: 'Fresh Lemonade', category: 'Drinks', description: 'Fresh lemon, mint and ice.', price: 65, image_url: 'https://images.unsplash.com/photo-1513558161293-cdaf765edfd7?auto=format&fit=crop&w=900&q=85' },
];

/* ----------------------------- state ----------------------------- */
let menu = [];
let usingFallback = false;
let cart = readJSON(CART_KEY, {});
let user = null;
let role = null; // 'customer' | 'staff' | null
let page = 'menu';
let category = 'All';
let search = '';
let authMode = 'login'; // 'login' | 'signup'
let pendingPage = null; // where to go after logging in
let busy = false;
let menuLoaded = false;
let authEmail = ''; // keeps the typed email when the form re-renders after an error
let checkoutDraft = null; // keeps typed checkout details when the form re-renders after an error
let orders = null; // null = not loaded yet
let staffOrders = null;

/* ----------------------------- helpers ----------------------------- */
function readJSON(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable (private mode) */ }
}
// Escape anything that came from the database or a user before it goes into innerHTML.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => `${Number(n || 0).toFixed(2)} EGP`;
const qty = (id) => cart[id] || 0;
const count = () => Object.values(cart).reduce((a, b) => a + b, 0);
const subtotal = () => menu.reduce((s, m) => s + Number(m.price) * qty(m.id), 0);
const saveCart = () => writeJSON(CART_KEY, cart);

let toastTimer;
function toast(message, type = 'info') {
  const el = document.querySelector('#toast');
  if (!el) return;
  el.textContent = message;
  el.className = `show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, 4200);
}

function renderKeepScroll() {
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
}

/* ----------------------------- data ----------------------------- */
async function loadMenu() {
  const { data, error } = await supabase.from('menu_items').select('*').eq('available', true).order('name');
  if (error || !data?.length) {
    usingFallback = true;
    menu = FALLBACK_MENU;
    if (error) console.error('Could not load menu from Supabase:', error.message);
  } else {
    usingFallback = false;
    menu = data;
    // Drop cart lines for items that no longer exist / are unavailable.
    const ids = new Set(menu.map((m) => String(m.id)));
    for (const id of Object.keys(cart)) if (!ids.has(id)) delete cart[id];
    saveCart();
  }
}

async function loadRole() {
  if (!user) { role = null; return; }
  const { data } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
  role = data?.role || 'customer';
}

async function loadOrders() {
  if (!user) return;
  const { data, error } = await supabase
    .from('orders')
    .select('*, order_items(item_name, quantity)')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });
  if (error) { toast(error.message, 'error'); orders = orders || []; }
  else orders = data || [];
  if (page === 'orders') renderKeepScroll();
}

async function loadStaff() {
  if (role !== 'staff') return;
  const { data, error } = await supabase
    .from('orders')
    .select('*, order_items(item_name, quantity)')
    .order('created_at', { ascending: false });
  if (error) { toast(error.message, 'error'); staffOrders = staffOrders || []; }
  else staffOrders = data || [];
  if (page === 'staff') renderKeepScroll();
}

/* ----------------------------- views ----------------------------- */
function header() {
  const link = (p, label) => `<a href="#/${p}" class="${page === p ? 'current' : ''}">${label}</a>`;
  return `<header>
    <a class="brand" href="#/menu"><span class="logo">🍴</span>Cairo<span>Bites</span></a>
    <nav>${link('menu', 'Menu')}${link('orders', 'My Orders')}${role === 'staff' ? link('staff', 'Staff') : ''}</nav>
    <div class="head-actions">
      <button class="outline" onclick="nav('account')">${user ? 'Account' : 'Login'}</button>
      <button class="cartbtn" aria-label="Cart, ${count()} items" onclick="nav('cart')">🛒 <b>${count()}</b></button>
    </div>
  </header>`;
}

function render() {
  const views = { menu: menuPage, cart: cartPage, checkout: checkoutPage, orders: ordersPage, account: accountPage, staff: staffPage };
  app.innerHTML = header() + `<main>${(views[page] || menuPage)()}</main><footer>© 2026 CairoBites · Made for Cairo</footer>`;
}

function filteredMenu() {
  const q = search.trim().toLowerCase();
  return menu.filter((m) =>
    (category === 'All' || m.category === category) &&
    `${m.name} ${m.description || ''}`.toLowerCase().includes(q));
}

function cardsHtml() {
  if (!menuLoaded) return '<p>Loading menu…</p>';
  const shown = filteredMenu();
  if (!shown.length) return '<p>No items found.</p>';
  return shown.map((m) => `<article class="food">
    <img src="${esc(m.image_url || PLACEHOLDER_IMG)}" alt="${esc(m.name)}" loading="lazy" onerror="this.onerror=null;this.src='${PLACEHOLDER_IMG}'">
    <div class="foodbody"><small>${esc(m.category)}</small><h3>${esc(m.name)}</h3><p>${esc(m.description)}</p>
      <div class="foodfoot"><b>${money(m.price)}</b>
        <button class="add" onclick="add(${Number(m.id)})">${qty(m.id) ? `＋ ${qty(m.id)} in cart` : '＋ Add'}</button></div></div>
  </article>`).join('');
}

function menuPage() {
  return `${usingFallback ? '<div class="banner">Demo menu: the ordering database isn’t reachable yet, so checkout is disabled. See README → “Set up Supabase”.</div>' : ''}
  <section class="hero"><div><p class="eyebrow">GOOD FOOD, GOOD MOOD</p><h1>Delicious food.<br><em>Delivered to you.</em></h1><p>Discover your favourites and order in a few clicks.</p>
    <button class="primary" onclick="document.querySelector('#menu-list').scrollIntoView({behavior:'smooth'})">Explore menu ↓</button></div><div class="heroimg"></div></section>
  <section class="section"><div class="sectionhead"><div><p class="eyebrow">OUR MENU</p><h2>What are you craving?</h2></div>
    <input class="search" type="search" aria-label="Search meals" placeholder="Search meals..." value="${esc(search)}" oninput="setSearch(this.value)"></div>
  <div class="chips">${CATEGORIES.map((c) => `<button class="${c === category ? 'active' : ''}" onclick="setCategory('${c}')">${c}</button>`).join('')}</div>
  <div class="cards" id="menu-list">${cardsHtml()}</div></section>`;
}

function cartPage() {
  const items = menu.filter((m) => qty(m.id));
  if (!items.length) {
    return `<section class="section"><h1>Your cart</h1><div class="empty"><p>Your cart is empty.</p><button class="primary" onclick="nav('menu')">Browse menu</button></div></section>`;
  }
  return `<section class="section"><h1>Your cart</h1><div class="cartlayout"><div>
    ${items.map((m) => `<div class="cartitem"><img src="${esc(m.image_url || PLACEHOLDER_IMG)}" alt="" onerror="this.onerror=null;this.src='${PLACEHOLDER_IMG}'">
      <div><h3>${esc(m.name)}</h3><b>${money(m.price)}</b>
      <div class="stepper"><button aria-label="Remove one" onclick="change(${Number(m.id)},-1)">−</button><span>${qty(m.id)}</span><button aria-label="Add one" onclick="change(${Number(m.id)},1)">＋</button></div></div>
      <button class="remove" onclick="removeItem(${Number(m.id)})">Remove</button></div>`).join('')}
    </div>${summaryHtml(`<button class="primary full" ${usingFallback ? 'disabled' : ''} onclick="goCheckout()">Checkout</button>`)}</div></section>`;
}

function summaryHtml(action = '') {
  return `<aside class="summary"><h2>Order summary</h2>
    <p>Subtotal <b>${money(subtotal())}</b></p><p>Delivery <b>${money(DELIVERY_FEE)}</b></p><hr>
    <p class="grand">Total <b>${money(subtotal() + DELIVERY_FEE)}</b></p>${action}</aside>`;
}

function checkoutPage() {
  const d = checkoutDraft || readJSON(DETAILS_KEY, {});
  return `<section class="section"><h1>Checkout</h1><div class="cartlayout">
    <form id="checkoutform" class="card-form">
      <label>Full name<input name="name" required maxlength="100" autocomplete="name" value="${esc(d.name)}"></label>
      <label>Phone number<input name="phone" type="tel" required pattern="[0-9+\\s\\(\\)\\-]{7,20}" title="Digits, spaces, + ( ) -" autocomplete="tel" value="${esc(d.phone)}"></label>
      <label>Delivery address in Cairo<input name="address" required maxlength="300" autocomplete="street-address" value="${esc(d.address)}"></label>
      <p class="muted">Payment is cash on delivery.</p>
      <button class="primary full" ${busy ? 'disabled' : ''}>${busy ? 'Placing order…' : 'Place order'}</button>
      <button type="button" class="linkbtn" onclick="nav('cart')">← Back to cart</button>
    </form>${summaryHtml()}</div></section>`;
}

function orderItemsLine(o) {
  const items = (o.order_items || []).map((i) => `${i.quantity}× ${esc(i.item_name)}`).join(', ');
  return items ? `<small>${items}</small>` : '';
}

function ordersPage() {
  if (!user) {
    return `<section class="section"><h1>My orders</h1><p>Log in to see your orders.</p><button class="primary" onclick="nav('account')">Login</button></section>`;
  }
  const list = orders === null ? '<p>Loading…</p>' : (orders.map((o) => `<article class="order"><div><b>Order #${Number(o.id)}</b><small>${esc(new Date(o.created_at).toLocaleString())}</small>${orderItemsLine(o)}</div>
      <span class="status">${esc(o.status)}</span><b>${money(o.total)}</b></article>`).join('') || '<p>No orders yet.</p>');
  return `<section class="section"><h1>My orders</h1><button class="primary" onclick="loadOrders()">Refresh orders</button><div id="orderslist">${list}</div></section>`;
}

function accountPage() {
  if (user) {
    return `<section class="section narrow"><h1>Your account</h1><p>Signed in as <b>${esc(user.email)}</b></p><button class="primary" onclick="logout()">Sign out</button></section>`;
  }
  const signup = authMode === 'signup';
  return `<section class="section narrow"><h1>${signup ? 'Create account' : 'Login'}</h1>
    <form id="authform"><label>Email<input name="email" type="email" required autocomplete="email" value="${esc(authEmail)}"></label>
    <label>Password<input name="password" type="password" minlength="6" required autocomplete="${signup ? 'new-password' : 'current-password'}"></label>
    <button class="primary full" ${busy ? 'disabled' : ''}>${busy ? 'Please wait…' : signup ? 'Create account' : 'Login'}</button></form>
    <p class="muted">${signup ? 'Already have an account?' : 'New here?'}
      <button type="button" class="linkbtn" onclick="setAuthMode('${signup ? 'login' : 'signup'}')">${signup ? 'Login' : 'Create an account'}</button></p></section>`;
}

function staffPage() {
  if (!user) {
    return `<section class="section"><h1>Staff dashboard</h1><p>Please log in first.</p><button class="primary" onclick="nav('account')">Login</button></section>`;
  }
  if (role !== 'staff') {
    return `<section class="section"><h1>Staff dashboard</h1><p>This area is for CairoBites staff. Your account doesn’t have the staff role yet (see README → “Make a staff account”).</p></section>`;
  }
  const list = staffOrders === null ? '<p>Loading…</p>' : (staffOrders.map((o) => `<article class="order stafforder">
      <div><b>#${Number(o.id)} · ${esc(o.customer_name)}</b><small>${esc(o.phone)} · ${esc(o.delivery_address)}</small>${orderItemsLine(o)}<small>${esc(new Date(o.created_at).toLocaleString())}</small></div>
      <select aria-label="Order status" onchange="setOrderStatus(${Number(o.id)},this.value)">${STATUSES.map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <b>${money(o.total)}</b></article>`).join('') || '<p>No orders yet.</p>');
  return `<section class="section"><h1>Staff dashboard</h1><p>Update incoming orders as they progress.</p><button class="primary" onclick="loadStaff()">Refresh orders</button><div id="stafflist">${list}</div></section>`;
}

/* ----------------------------- routing ----------------------------- */
function route() {
  let p = (location.hash.replace(/^#\/?/, '') || 'menu').split('?')[0];
  if (!PAGES.includes(p)) p = 'menu';
  if (p === 'checkout') {
    if (!user) {
      pendingPage = 'checkout'; toast('Please log in to place your order.'); p = 'account';
      history.replaceState(null, '', '#/account'); // keep the URL honest without re-triggering route()
    }
    else if (!count()) p = 'cart';
  }
  page = p;
  render();
  window.scrollTo(0, 0);
  if (p === 'orders' && user) loadOrders();
  if (p === 'staff' && role === 'staff') loadStaff();
}
window.addEventListener('hashchange', route);

window.nav = (p) => {
  if (location.hash === `#/${p}`) route();
  else location.hash = `#/${p}`;
};

/* ----------------------------- actions (called from inline handlers) ----------------------------- */
window.setCategory = (c) => { category = c; renderKeepScroll(); };
window.setSearch = (s) => {
  search = s;
  const list = document.querySelector('#menu-list');
  if (list) list.innerHTML = cardsHtml(); // update cards only so the search box keeps focus
};
window.add = (id) => { cart[id] = (cart[id] || 0) + 1; saveCart(); renderKeepScroll(); };
window.change = (id, d) => {
  cart[id] = Math.max(0, (cart[id] || 0) + d);
  if (!cart[id]) delete cart[id];
  saveCart(); renderKeepScroll();
};
window.removeItem = (id) => { delete cart[id]; saveCart(); renderKeepScroll(); };
window.setAuthMode = (m) => { authMode = m; render(); };
window.loadOrders = loadOrders;
window.loadStaff = loadStaff;

window.goCheckout = () => {
  if (usingFallback) { toast('Ordering is unavailable right now.', 'error'); return; }
  nav('checkout');
};

window.setOrderStatus = async (id, status) => {
  const { data, error } = await supabase
    .from('orders')
    .update({ status })
    .eq('id', id)
    .select('id, status')
    .single();

  if (error || !data) {
    toast(Could not update order: ${error?.message || 'No order was updated.'}, 'error');
    await loadStaff();
    return;
  }

  if (staffOrders) {
    staffOrders = staffOrders.map((order) =>
      order.id === id ? { ...order, status: data.status } : order
    );
    renderKeepScroll();
  }

  toast(Order #${id} marked ${status}., 'success');
};

window.logout = async () => {
  await supabase.auth.signOut();
  user = null; role = null; orders = null; staffOrders = null;
  nav('menu');
  render();
};

document.addEventListener('submit', async (e) => {
  const form = e.target;
  if (form.id === 'authform') {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(form);
    const email = String(f.get('email')).trim();
    const password = String(f.get('password'));
    authEmail = email;
    busy = true; render();
    try {
      if (authMode === 'login') {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) { toast(error.message, 'error'); return; }
        user = data.user;
        await loadRole();
        toast('Welcome back!', 'success');
        const next = pendingPage || 'menu'; pendingPage = null;
        busy = false; nav(next); return;
      }
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) { toast(error.message, 'error'); return; }
      if (data.session) {
        user = data.user;
        await loadRole();
        toast('Account created. Welcome!', 'success');
        const next = pendingPage || 'menu'; pendingPage = null;
        busy = false; nav(next); return;
      }
      // Email confirmation is enabled in Supabase: no session until the link is clicked.
      authMode = 'login';
      toast('Account created. Check your email to confirm it, then log in.', 'success');
    } finally {
      busy = false;
      if (page === 'account') render();
    }
  }

  if (form.id === 'checkoutform') {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(form);
    const details = { name: String(f.get('name')).trim(), phone: String(f.get('phone')).trim(), address: String(f.get('address')).trim() };
    const lines = Object.entries(cart).map(([id, quantity]) => ({ menu_item_id: Number(id), quantity }));
    if (!lines.length) { nav('cart'); return; }
    checkoutDraft = details;
    busy = true; render();
    const { data, error } = await supabase.rpc('place_order', {
      p_customer_name: details.name, p_phone: details.phone, p_delivery_address: details.address, p_items: lines,
    });
    busy = false;
    if (error) { toast(`Order failed: ${error.message}`, 'error'); render(); return; }
    writeJSON(DETAILS_KEY, details);
    checkoutDraft = null;
    cart = {}; saveCart(); orders = null;
    toast(`Order #${data} placed! We’ll confirm it shortly.`, 'success');
    nav('orders');
  }
});

/* ----------------------------- boot ----------------------------- */
// NOTE: keep this callback synchronous; awaiting Supabase calls inside it can deadlock supabase-js.
supabase.auth.onAuthStateChange((_event, session) => {
  const next = session?.user || null;
  if ((next?.id || null) === (user?.id || null)) return;
  user = next;
  setTimeout(async () => {
    await loadRole();
    orders = null; staffOrders = null;
    route();
  }, 0);
});

async function init() {
  render(); // paint the shell immediately
  try {
    const { data } = await supabase.auth.getSession();
    user = data.session?.user || null;
    await Promise.all([loadMenu(), loadRole()]);
  } catch (err) {
    console.error(err);
    usingFallback = true; menu = FALLBACK_MENU;
  }
  menuLoaded = true;
  route();
}
init();
