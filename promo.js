import {
  doc, updateDoc, runTransaction
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { db } from "./config.js";
import { escapeHtml, getBangkokNow } from "./utils.js";
import {
  state,
  roundMoney,
  renderProductMedia,
  renderProductThumb,
  updateCartBar,
  getShopAvailability
} from "./state.js";
import { isFlashSaleActive } from "./growth.js";
import { renderPreorderStore, getPreorderShopCloseInfo } from "./preorder.js";

state.publicCoupons = state.publicCoupons || [];
state.deferredInstallPrompt = null;

// จับอีเวนต์ติดตั้งแอป PWA (Android / Chrome / Edge)
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.deferredInstallPrompt = e;
  document.getElementById('pwa-install-btn')?.classList.remove('hidden');
  document.getElementById('pwa-install-menu-btn')?.classList.remove('hidden');
});

window.addEventListener('appinstalled', () => {
  state.deferredInstallPrompt = null;
  document.getElementById('pwa-install-btn')?.classList.add('hidden');
  document.getElementById('pwa-install-menu-btn')?.classList.add('hidden');
});

export function initPWA() {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

// เช็กรายการสินค้าที่ลูกค้ากด 🔔 เตือนไว้แล้วตอนนี้ "มีสต็อกแล้ว!"
export function getRestockedItemsForUser() {
  if (!state.user) return [];
  const uid = state.user.uid;
  return (state.products || []).filter(p =>
    Number(p.stock || 0) > 0 &&
    Array.isArray(p.restockVoters) &&
    p.restockVoters.includes(uid)
  );
}

// อัปเดตจุดแดงแจ้งเตือนบนแถบเมนูด้านล่างทั้ง 5 ปุ่ม
export function updateNavBadges() {
  const todayKey = getBangkokNow().dateKey;
  const checkinEnabled = state.settings.checkinEnabled !== false;
  const checkedInToday = state.userProfile?.checkinLastDate === todayKey;
  const hasFlash = (state.products || []).some(p => isFlashSaleActive(p) && Number(p.stock || 0) > 0);
  const showPromoDot = (!!state.user && checkinEnabled && !checkedInToday) || hasFlash;
  document.getElementById('bnav-dot-promo')?.classList.toggle('hidden', !showPromoDot);

  // แท็บออเดอร์: นับบิลที่กำลังดำเนินการ / ต้องเลื่อนวัน / ต้องส่งเลขบัญชีคืนเงิน
  const myOrders = (state.myOrders || []).filter(o => !o.customerHidden && !o.customerTrashed);
  const activeCount = myOrders.filter(o =>
    o.status === 'pending' ||
    o.status === 'confirmed' ||
    o.needsReschedule ||
    o.refundStatus === 'need_info'
  ).length;
  const orderBadge = document.getElementById('bnav-badge-orders');
  if (orderBadge) {
    orderBadge.textContent = activeCount > 9 ? '9+' : String(activeCount);
    orderBadge.classList.toggle('hidden', !state.user || activeCount === 0);
  }

  // แท็บฉัน: แจ้งเตือนเมื่อมีแชทแอดมินยังไม่อ่าน / ของที่กดเตือนเข้าแล้ว / ของในกระเป๋า
  const msgs = state.myChat?.messages || [];
  const unreadChat = msgs.some(m => m.sender === 'admin' && Number(m.createdAtMs || 0) > Number(state.myChat?.lastReadByUserMs || 0));
  const restockedCount = getRestockedItemsForUser().length;
  const bagCount = Array.isArray(state.userProfile?.bag) ? state.userProfile.bag.length : 0;
  const showMeDot = !!state.user && (unreadChat || restockedCount > 0 || bagCount > 0);
  document.getElementById('bnav-dot-me')?.classList.toggle('hidden', !showMeDot);

  renderRestockAlertBanner();
}

// แสดงแถบแจ้งเตือน "สินค้าที่คุณรอมีของเข้าแล้ว!" ในหน้าหลัก & หน้าฉัน
export function renderRestockAlertBanner() {
  const box = document.getElementById('restock-arrived-banner');
  if (!box) return;
  const items = getRestockedItemsForUser();
  if (!items.length || state.expressMode) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  box.classList.remove('hidden');
  box.innerHTML = `
    <div class="p-3.5 rounded-2xl bg-emerald-50 border-2 border-emerald-300 text-emerald-950 text-xs space-y-2">
      <div class="flex items-center justify-between gap-2">
        <span class="font-bold text-sm">🔔 ของที่คุณรอเติมสต็อกแล้ว! (${items.length} รายการ)</span>
      </div>
      <div class="space-y-1.5">
        ${items.map(p => `
          <div class="bg-white border border-emerald-200 rounded-xl p-2 flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <div class="w-9 h-9 rounded-lg bg-emerald-50 border overflow-hidden flex items-center justify-center text-lg shrink-0">
                ${renderProductThumb(p)}
              </div>
              <div class="min-w-0">
                <p class="font-semibold text-xs text-slate-900 truncate">${escapeHtml(p.name)}</p>
                <p class="text-[11px] text-emerald-700 font-medium">฿${roundMoney(p.price)} · เหลือ ${p.stock} ชิ้น</p>
              </div>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <button type="button" onclick="app.promoAddToCart('${p.id}', 1)" class="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">+ ใส่ตะกร้า</button>
              <button type="button" onclick="app.dismissRestockAlert('${p.id}')" title="ปิดแจ้งเตือนชิ้นนี้" class="px-2 py-1.5 rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200">✕</button>
            </div>
          </div>`).join('')}
      </div>
    </div>`;
}

// ---------- เรนเดอร์หน้าแท็บ "โปรโมชั่น" ----------
export function renderPromoPage() {
  const box = document.getElementById('promo-page-content');
  if (!box) return;

  const s = state.settings;
  const avail = getShopAvailability();
  const todayKey = getBangkokNow().dateKey;

  // 1. การ์ดเช็กอินรายวัน (Daily Check-in)
  const checkinEnabled = s.checkinEnabled !== false;
  const targetDays = Math.max(2, Math.min(14, Number(s.checkinTargetDays || 5)));
  const curStreak = Number(state.userProfile?.checkinStreak || 0);
  const checkedToday = state.userProfile?.checkinLastDate === todayKey;

  const checkinHtml = checkinEnabled ? `
    <div class="bg-gradient-to-br from-orange-500 to-amber-500 text-white rounded-3xl p-4 shadow-md space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div>
          <p class="font-bold text-base">📅 เช็กอินรายวัน รับดาวฟรี!</p>
          <p class="text-xs text-orange-100">เช็กอินครบ ${targetDays} วัน รับแต้มสะสมฟรีทันที +1 ดวง</p>
        </div>
        <span class="px-2.5 py-1 rounded-full bg-white/20 text-xs font-bold shrink-0">${curStreak}/${targetDays} วัน</span>
      </div>
      <div class="grid gap-1.5" style="grid-template-columns: repeat(${targetDays}, minmax(0, 1fr));">
        ${Array.from({ length: targetDays }, (_, i) => {
          const dayNum = i + 1;
          const done = dayNum <= curStreak;
          const isRewardDay = dayNum === targetDays;
          return `
            <div class="rounded-2xl py-2 px-1 text-center border ${done ? 'bg-white text-orange-600 border-white font-bold shadow-sm' : 'bg-white/15 text-white border-white/25'}">
              <p class="text-[10px] opacity-80">วันที่ ${dayNum}</p>
              <p class="text-sm mt-0.5">${done ? '✓' : (isRewardDay ? '⭐' : '•')}</p>
            </div>`;
        }).join('')}
      </div>
      ${!state.user
        ? `<button type="button" onclick="app.openMemberAuth()" class="w-full py-2.5 rounded-2xl bg-white text-orange-600 font-bold text-xs shadow-sm hover:bg-orange-50 transition">เข้าสู่ระบบเพื่อเริ่มเช็กอิน</button>`
        : checkedToday
          ? `<button type="button" disabled class="w-full py-2.5 rounded-2xl bg-white/25 text-white font-semibold text-xs cursor-default">✅ วันนี้เช็กอินแล้ว พรุ่งนี้มากดใหม่นะ!</button>`
          : `<button type="button" onclick="app.doDailyCheckin()" class="w-full py-2.5 rounded-2xl bg-white text-orange-600 font-bold text-xs shadow-sm hover:bg-orange-50 transition">✨ กดเช็กอินวันนี้ (+1 วัน)</button>`
      }
    </div>` : '';

  // 2. โซน Flash Sale ที่กำลังลดอยู่
  const flashItems = (state.products || []).filter(p => isFlashSaleActive(p) && Number(p.stock || 0) > 0);
  const flashHtml = flashItems.length ? `
    <section class="bg-white rounded-3xl border border-rose-200 p-4 space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div>
          <h3 class="font-bold text-sm text-rose-700">⚡ Flash Sale ลดด่วนตอนนี้</h3>
          <p class="text-[11px] text-slate-500">กดใส่ตะกร้าจากหน้านี้ได้เลย ก่อนหมดเวลา!</p>
        </div>
        <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700">${flashItems.length} รายการ</span>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
        ${flashItems.map(p => {
          const orig = roundMoney(p.price);
          const fPrice = roundMoney(p.flashSalePrice);
          const pct = orig > 0 ? Math.max(1, Math.round(((orig - fPrice) / orig) * 100)) : 0;
          const inCart = state.cart[p.id] || 0;
          return `
            <div class="rounded-2xl border border-rose-100 bg-rose-50/30 p-2.5 flex flex-col justify-between gap-2">
              <div>
                <div class="relative">
                  ${renderProductMedia(p, 'aspect-square')}
                  <span class="absolute top-1.5 left-1.5 bg-rose-600 text-white text-[10px] font-extrabold px-1.5 py-0.5 rounded-lg shadow">-${pct}%</span>
                </div>
                <p class="font-semibold text-xs text-slate-900 mt-1.5 line-clamp-2 leading-snug">${escapeHtml(p.name)}</p>
                <div class="flex items-baseline gap-1.5 mt-1">
                  <span class="font-bold text-sm text-rose-600">฿${fPrice}</span>
                  <span class="text-[10px] text-slate-400 line-through">฿${orig}</span>
                </div>
              </div>
              ${!avail.canOrder
                ? `<button disabled class="w-full py-1.5 rounded-xl bg-slate-100 text-slate-400 text-[11px]">${escapeHtml(avail.badgeText)}</button>`
                : inCart === 0
                  ? `<button type="button" onclick="app.promoAddToCart('${p.id}', 1)" class="w-full py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition">+ ใส่ตะกร้า</button>`
                  : `<div class="flex items-center justify-between bg-rose-600 text-white rounded-xl p-0.5">
                      <button type="button" onclick="app.promoAddToCart('${p.id}', -1)" class="w-7 h-6 rounded-lg bg-white/20 font-bold text-xs">-</button>
                      <span class="font-bold text-xs">${inCart}</span>
                      <button type="button" onclick="app.promoAddToCart('${p.id}', 1)" class="w-7 h-6 rounded-lg bg-white/20 font-bold text-xs">+</button>
                    </div>`
              }
            </div>`;
        }).join('')}
      </div>
    </section>` : '';

  // 3. โปรโมชันอัตโนมัติในตะกร้า (ดึงค่าจริงจากหลังบ้าน)
  const autoCards = [];

  if (s.multiBuyEnabled) {
    const conds = [];
    if (Number(s.multiBuyMinItemPrice || 0) > 0) conds.push(`ชิ้นละ ฿${roundMoney(s.multiBuyMinItemPrice)} ขึ้นไป`);
    if (Number(s.multiBuyMinSpend || 0) > 0) conds.push(`ยอดรวมขั้นต่ำ ฿${roundMoney(s.multiBuyMinSpend)}`);
    autoCards.push({
      badge: 'ลดอัตโนมัติในตะกร้า',
      badgeCls: 'bg-blue-100 text-blue-700',
      borderCls: 'border-blue-200 bg-blue-50/40',
      icon: '🛍️',
      title: `โปรซื้อเหมา ${Number(s.multiBuyMinQty || 3)} ชิ้น ลดทันที ฿${roundMoney(s.multiBuyDiscount || 2)}`,
      desc: conds.length ? `เงื่อนไข: ${conds.join(' · ')}` : 'คละสินค้าอะไรก็ได้ในหน้าหลัก ลดให้อัตโนมัติตอนจ่ายเงิน!',
      action: `<button type="button" onclick="app.switchBottomTab('home')" class="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shrink-0">ไปเลือกของ</button>`
    });
  }

  if (s.comboPromoEnabled && s.comboPromoProductId) {
    const mainProd = (state.products || []).find(p => p.id === s.comboPromoProductId);
    if (mainProd) {
      autoCards.push({
        badge: 'โปรพ่วงสุดคุ้ม',
        badgeCls: 'bg-emerald-100 text-emerald-700',
        borderCls: 'border-emerald-200 bg-emerald-50/40',
        icon: '🤝',
        title: `ซื้อ "${mainProd.name}" + ยอดรวมเกิน ฿${roundMoney(s.comboPromoMinSpend || 20)} ลด ฿${roundMoney(s.comboPromoDiscount || 5)}`,
        desc: 'หยิบสินค้าหลักใส่ตะกร้าพร้อมขนมชิ้นอื่นให้ครบยอด ลดทันที!',
        action: mainProd.stock > 0 && avail.canOrder
          ? `<button type="button" onclick="app.promoAddToCart('${mainProd.id}', 1)" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shrink-0">+ หยิบชิ้นหลัก</button>`
          : `<span class="text-[11px] text-slate-400 shrink-0">${mainProd.stock <= 0 ? 'ของหมด' : 'ปิดรอบ'}</span>`
      });
    }
  }

  if (s.freeGiftEnabled && s.freeGiftProductId) {
    const giftProd = (state.products || []).find(p => p.id === s.freeGiftProductId);
    if (giftProd) {
      autoCards.push({
        badge: 'ของแถมเข้ากระเป๋า',
        badgeCls: 'bg-violet-100 text-violet-700',
        borderCls: 'border-violet-200 bg-violet-50/40',
        icon: '🎁',
        title: `สั่งครบ ฿${roundMoney(s.freeGiftMinSpend || 30)} รับฟรี "${giftProd.name}"`,
        desc: 'ของแถมจะเด้งเข้า "กระเป๋าของฉัน" อัตโนมัติ เก็บไว้เบิกรับวันไหนก็ได้!',
        action: `<button type="button" onclick="app.switchBottomTab('home')" class="px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold shrink-0">ช้อปเลย</button>`
      });
    }
  }

  if (s.stampEnabled !== false) {
    autoCards.push({
      badge: 'บัตรสะสมแต้ม',
      badgeCls: 'bg-amber-100 text-amber-800',
      borderCls: 'border-amber-200 bg-amber-50/40',
      icon: '🎫',
      title: `ซื้อทุก ฿${roundMoney(s.stampBahtPerPoint || 20)} = 1 ดวง · ครบ ${Number(s.stampRedeemTarget || 10)} ดวง แลกโค้ด ฿${roundMoney(s.stampRedeemDiscount || 15)}`,
      desc: Number(s.welcomeStamps || 0) > 0
        ? `พิเศษ! สมัครสมาชิกใหม่รับทันที ${Number(s.welcomeStamps)} ดวงฟรี`
        : 'สะสมครบแล้วกดแลกเป็นโค้ดส่วนลดเก็บเข้ากระเป๋าได้เลย',
      action: `<button type="button" onclick="app.switchBottomTab('orders')" class="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold shrink-0">ดูแต้มฉัน</button>`
    });
  }

  if (s.referralEnabled !== false) {
    autoCards.push({
      badge: 'ชวนเพื่อนรับแต้ม',
      badgeCls: 'bg-teal-100 text-teal-700',
      borderCls: 'border-teal-200 bg-teal-50/40',
      icon: '📣',
      title: `ชวนเพื่อนสมัคร รับฟรี +${Number(s.referralBonusStamps || 2)} ดวง / คน`,
      desc: `ส่งรหัสในหน้า "ฉัน" ให้เพื่อนกรอกภายใน 24 ชม. หลังสมัคร (สูงสุด ${Number(s.referralMaxPerUser || 5)} คน)`,
      action: `<button type="button" onclick="app.switchBottomTab('me')" class="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold shrink-0">ดูรหัสฉัน</button>`
    });
  }

  // การ์ดโปรโมชันพิเศษที่แอดมินเพิ่มเอง (สำหรับโปรในอนาคต)
  const customPromos = Array.isArray(s.customPromos) ? s.customPromos.filter(x => x && x.active !== false) : [];
  customPromos.forEach(cp => {
    autoCards.push({
      badge: cp.badge || 'โปรพิเศษ',
      badgeCls: 'bg-pink-100 text-pink-700',
      borderCls: 'border-pink-200 bg-pink-50/40',
      icon: cp.icon || '✨',
      title: cp.title || '',
      desc: cp.desc || '',
      action: `<button type="button" onclick="app.switchBottomTab('home')" class="px-3 py-1.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-semibold shrink-0">ดูสินค้า</button>`
    });
  });

  const autoPromosHtml = `
    <section class="space-y-2.5">
      <h3 class="font-bold text-sm text-slate-900 px-1">🔥 โปรโมชัน & สิทธิพิเศษตอนนี้</h3>
      ${autoCards.length
        ? autoCards.map(c => `
          <div class="rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${c.borderCls}">
            <div class="flex items-start gap-3 min-w-0">
              <div class="w-10 h-10 rounded-xl bg-white border flex items-center justify-center text-xl shrink-0 shadow-xs">${escapeHtml(c.icon)}</div>
              <div class="min-w-0">
                <span class="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full ${c.badgeCls}">${escapeHtml(c.badge)}</span>
                <p class="font-bold text-xs sm:text-sm text-slate-900 mt-1">${escapeHtml(c.title)}</p>
                ${c.desc ? `<p class="text-[11px] text-slate-600 mt-0.5">${escapeHtml(c.desc)}</p>` : ''}
              </div>
            </div>
            ${c.action}
          </div>`).join('')
        : '<div class="bg-white rounded-2xl border p-6 text-center text-xs text-slate-400">ยังไม่มีโปรโมชันเปิดใช้งานในขณะนี้ครับ</div>'
      }
    </section>`;

  // 4. โค้ดส่วนลดสาธารณะที่แจกอยู่
  const pubCoupons = (state.publicCoupons || []).filter(c =>
    c.active &&
    !c.ownerUid &&
    (Number(c.maxUses || 0) === 0 || Number(c.usedCount || 0) < Number(c.maxUses))
  );
  const couponsHtml = pubCoupons.length ? `
    <section class="space-y-2.5">
      <h3 class="font-bold text-sm text-slate-900 px-1">🎟️ โค้ดส่วนลดแจกฟรี (กดคัดลอกไปใช้ได้เลย)</h3>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        ${pubCoupons.map(c => {
          const valText = c.type === 'percent' ? `ลด ${c.value}%` : `ลด ฿${c.value}`;
          const minText = Number(c.minSpend || 0) > 0 ? `ขั้นต่ำ ฿${c.minSpend}` : 'ไม่มีขั้นต่ำ';
          const remText = Number(c.maxUses || 0) > 0 ? `เหลือ ${Math.max(0, Number(c.maxUses) - Number(c.usedCount || 0))} สิทธิ์` : 'ไม่จำกัดสิทธิ์';
          return `
            <div class="bg-white border-2 border-dashed border-orange-300 rounded-2xl p-3 flex items-center justify-between gap-2.5">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="font-extrabold text-sm text-orange-600 tracking-wide">${escapeHtml(c.code || c.id)}</span>
                  <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-100 text-orange-700">${valText}</span>
                </div>
                <p class="text-[11px] text-slate-500 mt-0.5">${minText} · ${remText}</p>
              </div>
              <button type="button" onclick="app.copyPromoCoupon('${escapeHtml(c.code || c.id)}')"
                class="shrink-0 px-3 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold transition">
                คัดลอก
              </button>
            </div>`;
        }).join('')}
      </div>
    </section>` : '';

  box.innerHTML = checkinHtml + flashHtml + autoPromosHtml + couponsHtml;
}

// เช็ก URL parameter ?product=xxx เพื่อเปิดสินค้าที่ถูกแชร์ลิงก์มาอัตโนมัติ
let sharedProductHandled = false;
export function checkSharedProductLink() {
  if (sharedProductHandled || !state.products?.length) return;
  const params = new URLSearchParams(location.search);
  const pid = params.get('product');
  if (!pid) return;
  const exists = state.products.some(p => p.id === pid);
  if (exists && typeof window.app?.openProductModal === 'function') {
    sharedProductHandled = true;
    window.app.openProductModal(pid);
  }
}

// ---------- คำสั่งทั้งหมดของ promo.js ----------
export const promoActions = {
  // กดเช็กอินรายวัน
  async doDailyCheckin() {
    if (!state.user || !state.userProfile) return this.openMemberAuth();
    const todayKey = getBangkokNow().dateKey;
    if (state.userProfile.checkinLastDate === todayKey) {
      return alert('วันนี้คุณเช็กอินไปแล้วครับ พรุ่งนี้มากดใหม่นะ!');
    }
    const targetDays = Math.max(2, Math.min(14, Number(state.settings.checkinTargetDays || 5)));
    try {
      let earnedStar = false;
      let nextStreakDisplay = 0;
      await runTransaction(db, async (tx) => {
        const uRef = doc(db, 'users', state.user.uid);
        const snap = await tx.get(uRef);
        if (!snap.exists()) throw new Error('ไม่พบข้อมูลสมาชิก');
        const d = snap.data();
        if (d.checkinLastDate === todayKey) throw new Error('วันนี้เช็กอินไปแล้วครับ');

        const curStreak = Number(d.checkinStreak || 0);
        const curStamps = Number(d.stamps || 0);
        const nextStreak = curStreak + 1;

        if (nextStreak >= targetDays) {
          earnedStar = true;
          nextStreakDisplay = targetDays;
          tx.update(uRef, {
            checkinLastDate: todayKey,
            checkinStreak: 0,
            stamps: curStamps + 1
          });
        } else {
          nextStreakDisplay = nextStreak;
          tx.update(uRef, {
            checkinLastDate: todayKey,
            checkinStreak: nextStreak
          });
        }
      });

      if (earnedStar) {
        alert(`🎉 ยินดีด้วย! เช็กอินครบ ${targetDays} วันแล้ว รับแต้มสะสมฟรี +1 ดวงเรียบร้อยครับ!`);
      } else {
        alert(`✅ เช็กอินสำเร็จ! (${nextStreakDisplay}/${targetDays} วัน) มาเช็กอินต่อให้ครบเพื่อรับดาวฟรีนะครับ`);
      }
      renderPromoPage();
      updateNavBadges();
    } catch (err) {
      alert('เช็กอินไม่สำเร็จ: ' + err.message);
    }
  },

  // หยิบสินค้าจากหน้าโปรโมชั่น/แจ้งเตือนของเข้า ใส่ตะกร้าหน้าหลักได้ทันที
  promoAddToCart(prodId, delta) {
    const p = (state.products || []).find(x => x.id === prodId);
    if (!p) return;
    const avail = getShopAvailability();
    if (delta > 0 && !avail.canOrder) return alert(`ตอนนี้ร้านปิดรับออเดอร์ (${avail.badgeText})`);
    const next = (state.cart[prodId] || 0) + delta;
    if (next <= 0) delete state.cart[prodId];
    else if (next <= Number(p.stock || 0)) state.cart[prodId] = next;
    else return alert(`สินค้าเหลือแค่ ${p.stock} ชิ้นครับ`);

    updateCartBar();
    window.app.renderProducts?.();
    renderPromoPage();
    renderRestockAlertBanner();
  },

  // ปิดแจ้งเตือนของเข้าสำหรับสินค้านั้น
  async dismissRestockAlert(prodId) {
    if (!state.user) return;
    const p = (state.products || []).find(x => x.id === prodId);
    if (!p) return;
    const nextVoters = (p.restockVoters || []).filter(uid => uid !== state.user.uid);
    try {
      await updateDoc(doc(db, 'products', prodId), {
        restockVoters: nextVoters,
        restockCount: nextVoters.length
      });
      updateNavBadges();
    } catch (err) {
      alert('ปิดแจ้งเตือนไม่สำเร็จ: ' + err.message);
    }
  },

  // คัดลอกโค้ดส่วนลดจากหน้าโปรโมชั่น
  async copyPromoCoupon(code) {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      alert(`คัดลอกโค้ด "${code}" เรียบร้อย! นำไปวางตอนชำระเงินได้เลยครับ`);
    } catch {
      prompt('คัดลอกโค้ดส่วนลดนี้ไปใช้ได้เลยครับ:', code);
    }
  },

  // ปุ่ม "สั่งซ้ำอีกครั้ง" (Buy Again) จากประวัติออเดอร์เดิม
  buyAgainFromOrder(orderId) {
    const o = (state.myOrders || []).find(x => x.id === orderId);
    if (!o || !Array.isArray(o.items) || !o.items.length) return;
    const avail = getShopAvailability();
    if (!avail.canOrder) return alert(`ตอนนี้ร้านปิดรับออเดอร์ (${avail.badgeText})`);

    let addedCount = 0;
    const skipped = [];

    if (o.isPreorder) {
      o.items.forEach(it => {
        const p = (state.preorderProducts || []).find(x => x.id === it.productId || x.name === it.name);
        if (!p || Number(p.stock || 0) <= 0) { skipped.push(`${it.name} (หมด)`); return; }
        const sc = getPreorderShopCloseInfo(p.category || '');
        if (sc.isClosed) { skipped.push(`${it.name} (ร้านปิด ${sc.closeTime} น.)`); return; }
        const want = Math.min(Number(p.stock), (state.preorderCart[p.id] || 0) + Number(it.qty || 1));
        state.preorderCart[p.id] = want;
        addedCount++;
      });
      if (addedCount === 0) return alert(`ไม่สามารถสั่งซ้ำได้:\n• ${skipped.join('\n• ')}`);
      renderPreorderStore();
      this.switchBottomTab('preorder');
      if (skipped.length) alert(`เพิ่มลงตะกร้ารับหิ้วแล้ว! (มีบางรายการไม่พร้อม: ${skipped.join(', ')})`);
      else this.openPreorderCheckout();
      return;
    }

    o.items.forEach(it => {
      const p = (state.products || []).find(x => x.id === it.productId || x.name === it.name);
      if (!p || Number(p.stock || 0) <= 0) { skipped.push(`${it.name} (หมด)`); return; }
      const want = Math.min(Number(p.stock), (state.cart[p.id] || 0) + Number(it.qty || 1));
      state.cart[p.id] = want;
      addedCount++;
    });

    if (addedCount === 0) return alert(`ไม่สามารถสั่งซ้ำได้ (สินค้าหมดสต็อกแล้ว):\n• ${skipped.join('\n• ')}`);
    updateCartBar();
    window.app.renderProducts?.();
    this.switchBottomTab('home');
    if (skipped.length) alert(`เพิ่มลงตะกร้าแล้ว! (บางรายการหมดสต็อก: ${skipped.join(', ')})`);
    else this.openCheckout();
  },

  // แชร์ลิงก์ตรงเข้าสินค้า (Share Link)
  async shareProduct(prodId) {
    const p = (state.products || []).find(x => x.id === prodId);
    if (!p) return;
    const shareUrl = `${location.origin}${location.pathname}?product=${encodeURIComponent(p.id)}`;
    const shareText = `${p.name} ราคา ฿${roundMoney(p.price)} — สั่งเลยที่ ${state.settings.shopName || 'ร้านชำ'}`;

    if (navigator.share) {
      try {
        await navigator.share({ title: p.name, text: shareText, url: shareUrl });
        return;
      } catch { /* ผู้ใช้กดยกเลิกการแชร์ */ }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      alert(`🔗 คัดลอกลิงก์สินค้า "${p.name}" แล้ว! ส่งให้เพื่อนในแชทหรือแปะสตอรี่ได้เลยครับ`);
    } catch {
      prompt('คัดลอกลิงก์สินค้านี้ส่งให้เพื่อนได้เลยครับ:', shareUrl);
    }
  },

  // ติดตั้งแอปลงหน้าจอโฮม (PWA)
  async installPWAApp() {
    this.closeCustomerSettingsMenu?.();
    if (state.deferredInstallPrompt) {
      state.deferredInstallPrompt.prompt();
      const { outcome } = await state.deferredInstallPrompt.userChoice;
      if (outcome === 'accepted') state.deferredInstallPrompt = null;
      return;
    }
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    if (isIOS) {
      alert('📲 วิธีติดตั้งบน iPhone / iPad:\n1. เปิดเว็บนี้ใน Safari\n2. กดปุ่ม "แชร์" (สี่เหลี่ยมมีลูกศรชี้ขึ้นด้านล่าง)\n3. เลือก "เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)"');
    } else {
      alert('📲 กดที่เมนู ⋮ (มุมขวาบนของเบราว์เซอร์) แล้วเลือก "ติดตั้งแอป" หรือ "เพิ่มลงในหน้าจอหลัก" ได้เลยครับ');
    }
  }
};