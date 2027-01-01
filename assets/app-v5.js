/* =========================================================
 * 공구 모아모아 v5 — 메인 화면 로직 (index.html)
 * 의존성: config.js → common.js → picks-data.js → (미니앱: deals-data.js) → app-v5.js
 *  - v4 자산: TODAY'S PICK 히어로 · 마감 임박 PICK 레일 · 스티키 미니 바 · 퀵 필터 · 최근 본 공구
 *             · 장바구니 + 다른 카테고리 추천("함께 담기") · 초기 24건 + '더 보기'
 *  - v5 추가: 오늘의 3줄 브리핑 · 찜(♥) & 찜 모아보기 탭(마감 6시간 이내 '마감 임박')
 *             · 맥락형 에디터 추천(상세 모달 하단 1건 + 피드 12·24번째 카드 뒤 1건)
 *             · 제휴(affiliateUrl) 우선 이동 + 대가성 고지 자동 표시 · 공유 문구 3줄 복사(폴백 박스)
 * ========================================================= */
(function () {
  "use strict";

  var CFG = window.GONGGU_CONFIG;
  var G = window.Gonggu;
  var DAY = 24 * 3600 * 1000;
  var CART_MAX = 99;
  var RECENT_MAX = 6;
  var WISH_MAX = 200;
  var PAGE_SIZE = 24; /* v4: 첫 화면 24건 + '더 보기'로 24건씩 추가 */
  var URGENT_MS = 6 * 3600 * 1000; /* v5: 찜 모아보기에서 마감 6시간 이내 '마감 임박' 강조 */
  var NATIVE_AFTER = [12, 24]; /* v5: 피드 네이티브 Editor's Pick 카드 위치(몇 번째 딜 카드 뒤) */
  var esc = G.esc;
  var fmtWon = G.fmtWon;

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  var CART_KEY = CFG.storagePrefix + ".cart";
  var RECENT_KEY = CFG.storagePrefix + ".recent";
  var WISH_KEY = CFG.storagePrefix + ".wish"; /* gonggu-moamoa.v1.wish */

  /* 공정위 대가성 고지 문구 — 제휴(affiliateUrl) 링크가 1건이라도 있을 때만 표시 (하이브리드 8:2 원칙: 제휴는 전체 공구의 20% 이하) */
  var AFF_FAQ_TEXT =
    "이 페이지에는 일부 대가성 제휴(어필리에이트) 링크가 포함되어 있어요. 전체 공구의 20% 이하로만 쓰며, 제휴 링크에는 ‘제휴’ 표시가 붙어 있고, 링크를 통해 구매가 이루어지면 운영자가 일정 수수료를 받을 수 있어요. 구매 가격에는 영향이 없어요.";

  /* v5 — 카테고리별 맥락 추천 순서 (앞일수록 우선). 뒤의 두 카테고리는 교차 추천 */
  var CATEGORY_PICKS = {
    "육아·키즈": ["pick-kmong-882848"],
    "어른·건강": ["pick-kmong-874932", "pick-bookk-707177", "pick-kmong-888393", "pick-etsy-4644509753", "pick-bookk-739342"],
    "살림·주방": ["pick-etsy-4628494468", "pick-kmong-876409"],
    "리빙·가전": ["pick-kmong-876409", "pick-bookk-707177"],
    "식품·간편식": ["pick-kmong-876409", "pick-bookk-707177"],
    "뷰티·패션": ["pick-bookk-707177", "pick-etsy-4644509753"]
  };
  /* 어른·건강은 카테고리 일치 상품이 5종 -> 키워드 일치가 없으면 딜 id 기준으로 고르게 순환 노출 */
  var CATEGORY_ROTATE = {
    "어른·건강": ["pick-kmong-874932", "pick-bookk-707177", "pick-etsy-4644509753", "pick-kmong-888393", "pick-bookk-739342"]
  };

  var QUICK_DEFS = [
    { key: "all", label: "전체" },
    { key: "hot50", label: "50%↑ 초특가" },
    { key: "under20k", label: "2만원 이하" },
    { key: "free", label: "무료배송" }
  ];

  var state = {
    deals: [],
    loaded: false,
    loadError: null,
    category: "all",
    quick: "all",
    query: "",
    sort: "deadline",
    cart: {},
    recent: [],
    wish: [],
    modal: null,
    cartClearConfirm: false,
    endedSig: "",
    lastFocus: null,
    limit: 24
  };

  /* ---------------- 유틸 ---------------- */
  function pad2(n) { return n < 10 ? "0" + n : "" + n; }

  function findDeal(id) {
    for (var i = 0; i < state.deals.length; i++) if (state.deals[i].id === id) return state.deals[i];
    return null;
  }

  function endsMs(deal) {
    if (deal.endsAt) {
      var t = Date.parse(deal.endsAt);
      if (!isNaN(t)) return t;
    }
    if (deal.endDate) {
      var t2 = Date.parse(deal.endDate + "T23:59:59+09:00");
      if (!isNaN(t2)) return t2;
    }
    return Infinity;
  }

  function remainMs(deal, now) { return endsMs(deal) - now; }

  function isEnded(deal, now) {
    if (!deal) return true;
    if (deal.status === "closed" || deal.status === "soldout") return true;
    return now >= endsMs(deal);
  }

  function discountPct(deal) {
    var g = Number(deal.groupPrice) || 0;
    var o = Number(deal.onlinePrice) || 0;
    if (o <= 0 || g >= o) return 0;
    return Math.round(((o - g) / o) * 100);
  }

  function savingWon(deal) {
    var g = Number(deal.groupPrice) || 0;
    var o = Number(deal.onlinePrice) || 0;
    return Math.max(0, o - g);
  }

  function isFreeShip(deal) { return deal.freeShipping === true; }

  function fmtRemain(ms) {
    if (ms <= 0) return "00:00:00";
    var s = Math.floor(ms / 1000);
    var d = Math.floor(s / 86400); s -= d * 86400;
    var h = Math.floor(s / 3600); s -= h * 3600;
    var m = Math.floor(s / 60); s -= m * 60;
    var hms = pad2(h) + ":" + pad2(m) + ":" + pad2(s);
    if (d >= 1) return d + "일 " + hms;
    return hms;
  }

  function daysLeft(ms) { return ms <= 0 ? 0 : Math.floor(ms / 86400000); }

  function badgeText(deal, now) {
    var ms = remainMs(deal, now);
    if (isEnded(deal, now)) return "종료";
    var s = Math.floor(ms / 1000);
    var d = Math.floor(s / 86400); s -= d * 86400;
    var h = Math.floor(s / 3600); s -= h * 3600;
    var m = Math.floor(s / 60); s -= m * 60;
    return "D-" + d + " · " + pad2(h) + ":" + pad2(m) + ":" + pad2(s);
  }

  function isTimeDeal(deal, now) {
    if (isEnded(deal, now)) return false;
    return remainMs(deal, now) <= DAY;
  }

  function shipChipHTML(deal) {
    return isFreeShip(deal)
      ? '<span class="ship-chip">무료배송</span>'
      : '<span class="ship-chip is-paid">배송비 별도</span>';
  }

  function labelFor(deal, now, base, addedTpl) {
    if (isEnded(deal, now)) return "종료";
    var q = cartQty(deal.id);
    if (q > 0) return (addedTpl || "✓ 담김 ({n})").replace("{n}", q);
    return base;
  }

  /* ---------------- 저장(localStorage) — 장바구니 ---------------- */
  function sanitizeCart(raw) {
    var out = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    Object.keys(raw).forEach(function (id) {
      var n = Math.floor(Number(raw[id]));
      if (isFinite(n) && n > 0) out[String(id)] = Math.min(CART_MAX, n);
    });
    return out;
  }

  function loadCart() {
    state.cart = sanitizeCart(G.storageGet(CART_KEY, {}));
    pruneCart();
  }

  function pruneCart() {
    Object.keys(state.cart).forEach(function (id) {
      if (!findDeal(id)) delete state.cart[id];
    });
  }

  function saveCart() { G.storageSet(CART_KEY, state.cart); }

  function cartQty(id) { return state.cart[id] || 0; }

  function cartCount() {
    return Object.keys(state.cart).reduce(function (s, id) { return s + state.cart[id]; }, 0);
  }

  function cartLines() {
    var lines = [];
    Object.keys(state.cart).forEach(function (id) {
      var d = findDeal(id);
      if (!d) return;
      var qty = state.cart[id];
      var g = d.groupPrice * qty;
      var o = d.onlinePrice * qty;
      lines.push({ deal: d, qty: qty, total: g, onlineTotal: o, saving: Math.max(0, o - g) });
    });
    lines.sort(function (a, b) { return endsMs(a.deal) - endsMs(b.deal); });
    return lines;
  }

  function cartTotals() {
    var t = { total: 0, onlineTotal: 0, saving: 0, pct: 0 };
    cartLines().forEach(function (l) {
      t.total += l.total;
      t.onlineTotal += l.onlineTotal;
      t.saving += l.saving;
    });
    t.pct = t.onlineTotal > 0 ? Math.round((t.saving / t.onlineTotal) * 100) : 0;
    return t;
  }

  /* ---------------- 저장(localStorage) — 최근 본 공구 ---------------- */
  function loadRecent() {
    var raw = G.storageGet(RECENT_KEY, []);
    if (!Array.isArray(raw)) raw = [];
    var out = [];
    raw.forEach(function (id) {
      id = String(id);
      if (out.indexOf(id) < 0 && findDeal(id)) out.push(id);
    });
    state.recent = out.slice(0, RECENT_MAX);
  }

  function addRecent(id) {
    state.recent = [id].concat(state.recent.filter(function (x) { return x !== id; })).slice(0, RECENT_MAX);
    G.storageSet(RECENT_KEY, state.recent);
    renderRecent();
  }

  function clearRecent() {
    state.recent = [];
    G.storageRemove(RECENT_KEY);
    renderRecent();
    toast("최근 본 공구를 지웠어요");
  }

  /* ---------------- 저장(localStorage) — 찜(♥) ---------------- */
  function sanitizeWish(raw) {
    var out = [];
    if (!Array.isArray(raw)) return out;
    raw.forEach(function (id) {
      id = String(id);
      if (out.indexOf(id) < 0 && findDeal(id)) out.push(id);
    });
    return out.slice(0, WISH_MAX);
  }

  function loadWish() {
    state.wish = sanitizeWish(G.storageGet(WISH_KEY, []));
  }

  function saveWish() { G.storageSet(WISH_KEY, state.wish); }

  function isWished(id) { return state.wish.indexOf(String(id)) >= 0; }

  function wishCount() { return state.wish.length; }

  function wishBtnHTML(deal) {
    var on = isWished(deal.id);
    return (
      '<button type="button" class="wish-btn' + (on ? " is-on" : "") + '" data-action="wish-toggle" data-id="' + esc(deal.id) +
      '" data-title="' + esc(deal.title) + '" aria-pressed="' + (on ? "true" : "false") +
      '" aria-label="' + (on ? "찜 해제: " : "찜하기: ") + esc(deal.title) + '">' + (on ? "♥" : "♡") + "</button>"
    );
  }

  function syncWishButtons() {
    $$('[data-action="wish-toggle"]').forEach(function (btn) {
      var id = btn.getAttribute("data-id");
      var on = isWished(id);
      btn.classList.toggle("is-on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      if (btn.getAttribute("data-wish-style") === "modal") {
        btn.textContent = on ? "♥ 찜함" : "♡ 찜하기";
        btn.setAttribute("aria-label", on ? "찜 해제" : "찜하기");
      } else {
        btn.textContent = on ? "♥" : "♡";
        btn.setAttribute("aria-label", (on ? "찜 해제: " : "찜하기: ") + (btn.getAttribute("data-title") || ""));
      }
    });
  }

  function toggleWish(id) {
    var d = findDeal(id);
    if (!d) return;
    var i = state.wish.indexOf(String(id));
    var added;
    if (i >= 0) { state.wish.splice(i, 1); added = false; }
    else { state.wish.unshift(String(id)); added = true; }
    if (state.wish.length > WISH_MAX) state.wish = state.wish.slice(0, WISH_MAX);
    saveWish();
    syncWishButtons();
    renderTabs();
    renderQuickChips();
    if (state.category === "wish") renderGrid();
    toast(added ? "찜했어요 ♥" : "찜을 뺐어요");
  }

  /* ---------------- 제휴(어필리에이트) 링크 — affiliateUrl 우선 이동 ---------------- */
  function isHttpsUrl(u) {
    return typeof u === "string" && /^https:\/\/[^\s]+$/i.test(u.trim());
  }

  function outboundUrl(deal) {
    if (!deal) return "";
    if (isHttpsUrl(deal.affiliateUrl)) return deal.affiliateUrl.trim();
    return deal.link || "";
  }

  function usesAffiliate(deal) {
    return !!(deal && isHttpsUrl(deal.affiliateUrl));
  }

  function anyAffiliate() {
    return state.deals.some(function (d) { return isHttpsUrl(d.affiliateUrl); });
  }

  function applyAffiliateDisclosure() {
    var on = anyAffiliate();
    var box = $("#aff-disclosure");
    if (box) box.hidden = !on;
    var cnt = $("#aff-count");
    if (cnt) cnt.textContent = on ? String(state.deals.filter(function (d) { return isHttpsUrl(d.affiliateUrl); }).length) : "0";
    var faqA = $("#faq-affiliate-a");
    if (faqA) {
      if (!faqA.getAttribute("data-default")) faqA.setAttribute("data-default", faqA.textContent);
      faqA.textContent = on ? AFF_FAQ_TEXT : faqA.getAttribute("data-default");
    }
    var body = document.body;
    if (body) body.setAttribute("data-affiliate", on ? "on" : "off");
  }

  /* ---------------- 맥락형 에디터 추천(자체 제작 8종) 매칭 ---------------- */
  function picksList() { return Array.isArray(window.GONGGU_PICKS) ? window.GONGGU_PICKS : []; }

  function pickById(id) {
    var list = picksList();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function pickCandidates(deal) {
    var order = CATEGORY_PICKS[deal.category] || [];
    var hay = [deal.title, (deal.tags || []).join(" "), deal.summary].join(" ").toLowerCase();
    var boosted = [];
    var rest = [];
    order.forEach(function (id) {
      var p = pickById(id);
      if (!p) return;
      var hit = (p.keywords || []).some(function (kw) { return hay.indexOf(String(kw).toLowerCase()) >= 0; });
      (hit ? boosted : rest).push(p);
    });
    if (!boosted.length && CATEGORY_ROTATE[deal.category]) {
      var ring = CATEGORY_ROTATE[deal.category];
      var start = idHash(deal.id) % ring.length;
      var rotated = [];
      for (var k = 0; k < ring.length; k++) {
        var rp = pickById(ring[(start + k) % ring.length]);
        if (rp) rotated.push(rp);
      }
      if (rotated.length) return rotated;
    }
    return boosted.concat(rest);
  }

  function idHash(str) {
    var h = 0;
    str = String(str || "");
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 9973;
    return h;
  }

  function pickForDeal(deal, excludeId) {
    if (!deal) return null;
    var cands = pickCandidates(deal);
    for (var i = 0; i < cands.length; i++) if (cands[i].id !== excludeId) return cands[i];
    return cands[0] || picksList()[0] || null;
  }

  function nativeCardHTML(pick, slot) {
    return (
      '<article class="nrec" data-pick-id="' + esc(pick.id) + '" data-feed-slot="' + slot + '">' +
        '<a class="nrec-link" href="' + esc(pick.url) + '" target="_blank" rel="noopener noreferrer" aria-label="' + esc(pick.shortTitle) + " — " + esc(pick.platform) + '에서 바로 보기">' +
          '<span class="nrec-media' + (pick.fit === "contain" ? " is-contain" : "") + '">' +
            '<span class="nrec-flag">EDITOR\'S PICK</span>' +
            '<img src="' + esc(pick.image) + '" alt="' + esc(pick.shortTitle) + '" loading="lazy" decoding="async">' +
          "</span>" +
          '<span class="nrec-body">' +
            '<span class="nrec-kicker">' + esc(pick.platform) + " · 운영자 자체 제작</span>" +
            '<span class="nrec-name">' + esc(pick.shortTitle) + "</span>" +
            '<span class="nrec-desc">' + esc(pick.shortDesc) + "</span>" +
            '<span class="nrec-foot"><b class="nrec-price num">' + esc(pick.priceText) + '</b><span class="nrec-go">바로 보기 ↗</span></span>' +
          "</span>" +
        "</a>" +
      "</article>"
    );
  }

  function detailMatchHTML(deal) {
    var p = pickForDeal(deal);
    if (!p) return "";
    return (
      '<div class="detail-match" data-pick-id="' + esc(p.id) + '">' +
        '<p class="detail-match-kicker"><span class="pick-flag">EDITOR\'S PICK</span><span>' + esc(deal.category) + " 공구와 함께 보면 좋은</span></p>" +
        '<a class="dmatch" href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer" aria-label="' + esc(p.shortTitle) + " — " + esc(p.platform) + '에서 바로 보기">' +
          '<span class="dmatch-thumb"><img src="' + esc(p.image) + '" alt="" loading="lazy" decoding="async"></span>' +
          '<span class="dmatch-main">' +
            '<span class="dmatch-platform">' + esc(p.platform) + " · 자체 제작</span>" +
            '<span class="dmatch-name">' + esc(p.shortTitle) + "</span>" +
            '<span class="dmatch-desc">' + esc(p.shortDesc) + "</span>" +
          "</span>" +
          '<span class="dmatch-side"><b class="dmatch-price num">' + esc(p.priceText) + '</b><span class="dmatch-go">보기 ↗</span></span>' +
        "</a>" +
        '<p class="dmatch-note">운영자가 직접 만든 자체 제작 디지털 상품이에요. 공구 장바구니·합계와는 별개예요.</p>' +
      "</div>"
    );
  }

  /* ---------------- 오늘의 3줄 브리핑 — deals.json 자동 계산 ---------------- */
  function kstTodayStr(now) {
    /* 기기 시간대와 무관하게 KST(UTC+9) 오늘 날짜 YYYY-MM-DD */
    return new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 10);
  }

  function briefHTML(now) {
    var live = state.deals.filter(function (d) { return !isEnded(d, now); });
    if (!live.length) return '<span class="brief-chip">지금 열린 공구가 없어요</span>';
    var maxPct = 0;
    var maxSave = 0;
    var todayCnt = 0;
    var today = kstTodayStr(now);
    live.forEach(function (d) {
      if (discountPct(d) > maxPct) maxPct = discountPct(d);
      if (savingWon(d) > maxSave) maxSave = savingWon(d);
      if (String(d.endsAt || "").slice(0, 10) === today) todayCnt++;
    });
    return (
      '<span class="brief-chip"><span class="bk">최고 할인율</span><b class="num">최대 ' + maxPct + "%</b></span>" +
      '<span class="brief-chip"><span class="bk">최대 절약</span><b class="num">-' + esc(fmtWon(maxSave)) + "</b></span>" +
      '<span class="brief-chip is-today"><span class="bk">오늘 마감</span><b class="num">' + todayCnt + "건</b></span>"
    );
  }

  function renderBrief(now) {
    var box = $("#brief-chips");
    if (!box || !state.loaded) return;
    var html = briefHTML(now || Date.now());
    if (box.getAttribute("data-sig") !== html) {
      box.innerHTML = html;
      box.setAttribute("data-sig", html);
    }
  }

  /* ---------------- 공유 문구 (스레드 3줄 포맷) — 클립보드 + 인라인 박스 폴백 ---------------- */
  function shareDeadline(deal) {
    var m = String(deal.endsAt || "").match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    if (m) return Number(m[2]) + "/" + Number(m[3]) + " " + m[4] + ":" + m[5];
    var d2 = String(deal.endDate || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (d2) return Number(d2[2]) + "/" + Number(d2[3]) + " 23:59";
    return "기간 미정";
  }

  function shareDealUrl(deal) {
    var base = String(location.href || "").split("#")[0];
    if (/^https?:\/\//i.test(base)) return base + "#deal=" + encodeURIComponent(deal.id);
    return outboundUrl(deal);
  }

  function shareText(deal) {
    var now = Date.now();
    var ended = isEnded(deal, now);
    var pct = discountPct(deal);
    var saving = savingWon(deal);
    var l1 = deal.title;
    var l2;
    if (pct > 0 && saving > 0) {
      l2 = pct + "% 할인 · 공구가 " + fmtWon(deal.groupPrice) + " (비교가 " + fmtWon(deal.onlinePrice) + " · " + fmtWon(saving) + " 아낌)";
    } else if (deal.groupPrice > 0) {
      l2 = "공구가 " + fmtWon(deal.groupPrice) + (deal.onlinePrice > deal.groupPrice ? " (비교가 " + fmtWon(deal.onlinePrice) + ")" : "");
    } else {
      l2 = "가격 정보 없음";
    }
    var l3 = ended ? "마감된 공구예요" : shareDeadline(deal) + " 마감 → " + shareDealUrl(deal);
    return l1 + "\n" + l2 + "\n" + l3;
  }

  function removeShareFallback() {
    var el = $("#share-fallback");
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function showShareFallback(text) {
    removeShareFallback();
    var body = $("#modal-root .detail-body");
    if (!body) return;
    var box = document.createElement("div");
    box.className = "share-fallback";
    box.id = "share-fallback";
    var label = document.createElement("p");
    label.className = "share-fallback-label";
    label.textContent = "공유 문구 — 아래 상자를 길게 눌러 복사하세요";
    var ta = document.createElement("textarea");
    ta.id = "share-fallback-text";
    ta.readOnly = true;
    ta.rows = 3;
    ta.value = text;
    ta.setAttribute("aria-label", "공유 문구");
    var close = document.createElement("button");
    close.type = "button";
    close.className = "share-fallback-close";
    close.setAttribute("data-action", "share-close");
    close.textContent = "닫기";
    box.appendChild(label);
    box.appendChild(ta);
    box.appendChild(close);
    body.appendChild(box);
    try { ta.focus(); ta.select(); ta.setSelectionRange(0, text.length); } catch (e) { /* ignore */ }
  }

  function copyShareText(id) {
    var d = findDeal(id);
    if (!d) return;
    var text = shareText(d);
    copyText(text).then(function (ok) {
      if (ok) {
        removeShareFallback();
        toast("공유 문구를 복사했어요");
      } else {
        showShareFallback(text);
        toast("자동 복사가 안 돼요. 상자에서 길게 눌러 복사해 주세요");
      }
    });
  }

  /* ---------------- 토스트 ---------------- */
  var toastTimer = null;
  function toast(msg) {
    var el = $("#toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { el.classList.remove("show"); }, 2200);
  }

  /* ---------------- 필터·정렬 ---------------- */
  function matchesQuery(deal) {
    var q = String(state.query || "").trim().toLowerCase();
    if (!q) return true;
    var tokens = q.split(/\s+/);
    var hay = [deal.title, deal.category, deal.seller, deal.summary, (deal.tags || []).join(" ")].join(" ").toLowerCase();
    for (var i = 0; i < tokens.length; i++) if (hay.indexOf(tokens[i]) < 0) return false;
    return true;
  }

  function matchesCategory(deal, cat, now) {
    if (!cat || cat === "all") return true;
    if (cat === "timedeal") return isTimeDeal(deal, now);
    if (cat === "wish") return isWished(deal.id);
    return deal.category === cat;
  }

  function matchesQuick(deal, now) {
    if (state.quick === "all") return true;
    if (isEnded(deal, now)) return false;
    if (state.quick === "hot50") return discountPct(deal) >= 50;
    if (state.quick === "under20k") return deal.groupPrice <= 20000;
    if (state.quick === "free") return isFreeShip(deal);
    return true;
  }

  function visibleDeals(now) {
    var list = state.deals.filter(function (d) {
      return matchesCategory(d, state.category, now) && matchesQuery(d) && matchesQuick(d, now);
    });
    var endedRank = function (d) { return isEnded(d, now) ? 1 : 0; };
    if (state.sort === "deadline") {
      list.sort(function (a, b) {
        var ea = endedRank(a), eb = endedRank(b);
        if (ea !== eb) return ea - eb;
        var ta = endsMs(a), tb = endsMs(b);
        if (ea === 1) return tb - ta; /* 지난 것: 최근 마감 순 */
        if (ta !== tb) return ta - tb;
        return discountPct(b) - discountPct(a);
      });
    } else if (state.sort === "discount") {
      list.sort(function (a, b) {
        var ea = endedRank(a), eb = endedRank(b);
        if (ea !== eb) return ea - eb;
        return discountPct(b) - discountPct(a);
      });
    } else if (state.sort === "price") {
      list.sort(function (a, b) {
        var ea = endedRank(a), eb = endedRank(b);
        if (ea !== eb) return ea - eb;
        return a.groupPrice - b.groupPrice;
      });
    }
    return list;
  }

  /* ---------------- TODAY'S PICK · 마감 임박 PICK ---------------- */
  function pickDeal(now) {
    var live = state.deals.filter(function (d) { return !isEnded(d, now); });
    if (!live.length) return null;
    var flagged = live.filter(function (d) { return d.pick; })[0];
    if (flagged) return flagged;
    return live.slice().sort(function (a, b) {
      var dd = discountPct(b) - discountPct(a);
      if (dd) return dd;
      return savingWon(b) - savingWon(a);
    })[0];
  }

  function railDeals(now) {
    var pk = pickDeal(now);
    return state.deals.filter(function (d) { return !isEnded(d, now) && (!pk || d.id !== pk.id); })
      .sort(function (a, b) { return endsMs(a) - endsMs(b) || discountPct(b) - discountPct(a); })
      .slice(0, 8);
  }

  function renderPick() {
    var slot = $("#pick-slot");
    if (!slot) return;
    var now = Date.now();
    var d = pickDeal(now);
    if (!d) {
      slot.innerHTML = '<div class="pick-empty">지금 열린 오늘의 픽이 없어요. 곧 새로운 공구를 소개할게요.</div>';
      return;
    }
    var pct = discountPct(d);
    var saving = savingWon(d);
    var q = cartQty(d.id);
    var ended = isEnded(d, now);
    var label = labelFor(d, now, "바로 담기", "✓ 담김 ({n})");
    slot.innerHTML =
      '<article class="pick-card" data-pick-id="' + esc(d.id) + '">' +
        '<div class="pick-media" role="button" tabindex="0" data-action="detail" data-id="' + esc(d.id) + '" aria-label="' + esc(d.title) + ' 상세 보기">' +
          '<div class="pick-media-in">' + (d.image ? '<img src="' + esc(d.image) + '" alt="' + esc(d.title) + ' 상품 이미지">' : "") + "</div>" +
          (saving >= 5000 ? '<span class="pick-savings num">−' + esc(fmtWon(saving)) + " 아낌</span>" : "") +
        "</div>" +
        '<div class="pick-info">' +
          '<p class="pick-brand">' + esc(d.category) + " · " + esc(d.seller) + "</p>" +
          '<h1 class="pick-title"><button type="button" data-action="detail" data-id="' + esc(d.id) + '">' + esc(d.title) + "</button></h1>" +
          (d.summary ? '<p class="pick-summary">' + esc(d.summary) + "</p>" : "") +
          '<div class="pick-pricing">' +
            (pct > 0 ? '<span class="pick-pct num">' + pct + "%</span>" : "") +
            '<span class="pick-price num">' + fmtWon(d.groupPrice) + "</span>" +
            (d.onlinePrice > d.groupPrice ? '<span class="pick-was num">' + fmtWon(d.onlinePrice) + "</span>" : "") +
          "</div>" +
          '<div class="pick-chips">' + shipChipHTML(d) +
            (saving >= 5000 ? '<span class="save-chip num">비교가 대비 −' + esc(fmtWon(saving)) + " 아낌</span>" : "") +
          "</div>" +
          '<div class="pick-timer"><span class="pick-timer-label">' + (ended ? "마감된 공구예요" : "마감까지") +
            '</span><b class="pick-clock num' + (ended ? " is-over" : "") + '" id="pick-clock">' + esc(ended ? "종료" : fmtRemain(remainMs(d, now))) + "</b></div>" +
          '<div class="pick-actions">' +
            '<button type="button" class="add-btn btn btn-dark btn-grow' + (q > 0 && !ended ? " is-added" : "") + '" data-action="cart-add" data-id="' + esc(d.id) +
            '" data-label="바로 담기" data-added="✓ 담김 ({n})"' + (ended ? " disabled" : "") + ">" + esc(label) + "</button>" +
            '<button type="button" class="btn btn-light btn-grow" data-action="detail" data-id="' + esc(d.id) + '">상세 보기</button>' +
          "</div>" +
        "</div>" +
      "</article>";
  }

  function renderRail() {
    var box = $("#pick-rail");
    if (!box) return;
    var now = Date.now();
    var list = railDeals(now);
    if (!list.length) {
      box.innerHTML = '<div class="pick-empty">마감 임박 공구가 없어요.</div>';
      return;
    }
    box.innerHTML = list.map(function (d) {
      var pct = discountPct(d);
      return (
        '<article class="rcard" role="button" tabindex="0" data-action="detail" data-id="' + esc(d.id) + '" aria-label="' + esc(d.title) + ' 상세 보기">' +
          '<div class="rcard-media">' + (d.image ? '<img src="' + esc(d.image) + '" alt="" loading="lazy" decoding="async">' : "") + "</div>" +
          '<div class="rcard-body">' +
            '<span class="rcard-brand">' + esc(d.seller) + "</span>" +
            '<span class="rcard-title">' + esc(d.title) + "</span>" +
            '<div class="rcard-row">' +
              (pct > 0 ? '<span class="pct num">' + pct + "%</span>" : "") +
              '<span class="price num">' + fmtWon(d.groupPrice) + "</span>" +
              '<span class="rcard-cd num" data-cd-only="' + esc(d.id) + '">' + esc(fmtRemain(remainMs(d, now))) + "</span>" +
            "</div>" +
          "</div>" +
        "</article>"
      );
    }).join("");
  }

  function renderHero() {
    renderPick();
    renderRail();
  }

  /* ---------------- 렌더: 카테고리 탭 · 퀵 필터 칩 ---------------- */
  function renderTabs() {
    var box = $("#cat-chips");
    if (!box) return;
    var now = Date.now();
    var defs = [{ key: "all", label: "전체" }, { key: "timedeal", label: "타임딜" }, { key: "wish", label: "찜" }];
    CFG.categories.forEach(function (c) { defs.push({ key: c.name, label: c.name }); });
    box.innerHTML = defs.map(function (def) {
      var n = state.deals.filter(function (d) {
        return matchesCategory(d, def.key, now) && matchesQuery(d) && matchesQuick(d, now);
      }).length;
      if (def.key === "wish") {
        return (
          '<button type="button" role="tab" class="tab is-wish" data-action="set-category" data-value="wish"' +
          ' aria-selected="' + (state.category === "wish" ? "true" : "false") + '" aria-label="찜한 공구 ' + n + '건 보기">' +
          '<span class="tab-heart" aria-hidden="true">♥</span>' + esc(def.label) +
          '<span class="n">' + n + "</span></button>"
        );
      }
      var cls = "tab" + (def.key === "timedeal" ? " is-timedeal" : "");
      return (
        '<button type="button" role="tab" class="' + cls + '" data-action="set-category" data-value="' + esc(def.key) +
        '" aria-selected="' + (state.category === def.key ? "true" : "false") + '">' + esc(def.label) +
        '<span class="n">' + n + "</span></button>"
      );
    }).join("");
  }

  function renderQuickChips() {
    var box = $("#quick-chips");
    if (!box) return;
    var now = Date.now();
    var base = state.deals.filter(function (d) {
      return matchesCategory(d, state.category, now) && matchesQuery(d);
    });
    box.innerHTML = QUICK_DEFS.map(function (q) {
      var n;
      if (q.key === "all") n = base.length;
      else if (q.key === "hot50") n = base.filter(function (d) { return !isEnded(d, now) && discountPct(d) >= 50; }).length;
      else if (q.key === "under20k") n = base.filter(function (d) { return !isEnded(d, now) && d.groupPrice <= 20000; }).length;
      else n = base.filter(function (d) { return !isEnded(d, now) && isFreeShip(d); }).length;
      var on = state.quick === q.key;
      return (
        '<button type="button" class="qchip' + (on ? " is-on" : "") + '" data-action="set-quick" data-value="' + q.key +
        '" aria-pressed="' + (on ? "true" : "false") + '">' + esc(q.label) + '<span class="qn num">' + n + "</span></button>"
      );
    }).join("");
  }

  /* ---------------- 렌더: 최근 본 공구 ---------------- */
  function renderRecent() {
    var sec = $("#recent-section");
    var rail = $("#recent-rail");
    if (!sec || !rail) return;
    var items = state.recent.map(findDeal).filter(Boolean);
    if (!items.length) {
      sec.hidden = true;
      rail.innerHTML = "";
      return;
    }
    sec.hidden = false;
    rail.innerHTML = items.map(function (d) {
      var pct = discountPct(d);
      return (
        '<button type="button" class="recent-item" data-action="detail" data-id="' + esc(d.id) + '" aria-label="' + esc(d.title) + ' 다시 보기">' +
          '<span class="recent-thumb">' + (d.image ? '<img src="' + esc(d.image) + '" alt="" loading="lazy" decoding="async">' : "") + "</span>" +
          '<span class="recent-info">' +
            '<span class="recent-name">' + esc(d.title) + "</span>" +
            '<span class="recent-price num">' + (pct > 0 ? '<span class="rp-pct">' + pct + "%</span>" : "") + fmtWon(d.groupPrice) + "</span>" +
          "</span>" +
        "</button>"
      );
    }).join("");
  }

  /* ---------------- 렌더: 상품 그리드 ---------------- */
  function cardHTML(deal, now) {
    var ended = isEnded(deal, now);
    var pct = discountPct(deal);
    var q = cartQty(deal.id);
    var badge = badgeText(deal, now);
    var label = labelFor(deal, now, "+ 담기", "✓ 담김 ({n})");
    var urgent = state.category === "wish" && !ended && remainMs(deal, now) <= URGENT_MS;
    return (
      '<article class="card' + (ended ? " is-closed" : "") + (urgent ? " is-urgent" : "") + '" data-id="' + esc(deal.id) + '" data-status="' + (ended ? "closed" : "active") + '">' +
        '<div class="card-media" role="button" tabindex="0" data-action="detail" data-id="' + esc(deal.id) + '" aria-label="' + esc(deal.title) + ' 상세 보기">' +
          (deal.image ? '<img src="' + esc(deal.image) + '" alt="' + esc(deal.title) + ' 상품 이미지" loading="lazy" decoding="async" onerror="this.parentNode.classList.add(\'is-missing\')">' : "") +
          '<span class="tbadge num' + (ended ? " is-over" : "") + '" data-cd-deal="' + esc(deal.id) + '">' + esc(badge) + "</span>" +
          wishBtnHTML(deal) +
          (urgent ? '<span class="urgent-badge">마감 임박</span>' : "") +
        "</div>" +
        '<div class="card-body">' +
          '<span class="card-brand">' + esc(deal.seller) + "</span>" +
          '<h3 class="card-title" role="button" tabindex="0" data-action="detail" data-id="' + esc(deal.id) + '">' + esc(deal.title) + "</h3>" +
          '<div class="card-price">' +
            '<span class="pct num' + (pct > 0 ? "" : " is-zero") + '">' + pct + "%</span>" +
            '<span class="price num">' + fmtWon(deal.groupPrice) + "</span>" +
            (deal.onlinePrice > deal.groupPrice ? '<span class="was num">' + fmtWon(deal.onlinePrice) + "</span>" : "") +
          "</div>" +
          '<div class="card-chips">' + shipChipHTML(deal) + "</div>" +
          '<div class="card-spacer"></div>' +
          '<button type="button" class="add-btn' + (q > 0 && !ended ? " is-added" : "") + '" data-action="cart-add" data-id="' + esc(deal.id) +
          '" data-label="+ 담기" data-added="✓ 담김 ({n})"' + (ended ? " disabled" : "") + ">" + esc(label) + "</button>" +
        "</div>" +
      "</article>"
    );
  }

  function renderEmptyCopy() {
    var t = $("#empty-title"), s = $("#empty-sub");
    if (!t) return;
    var q = String(state.query || "").trim();
    if (q) {
      t.textContent = "‘" + q + "’ 검색 결과가 없어요.";
      s.textContent = "다른 검색어로 찾아보거나 필터를 풀어 보세요.";
    } else if (state.category === "wish") {
      t.textContent = "아직 찜한 공구가 없어요.";
      s.textContent = "공구 카드 오른쪽 위 ♥ 를 누르면 여기에 모아 볼 수 있어요.";
    } else if (state.category === "timedeal") {
      t.textContent = "지금은 24시간 안에 마감하는 타임딜이 없어요.";
      s.textContent = "전체 공구에서 마감 임박순으로 이어서 볼 수 있어요.";
    } else if (state.quick !== "all") {
      t.textContent = "조건에 맞는 공구가 없어요.";
      s.textContent = "다른 빠른 필터를 골라 보세요.";
    } else {
      t.textContent = "조건에 맞는 공구가 없어요.";
      s.textContent = "다른 카테고리나 검색어로 찾아보세요.";
    }
  }

  function updateMore(total, shown) {
    var mw = $("#more-wrap");
    var mb = $("#more-btn");
    if (!mw || !mb) return;
    if (total > shown) {
      mw.hidden = false;
      mb.disabled = false;
      mb.textContent = "더 보기 (남은 " + (total - shown) + "건)";
    } else {
      mw.hidden = true;
    }
  }

  function renderGrid() {
    var grid = $("#deal-grid");
    var empty = $("#empty-state");
    var rc = $("#result-count");
    if (!grid) return;
    if (state.loadError) {
      grid.innerHTML = '<div class="empty"><p class="empty-title">공구 데이터를 불러오지 못했어요.</p><p class="empty-sub">잠시 후 다시 시도해 주세요. (' + esc(state.loadError) + ")</p></div>";
      if (empty) empty.hidden = true;
      if (rc) rc.textContent = "";
      updateMore(0, 0);
      return;
    }
    if (!state.loaded) {
      grid.innerHTML = '<div class="empty"><p class="empty-sub">공구를 불러오는 중이에요…</p></div>';
      if (empty) empty.hidden = true;
      updateMore(0, 0);
      return;
    }
    var now = Date.now();
    var list = visibleDeals(now);
    var total = list.length;
    var shown = Math.min(total, state.limit);
    if (!total) {
      grid.innerHTML = "";
      renderEmptyCopy();
      if (empty) empty.hidden = false;
    } else {
      if (empty) empty.hidden = true;
      grid.innerHTML = gridHTML(list, shown, now);
    }
    updateMore(total, shown);
    if (rc) {
      var liveTd = state.deals.filter(function (d) { return isTimeDeal(d, now); }).length;
      var head = state.category === "all" && !state.query.trim() && state.quick === "all" ? "전체 공구" : (state.category === "wish" ? "찜한 공구" : "조건에 맞는 공구");
      rc.innerHTML = head + " <b>" + total + "</b>건 · 표시 <b>" + shown + "</b>건 · 지금 타임딜 <b>" + liveTd + "</b>건";
    }
  }

  /* v5 — 딜 카드 사이에 조용한 Editor's Pick 네이티브 카드 삽입 (12·24번째 카드 뒤, 찜 모아보기 제외) */
  function gridHTML(list, shown, now) {
    var parts = [];
    var usedPickId = null;
    for (var i = 0; i < shown; i++) {
      parts.push(cardHTML(list[i], now));
      var pos = i + 1;
      if (state.category !== "wish" && NATIVE_AFTER.indexOf(pos) >= 0) {
        var pk = pickForDeal(list[i], usedPickId);
        if (pk) {
          parts.push(nativeCardHTML(pk, pos));
          usedPickId = pk.id;
        }
      }
    }
    return parts.join("");
  }

  /* v4 — 헤더 배지: 지금 진행 중인 공구 건수 */
  function renderHeaderBadge() {
    var el = $("#hdr-live-count");
    if (!el || !state.loaded) return;
    var now = Date.now();
    var n = state.deals.filter(function (d) { return !isEnded(d, now); }).length;
    if (el.textContent !== String(n)) el.textContent = String(n);
  }

  /* ---------------- 렌더: 장바구니 UI ---------------- */
  function renderCartUI() {
    var count = cartCount();
    var hc = $("#header-cart-count");
    if (hc) hc.textContent = String(count);
    var bar = $("#cart-bar");
    if (!bar) return;
    if (!count) {
      bar.hidden = true;
      return;
    }
    var t = cartTotals();
    bar.hidden = false;
    var line = $("#cart-bar-text");
    var save = $("#cart-bar-saving");
    if (line) line.textContent = count + "개 담김 · 합계 " + fmtWon(t.total);
    if (save) save.textContent = t.saving > 0 ? fmtWon(t.saving) + " 절약 (" + t.pct + "%)" : "비교가와 같은 가격이에요";
  }

  function syncAddButtons() {
    var now = Date.now();
    $$('[data-action="cart-add"]').forEach(function (btn) {
      var id = btn.getAttribute("data-id");
      var d = findDeal(id);
      if (!d) return;
      var ended = isEnded(d, now);
      var q = cartQty(id);
      btn.disabled = ended;
      btn.classList.toggle("is-added", q > 0 && !ended);
      var base = btn.getAttribute("data-label") || "+ 담기";
      var tpl = btn.getAttribute("data-added") || "✓ 담김 ({n})";
      btn.textContent = labelFor(d, now, base, tpl);
    });
  }

  /* ---------------- 모달 ---------------- */
  function lockScroll() { document.body.classList.add("is-locked"); }
  function unlockScroll() { document.body.classList.remove("is-locked"); }

  function detailHTML(deal, now) {
    var ended = isEnded(deal, now);
    var pct = discountPct(deal);
    var saving = savingWon(deal);
    var q = cartQty(deal.id);
    var cmpUrl = deal.onlineUrl || deal.link || "";
    var outUrl = outboundUrl(deal);
    var aff = usesAffiliate(deal);
    var wished = isWished(deal.id);
    var addLabel = labelFor(deal, now, "+ 장바구니에 담기", "✓ 담김 ({n}) · 한 번 더 담기");
    var cd = ended ? "종료" : fmtRemain(remainMs(deal, now));
    return (
      '<div class="overlay" data-action="modal-backdrop">' +
        '<div class="modal detail-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
          '<button type="button" class="modal-close" data-action="modal-close" aria-label="닫기">✕</button>' +
          '<div class="detail-grid">' +
            '<div class="detail-media">' +
              (deal.image ? '<img src="' + esc(deal.image) + '" alt="' + esc(deal.title) + ' 상품 이미지">' : "") +
              (saving >= 5000 ? '<span class="pick-savings num">−' + esc(fmtWon(saving)) + " 아낌</span>" : "") +
            "</div>" +
            '<div class="detail-body">' +
              '<p class="detail-kicker">' + esc(deal.category) + " · " + esc(deal.seller) + "</p>" +
              '<h2 class="detail-title" id="modal-title">' + esc(deal.title) + "</h2>" +
              (deal.summary ? '<p class="detail-summary">' + esc(deal.summary) + "</p>" : "") +
              '<div class="detail-pricebox">' +
                '<div class="detail-big">' +
                  (pct > 0 ? '<span class="pct num">' + pct + "%</span>" : "") +
                  '<span class="price num">' + fmtWon(deal.groupPrice) + "</span>" +
                  (deal.onlinePrice > deal.groupPrice ? '<span class="was num">' + fmtWon(deal.onlinePrice) + "</span>" : "") +
                "</div>" +
                '<div class="detail-chips">' + shipChipHTML(deal) +
                  (saving > 0
                    ? '<span class="save-chip num">비교가 대비 ' + esc(fmtWon(saving)) + " (" + pct + "%) 저렴</span>"
                    : '<span class="save-chip">비교가와 같은 가격</span>') +
                "</div>" +
              "</div>" +
              '<div class="detail-cd' + (ended ? " is-over" : "") + '"><span>' + (ended ? "마감된 공구예요" : "마감까지") +
                '</span><b class="num" data-cd-only="' + esc(deal.id) + '">' + esc(cd) + "</b></div>" +
              '<div class="detail-actions">' +
                '<button type="button" class="add-btn btn btn-dark btn-grow' + (q > 0 && !ended ? " is-added" : "") + '" data-action="cart-add" data-id="' + esc(deal.id) +
                '" data-label="+ 장바구니에 담기" data-added="✓ 담김 ({n}) · 한 번 더 담기"' + (ended ? " disabled" : "") + ">" + esc(addLabel) + "</button>" +
                '<div class="detail-alt">' +
                  (outUrl ? '<a class="btn btn-light shop-link" href="' + esc(outUrl) + '" target="_blank" rel="' + (aff ? "sponsored noopener noreferrer nofollow" : "noopener noreferrer nofollow") + '">' + (aff ? "제휴 · " : "") + "판매처에서 보기 ↗</a>" : "") +
                  (cmpUrl ? '<a class="btn btn-light" href="' + esc(cmpUrl) + '" target="_blank" rel="noopener noreferrer nofollow">비교가 확인 ↗</a>' : "") +
                  '<button type="button" class="btn btn-light" data-action="copy-link" data-id="' + esc(deal.id) + '">🔗 링크 복사</button>' +
                "</div>" +
                '<div class="detail-alt2">' +
                  '<button type="button" class="btn btn-light wish-toggle-btn' + (wished ? " is-on" : "") + '" data-action="wish-toggle" data-wish-style="modal" data-id="' + esc(deal.id) + '" aria-pressed="' + (wished ? "true" : "false") + '">' + (wished ? "♥ 찜함" : "♡ 찜하기") + "</button>" +
                  '<button type="button" class="btn btn-light share-btn" data-action="share-copy" data-id="' + esc(deal.id) + '">공유 문구 복사</button>' +
                "</div>" +
              "</div>" +
              (aff ? '<p class="aff-note">이 링크는 대가성 제휴(어필리에이트) 링크예요. 이 링크를 통해 구매하시면 운영자가 일정 수수료를 받을 수 있으며, 구매 가격에는 영향이 없어요.</p>' : "") +
              '<p class="detail-note">가격·마감 시각은 2027-01-02 07시 55분 확인 기준이에요. 구매 전 판매처에서 다시 확인해 주세요.</p>' +
              detailMatchHTML(deal) +
            "</div>" +
          "</div>" +
        "</div>" +
      "</div>"
    );
  }

  function cartLineHTML(l, now) {
    var d = l.deal;
    var ended = isEnded(d, now);
    return (
      '<li class="cart-line" data-id="' + esc(d.id) + '">' +
        '<div class="cart-thumb">' + (d.image ? '<img src="' + esc(d.image) + '" alt="' + esc(d.title) + '">' : "") + "</div>" +
        '<div class="cart-line-main">' +
          '<p class="cart-line-title">' + esc(d.title) + (ended ? ' <span style="color:var(--mute);font-weight:500;">(종료)</span>' : "") + "</p>" +
          '<div class="cart-line-price num">' + fmtWon(l.total) + (l.onlineTotal > l.total ? '<span class="was">' + fmtWon(l.onlineTotal) + "</span>" : "") + "</div>" +
          (l.saving > 0 ? '<div class="cart-line-save num">' + fmtWon(l.saving) + " 절약</div>" : "") +
          '<div class="cart-line-ctl">' +
            '<div class="stepper"><button type="button" data-action="cart-dec" data-id="' + esc(d.id) + '" aria-label="수량 줄이기">−</button>' +
              '<span class="qty num">' + l.qty + "</span>" +
              '<button type="button" data-action="cart-inc" data-id="' + esc(d.id) + '" aria-label="수량 늘리기">+</button></div>' +
            '<button type="button" class="line-remove" data-action="cart-remove" data-id="' + esc(d.id) + '">삭제</button>' +
          "</div></div></li>"
    );
  }

  /* 장바구니 드로어 — 다른 카테고리 추천 2건 (함께 담기) */
  function recCandidates() {
    var now = Date.now();
    var cats = {};
    Object.keys(state.cart).forEach(function (id) {
      var d = findDeal(id);
      if (d) cats[d.category] = true;
    });
    var live = state.deals.filter(function (d) { return !isEnded(d, now) && !cartQty(d.id); });
    var other = live.filter(function (d) { return !cats[d.category]; });
    var pool = other.length ? other : live;
    return pool.slice().sort(function (a, b) {
      return discountPct(b) - discountPct(a) || savingWon(b) - savingWon(a);
    }).slice(0, 2);
  }

  function recsHTML() {
    var recs = recCandidates();
    if (!recs.length) return "";
    var isEmpty = cartCount() === 0;
    return (
      '<div class="recs">' +
        '<div class="recs-head"><h3>' + (isEmpty ? "지금 눈에 띄는 공구" : "함께 담기") + "</h3><span>" +
          (isEmpty ? "할인율 높은 공구 2건" : "다른 카테고리에서 고른 2건") + "</span></div>" +
        recs.map(function (d) {
          var pct = discountPct(d);
          return (
            '<div class="rec-card" data-rec-id="' + esc(d.id) + '">' +
              '<div class="rec-thumb">' + (d.image ? '<img src="' + esc(d.image) + '" alt="" loading="lazy">' : "") + "</div>" +
              '<div class="rec-main">' +
                '<p class="rec-name">' + esc(d.title) + "</p>" +
                '<p class="rec-price num">' + (pct > 0 ? '<span class="pct">' + pct + "%</span>" : "") + "<b>" + fmtWon(d.groupPrice) + "</b>" +
                  (d.onlinePrice > d.groupPrice ? "<s>" + fmtWon(d.onlinePrice) + "</s>" : "") + "</p>" +
              "</div>" +
              '<button type="button" class="rec-add" data-action="cart-add" data-id="' + esc(d.id) + '" aria-label="' + esc(d.title) + ' 담기">+ 담기</button>' +
            "</div>"
          );
        }).join("") +
      "</div>"
    );
  }

  function cartModalHTML() {
    var now = Date.now();
    var lines = cartLines();
    var t = cartTotals();
    var count = cartCount();
    var body;
    if (!lines.length) {
      body = '<div class="cart-empty"><b>장바구니가 비어 있어요.</b>마음에 드는 공구를 담아 보세요.</div>';
    } else {
      body =
        '<ul class="cart-list">' + lines.map(function (l) { return cartLineHTML(l, now); }).join("") + "</ul>" +
        '<div class="cart-sum">' +
          '<div class="row"><span>공구가 합계</span><b>' + fmtWon(t.total) + "</b></div>" +
          '<div class="row"><span>온라인 비교가 합계</span><b>' + fmtWon(t.onlineTotal) + "</b></div>" +
          '<div class="row save"><span>절약액 (' + t.pct + "%)</span><b>" + fmtWon(t.saving) + "</b></div>" +
        "</div>" +
        (state.cartClearConfirm
          ? '<div class="cart-clear-confirm"><span>장바구니를 모두 비울까요?</span><span class="btns">' +
            '<button type="button" class="yes" data-action="cart-clear-yes">비우기</button>' +
            '<button type="button" class="no" data-action="cart-clear-no">취소</button></span></div>'
          : "") +
        '<div class="cart-foot">' +
          '<button type="button" class="btn btn-light btn-grow" data-action="cart-clear-ask">전체 비우기</button>' +
          '<button type="button" class="btn btn-dark btn-grow" data-action="modal-close">쇼핑 계속하기</button>' +
        "</div>";
    }
    return (
      '<div class="overlay" data-action="modal-backdrop">' +
        '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="cart-title">' +
          '<button type="button" class="modal-close" data-action="modal-close" aria-label="닫기">✕</button>' +
          '<div class="cart-head"><h2 id="cart-title">장바구니</h2>' +
            "<p>" + (count ? "총 " + count + "개 · 비교가 대비 " + fmtWon(t.saving) + " 절약 (" + t.pct + "%)" : "담긴 상품이 없어요") + "</p></div>" +
          body +
          recsHTML() +
        "</div></div>"
    );
  }

  function renderModal() {
    var root = $("#modal-root");
    if (!root) return;
    if (!state.modal) { root.innerHTML = ""; return; }
    var now = Date.now();
    if (state.modal.type === "cart") {
      root.innerHTML = cartModalHTML();
    } else if (state.modal.type === "detail") {
      var d = findDeal(state.modal.id);
      if (!d) { state.modal = null; root.innerHTML = ""; unlockScroll(); return; }
      root.innerHTML = detailHTML(d, now);
    }
  }

  function focusModalClose() {
    var btn = $("#modal-root .modal-close");
    if (btn) btn.focus({ preventScroll: true });
  }

  function setDealHash(id) {
    try { history.replaceState(null, "", location.pathname + location.search + "#deal=" + id); } catch (e) { /* ignore */ }
  }
  function clearDealHash() {
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* ignore */ }
  }
  function hashDealId() {
    var m = String(location.hash || "").match(/^#deal=([A-Za-z0-9_-]+)/);
    return m ? m[1] : null;
  }

  function openDetail(id) {
    var d = findDeal(id);
    if (!d) return;
    state.lastFocus = document.activeElement;
    state.modal = { type: "detail", id: id };
    lockScroll();
    renderModal();
    focusModalClose();
    addRecent(id);
    setDealHash(id);
  }

  function openCart() {
    state.lastFocus = document.activeElement;
    state.modal = { type: "cart" };
    state.cartClearConfirm = false;
    lockScroll();
    renderModal();
    focusModalClose();
  }

  function closeModal() {
    if (!state.modal) return;
    var wasDetail = state.modal.type === "detail";
    state.modal = null;
    state.cartClearConfirm = false;
    unlockScroll();
    renderModal();
    if (wasDetail) clearDealHash();
    if (state.lastFocus && state.lastFocus.focus) {
      try { state.lastFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  }

  /* ---------------- 클립보드 · 링크 복사 ---------------- */
  function legacyCopy(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed"; ta.style.top = "0"; ta.style.left = "0"; ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }

  function copyDealLink(id) {
    var d = findDeal(id);
    if (!d) return;
    var url = String(location.href).split("#")[0] + "#deal=" + id;
    copyText(url).then(function (ok) {
      toast(ok ? "링크를 복사했어요" : "링크를 복사하지 못했어요");
    });
  }

  /* ---------------- 장바구니 동작 ---------------- */
  function afterCartChange() {
    saveCart();
    syncAddButtons();
    renderCartUI();
    if (state.modal) renderModal();
  }

  function cartAdd(id) {
    var d = findDeal(id);
    if (!d) return;
    if (isEnded(d, Date.now())) { toast("마감된 공구예요"); return; }
    var cur = cartQty(id);
    state.cart[id] = Math.min(CART_MAX, cur + 1);
    afterCartChange();
    toast(cur > 0 ? "수량을 " + state.cart[id] + "개로 늘렸어요" : "장바구니에 담았어요");
  }

  function cartInc(id) {
    if (!findDeal(id)) return;
    state.cart[id] = Math.min(CART_MAX, cartQty(id) + 1);
    afterCartChange();
  }

  function cartDec(id) {
    var cur = cartQty(id);
    if (cur <= 1) {
      delete state.cart[id];
      state.cartClearConfirm = false;
      afterCartChange();
      toast("장바구니에서 뺐어요");
      return;
    }
    state.cart[id] = cur - 1;
    afterCartChange();
  }

  function cartRemove(id) {
    delete state.cart[id];
    state.cartClearConfirm = false;
    afterCartChange();
    toast("장바구니에서 뺐어요");
  }

  function cartClearYes() {
    state.cart = {};
    state.cartClearConfirm = false;
    afterCartChange();
    toast("장바구니를 비웠어요");
  }

  /* ---------------- 내 기록 지우기 ---------------- */
  function clearLocal() {
    try {
      var keys = [];
      for (var i = 0; i < window.localStorage.length; i++) {
        var k = window.localStorage.key(i);
        if (k && k.indexOf("gonggu-moamoa.") === 0) keys.push(k);
      }
      keys.forEach(function (k) { window.localStorage.removeItem(k); });
    } catch (e) { /* ignore */ }
    state.cart = {};
    state.recent = [];
    state.wish = [];
    if (state.category === "wish") state.category = "all";
    renderCartUI();
    syncAddButtons();
    syncWishButtons();
    renderTabs();
    renderQuickChips();
    renderRecent();
    renderGrid();
    if (state.modal) renderModal();
    toast("이 브라우저에 저장된 기록을 지웠어요");
  }

  /* ---------------- 스티키 미니 바 ---------------- */
  function onScroll() {
    var hdr = $("#hdr");
    if (!hdr) return;
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    hdr.classList.toggle("is-scrolled", y > 40);
  }

  /* ---------------- 1초 타이머 ---------------- */
  function soonestLive(now) {
    var live = state.deals.filter(function (d) { return !isEnded(d, now); });
    if (!live.length) return null;
    live.sort(function (a, b) { return endsMs(a) - endsMs(b); });
    return live[0];
  }

  function endedSignature(now) {
    return state.deals.map(function (d) {
      if (isEnded(d, now)) return "1";
      return state.category === "wish" && remainMs(d, now) <= URGENT_MS ? "2" : "0";
    }).join("");
  }

  function tick() {
    if (!state.loaded) return;
    var now = Date.now();

    /* TODAY'S PICK 대형 타이머 */
    var pc = $("#pick-clock");
    if (pc) {
      var pk = pickDeal(now);
      if (pk) {
        var pms = remainMs(pk, now);
        var pt = pms <= 0 ? "종료" : fmtRemain(pms);
        if (pc.textContent !== pt) pc.textContent = pt;
        pc.classList.toggle("is-over", pms <= 0);
      }
    }

    /* 스티키 미니 바 — 실시간 최저 마감 시계 */
    var mc = $("#mini-clock-val");
    if (mc) {
      var first = soonestLive(now);
      var mt = first ? fmtRemain(remainMs(first, now)) : "—";
      if (mc.textContent !== mt) mc.textContent = mt;
    }

    $$("[data-cd-deal]").forEach(function (el) {
      var d = findDeal(el.getAttribute("data-cd-deal"));
      if (!d) return;
      var txt = badgeText(d, now);
      if (el.textContent !== txt) el.textContent = txt;
      if (el.classList.contains("tbadge")) el.classList.toggle("is-over", isEnded(d, now));
    });

    $$("[data-cd-only]").forEach(function (el) {
      var d = findDeal(el.getAttribute("data-cd-only"));
      if (!d) return;
      var ended = isEnded(d, now);
      var txt = ended ? "종료" : fmtRemain(remainMs(d, now));
      if (el.textContent !== txt) el.textContent = txt;
      el.classList.toggle("is-over", ended);
    });

    /* 오늘의 3줄 브리핑 — 1초마다 값이 바뀔 때만 갱신 */
    renderBrief(now);

    /* 마감 시각이 지나면 카드 상태(종료)를 다시 그립니다 (찜 모아보기의 '마감 임박' 전환 포함) */
    var sig = endedSignature(now);
    if (sig !== state.endedSig) {
      state.endedSig = sig;
      renderTabs();
      renderQuickChips();
      renderHero();
      renderGrid();
      syncAddButtons();
      syncWishButtons();
      renderRecent();
      renderHeaderBadge();
      if (state.modal) renderModal();
    }
  }

  /* ---------------- 데이터 로드 ---------------- */
  function applyDeals(list) {
    state.deals = G.normalizeDealList(list);
    state.loaded = true;
    state.loadError = null;
    loadCart();
    loadRecent();
    loadWish();
    state.endedSig = endedSignature(Date.now());
    renderTabs();
    renderQuickChips();
    renderHero();
    renderGrid();
    renderRecent();
    renderCartUI();
    renderHeaderBadge();
    applyAffiliateDisclosure();
    renderBrief();
    syncWishButtons();
    tick();
    var hd = hashDealId();
    if (hd && findDeal(hd)) openDetail(hd);
  }

  function loadDeals() {
    if (window.GONGGU_INITIAL_DEALS) {
      var pre = window.GONGGU_INITIAL_DEALS;
      var preList = Array.isArray(pre) ? pre : pre && Array.isArray(pre.deals) ? pre.deals : null;
      if (preList) { applyDeals(preList); return; }
    }
    fetch(CFG.dataUrl, { cache: "no-store" })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (json) {
        var list = Array.isArray(json) ? json : json && Array.isArray(json.deals) ? json.deals : [];
        applyDeals(list);
      })
      .catch(function (err) {
        state.loadError = String((err && err.message) || err || "알 수 없음");
        renderGrid();
      });
  }

  /* ---------------- 이벤트 ---------------- */
  function setCategory(cat) {
    state.category = cat;
    state.limit = PAGE_SIZE;
    renderTabs();
    renderQuickChips();
    renderGrid();
    var sec = $("#deals");
    if (sec && sec.scrollIntoView) {
      try { sec.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) { /* ignore */ }
    }
  }

  function setQuick(q) {
    state.quick = state.quick === q && q !== "all" ? "all" : q;
    state.limit = PAGE_SIZE;
    renderTabs();
    renderQuickChips();
    renderGrid();
  }

  function resetFilters() {
    state.category = "all";
    state.quick = "all";
    state.query = "";
    state.limit = PAGE_SIZE;
    var inp = $("#search-input");
    if (inp) inp.value = "";
    renderTabs();
    renderQuickChips();
    renderGrid();
  }

  function handleClick(e) {
    var t = e.target;
    var el = t && t.closest ? t.closest("[data-action]") : null;
    if (!el) return;
    var action = el.getAttribute("data-action");
    var id = el.getAttribute("data-id");
    switch (action) {
      case "set-category":
        setCategory(el.getAttribute("data-value"));
        break;
      case "set-quick":
        setQuick(el.getAttribute("data-value"));
        break;
      case "detail":
        openDetail(id);
        break;
      case "cart-add":
        e.preventDefault();
        cartAdd(id);
        break;
      case "cart-open":
        openCart();
        break;
      case "modal-close":
        closeModal();
        break;
      case "modal-backdrop":
        if (t === el) closeModal();
        break;
      case "cart-inc":
        cartInc(id);
        break;
      case "cart-dec":
        cartDec(id);
        break;
      case "cart-remove":
        cartRemove(id);
        break;
      case "cart-clear-ask":
        state.cartClearConfirm = true;
        if (state.modal) renderModal();
        break;
      case "cart-clear-yes":
        cartClearYes();
        break;
      case "cart-clear-no":
        state.cartClearConfirm = false;
        if (state.modal) renderModal();
        break;
      case "clear-local":
        clearLocal();
        break;
      case "recent-clear":
        clearRecent();
        break;
      case "copy-link":
        copyDealLink(id);
        break;
      case "hero-all-timedeal":
        setCategory("timedeal");
        break;
      case "load-more": {
        var gEl = $("#deal-grid");
        var before = gEl ? gEl.querySelectorAll(".card").length : 0;
        state.limit += PAGE_SIZE;
        renderGrid();
        var after = gEl ? gEl.querySelectorAll(".card").length : 0;
        toast((after - before) + "건을 더 불러왔어요");
        break;
      }
      case "share-copy":
        copyShareText(id);
        break;
      case "share-close":
        removeShareFallback();
        break;
      case "wish-toggle":
        e.preventDefault();
        toggleWish(id);
        break;
      case "mini-clock": {
        var first = soonestLive(Date.now());
        if (first) openDetail(first.id);
        break;
      }
      case "reset-filters":
        resetFilters();
        break;
      default:
        break;
    }
  }

  function handleKeydown(e) {
    if (e.key === "Escape" && state.modal) {
      closeModal();
      return;
    }
    if ((e.key === "Enter" || e.key === " ") && e.target && e.target.getAttribute) {
      var tag = e.target.tagName;
      if (tag === "BUTTON" || tag === "A" || tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      var act = e.target.getAttribute("data-action");
      if (act === "detail" || (e.target.classList && e.target.classList.contains("card-media"))) {
        e.preventDefault();
        openDetail(e.target.getAttribute("data-id"));
      }
    }
  }

  function init() {
    document.addEventListener("click", handleClick);
    document.addEventListener("keydown", handleKeydown);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("hashchange", function () {
      var hd = hashDealId();
      if (hd) {
        if (!state.modal || state.modal.type !== "detail" || state.modal.id !== hd) openDetail(hd);
      } else if (state.modal && state.modal.type === "detail") {
        closeModal();
      }
    });

    var search = $("#search-input");
    if (search) {
      search.addEventListener("input", function () {
        state.query = search.value || "";
        state.limit = PAGE_SIZE;
        renderTabs();
        renderQuickChips();
        renderGrid();
      });
    }
    var sort = $("#sort-select");
    if (sort) {
      sort.value = state.sort;
      sort.addEventListener("change", function () {
        state.sort = sort.value;
        state.limit = PAGE_SIZE;
        renderGrid();
      });
    }
    renderCartUI();
    onScroll();
    loadDeals();
    window.setInterval(tick, 1000);
  }

  /* v5 — 외부/검수용 읽기 전용 훅 (단위 검사용, 상태를 바꾸는 함수는 노출하지 않음) */
  window.GongguV5 = {
    outboundUrl: outboundUrl,
    usesAffiliate: usesAffiliate,
    anyAffiliate: anyAffiliate,
    pickForDeal: function (id, excludeId) {
      var d = findDeal(id);
      var p = d ? pickForDeal(d, excludeId) : null;
      return p ? p.id : null;
    },
    shareText: function (id) {
      var d = findDeal(id);
      return d ? shareText(d) : "";
    },
    isWished: isWished,
    wishCount: wishCount
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
