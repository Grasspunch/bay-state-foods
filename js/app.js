{
  /* ---------- data ---------- */
  const KEY = "baystate.catalog.v2", AGE = "baystate.age21", AUTH = "baystate.owner";
  const DEPTS = window.STORE_DEPTS, BLURBS = window.STORE_BLURBS, SALES = window.STORE_SALES || {}, PHOTOS = window.STORE_PHOTOS || {};
  const LIQ = new Set(DEPTS.liquor);
  const CATS = [...DEPTS.liquor, ...DEPTS.everyday];
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const money = n => "$" + Number(n).toFixed(2);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  const sample = () => window.STORE_SAMPLE.map((r, i) => ({
    id: "s" + (i + 1), name: r[0], category: r[1], price: r[2], salePrice: SALES[r[0]] ?? null, size: r[3],
    featured: !!r[5], inStock: !!r[6], description: "", image: "", photo: ""
  }));
  /* demo mode keeps the catalog in this browser; on Cloudflare (see SETUP-CLOUDFLARE.md) it comes from /api/catalog */
  let items = [], cloud = false, version = 0, ownerSession = false;
  const RENAMED = { Snacks: "Snacks & Candy", Candy: "Snacks & Candy", Drinks: "Beverages" };
  const loadDemo = () => {
    try { items = JSON.parse(store.get(KEY)) || sample(); } catch (e) { items = sample(); }
    items.forEach(it => { if (RENAMED[it.category]) it.category = RENAMED[it.category]; });
    /* sample items added after a browser saved its catalog (e.g. Ice Cream) are merged in once */
    const SEEN = "baystate.sample.n", fresh = sample(), seen = Number(store.get(SEEN) || 100);
    if (seen < fresh.length) {
      const have = new Set(items.map(i => i.id));
      fresh.slice(seen).forEach(it => { if (!have.has(it.id)) items.push(it); });
      store.set(KEY, JSON.stringify(items));
    }
    store.set(SEEN, String(fresh.length));
  };
  /* talks to the worker; the X-Store header tells it the request comes from this site */
  const api = async (method, path, body, type = "application/json") => {
    const r = await fetch(path, { method, credentials: "same-origin", cache: "no-store",
      headers: { "X-Store": "1", ...(body ? { "content-type": type } : {}) },
      body: body == null ? undefined : type === "application/json" ? JSON.stringify(body) : body });
    let data = {}; try { data = await r.json(); } catch (e) {}
    return { ok: r.ok, status: r.status, data };
  };
  /* on Cloudflare, every change is sent to the server one at a time; changes made while one is sending go in the next send */
  let pushing = false, again = false, unsaved = false;
  const push = async () => {
    if (pushing) { again = true; return; }
    pushing = true;
    try {
      do {
        again = false;
        let r;
        try { r = await api("PUT", "/api/catalog", { items, version }); }
        catch (e) { toast("Couldn't reach the website. Your change isn't saved yet.", push, "Try again", 15000); return; }
        if (r.status === 401) { ownerSession = false; renderAdmin(); toast("You were signed out. Sign in again to save your change.", null, "", 15000); return; }
        if (r.status === 409) { toast("The catalog was changed on another device. Reload to get the latest, then redo your change.", () => { unsaved = false; location.reload(); }, "Reload", 30000); return; }
        if (!r.ok) { toast(r.data.error || "Couldn't save. Please try again.", push, "Try again", 15000); return; }
        version = r.data.version;
      } while (again);
      unsaved = false;
    } finally { pushing = false; }
  };
  const save = () => {
    if (cloud) { unsaved = true; push(); return; }
    if (!store.set(KEY, JSON.stringify(items))) toast("Couldn't save in this browser. The photo may be too large.");
  };
  window.addEventListener("beforeunload", e => { if (cloud && unsaved) { e.preventDefault(); e.returnValue = ""; } });
  const isLiq = it => LIQ.has(it.category);
  /* age answer: "yes" shows everything, "no" hides beer, wine and spirits, nothing yet shows the pop-up */
  const adult = () => store.get(AGE) === "yes";
  const shown = () => adult() ? items : items.filter(i => !isLiq(i));
  /* the owner turns prices on or off for visitors in the portal; the portal itself always shows them */
  const SETTINGS = "baystate.settings";
  let showPrices = false;
  const onSale = it => it.salePrice != null && it.salePrice !== "" && Number(it.salePrice) < Number(it.price);
  const nowPrice = it => onSale(it) ? Number(it.salePrice) : Number(it.price);
  /* no photo yet: a plain placeholder box */
  const NOIMG = `<span class="noimg"><svg aria-hidden="true"><use href="#i-image"/></svg></span>`;
  /* photo (uploaded) or image (file path / URL); falls back to the drawing if the file is missing */
  /* uploaded photo first; image "none" means the owner removed the photo */
  const imgSrc = it => it.photo || (it.image === "none" ? "" : it.image || PHOTOS[it.name] || "");
  const pic = it => {
    const src = imgSrc(it);
    return src ? `<img src="${esc(src)}" alt="${esc(it.name)}" loading="lazy" referrerpolicy="no-referrer" data-fb="${esc(it.id || "")}">` : NOIMG;
  };
  document.addEventListener("error", e => {
    const img = e.target;
    if (img.tagName === "IMG" && img.dataset.fb !== undefined) {
      const next = { jpg: "png", png: "webp" }[(img.getAttribute("src").match(/\.(jpg|png)$/) || [])[1]];
      if (next && img.getAttribute("src").startsWith("images/")) { img.src = img.getAttribute("src").replace(/\.(jpg|png)$/, "." + next); return; }
      img.outerHTML = NOIMG;
    }
  }, true);

  if (window.STORE_PHOTO_CREDIT) $("#credit").hidden = false;

  /* ---------- age gate ---------- */
  const gate = $("#gate");
  const askAge = () => { gate.hidden = false; document.body.classList.add("gated"); $(".gate-card").focus(); };
  const answer = v => {
    store.set(AGE, v); gate.hidden = true; document.body.classList.remove("gated");
    renderNav(); renderAll(); route(); paintAgeLink(); paintNavFade();
  };
  const paintAgeLink = () => { $("#age-link").title = adult() ? "Showing beer, wine & spirits. Change your answer." : "Beer, wine & spirits are hidden. Change your answer."; };
  if (store.get(AGE) !== "yes" && store.get(AGE) !== "no") askAge();
  $("#gate-yes").onclick = () => answer("yes");
  $("#gate-no").onclick = () => answer("no");
  $("#age-link").onclick = () => askAge();
  gate.addEventListener("keydown", e => { /* keep keyboard focus inside the pop-up */
    if (e.key !== "Tab") return;
    const a = $("#gate-yes"), b = $("#gate-no");
    if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); }
    else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); }
  });

  /* ---------- cards ---------- */
  const slug = c => c.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const BYSLUG = Object.fromEntries(CATS.map(c => [slug(c), c]));
  const priceHtml = it => !showPrices ? "" : onSale(it)
    ? `<span class="pr sale">${money(it.salePrice)}</span><span class="was">${money(it.price)}</span>`
    : `<span class="pr">${money(it.price)}</span>`;
  /* with prices hidden, an in-stock sale item says "In-store special" above its name */
  const special = it => !showPrices && it.inStock && onSale(it) ? `<span class="spec"><svg aria-hidden="true"><use href="#i-tag"/></svg>In-store special</span>` : "";
  const card = it => `<button class="card${it.inStock ? "" : " out"}" data-id="${esc(it.id)}">
      <span class="tags">${!it.inStock ? `<span class="tag out">Sold out</span>` : ""}${isLiq(it) ? `<span class="tag">21+</span>` : ""}</span>
      <div class="pic">${pic(it)}</div>
      ${showPrices ? `<span class="price">${priceHtml(it)}</span>` : special(it)}
      <span class="nm">${esc(it.name)}</span><span class="sz">${esc(it.size)}</span></button>`;
  const rank = (a, b) => (b.inStock - a.inStock) || (onSale(b) - onSale(a)) || (b.featured - a.featured);

  /* ---------- header nav ---------- */
  const renderNav = () => {
    $("#cnav").innerHTML = `<a href="#shop" data-r="shop">All products</a>` +
      (adult() ? DEPTS.liquor.map(c => `<a href="#${slug(c)}" data-r="${slug(c)}">${esc(c)}</a>`).join("") + `<span class="sep"></span>` : "") +
      DEPTS.everyday.map(c => `<a href="#${slug(c)}" data-r="${slug(c)}">${esc(c)}</a>`).join("") +
      `<a href="#deals" data-r="deals" class="deals">Deals</a><a href="#picks" data-r="picks">Staff picks</a>`;
  };
  renderNav();

  /* ---------- home ---------- */
  /* falls back to the sample drawing so the home page still works with an empty catalog */
  const find = n => items.find(i => i.name === n) || items[0] || sample().find(i => i.name === n) || { id: "", name: n };
  /* side tiles: the product photo when there is one, else the placeholder */
  const heroPic = it => {
    const src = imgSrc(it);
    return src ? `<img src="${esc(src)}" alt="${esc(it.name)}" referrerpolicy="no-referrer" data-fb="${esc(it.id || "")}">` : NOIMG;
  };
  /* hero slides. Each one is a solid colour (bg: "red" or "dark") until the store has its own photos:
     save them to images/store/ and add img: "images/store/<file>.jpg" (and pos for the focus point) to a slide. */
  const SLIDES = [
    { bg: "red", t: "Your neighborhood store on Beacon Street.", p: "Snacks, cold drinks, groceries, beer, wine and spirits. Open daily from 10 AM.", p21: "Snacks, cold drinks, groceries and everyday essentials. Open daily from 10 AM.", cta: "Shop all", h: "shop" },
    { bg: "dark", t: "Cold beer, always cold.", p: "6 packs, 12 packs and 30 racks straight from the cooler.", cta: "Shop beer", h: "beer", adult: true },
    { bg: "red", t: "Wine night, sorted.", p: "Weeknight reds, crisp whites and bubbles.", pp: "Weeknight reds, crisp whites and bubbles, most under $20.", cta: "Shop wine", h: "wine", adult: true },
    { bg: "dark", t: "Everyday basics, right around the corner.", p: "Groceries, household essentials and late-night snacks, a few steps from home.", cta: "Shop everyday", h: "everyday" }
  ];
  let cur = 0, timer = null, slides = SLIDES;
  const slidesEl = $("#slides");
  /* endless loop: a copy of the last slide sits before the first and a copy of the first after the last.
     Landing on a copy jumps, without animation, to the real slide it shows, so it never stops at either end. */
  const W = () => slidesEl.clientWidth;
  const jump = pos => { if (!W()) return; slidesEl.style.scrollBehavior = "auto"; slidesEl.scrollLeft = pos * W(); slidesEl.style.scrollBehavior = ""; };
  const settle = () => { if (!W()) return; const pos = Math.round(slidesEl.scrollLeft / W()); if (pos <= 0) jump(slides.length); else if (pos >= slides.length + 1) jump(1); };
  let settleT;
  const go = i => {
    settle(); // if a copy is showing, step onto the real slide first
    cur = (i + slides.length) % slides.length; slidesEl.scrollTo({ left: (i + 1) * W() }); paintDots();
    clearTimeout(settleT); settleT = setTimeout(settle, 900); // backup for browsers without scrollend
  };
  const paintDots = () => {
    document.querySelectorAll("#dots button").forEach((d, i) => d.classList.toggle("on", i === cur));
  };
  const renderHero = () => {
    slides = SLIDES.filter(s => adult() || !s.adult);
    $("#hq").placeholder = "Search products…";
    if (cur >= slides.length) cur = 0;
    const n = slides.length, ring = [[slides[n - 1], n - 1, true], ...slides.map((s, i) => [s, i, false]), [slides[0], 0, true]];
    slidesEl.innerHTML = ring.map(([s, i, copy]) => `<a class="slide ${s.img ? "photo" : s.bg}" href="#${s.h}"${s.img ? ` style="background-image:url('${s.img}');background-position:${s.pos}"` : ""} ${copy ? 'aria-hidden="true" tabindex="-1"' : `aria-label="${i + 1} of ${n}: ${esc(s.t)}"`}>
      <div><h2>${esc(s.t)}</h2><p>${esc(!adult() && s.p21 ? s.p21 : showPrices && s.pp ? s.pp : s.p)}</p><span class="btn white">${esc(s.cta)}</span></div></a>`).join("");
    jump(cur + 1);
    $("#dots").innerHTML = slides.map((s, i) => `<button aria-label="Slide ${i + 1}"></button>`).join("");
    const deals = shown().filter(onSale);
    $("#sidetiles").innerHTML =
      `<a class="stile t1" href="#deals"><div><h3>Current deals</h3><p>${deals.length} items on sale right now.</p><span class="go">Shop deals</span></div><span class="tpic">${heroPic(find(adult() ? "Tito's Handmade Vodka" : "Doritos Nacho Cheese"))}</span></a>` +
      `<a class="stile t2" href="#essentials"><div><h3>Forgot something?</h3><p>Advil, batteries, paper towels, ice.</p><span class="go">Shop essentials</span></div><span class="tpic">${heroPic(find("Charmin Ultra Soft"))}</span></a>`;
    paintDots();
  };
  $("#car-prev").onclick = () => { go(cur - 1); restart(); };
  $("#car-next").onclick = () => { go(cur + 1); restart(); };
  $("#dots").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { go([...b.parentNode.children].indexOf(b)); restart(); } });
  slidesEl.addEventListener("scroll", () => {
    if (!W()) return;
    const i = (Math.round(slidesEl.scrollLeft / W()) - 1 + slides.length) % slides.length;
    if (i !== cur) { cur = i; paintDots(); }
    clearTimeout(settleT); settleT = setTimeout(settle, 150);
  }, { passive: true });
  slidesEl.addEventListener("scrollend", settle);
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const restart = () => { clearInterval(timer); if (!reduce) timer = setInterval(() => { if (!document.hidden && !$("[data-view=home]").hidden) go(cur + 1); }, 6000); };
  $("#carousel").addEventListener("mouseenter", () => clearInterval(timer));
  $("#carousel").addEventListener("mouseleave", restart);

  const ROWS = [
    ["Snacks & candy", "snacks-candy", i => i.category === "Snacks & Candy"],
    ["Cold drinks", "beverages", i => i.category === "Beverages"],
    ["Ice cream", "ice-cream", i => i.category === "Ice Cream"],
    ["Pantry & essentials", "essentials", i => i.category === "Pantry" || i.category === "Essentials"],
    ["Cold beer", "beer", i => i.category === "Beer"],
    ["Hard seltzers & cocktails", "seltzers", i => i.category === "Seltzers"],
    ["Wine", "wine", i => i.category === "Wine"],
    ["Spirits", "spirits", i => i.category === "Spirits"]
  ];
  const rowHtml = (title, h, list, n) => `<section class="sec${h === "deals" ? " deals-band" : ""}"><div class="sec-head"><h2>${esc(title)}<small>${n} items</small></h2>
      <div class="acts"><a href="#${h}">View all</a></div></div>
      <div class="rail-wrap"><button class="arr prev" data-dir="-1" aria-label="Scroll left" disabled><svg><use href="#i-left"/></svg></button>
      <div class="rail">${list.map(card).join("")}</div>
      <button class="arr next" data-dir="1" aria-label="Scroll right"><svg><use href="#i-right"/></svg></button></div></section>`;
  /* an arrow is greyed out when there is nothing more to scroll that way */
  const paintArrows = rail => {
    if (!rail.clientWidth) return; // row not on screen yet
    const w = rail.closest(".rail-wrap"), max = rail.scrollWidth - rail.clientWidth - 2;
    w.querySelector(".prev").disabled = rail.scrollLeft <= 2;
    w.querySelector(".next").disabled = rail.scrollLeft >= max;
  };
  const renderHome = () => {
    renderHero();
    const list = shown(), deals = list.filter(i => onSale(i) && i.inStock);
    $("#rows").innerHTML = (deals.length ? rowHtml("Current deals", "deals", deals, deals.length) : "") +
      ROWS.map(([t, h, f]) => { const all = list.filter(f); return all.length ? rowHtml(t, h, all.slice().sort(rank).slice(0, 12), all.length) : ""; }).join("");
    document.querySelectorAll("#rows .rail").forEach(r => { r.addEventListener("scroll", () => paintArrows(r), { passive: true }); paintArrows(r); });
  };
  window.addEventListener("resize", () => document.querySelectorAll("#rows .rail").forEach(paintArrows));
  $("#rows").addEventListener("click", e => {
    const b = e.target.closest(".arr"); if (!b) return;
    const rail = b.closest(".rail-wrap").querySelector(".rail");
    rail.scrollBy({ left: Number(b.dataset.dir) * rail.clientWidth * .9 });
  });

  /* ---------- shop ---------- */
  const st = { cat: "", q: "", sort: "feat", instock: false, sale: false };
  const match = it => !st.cat || it.category === st.cat || (st.cat === "liquor" && isLiq(it)) || (st.cat === "everyday" && !isLiq(it)) || (st.cat === "deals" && onSale(it)) || (st.cat === "picks" && it.featured);
  const renderShop = () => {
    const btn = (h, label, n, on) => `<button data-h="${h}" class="${on ? "on" : ""}">${esc(label)}<span>${n}</span></button>`;
    const pool = shown(), cnt = f => pool.filter(f).length;
    $("#sidecats").innerHTML = btn("shop", "All products", pool.length, !st.cat) + btn("deals", "Deals", cnt(onSale), st.cat === "deals") + btn("picks", "Staff picks", cnt(i => i.featured), st.cat === "picks") +
      (adult() ? `<div class="grp">Beer, wine &amp; spirits</div>` + DEPTS.liquor.map(c => btn(slug(c), c, cnt(i => i.category === c), st.cat === c)).join("") : "") +
      `<div class="grp">Everyday</div>` + DEPTS.everyday.map(c => btn(slug(c), c, cnt(i => i.category === c), st.cat === c)).join("");
    const words = st.q.toLowerCase().split(/\s+/).filter(Boolean);
    let list = pool.filter(i => match(i) && (!st.instock || i.inStock) && (!st.sale || onSale(i)) &&
      words.every(w => (i.name + " " + i.category + " " + i.size + " " + (i.label || "")).toLowerCase().includes(w)));
    const by = { feat: rank, low: (a, b) => nowPrice(a) - nowPrice(b), high: (a, b) => nowPrice(b) - nowPrice(a), az: (a, b) => a.name.localeCompare(b.name) };
    list = list.slice().sort(by[st.sort]);
    $("#grid").innerHTML = list.map(card).join("");
    $("#empty").hidden = list.length > 0;
    $("#shop-count").textContent = list.length + (list.length === 1 ? " product" : " products");
    $("#shop-title").textContent = st.cat === "deals" ? "Current deals" : st.cat === "picks" ? "Staff picks" : st.cat === "liquor" ? "Beer, wine & spirits" : st.cat === "everyday" ? "Everyday" : st.cat || "All products";
    document.querySelectorAll(".pills .pill").forEach(p => p.setAttribute("aria-pressed", String($("#" + p.dataset.f).checked)));
    $("#qnote").hidden = !st.q;
    if (st.q) $("#qnote").innerHTML = `Results for “${esc(st.q)}” <button id="qclear">Clear search</button>`;
  };
  const isShopHash = h => h === "shop" || h === "liquor" || h === "everyday" || h === "deals" || h === "picks" || !!BYSLUG[h];
  const setQ = v => { st.q = v; $("#hq").value = v; if (!isShopHash(location.hash.slice(1))) location.hash = "shop"; else renderShop(); };
  $("#hq").addEventListener("input", e => setQ(e.target.value));
  $("#hsearch").addEventListener("submit", e => { e.preventDefault(); setQ($("#hq").value); });
  $("#qnote").addEventListener("click", e => { if (e.target.id === "qclear") setQ(""); });
  /* sort menu: a custom dropdown (button + listbox) that works with mouse, touch and keyboard */
  const dd = $("#sort-dd"), ddBtn = $("#sort-btn"), ddMenu = $("#sort-menu"), ddAll = [...ddMenu.querySelectorAll("[role=option]")];
  let ddOpts = ddAll;
  /* the price sorts only appear while prices are shown */
  const paintSort = () => {
    const byPrice = o => o.dataset.v === "low" || o.dataset.v === "high";
    ddAll.forEach(o => { o.style.display = byPrice(o) && !showPrices ? "none" : ""; });
    ddOpts = ddAll.filter(o => showPrices || !byPrice(o));
    if (!ddOpts.some(o => o.dataset.v === st.sort)) {
      st.sort = "feat"; $("#sort-val").textContent = "Featured";
      ddAll.forEach(o => o.setAttribute("aria-selected", String(o.dataset.v === "feat")));
    }
  };
  let ddAct = 0;
  const ddMark = i => { ddAct = i; ddOpts.forEach((o, k) => o.classList.toggle("act", k === i)); ddMenu.setAttribute("aria-activedescendant", ddOpts[i].id); };
  const ddOpen = () => { ddMenu.hidden = false; ddBtn.setAttribute("aria-expanded", "true"); ddMark(Math.max(0, ddOpts.findIndex(o => o.dataset.v === st.sort))); ddMenu.focus(); };
  const ddClose = (refocus = true) => { if (ddMenu.hidden) return; ddMenu.hidden = true; ddBtn.setAttribute("aria-expanded", "false"); if (refocus) ddBtn.focus(); };
  const ddPick = i => {
    st.sort = ddOpts[i].dataset.v; $("#sort-val").textContent = ddOpts[i].textContent;
    ddAll.forEach(o => o.setAttribute("aria-selected", String(o === ddOpts[i]))); ddClose(); renderShop();
  };
  ddBtn.addEventListener("click", () => ddMenu.hidden ? ddOpen() : ddClose());
  ddBtn.addEventListener("keydown", e => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); ddOpen(); } });
  ddMenu.addEventListener("click", e => { const o = e.target.closest("[role=option]"); if (o) ddPick(ddOpts.indexOf(o)); });
  ddMenu.addEventListener("mousemove", e => { const o = e.target.closest("[role=option]"); if (o && ddOpts.indexOf(o) !== ddAct) ddMark(ddOpts.indexOf(o)); });
  ddMenu.addEventListener("keydown", e => {
    const n = ddOpts.length;
    if (e.key === "ArrowDown") ddMark((ddAct + 1) % n);
    else if (e.key === "ArrowUp") ddMark((ddAct - 1 + n) % n);
    else if (e.key === "Home") ddMark(0);
    else if (e.key === "End") ddMark(n - 1);
    else if (e.key === "Enter" || e.key === " ") ddPick(ddAct);
    else if (e.key === "Escape") ddClose();
    else if (e.key === "Tab") { ddClose(false); return; }
    else return;
    e.preventDefault();
  });
  document.addEventListener("click", e => { if (!dd.contains(e.target)) ddClose(false); });
  $("#instock").addEventListener("change", e => { st.instock = e.target.checked; renderShop(); });
  $("#onsale").addEventListener("change", e => { st.sale = e.target.checked; renderShop(); });
  /* small screens: the same two filters as pill toggles next to Sort */
  document.querySelectorAll(".pills .pill").forEach(p => p.addEventListener("click", () => {
    const cb = $("#" + p.dataset.f); cb.checked = !cb.checked; cb.dispatchEvent(new Event("change"));
  }));
  $("#sidecats").addEventListener("click", e => { const b = e.target.closest("button"); if (b) location.hash = b.dataset.h; });
  $("#clear").onclick = () => { st.instock = st.sale = false; $("#instock").checked = $("#onsale").checked = false; setQ(""); if (st.cat) location.hash = "shop"; };

  /* ---------- modal ---------- */
  const modal = $("#modal"), mbody = $("#m-body");
  let lastFocus = null, byPointer = false;
  const openModal = html => { lastFocus = document.activeElement; if (lastFocus && lastFocus.classList.contains("card")) lastFocus.classList.add("sel"); mbody.innerHTML = html; modal.hidden = false;
    /* keyboard: focus the close button; mouse or tap: focus the card itself so no ring shows */
    if (byPointer) $(".modal-card").focus({ preventScroll: true }); else $("#m-close").focus(); };
  const closeModal = () => { modal.hidden = true; mbody.innerHTML = ""; document.querySelectorAll(".card.sel").forEach(c => c.classList.toggle("sel", false));
    /* opened by a mouse or tap: drop the card highlight; opened by keyboard: hand focus back to the card */
    if (byPointer) { byPointer = false; if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }
    else if (lastFocus && lastFocus.focus) lastFocus.focus(); };
  $("#m-close").onclick = closeModal;
  modal.addEventListener("click", e => { if (e.target === modal) closeModal(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !modal.hidden) closeModal(); });

  const showItem = id => {
    const it = items.find(i => i.id === id); if (!it || (isLiq(it) && !adult())) return;
    openModal(`<div class="detail${it.inStock ? "" : " out"}"><div class="pic">${it.inStock ? "" : `<span class="tags"><span class="tag out">Sold out</span></span>`}${pic(it)}</div><div class="txt">
      <span class="d-meta">${esc(it.category)}${isLiq(it) ? " · 21+" : ""}</span>
      <h2 id="m-title">${esc(it.name)}</h2>
      <span class="d-size">${esc(it.size)}</span>
      ${showPrices ? `<span class="price">${priceHtml(it)}</span>` : special(it)}
      ${it.description ? `<p class="d-desc">${esc(it.description)}</p>` : ""}
      <div class="d-acts">
        <a class="btn d-go" href="#visit"><svg aria-hidden="true"><use href="#i-pin"/></svg>Visit store</a>
        <a class="d-call" href="tel:+16172322587"><svg aria-hidden="true"><use href="#i-phone"/></svg>Call to confirm availability</a>
      </div>
      <p class="d-note">${showPrices ? "Prices and availability" : "Availability"} may vary.${isLiq(it) ? " Valid ID required for alcohol purchases." : ""}</p></div></div>`);
  };
  document.addEventListener("click", e => { const c = e.target.closest(".card"); if (c) { byPointer = e.detail > 0; c.focus({ preventScroll: true }); showItem(c.dataset.id); } });

  /* ---------- toast ---------- */
  let tt;
  /* a short message at the bottom, with an optional button (Undo, unless named otherwise) */
  const toast = (msg, undo, label = "Undo", ms = 6000) => {
    const t = $("#toast"); clearTimeout(tt);
    t.innerHTML = `<span>${esc(msg)}</span>` + (undo ? `<button id="undo">${esc(label)}</button>` : "");
    t.hidden = false;
    if (undo) $("#undo").onclick = () => { t.hidden = true; undo(); };
    tt = setTimeout(() => { t.hidden = true; }, ms);
  };

  /* ---------- admin ---------- */
  const authed = () => cloud ? ownerSession : store.get(AUTH) === "1" || sessionAuth;
  let sessionAuth = false, aq = "";
  const af = { cat: "", status: "all" }, sel = new Set(), PER = 25;
  let apg = 0; // current page, from 0
  const STATUS = { all: () => true, instock: i => i.inStock, out: i => !i.inStock, sale: i => onSale(i), pick: i => i.featured };
  const pinErr = msg => { $("#pin").setCustomValidity(msg); $("#pin").reportValidity(); };
  $("#login-form").addEventListener("submit", async e => {
    e.preventDefault();
    const pin = $("#pin"), btn = $("#login-form [type=submit]");
    if (cloud) {
      if (!pin.value) { pinErr("Enter the owner password"); return; }
      btn.disabled = true; btn.textContent = "Signing in…";
      let r;
      try { r = await api("POST", "/api/login", { password: pin.value }); } catch (e) { r = { ok: false, data: { error: "Couldn't reach the website. Check your connection." } }; }
      btn.disabled = false; btn.textContent = "Sign in";
      if (!r.ok) { pinErr(r.data.error || "Couldn't sign in. Please try again."); return; }
      pin.setCustomValidity(""); pin.value = ""; ownerSession = true; renderAdmin();
      if (unsaved) push(); // a change made before the session ran out
      return;
    }
    if (!/^\d{4,}$/.test(pin.value)) { pinErr("Enter at least 4 digits"); return; }
    pin.setCustomValidity(""); sessionAuth = true; store.set(AUTH, "1"); pin.value = ""; renderAdmin();
  });
  $("#pin").addEventListener("input", e => e.target.setCustomValidity(""));
  const signOut = () => {
    if (cloud) { api("POST", "/api/logout").catch(() => {}); ownerSession = false; }
    sessionAuth = false; store.del(AUTH); sel.clear(); renderAdmin();
  };
  /* "Show prices on the website": saved in this browser for the demo, on the server on Cloudflare */
  const setShowPrices = async on => {
    const was = showPrices;
    showPrices = on; paintSort(); renderAll();
    if (cloud) {
      let r;
      try { r = await api("PUT", "/api/settings", { showPrices: on }); } catch (e) { r = { ok: false, data: {} }; }
      if (!r.ok) {
        showPrices = was; paintSort(); renderAll();
        if (r.status === 401) { ownerSession = false; renderAdmin(); }
        toast(r.status === 401 ? "You were signed out. Sign in again to change this." : r.data.error || "Couldn't reach the website. Please try again.", null, "", 10000);
        return;
      }
    } else store.set(SETTINGS, JSON.stringify({ showPrices: on }));
    toast(on ? "Prices are now shown on the website." : "Prices are now hidden on the website.");
  };
  $("#showprices").addEventListener("change", e => setShowPrices(e.target.checked));
  $("#aq").addEventListener("input", e => { aq = e.target.value.toLowerCase(); apg = 0; renderAdmin(); });

  const renderAdmin = () => {
    const ok = authed();
    $("#login").hidden = ok; $("#dash").hidden = !ok;
    if (!ok) { sel.clear(); closeMenu(); paintBulk(); return; }
    $("#showprices").checked = showPrices;
    const inStock = items.filter(i => i.inStock).length;
    $("#stats").innerHTML = [["Total products", items.length], ["In stock", inStock], ["Out of stock", items.length - inStock], ["On sale", items.filter(onSale).length]]
      .map(([l, n]) => `<div><span>${l}</span><b>${n}</b></div>`).join("");
    $("#acat").innerHTML = `<option value="">All categories</option>` + CATS.map(c => `<option value="${esc(c)}" ${c === af.cat ? "selected" : ""}>${esc(c)} (${items.filter(i => i.category === c).length})</option>`).join("");
    document.querySelectorAll(".ptab").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.s === af.status)));
    const list = items.filter(i => (!aq || (i.name + " " + i.category).toLowerCase().includes(aq)) && (!af.cat || i.category === af.cat) && STATUS[af.status](i));
    const pages = Math.max(1, Math.ceil(list.length / PER)); apg = Math.min(apg, pages - 1);
    const page = list.slice(apg * PER, apg * PER + PER);
    /* only items on this page can stay selected, so a bulk action never touches something out of sight */
    const vis = new Set(page.map(i => i.id)); [...sel].forEach(id => { if (!vis.has(id)) sel.delete(id); });
    $("#acount").textContent = list.length ? `Showing ${apg * PER + 1}–${apg * PER + page.length} of ${list.length} products` : "No products to show";
    $("#ppage").textContent = `${apg + 1} of ${pages}`;
    $("#pprev").disabled = apg === 0; $("#pnext").disabled = apg >= pages - 1; $("#pager").hidden = pages < 2;
    $("#items tbody").innerHTML = page.map(it => `<tr data-id="${esc(it.id)}"${sel.has(it.id) ? ' class="sel"' : ""}>
      <td class="pick"><input type="checkbox" class="ck" data-sel ${sel.has(it.id) ? "checked" : ""} aria-label="Select ${esc(it.name)}"></td>
      <td class="prod"><button type="button" class="pname" data-act="edit"><span class="th">${pic(it)}</span><span><b>${esc(it.name)}</b><span class="small">${esc(it.category)}</span></span></button></td>
      <td class="num">${onSale(it) ? `<span class="sale">${money(it.salePrice)}</span><span class="was">${money(it.price)}</span>` : money(it.price)}</td>
      <td class="st"><span class="pstat${it.inStock ? "" : " off"}">${it.inStock ? "In stock" : "Out of stock"}</span></td>
      <td class="c"><button type="button" class="pstar${it.featured ? " on" : ""}" data-act="pick" aria-pressed="${it.featured}" aria-label="Staff pick: ${esc(it.name)}" title="${it.featured ? "Remove from staff picks" : "Add to staff picks"}"><svg aria-hidden="true"><use href="#i-${it.featured ? "starfill" : "star"}"/></svg></button></td>
      <td class="c"><button type="button" class="pdots" data-act="menu" aria-haspopup="menu" aria-expanded="false" aria-label="Actions for ${esc(it.name)}"><svg aria-hidden="true"><use href="#i-dots"/></svg></button></td></tr>`).join("") ||
      (items.length ? `<tr><td class="empty" colspan="6">No products match.</td></tr>` : `<tr><td class="empty" colspan="6">The catalog is empty. <button type="button" class="lnk" id="aload">Load the sample items</button></td></tr>`);
    if (!items.length) $("#aload").onclick = () => { items = sample(); save(); renderAll(); toast(`Loaded ${items.length} sample items.`); };
    paintBulk();
  };
  $("#pprev").onclick = () => { apg--; renderAdmin(); };
  $("#pnext").onclick = () => { apg++; renderAdmin(); };

  /* small pop-up menus: the toolbar's ··· and each row's ··· */
  const pmenu = $("#pmenu"); let menuBtn = null, menuAct = null;
  const closeMenu = () => {
    if (pmenu.hidden) return;
    pmenu.hidden = true; if (menuBtn) menuBtn.setAttribute("aria-expanded", "false"); menuBtn = menuAct = null;
  };
  const openMenu = (btn, entries, act) => {
    if (menuBtn === btn) { closeMenu(); return; }
    closeMenu();
    pmenu.innerHTML = entries.map(e => e === "-" ? "<hr>" : `<button type="button" role="menuitem" data-m="${e[0]}"${e[2] ? ` class="${e[2]}"` : ""}>${esc(e[1])}</button>`).join("");
    pmenu.hidden = false; menuBtn = btn; menuAct = act; btn.setAttribute("aria-expanded", "true");
    const r = btn.getBoundingClientRect(), h = pmenu.offsetHeight, w = pmenu.offsetWidth;
    pmenu.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + "px";
    pmenu.style.top = (r.bottom + 6 + h > innerHeight - 8 ? r.top - h - 6 : r.bottom + 6) + "px";
    pmenu.querySelector("button").focus({ preventScroll: true });
  };
  pmenu.addEventListener("click", e => {
    const b = e.target.closest("[data-m]"); if (!b) return;
    const act = menuAct, btn = menuBtn; closeMenu(); act(b.dataset.m, btn);
  });
  pmenu.addEventListener("keydown", e => {
    const bs = [...pmenu.querySelectorAll("button")], i = bs.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); bs[(i + 1) % bs.length].focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); bs[(i - 1 + bs.length) % bs.length].focus(); }
    else if (e.key === "Escape" || e.key === "Tab") { const btn = menuBtn; closeMenu(); if (e.key === "Escape" && btn) btn.focus(); }
  });
  document.addEventListener("click", e => { if (!pmenu.hidden && !pmenu.contains(e.target) && !e.target.closest("[aria-haspopup=menu]")) closeMenu(); });
  window.addEventListener("resize", closeMenu);
  window.addEventListener("scroll", closeMenu, { passive: true });
  $("#pmore").onclick = e => openMenu(e.currentTarget, [["copy", "Copy data"], "-", ["out", "Sign out"]], async m => {
    if (m === "out") { signOut(); return; }
    try { await navigator.clipboard.writeText(JSON.stringify(items, null, 2)); toast("Catalog data copied."); }
    catch (err) { toast("Copy isn't allowed here."); }
  });
  const rowMenu = (btn, it) => openMenu(btn, [["edit", "Edit"], ["stock", it.inStock ? "Mark out of stock" : "Mark in stock"], ["pick", it.featured ? "Remove from staff picks" : "Add to staff picks"], "-", ["del", "Delete", "danger"]], m => {
    if (m === "edit") { editItem(it.id); return; }
    if (m === "del") {
      const idx = items.indexOf(it); items.splice(idx, 1); sel.delete(it.id); save(); renderAll();
      toast(`Deleted ${it.name}.`, () => { items.splice(idx, 0, it); save(); renderAll(); });
      return;
    }
    setOne(it, m === "stock" ? "inStock" : "featured");
  });
  /* flip one product's stock or staff-pick flag, with Undo */
  const setOne = (it, f) => {
    it[f] = !it[f]; save(); renderAll();
    toast(`${it.name}: ${f === "inStock" ? (it[f] ? "back in stock" : "marked out of stock") : (it[f] ? "added to staff picks" : "removed from staff picks")}`, () => { it[f] = !it[f]; save(); renderAll(); });
  };
  /* select several items, then change them all at once from the bar at the bottom */
  let delArmed = false;
  const paintBulk = () => {
    const vis = [...document.querySelectorAll("#items tbody tr[data-id]")].map(r => r.dataset.id);
    const on = vis.filter(id => sel.has(id)).length, all = $("#selall");
    all.checked = on > 0 && on === vis.length; all.indeterminate = on > 0 && on < vis.length; all.disabled = !vis.length;
    const n = sel.size, bar = $("#bulk");
    bar.hidden = !n || !authed() || $("[data-view=admin]").hidden; document.body.classList.toggle("bulking", !bar.hidden);
    $("#bulk-n").textContent = `${n} selected`;
    /* one stock button and one staff-pick button that flip to whatever the selection needs */
    const picked = items.filter(i => sel.has(i.id));
    const sb = $("#bulk [data-b=stock]"), pb = $("#bulk [data-b=pick]");
    const anyIn = picked.some(i => i.inStock), anyOff = picked.some(i => !i.featured);
    sb.querySelector("use").setAttribute("href", anyIn ? "#i-prohibit" : "#i-instock");
    sb.querySelector("span").textContent = anyIn ? "Out of stock" : "In stock";
    sb.title = anyIn ? "Mark the selected items out of stock" : "Mark the selected items in stock";
    pb.querySelector("span").textContent = anyOff ? "Staff pick" : "Remove pick";
    pb.title = anyOff ? "Add the selected items to staff picks" : "Remove the selected items from staff picks";
    if (!n && delArmed) disarmDel();
  };
  const disarmDel = () => { delArmed = false; const d = $("#bulk [data-b=del]"); d.querySelector("span").textContent = "Delete"; d.classList.remove("armed"); };
  const confirmDeleteAll = (n, go) => {
    openModal(`<form class="form confirm" id="cf" novalidate>
      <h2 id="m-title">Delete all ${n} items?</h2>
      <p>This removes every item from the catalog, so the shop will be empty. To confirm, type <b>delete</b> below.</p>
      <div class="f full"><label class="t" for="cf-in">Type delete</label><input id="cf-in" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
      <div class="acts"><span></span><span class="row"><button type="button" class="btn ghost" id="cf-cancel">Cancel</button><button class="btn" type="submit" id="cf-go" disabled>Delete all items</button></span></div>
    </form>`);
    const ok = () => $("#cf-in").value.trim().toLowerCase() === "delete";
    $("#cf-in").addEventListener("input", () => { $("#cf-go").disabled = !ok(); });
    $("#cf-cancel").onclick = closeModal;
    $("#cf").addEventListener("submit", e => { e.preventDefault(); if (!ok()) return; closeModal(); go(); });
    $("#cf-in").focus();
  };
  $("#selall").addEventListener("change", e => {
    document.querySelectorAll("#items tbody tr[data-id]").forEach(r => { if (e.target.checked) sel.add(r.dataset.id); else sel.delete(r.dataset.id); });
    renderAdmin();
  });
  $("#bulk-x").onclick = () => { sel.clear(); renderAdmin(); };
  $("#bulk").addEventListener("click", e => {
    const b = e.target.closest("[data-b]"); if (!b) return;
    const picked = items.filter(i => sel.has(i.id)); if (!picked.length) return;
    const n = picked.length, word = n === 1 ? "item" : "items";
    if (b.dataset.b === "del") {
      const doDelete = () => {
        const gone = picked.map(it => [items.indexOf(it), it]).sort((a, c) => a[0] - c[0]);
        items = items.filter(i => !sel.has(i.id)); sel.clear(); save(); renderAll();
        toast(`Deleted ${n} ${word}.`, () => { gone.forEach(([i, it]) => items.splice(i, 0, it)); save(); renderAll(); });
      };
      /* emptying the whole catalog asks the owner to type "delete" first */
      if (n === items.length) { disarmDel(); confirmDeleteAll(n, doDelete); return; }
      if (!delArmed) { delArmed = true; b.querySelector("span").textContent = `Tap again to delete ${n}`; b.classList.add("armed"); return; }
      disarmDel(); doDelete();
      return;
    }
    disarmDel();
    const [f, v, msg] = b.dataset.b === "stock"
      ? (picked.some(i => i.inStock) ? ["inStock", false, "marked out of stock"] : ["inStock", true, "marked in stock"])
      : (picked.some(i => !i.featured) ? ["featured", true, "added to staff picks"] : ["featured", false, "removed from staff picks"]);
    const prev = picked.map(it => [it, it[f]]);
    picked.forEach(it => { it[f] = v; }); save(); renderAll();
    toast(`${n} ${word} ${msg}.`, () => { prev.forEach(([it, old]) => { it[f] = old; }); save(); renderAll(); });
  });
  $("#acat").addEventListener("change", e => { af.cat = e.target.value; apg = 0; renderAdmin(); });
  document.querySelector(".ptabs").addEventListener("click", e => {
    const b = e.target.closest(".ptab"); if (!b) return;
    af.status = b.dataset.s; apg = 0; renderAdmin();
  });
  $("#items").addEventListener("change", e => {
    const ck = e.target.closest("input[data-sel]"); if (!ck) return;
    const tr = ck.closest("tr"); if (ck.checked) sel.add(tr.dataset.id); else sel.delete(tr.dataset.id);
    tr.classList.toggle("sel", ck.checked); paintBulk();
  });
  $("#items").addEventListener("click", e => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const it = items.find(i => i.id === b.closest("tr").dataset.id); if (!it) return;
    if (b.dataset.act === "edit") editItem(it.id);
    else if (b.dataset.act === "pick") setOne(it, "featured");
    else if (b.dataset.act === "menu") rowMenu(b, it);
  });
  $("#add").onclick = () => editItem(null);

  const editItem = id => {
    const it = id ? items.find(i => i.id === id) : { id: "", name: "", category: "Snacks & Candy", price: "", salePrice: null, size: "", featured: false, inStock: true, description: "", image: "", photo: "" };
    let photo = it.photo || "", removed = false;
    const opt = c => `<option ${c === it.category ? "selected" : ""}>${c}</option>`;
    openModal(`<form class="form pform" id="ef" novalidate>
      <h2 id="m-title">${id ? "Edit product" : "Add product"}</h2>
      <section class="fsec fimg">
        <span class="fprev" id="ef-prev"></span>
        <div>
          <p class="fh">Product image</p>
          <div class="frow"><label class="fup"><svg aria-hidden="true"><use href="#i-upload"/></svg><span id="ef-uplabel">Change photo</span><input id="ef-photo" type="file" accept="image/jpeg,image/png,image/webp"></label>
            <button type="button" class="fln" id="ef-rmphoto">Remove</button></div>
          <p class="hint">JPG, PNG or WebP</p>
        </div>
      </section>
      <section class="fsec">
        <h3>Product details</h3>
        <div class="f full"><label class="t" for="ef-name">Product name</label><input id="ef-name" value="${esc(it.name)}" required></div>
        <div class="f"><label class="t" for="ef-cat">Category</label><select id="ef-cat">
          <optgroup label="Beer, wine & spirits">${DEPTS.liquor.map(opt).join("")}</optgroup>
          <optgroup label="Everyday">${DEPTS.everyday.map(opt).join("")}</optgroup></select></div>
        <div class="f"><label class="t" for="ef-size">Size / quantity</label><input id="ef-size" value="${esc(it.size)}" placeholder="750 ml, 12 pack…"></div>
        <div class="f full"><label class="t" for="ef-desc">Description (optional)</label><textarea id="ef-desc" placeholder="Add a short product description…">${esc(it.description)}</textarea></div>
      </section>
      <section class="fsec">
        <h3>Pricing</h3>
        <div class="f"><label class="t" for="ef-price">Regular price</label><span class="fmoney"><span aria-hidden="true">$</span><input id="ef-price" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(it.price)}" placeholder="0.00"></span></div>
        <div class="f"><label class="t" for="ef-sale">Sale price (optional)</label><span class="fmoney"><span aria-hidden="true">$</span><input id="ef-sale" type="number" inputmode="decimal" min="0" step="0.01" value="${onSale(it) ? esc(it.salePrice) : ""}" placeholder="0.00"></span></div>
      </section>
      <section class="fsec">
        <h3>Availability</h3>
        <label class="ftog"><span><b>In stock</b><small>Available for purchase in-store.</small></span><span class="sw"><input type="checkbox" id="ef-stock" ${it.inStock ? "checked" : ""}><span></span></span></label>
        <label class="ftog"><span><b>Staff pick</b><small>Feature this product in the shop.</small></span><span class="sw"><input type="checkbox" id="ef-feat" ${it.featured ? "checked" : ""}><span></span></span></label>
      </section>
      <p class="err" id="ef-err" hidden></p>
      <div class="acts">${id ? `<button type="button" class="fdel" id="ef-del"><svg aria-hidden="true"><use href="#i-trash"/></svg><span>Delete product</span></button>` : "<span></span>"}
        <span class="row"><button type="button" class="btn ghost" id="ef-cancel">Cancel</button><button class="btn" type="submit">${id ? "Save changes" : "Add product"}</button></span></div>
    </form>`);
    const draft = () => ({ id: "", name: $("#ef-name").value || "New product", photo, image: removed ? "none" : it.image || "" });
    const prev = () => {
      const has = !!imgSrc(draft());
      $("#ef-prev").innerHTML = has ? pic(draft()) : NOIMG + `<span class="fprev-t">Product photo</span>`;
      $("#ef-prev").classList.toggle("empty", !has);
      $("#ef-rmphoto").hidden = !has; $("#ef-uplabel").textContent = has ? "Change photo" : "Upload photo";
    };
    prev();
    $("#ef-name").addEventListener("input", prev);
    $("#ef-rmphoto").onclick = () => { photo = ""; removed = true; $("#ef-photo").value = ""; prev(); };
    $("#ef-photo").addEventListener("change", e => {
      const f = e.target.files[0]; if (!f) return;
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { $("#ef-err").textContent = "Use a JPG, PNG or WebP photo."; $("#ef-err").hidden = false; return; }
      const img = new Image(), url = URL.createObjectURL(f);
      img.onload = () => {
        const s = Math.min(1, 640 / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        photo = c.toDataURL("image/jpeg", .82); removed = false; URL.revokeObjectURL(url); $("#ef-err").hidden = true; prev();
      };
      img.onerror = () => { $("#ef-err").textContent = "That file couldn't be read as an image."; $("#ef-err").hidden = false; };
      img.src = url;
    });
    $("#ef-cancel").onclick = closeModal;
    if (id) {
      let armed = false;
      $("#ef-del").onclick = () => {
        if (!armed) { armed = true; $("#ef-del span").textContent = "Tap again to delete"; return; }
        const idx = items.indexOf(it); items.splice(idx, 1); save(); closeModal(); renderAll();
        toast(`Deleted ${it.name}.`, () => { items.splice(idx, 0, it); save(); renderAll(); });
      };
    }
    $("#ef").addEventListener("submit", async e => {
      e.preventDefault();
      const go = $("#ef [type=submit]");
      if (go.disabled) return;
      const name = $("#ef-name").value.trim(), price = parseFloat($("#ef-price").value);
      const saleRaw = $("#ef-sale").value.trim(), sale = saleRaw === "" ? null : parseFloat(saleRaw);
      const err = !name ? "Give the product a name." : !(price >= 0) ? "Enter a price, like 4.99." : sale !== null && !(sale >= 0 && sale < price) ? "The sale price must be lower than the regular price." : "";
      if (err) { $("#ef-err").textContent = err; $("#ef-err").hidden = false; return; }
      /* on Cloudflare a new photo is uploaded first, and the product keeps its web address */
      if (cloud && photo.startsWith("data:")) {
        const label = go.textContent; go.disabled = true; go.textContent = "Uploading photo…";
        let r;
        try { r = await api("POST", "/api/photos", await (await fetch(photo)).blob(), "image/jpeg"); }
        catch (e) { r = { ok: false, data: { error: "Couldn't reach the website. Check your connection." } }; }
        go.disabled = false; go.textContent = label;
        if (r.status === 401) { ownerSession = false; closeModal(); renderAdmin(); toast("You were signed out. Sign in again, then redo this edit.", null, "", 15000); return; }
        if (!r.ok) { $("#ef-err").textContent = r.data.error || "The photo couldn't be uploaded. Please try again."; $("#ef-err").hidden = false; return; }
        photo = r.data.url;
      }
      const data = { name, category: $("#ef-cat").value, price: Math.round(price * 100) / 100, salePrice: sale === null ? null : Math.round(sale * 100) / 100,
        size: $("#ef-size").value.trim(), description: $("#ef-desc").value.trim(), inStock: $("#ef-stock").checked, featured: $("#ef-feat").checked,
        photo, image: removed ? "none" : it.image || "" };
      if (id) Object.assign(it, data); else items.unshift(Object.assign({ id: "n" + Date.now().toString(36) }, data));
      save(); closeModal(); renderAll(); toast(id ? `Saved ${name}.` : `Added ${name}.`);
    });
  };

  /* ---------- store page ---------- */

  /* ---------- routing ---------- */
  const renderAll = () => { renderHome(); renderShop(); renderAdmin(); };
  const route = () => {
    const h = location.hash.slice(1) || "home";
    /* under 21: beer, wine and spirits pages go to the full catalog instead */
    if (!adult() && (h === "liquor" || LIQ.has(BYSLUG[h]))) { location.replace("#shop"); return; }
    const isShop = isShopHash(h);
    const view = isShop ? "shop" : h === "admin" ? "admin" : h === "visit" ? "visit" : "home";
    document.querySelectorAll("[data-view]").forEach(s => { s.hidden = s.dataset.view !== view; });
    document.querySelectorAll(".cnav a").forEach(a => a.classList.toggle("on", a.dataset.r === h));
    if (isShop) { st.cat = h === "shop" ? "" : BYSLUG[h] || h; renderShop(); }
    if (view === "admin") renderAdmin(); else paintBulk();
    if (view === "home") jump(cur + 1);
    window.scrollTo(0, 0);
    if (!modal.hidden) closeModal();
  };
  window.addEventListener("hashchange", route);
  /* department nav: fade the edge that has more links to scroll to */
  const navEl = $("#cnav");
  const paintNavFade = () => {
    const max = navEl.scrollWidth - navEl.clientWidth;
    navEl.classList.toggle("fade-r", navEl.scrollLeft < max - 2);
    navEl.classList.toggle("fade-l", navEl.scrollLeft > 2);
  };
  navEl.addEventListener("scroll", paintNavFade, { passive: true });
  window.addEventListener("resize", paintNavFade);
  /* the logo goes home; already on the home page, it scrolls back to the top */
  document.addEventListener("click", e => {
    const a = e.target.closest("a.logo"); if (!a) return;
    if ((location.hash.slice(1) || "home") === "home") {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  });
  window.addEventListener("resize", () => jump(cur + 1));

  /* Cloudflare answers /api/catalog with JSON; any other host (or opening the file directly) runs the demo */
  const boot = async () => {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 6000);
    try {
      const [cat, me] = await Promise.all(["/api/catalog", "/api/me"].map(p =>
        fetch(p, { cache: "no-store", credentials: "same-origin", signal: stop.signal })
          .then(r => r.ok && /json/.test(r.headers.get("content-type") || "") ? r.json() : null).catch(() => null)));
      if (cat && "version" in cat) {
        cloud = true; version = cat.version; ownerSession = !!(me && me.owner);
        items = Array.isArray(cat.items) ? cat.items : sample();
        showPrices = !!(cat.settings && cat.settings.showPrices);
        const pin = $("#pin");
        $("label[for=pin]").textContent = "Password";
        pin.removeAttribute("inputmode"); pin.placeholder = ""; pin.autocomplete = "current-password";
        $("#login-form .small:last-child").textContent = me && me.ready === false
          ? "No owner password is set yet. See SETUP-CLOUDFLARE.md."
          : "Changes go live on the website for everyone.";
      }
    } finally { clearTimeout(timer); }
    if (!cloud) {
      loadDemo();
      try { showPrices = !!(JSON.parse(store.get(SETTINGS)) || {}).showPrices; } catch (e) {}
    }
  };
  boot().catch(loadDemo).then(() => { paintSort(); paintAgeLink(); renderAll(); route(); restart(); paintNavFade(); });
}
