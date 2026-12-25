# 공구 모아모아 — GitHub Pages 배포 안내

이 폴더는 **공구 모아모아 v5 공개 웹판**입니다. 정적 파일만으로 동작하며(서버·빌드 불필요) 아래 3단계로 공개합니다.

## 1단계 — 저장소 만들기

GitHub `@yunkyo93` 계정으로 **`gonggu-moamoa`** 이름의 **Public** 저장소를 만듭니다.
(README·.gitignore·License 추가는 모두 체크 해제 — 이 폴더 내용만 올라가게)

## 2단계 — 이 폴더 올리기

이 폴더에서 아래 명령을 순서대로 실행합니다.

```bash
git init -b main
git add .
git commit -m "공구 모아모아 v5 공개 웹판"
git remote add origin https://github.com/yunkyo93/gonggu-moamoa.git
git push -u origin main
```

## 3단계 — GitHub Pages 켜기

저장소 **Settings → Pages → Build and deployment**
- Source: `Deploy from a branch`
- Branch: `main` / 폴더 `/(root)` → **Save**

1~2분 뒤 아래 주소에서 열립니다.

- https://yunkyo93.github.io/gonggu-moamoa/

## 배포 뒤 확인할 것

1. PC·휴대폰에서 위 주소를 열어 첫 화면 24건과 `더 보기`가 보이는지
2. `TODAY'S PICK`, `오늘의 3줄 브리핑`, 찜 `♥` 탭, 장바구니 담기, 상세 창 `판매처에서 보기`가 동작하는지
3. `에디터 추천` 8종 카드가 보이고 클릭 시 새 탭으로 해당 판매처가 열리는지
4. 브라우저 개발자 도구 콘솔에 빨간 오류가 없는지
5. `https://` 자물쇠가 붙어 있는지 (Pages 기본 제공)

## 파일 구성

| 파일 | 역할 |
| --- | --- |
| `index.html` | 페이지 본문 (정적 상대경로만 사용) |
| `assets/app-v5.js` | 메인 로직 (필터·정렬·검색·장바구니·찜·상세·공유) |
| `assets/style-v5.css` | 스타일 |
| `assets/common.js` · `assets/config.js` | 공용 유틸·사이트 설정 |
| `assets/picks-data.js` · `assets/picks/*.jpg` | 에디터 추천 8종 데이터·이미지 |
| `assets/images/deal-001.jpg ~ deal-100.jpg` | 공구 이미지 100장 |
| `data/deals.json` | 공구 데이터 100건 (`affiliateUrl` 슬롯 포함, 현재 전부 빈 값) |
| `.nojekyll` | GitHub Pages에서 Jekyll 처리 생략 |

## 참고

- 모든 링크·이미지는 상대경로 또는 `https://`만 사용합니다. `file://`로 열면 데이터를 못 불러오니, 로컬 확인은 `python3 -m http.server 8000` 같은 간단한 정적 서버로 하세요.
- 제휴(대가성) 링크를 붙이려면 `data/deals.json`의 해당 공구에 `affiliateUrl`(`https://`)과 `affiliateNetwork`을 채우면, 페이지 하단 대가성 고지와 상세 창의 `제휴` 표시가 자동으로 켜집니다.
- 문의 창구를 띄우려면 `assets/config.js`의 `contactUrl`·`contactValue`를 채우세요.
- `README_DEPLOY.md`는 사이트 동작에 쓰이지 않는 안내 문서입니다. 공개 저장소에 안내문을 남기지 않으려면 push 전에 지우거나 `.gitignore`에 한 줄로 추가하세요.
- 커스텀 도메인을 붙이려면 Settings → Pages → Custom domain 에서 입력합니다. (DNS 설정은 도메인 제공처에서)
