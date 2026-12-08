(() => {
  "use strict";

  const API = "/api/debts";
  // Kunci lama: data yang dulu disimpan di browser, dipindah sekali ke data.json.
  const LEGACY_STORAGE_KEY = "dompet-patungan:hutang";
  // Daftar nama teman (warna avatar tetap per orang).
  const NAMES = [
    { name: "Irfan", color: "#5b3df5" },
    { name: "Risa", color: "#ec4899" },
    { name: "Rika", color: "#eab308" },
    { name: "Nanang", color: "#0ea5e9" },
    { name: "Danis", color: "#22c55e" },
  ];
  const AVATAR_COLORS = ["#5b3df5", "#ec4899", "#f97316", "#0ea5e9", "#22c55e", "#eab308", "#14b8a6", "#ef4467"];

  const $ = (id) => document.getElementById(id);
  const els = {
    totalAmount: $("totalAmount"),
    countMeta: $("countMeta"),
    paidMeta: $("paidMeta"),
    activeCount: $("activeCount"),
    paidCount: $("paidCount"),
    tabs: document.querySelector(".tabs"),
    emptyIcon: $("emptyIcon"),
    emptyTitle: $("emptyTitle"),
    emptyText: $("emptyText"),
    summarySection: $("summarySection"),
    summaryList: $("summaryList"),
    historyList: $("historyList"),
    emptyState: $("emptyState"),
    openForm: $("openForm"),
    backdrop: $("backdrop"),
    sheet: $("sheet"),
    form: $("debtForm"),
    amount: $("amount"),
    debtor: $("debtor"),
    creditor: $("creditor"),
    swapNames: $("swapNames"),
    note: $("note"),
    date: $("date"),
    cancelForm: $("cancelForm"),
    formError: $("formError"),
    toast: $("toast"),
    toastText: $("toastText"),
    toastAction: $("toastAction"),
  };

  // ---------- State ----------
  // Satu catatan: { id, debtor, creditor, amount, note, date, createdAt, paidAt }
  // paidAt = tanggal lunas (YYYY-MM-DD), null kalau belum lunas.
  let debts = [];
  let currentTab = "active";
  let undoAction = null;
  let toastTimer = null;

  // ---------- API (data.json di server) ----------
  async function api(method, path = "", body) {
    let res;
    try {
      res = await fetch(API + path, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Error("tidak ada koneksi ke server");
    }
    if (!res.ok) {
      const msg = await res.json().then((j) => j.error).catch(() => "");
      throw new Error(msg || `Server error ${res.status}`);
    }
    return res.status === 204 ? null : res.json();
  }

  async function reload() {
    debts = await api("GET");
    render();
  }

  // Jalankan perubahan ke server. Kalau gagal, beri tahu & ambil ulang data dari server.
  async function sync(task) {
    try {
      return await task();
    } catch (err) {
      showToast(`Gagal menyimpan: ${err.message}`, null);
      await reload().catch(() => {});
      return null;
    }
  }

  // Sekali saja: pindahkan catatan lama dari localStorage browser ke data.json.
  async function migrateLegacy() {
    let old;
    try {
      old = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY));
    } catch {
      old = null;
    }
    if (!Array.isArray(old) || !old.length) return;
    const ids = new Set(debts.map((d) => d.id));
    for (const d of old) {
      if (!ids.has(d.id)) await api("POST", "", d);
    }
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    debts = await api("GET");
  }

  // ---------- Helpers ----------
  const rupiah = (n) => "Rp" + Math.round(n).toLocaleString("id-ID");
  const pad = (n) => String(n).padStart(2, "0");
  const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayISO = () => isoOf(new Date());
  // Nama dianggap sama tanpa peduli huruf besar/kecil & spasi berlebih.
  const keyOf = (name) => name.trim().replace(/\s+/g, " ").toLowerCase();
  const cleanName = (name) => name.trim().replace(/\s+/g, " ");

  function dayLabel(iso) {
    const yd = new Date();
    yd.setDate(yd.getDate() - 1);
    if (iso === todayISO()) return "Hari ini";
    if (iso === isoOf(yd)) return "Kemarin";
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "short", year: "numeric" });
  }
  function escapeHTML(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function colorFor(name) {
    const known = NAMES.find((n) => keyOf(n.name) === keyOf(name));
    if (known) return known.color;
    let h = 0;
    for (const ch of keyOf(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return AVATAR_COLORS[h % AVATAR_COLORS.length];
  }
  function avatar(name, small) {
    return `<div class="avatar${small ? " avatar--sm" : ""}" style="background:${colorFor(name)}">${escapeHTML(name.charAt(0).toUpperCase())}</div>`;
  }
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  // ---------- Render ----------
  function render() {
    const active = debts
      .filter((d) => !d.paidAt)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
    const paid = debts
      .filter((d) => d.paidAt)
      .sort((a, b) => b.paidAt.localeCompare(a.paidAt) || (b.paidStamp || 0) - (a.paidStamp || 0));

    const sum = (arr) => arr.reduce((s, d) => s + d.amount, 0);
    els.totalAmount.textContent = rupiah(sum(active));
    els.countMeta.textContent = `${active.length} belum lunas`;
    els.paidMeta.textContent = `${rupiah(sum(paid))} sudah lunas`;
    els.activeCount.textContent = active.length;
    els.paidCount.textContent = paid.length;
    for (const t of els.tabs.querySelectorAll("[data-tab]")) {
      t.setAttribute("aria-selected", String(t.dataset.tab === currentTab));
    }

    renderSummary(active);
    renderHistory(currentTab === "active" ? active : paid);
  }

  // Gabungkan semua catatan per pasangan orang, lalu saling kurangi
  // (A hutang ke B 100rb, B hutang ke A 30rb  →  A hutang ke B 70rb).
  function renderSummary(list) {
    const pairs = new Map();
    const display = new Map();
    for (const d of list) {
      const a = keyOf(d.debtor);
      const b = keyOf(d.creditor);
      if (!display.has(a)) display.set(a, cleanName(d.debtor));
      if (!display.has(b)) display.set(b, cleanName(d.creditor));
      const [x, y] = a < b ? [a, b] : [b, a];
      const k = `${x}\u0000${y}`;
      // positif = x berhutang ke y
      const sign = a === x ? 1 : -1;
      pairs.set(k, (pairs.get(k) || 0) + sign * d.amount);
    }

    const rows = [];
    for (const [k, net] of pairs) {
      if (net === 0) continue;
      const [x, y] = k.split("\u0000");
      const [debtor, creditor] = net > 0 ? [x, y] : [y, x];
      const count = list.filter((d) => {
        const a = keyOf(d.debtor), b = keyOf(d.creditor);
        return (a === x && b === y) || (a === y && b === x);
      }).length;
      rows.push({ debtor: display.get(debtor), creditor: display.get(creditor), amount: Math.abs(net), count });
    }
    rows.sort((p, q) => q.amount - p.amount);

    els.summarySection.hidden = rows.length === 0;
    els.summaryList.innerHTML = rows
      .map(
        (r) => `
        <div class="pair">
          <div class="pair__faces">${avatar(r.debtor)}${avatar(r.creditor)}</div>
          <div class="pair__body">
            <b>${escapeHTML(r.debtor)}</b> <span class="arrow">→</span> <b>${escapeHTML(r.creditor)}</b>
            <small>dari ${r.count} catatan</small>
          </div>
          <span class="pair__amount">${rupiah(r.amount)}</span>
        </div>`
      )
      .join("");
  }

  const EMPTY = {
    active: {
      icon: "🤝",
      title: "Tidak ada hutang yang belum lunas",
      text: "Tekan tombol <b>+</b> di bawah untuk mencatat siapa yang berhutang ke siapa.",
    },
    paid: {
      icon: "✅",
      title: "Riwayat lunas masih kosong",
      text: "Tekan <b>Lunas</b> pada catatan hutang yang sudah dibayar, nanti pindah ke sini.",
    },
  };

  function renderHistory(list) {
    const paidTab = currentTab === "paid";
    const empty = EMPTY[currentTab];
    els.emptyState.hidden = list.length > 0;
    els.emptyIcon.textContent = empty.icon;
    els.emptyTitle.textContent = empty.title;
    els.emptyText.innerHTML = empty.text;

    // Kelompokkan per pasangan "yang berhutang → berhutang ke" (arah sama),
    // urutkan kelompok dari total terbesar. Isi tiap kelompok tetap urut terbaru.
    const groups = new Map();
    for (const d of list) {
      const k = keyOf(d.debtor) + "\u0000" + keyOf(d.creditor);
      if (!groups.has(k)) groups.set(k, { debtor: cleanName(d.debtor), creditor: cleanName(d.creditor), items: [], total: 0 });
      const g = groups.get(k);
      g.items.push(d);
      g.total += d.amount;
    }
    els.historyList.innerHTML = [...groups.values()]
      .sort((p, q) => q.total - p.total)
      .map(
        (g) => `
          <div class="group${paidTab ? " group--paid" : ""}">
            <div class="group__head">
              <div class="pair__faces">${avatar(g.debtor)}${avatar(g.creditor)}</div>
              <div class="pair__body">
                <b>${escapeHTML(g.debtor)}</b> <span class="arrow">→</span> <b>${escapeHTML(g.creditor)}</b>
                <small>${g.items.length} catatan${paidTab ? " lunas" : ""}</small>
              </div>
              <div class="group__total">
                <small>Total</small>
                <span>${rupiah(g.total)}</span>
              </div>
            </div>
            <div class="group__list">${g.items.map(itemHTML).join("")}</div>
          </div>`
      )
      .join("");
  }

  const TRASH_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg>`;
  const CHECK_ICON = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>`;

  function shortDate(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
  }

  function itemHTML(d) {
    const label = escapeHTML(`${d.debtor} hutang ke ${d.creditor}`);
    const note = d.note ? escapeHTML(d.note) : "Tanpa keterangan";
    const sub = d.paidAt ? `Dicatat ${shortDate(d.date)}` : dayLabel(d.date);
    const action = d.paidAt
      ? `<button class="btn-undo" data-unpay="${d.id}" aria-label="Tandai belum lunas: ${label}">Belum lunas</button>`
      : `<button class="btn-paid" data-pay="${d.id}" aria-label="Tandai lunas: ${label}">${CHECK_ICON} Lunas</button>`;
    return `
      <div class="item${d.paidAt ? " item--paid" : ""}" data-id="${d.id}">
        <div class="item__body">
          <p class="item__title">${note}</p>
          <p class="item__sub">${sub}</p>
          ${d.paidAt ? `<span class="badge-paid">✓ Lunas ${shortDate(d.paidAt)}</span>` : ""}
        </div>
        <div class="item__right">
          <span class="item__amount">${rupiah(d.amount)}</span>
          <div class="item__actions">
            ${action}
            ${d.paidAt ? "" : `<button class="item__del" data-del="${d.id}" aria-label="Hapus catatan ${label}">${TRASH_ICON}</button>`}
          </div>
        </div>
      </div>`;
  }

  function fillNameSelects() {
    const opts = NAMES.map((n) => `<option value="${escapeHTML(n.name)}">${escapeHTML(n.name)}</option>`).join("");
    els.debtor.innerHTML = `<option value="" disabled selected>Pilih nama</option>${opts}`;
    els.creditor.innerHTML = `<option value="" disabled selected>Pilih nama</option>${opts}`;
  }

  // ---------- Form / sheet ----------
  function openSheet() {
    els.form.reset();
    els.date.value = todayISO();
    els.date.max = todayISO();
    els.formError.hidden = true;
    els.backdrop.hidden = false;
    els.sheet.hidden = false;
    setTimeout(() => els.amount.focus(), 250);
  }
  function closeSheet() {
    els.backdrop.hidden = true;
    els.sheet.hidden = true;
  }
  const parseAmount = (str) => Number(String(str).replace(/\D/g, "")) || 0;

  els.amount.addEventListener("input", () => {
    const n = parseAmount(els.amount.value);
    els.amount.value = n ? n.toLocaleString("id-ID") : "";
  });

  els.swapNames.addEventListener("click", () => {
    [els.debtor.value, els.creditor.value] = [els.creditor.value, els.debtor.value];
  });

  els.form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const amount = parseAmount(els.amount.value);
    const debtor = cleanName(els.debtor.value);
    const creditor = cleanName(els.creditor.value);
    const note = els.note.value.trim();
    const date = els.date.value;

    let error = "";
    if (!amount) error = "Nominal belum diisi.";
    else if (!debtor) error = "Siapa yang berhutang?";
    else if (!creditor) error = "Berhutang ke siapa?";
    else if (keyOf(debtor) === keyOf(creditor)) error = "Nama yang berhutang dan yang dihutangi tidak boleh sama.";
    else if (!date) error = "Tanggal belum dipilih.";
    if (error) {
      els.formError.textContent = error;
      els.formError.hidden = false;
      return;
    }

    const submitBtn = els.form.querySelector("[type=submit]");
    submitBtn.disabled = true;
    try {
      const created = await api("POST", "", { debtor, creditor, amount, note, date, paidAt: null });
      debts.push(created);
      currentTab = "active";
      closeSheet();
      render();
      showToast("Catatan hutang tersimpan ✅", null);
    } catch (err) {
      els.formError.textContent = `Gagal menyimpan: ${err.message}`;
      els.formError.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });

  // ---------- Lunas / hapus (+ batalkan) ----------
  // Animasikan baris keluar, lalu jalankan perubahan.
  function animateOut(btn, fn) {
    btn.closest(".item").classList.add("removing");
    setTimeout(fn, 220);
  }

  // Ganti catatan di daftar lokal dengan versi dari server.
  function replaceLocal(updated) {
    const i = debts.findIndex((x) => x.id === updated.id);
    if (i !== -1) debts[i] = updated;
  }

  async function setPaid(id, paidAt) {
    const d = debts.find((x) => x.id === id);
    if (!d) return null;
    const before = { paidAt: d.paidAt || null, paidStamp: d.paidStamp };
    const updated = await sync(() => api("PUT", `/${encodeURIComponent(id)}`, { paidAt, paidStamp: paidAt ? Date.now() : null }));
    if (!updated) return null;
    replaceLocal(updated);
    render();
    return () =>
      sync(async () => {
        replaceLocal(await api("PUT", `/${encodeURIComponent(id)}`, before));
        render();
      });
  }

  els.historyList.addEventListener("click", (ev) => {
    const pay = ev.target.closest("[data-pay]");
    const unpay = ev.target.closest("[data-unpay]");
    const del = ev.target.closest("[data-del]");

    if (pay) {
      animateOut(pay, async () => {
        const d = debts.find((x) => x.id === pay.dataset.pay);
        const undo = await setPaid(pay.dataset.pay, todayISO());
        if (undo) showToast(`${d.debtor} → ${d.creditor} lunas 🎉 Pindah ke riwayat`, undo);
      });
    } else if (unpay) {
      animateOut(unpay, async () => {
        const d = debts.find((x) => x.id === unpay.dataset.unpay);
        const undo = await setPaid(unpay.dataset.unpay, null);
        if (undo) showToast(`${d.debtor} → ${d.creditor} dikembalikan ke belum lunas`, undo);
      });
    } else if (del) {
      const removed = debts.find((d) => d.id === del.dataset.del);
      if (!removed || removed.paidAt) return; // catatan lunas tidak boleh dihapus
      confirmDelete(removed).then((yes) => {
        if (yes) animateOut(del, () => deleteDebt(removed));
      });
    }
  });

  async function deleteDebt(removed) {
        const ok = await sync(() => api("DELETE", `/${encodeURIComponent(removed.id)}`).then(() => true));
        if (!ok) return;
        debts = debts.filter((d) => d.id !== removed.id);
        render();
        // Batalkan = buat ulang catatan yang sama (id dipertahankan).
        showToast(`Catatan ${removed.debtor} → ${removed.creditor} dihapus`, () =>
          sync(async () => {
            debts.push(await api("POST", "", removed));
            render();
          })
        );
  }

  // ---------- Pop-up konfirmasi hapus ----------
  const confirmEls = {
    backdrop: $("confirmBackdrop"),
    box: $("confirmBox"),
    detail: $("confirmDetail"),
    yes: $("confirmYes"),
    no: $("confirmNo"),
  };
  let confirmResolve = null;

  function confirmDelete(d) {
    confirmEls.detail.innerHTML = `
      <div class="pair__faces">${avatar(d.debtor, true)}${avatar(d.creditor, true)}</div>
      <div class="pair__body">
        <b>${escapeHTML(d.debtor)}</b> <span class="arrow">→</span> <b>${escapeHTML(d.creditor)}</b>
        <small>${d.note ? escapeHTML(d.note) : "Tanpa keterangan"} · ${shortDate(d.date)}</small>
      </div>
      <span class="pair__amount">${rupiah(d.amount)}</span>`;
    confirmEls.backdrop.hidden = false;
    confirmEls.box.hidden = false;
    setTimeout(() => confirmEls.no.focus(), 50);
    return new Promise((resolve) => (confirmResolve = resolve));
  }
  function closeConfirm(answer) {
    if (!confirmResolve) return;
    confirmEls.backdrop.hidden = true;
    confirmEls.box.hidden = true;
    const resolve = confirmResolve;
    confirmResolve = null;
    resolve(answer);
  }
  confirmEls.yes.addEventListener("click", () => closeConfirm(true));
  confirmEls.no.addEventListener("click", () => closeConfirm(false));
  confirmEls.backdrop.addEventListener("click", () => closeConfirm(false));
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && confirmResolve) closeConfirm(false);
  });

  els.tabs.addEventListener("click", (ev) => {
    const t = ev.target.closest("[data-tab]");
    if (!t || t.dataset.tab === currentTab) return;
    currentTab = t.dataset.tab;
    render();
  });

  els.toastAction.addEventListener("click", () => {
    const undo = undoAction;
    hideToast();
    if (undo) undo();
  });

  // undo: fungsi untuk membatalkan aksi; null = toast tanpa tombol Batalkan.
  function showToast(text, undo) {
    undoAction = undo || null;
    els.toastText.textContent = text;
    els.toastAction.hidden = !undo;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, undo ? 5000 : 2200);
  }
  function hideToast() {
    els.toast.hidden = true;
    undoAction = null;
  }

  // ---------- Nav ----------
  els.openForm.addEventListener("click", openSheet);
  els.cancelForm.addEventListener("click", closeSheet);
  els.backdrop.addEventListener("click", closeSheet);
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !els.sheet.hidden) closeSheet();
  });

  // ---------- PWA: service worker & ajakan pasang ----------
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch((err) => console.warn("Service worker gagal:", err));
    });
  }

  const INSTALL_DISMISS_KEY = "dompet-patungan:install-dismissed";
  const installCard = $("installCard");
  const installBtn = $("installBtn");
  const installText = $("installText");
  const isStandalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let deferredPrompt = null;

  const installDismissed = () => localStorage.getItem(INSTALL_DISMISS_KEY) === "1";
  function showInstall() {
    if (isStandalone || installDismissed()) return;
    installCard.hidden = false;
  }

  // Android / Chrome / Edge: browser memberi tahu kalau aplikasi bisa dipasang.
  window.addEventListener("beforeinstallprompt", (ev) => {
    ev.preventDefault();
    deferredPrompt = ev;
    installBtn.hidden = false;
    showInstall();
  });
  installBtn.addEventListener("click", async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    installCard.hidden = true;
  });
  window.addEventListener("appinstalled", () => {
    installCard.hidden = true;
    showToast("Aplikasi terpasang di layar utama 🎉", null);
  });

  // iOS Safari tidak punya tombol pasang otomatis: tampilkan caranya.
  if (isIOS && !isStandalone) {
    installText.innerHTML = "Tekan tombol <b>Bagikan</b> ⬆️ di Safari, lalu pilih <b>Tambah ke Layar Utama</b>.";
    showInstall();
  }

  $("installClose").addEventListener("click", () => {
    installCard.hidden = true;
    localStorage.setItem(INSTALL_DISMISS_KEY, "1");
  });

  // ---------- Tarik ke bawah untuk refresh ----------
  // Bekerja saat halaman di posisi paling atas: tarik turun, lepas, data diambil ulang dari server.
  const ptr = $("ptr");
  const ptrIcon = ptr.querySelector("svg");
  const PTR_TRIGGER = 70; // jarak (px) minimal untuk memicu refresh
  const PTR_MAX = 110;
  let ptrStartY = null;
  let ptrPull = 0;
  let ptrBusy = false;

  const modalOpen = () => !els.sheet.hidden || !$("confirmBox").hidden;

  function ptrShow(distance) {
    // Indikator mulai tersembunyi di -60px dan turun mengikuti jari.
    ptr.style.transform = `translate(-50%, ${distance - 60}px)`;
    ptrIcon.style.transform = `rotate(${distance * 3}deg)`;
    ptr.classList.toggle("ready", distance >= PTR_TRIGGER);
  }
  function ptrHide() {
    ptr.classList.remove("dragging", "ready", "loading");
    ptr.style.transform = "";
    ptrIcon.style.transform = "";
  }

  document.addEventListener(
    "touchstart",
    (ev) => {
      if (ptrBusy || modalOpen() || window.scrollY > 0 || ev.touches.length !== 1) return;
      ptrStartY = ev.touches[0].clientY;
      ptrPull = 0;
    },
    { passive: true }
  );

  document.addEventListener(
    "touchmove",
    (ev) => {
      if (ptrStartY === null) return;
      const dy = ev.touches[0].clientY - ptrStartY;
      if (dy <= 0 || window.scrollY > 0) {
        ptrStartY = null;
        ptrHide();
        return;
      }
      // Sedang menarik: cegah pantulan bawaan browser (terutama iOS).
      if (ev.cancelable) ev.preventDefault();
      ptrPull = Math.min(PTR_MAX, dy * 0.5); // 0.5 = terasa "berat" seperti aplikasi native
      ptr.classList.add("dragging");
      ptrShow(ptrPull);
    },
    { passive: false }
  );

  document.addEventListener("touchend", () => {
    if (ptrStartY === null) return;
    ptrStartY = null;
    ptr.classList.remove("dragging");
    if (ptrPull >= PTR_TRIGGER) refreshData();
    else ptrHide();
  });
  document.addEventListener("touchcancel", () => {
    ptrStartY = null;
    ptrHide();
  });

  async function refreshData() {
    ptrBusy = true;
    ptr.classList.add("loading");
    ptrShow(PTR_TRIGGER);
    const minDelay = new Promise((r) => setTimeout(r, 600)); // supaya animasi sempat terlihat
    try {
      await Promise.all([reload(), minDelay]);
      showToast(navigator.onLine ? "Data diperbarui ✨" : "Sedang offline, menampilkan data terakhir", null);
    } catch (err) {
      await minDelay;
      showToast(`Gagal memuat data: ${err.message}`, null);
    } finally {
      ptrBusy = false;
      ptrHide();
    }
  }

  fillNameSelects();
  render();
  (async () => {
    try {
      debts = await api("GET");
      await migrateLegacy();
      render();
    } catch (err) {
      showToast("Tidak bisa terhubung ke server. Jalankan: node server.js", null);
    }
  })();
})();
