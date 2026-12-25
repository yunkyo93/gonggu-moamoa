/* =========================================================
 * 공구 모아모아 — 사이트 설정
 * 배포 전에 이 파일의 값만 바꾸면 사이트 전체에 반영됩니다.
 * 개인 이메일·실명·전화번호는 넣지 마세요. (공개 저장소에 그대로 올라갑니다)
 * ========================================================= */
(function () {
  "use strict";

  window.GONGGU_CONFIG = {
    /* 브랜드 */
    siteName: "공구 모아모아",
    siteBadge: "베타",
    siteTagline: "인스타 · 유튜브 · 블로그 · 카페 공동구매 통합",
    siteDescription:
      "공동구매(공구) 가격을 제보 시점의 온라인 판매가와 나란히 놓고 차이를 계산해 주는 정보 비교 서비스",

    /* 문의 채널 — 정식 오픈 시 공식 이메일 주소 또는 문의 폼 URL로 바꾸세요.
     * contactUrl 을 비워 두면 글자만 표시하고, 채우면 링크로 연결됩니다. */
    contactLabel: "문의 채널",
    contactValue: "준비 중 (추후 공식 이메일/폼 연결)",
    contactUrl: "",

    /* 데이터·경로 */
    dataUrl: "data/deals.json",
    homePath: "index.html",

    /* 판정 기준 */
    thresholds: {
      cheaperPercent: 5 // 공구가가 비교가보다 이 비율 이상 낮으면 "공구가 더 저렴"
    },

    /* 동작 설정 */
    reportLimit: 3, // 품절·오류 신고 최대 접수 건수
    pageSize: 8, // "더 보기" 한 번에 추가로 보여 줄 카드 수
    feedPageSize: 6, // 피드 기본 표시 개수
    storagePrefix: "gonggu-moamoa.v1", // localStorage 키 앞머리

    /* 카테고리 (data/deals.json 의 category 값과 같아야 합니다) */
    categories: [
      { name: "육아·키즈", emoji: "🧸" },
      { name: "식품·간편식", emoji: "🍲" },
      { name: "살림·주방", emoji: "🧺" },
      { name: "뷰티·패션", emoji: "🧴" },
      { name: "어른·건강", emoji: "🌿" },
      { name: "리빙·가전", emoji: "🔌" }
    ]
  };
})();
