/* =========================================================
 * 공구 모아모아 — 공용 유틸리티
 * 외부 라이브러리 없이 순수 브라우저 JS만 사용합니다.
 * ========================================================= */
(function () {
  "use strict";

  var CFG = window.GONGGU_CONFIG;
  var CATEGORY_META = {};
  CFG.categories.forEach(function (c) {
    CATEGORY_META[c.name] = { name: c.name, emoji: c.emoji };
  });

  var STATUS_META = {
    active: { label: "진행 중", cls: "st-active" },
    today: { label: "오늘 마감", cls: "st-today" },
    upcoming: { label: "오픈 예정", cls: "st-upcoming" },
    closed: { label: "마감", cls: "st-closed" },
    soldout: { label: "품절", cls: "st-soldout" }
  };

  function pad2(n) {
    return n < 10 ? "0" + n : "" + n;
  }

  function ymd(d) {
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function todayStr() {
    return ymd(new Date());
  }

  function addDays(dateStr, days) {
    var p = (dateStr || todayStr()).split("-");
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    d.setDate(d.getDate() + days);
    return ymd(d);
  }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function toNumber(value) {
    var n = Number(value);
    return isFinite(n) ? n : 0;
  }

  function fmtWon(value) {
    return Math.round(toNumber(value)).toLocaleString("ko-KR") + "원";
  }

  function fmtMd(dateStr) {
    if (!dateStr) return "";
    var p = String(dateStr).split("-");
    if (p.length < 3) return String(dateStr);
    return Number(p[1]) + "." + Number(p[2]);
  }

  function fmtPeriod(deal) {
    if (deal.startDate && deal.endDate && deal.startDate !== deal.endDate) {
      return fmtMd(deal.startDate) + " ~ " + fmtMd(deal.endDate);
    }
    if (deal.endDate) return fmtMd(deal.endDate);
    if (deal.startDate) return fmtMd(deal.startDate);
    return "기간 미정";
  }

  function categoryMeta(name) {
    return CATEGORY_META[name] || { name: name || "기타", emoji: "🏷️" };
  }

  function statusMeta(key) {
    return STATUS_META[key] || STATUS_META.closed;
  }

  /* 저장된 status + 날짜를 합쳐 "지금 눈에 보여야 할 상태"를 계산 */
  function effectiveStatus(deal, today) {
    today = today || todayStr();
    if (deal.status === "soldout") return "soldout";
    if (deal.status === "closed") return "closed";

    if (deal.status === "upcoming") {
      if (deal.startDate && today >= deal.startDate) {
        if (deal.endDate && today > deal.endDate) return "closed";
        if (deal.endDate && today === deal.endDate) return "today";
        return "active";
      }
      return "upcoming";
    }

    /* active */
    if (deal.endDate && today > deal.endDate) return "closed";
    if (deal.endDate && today === deal.endDate) return "today";
    return "active";
  }

  function isLive(statusKey) {
    return statusKey === "active" || statusKey === "today";
  }

  /* 가격 비교 계산: 공구가 vs 온라인 비교가 */
  function priceInfo(deal) {
    var group = toNumber(deal.groupPrice);
    var online = toNumber(deal.onlinePrice);
    var diff = online - group; // 양수 = 공구가가 더 저렴
    var pct = online > 0 ? (diff / online) * 100 : 0;
    var verdict;
    if (diff > 0 && pct >= CFG.thresholds.cheaperPercent) verdict = "cheaper";
    else if (diff < 0) verdict = "online";
    else verdict = "similar";
    return {
      group: group,
      online: online,
      diff: diff,
      pct: pct,
      absPct: Math.abs(pct),
      verdict: verdict
    };
  }

  function verdictMeta(verdict) {
    if (verdict === "cheaper") return { pill: "공구가 더 저렴", cls: "v-cheaper" };
    if (verdict === "online") return { pill: "온라인 비교가가 더 저렴", cls: "v-online" };
    return { pill: "비슷해요", cls: "v-similar" };
  }

  function verdictDetail(pi) {
    if (pi.verdict === "cheaper") {
      return "온라인보다 " + fmtWon(pi.diff) + " (" + Math.round(pi.pct) + "%) 저렴";
    }
    if (pi.verdict === "online") {
      return "비교가가 " + fmtWon(-pi.diff) + " (" + Math.round(pi.absPct) + "%) 더 저렴";
    }
    if (pi.diff > 0) {
      return "비교가와 " + pi.pct.toFixed(1) + "% 차이 · " + CFG.thresholds.cheaperPercent + "% 미만";
    }
    return "비교가와 같은 가격";
  }

  /* localStorage — 시크릿 모드 등 저장이 막혀도 앱이 죽지 않게 try/catch */
  function storageGet(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      if (raw == null) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function storageSet(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function storageRemove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch (e) {
      /* ignore */
    }
  }

  /* 배송비 무료 여부: 명시 필드(freeShipping) 우선, 없으면 summary 문구로 추정 */
  function inferFreeShipping(raw) {
    if (typeof raw.freeShipping === "boolean") return raw.freeShipping;
    if (raw.freeShipping === "true") return true;
    if (raw.freeShipping === "false") return false;
    var sm = String(raw.summary || "");
    return /무료배송/.test(sm) && !/별도/.test(sm);
  }

  /* 어떤 JSON에서 읽어도 앱이 견디도록 필드 기본값을 채움 */
  function normalizeDeal(raw) {
    raw = raw || {};
    var votes = raw.votes || {};
    var status = ["active", "upcoming", "closed", "soldout"].indexOf(raw.status) >= 0 ? raw.status : "active";
    return {
      id: String(raw.id || "deal-" + Math.random().toString(36).slice(2, 7)),
      title: String(raw.title || "이름 없는 공구"),
      category: String(raw.category || CFG.categories[0].name),
      seller: String(raw.seller || "판매처 미기재"),
      summary: String(raw.summary || ""),
      groupPrice: Math.max(0, Math.round(toNumber(raw.groupPrice))),
      onlinePrice: Math.max(0, Math.round(toNumber(raw.onlinePrice))),
      listPrice: raw.listPrice == null || raw.listPrice === "" ? null : Math.max(0, Math.round(toNumber(raw.listPrice))),
      status: status,
      startDate: String(raw.startDate || ""),
      endDate: String(raw.endDate || ""),
      endsAt: String(raw.endsAt || ""),
      link: String(raw.link || ""),
      affiliateUrl: String(raw.affiliateUrl || ""),
      affiliateNetwork: String(raw.affiliateNetwork || ""),
      onlineUrl: String(raw.onlineUrl || ""),
      compareDate: String(raw.compareDate || ""),
      image: String(raw.image || ""),
      freeShipping: inferFreeShipping(raw),
      pick: raw.pick === true || raw.pick === "true",
      tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
      votes: {
        good: Math.max(0, Math.round(toNumber(votes.good))),
        meh: Math.max(0, Math.round(toNumber(votes.meh)))
      },
      reports: Math.max(0, Math.round(toNumber(raw.reports))),
      isSample: raw.isSample !== false,
      source: raw.source ? String(raw.source) : "seed",
      createdAt: String(raw.createdAt || new Date().toISOString()),
      updatedAt: raw.updatedAt ? String(raw.updatedAt) : ""
    };
  }

  function normalizeDealList(list) {
    if (!Array.isArray(list)) return [];
    return list.map(normalizeDeal);
  }

  /* 파일 저장(다운로드) */
  function downloadJSON(filename, data) {
    var text = typeof data === "string" ? data : JSON.stringify(data, null, 2);
    var blob = new Blob([text + "\n"], { type: "application/json;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1500);
  }

  window.Gonggu = {
    CATEGORY_NAMES: CFG.categories.map(function (c) {
      return c.name;
    }),
    categoryMeta: categoryMeta,
    statusMeta: statusMeta,
    effectiveStatus: effectiveStatus,
    isLive: isLive,
    priceInfo: priceInfo,
    verdictMeta: verdictMeta,
    verdictDetail: verdictDetail,
    todayStr: todayStr,
    addDays: addDays,
    fmtWon: fmtWon,
    fmtMd: fmtMd,
    fmtPeriod: fmtPeriod,
    esc: esc,
    toNumber: toNumber,
    storageGet: storageGet,
    storageSet: storageSet,
    storageRemove: storageRemove,
    normalizeDeal: normalizeDeal,
    normalizeDealList: normalizeDealList,
    downloadJSON: downloadJSON
  };
})();
