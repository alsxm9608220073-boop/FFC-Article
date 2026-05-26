# 🏥 日本 健康機能食品 モニター v2 — 배포 가이드

## ✅ 이번 버전에서 바뀐 것

**이전 버전 문제**: Claude AI가 URL을 임의로 생성 → 기사 페이지 없음 (404)
**해결 방법**: 실제 공식 RSS 피드에서 URL을 직접 수집 → URL은 100% 실재하는 기사

### 데이터 수집 흐름
```
소비자청 RSS → rss2json 프록시 → 실제 기사 URL + 제목 취득
厚労省 RSS  →         ↑          → Claude API로 분류·요약만 담당
食安委 RSS  →         ↑          → 元記事ボタンは실제 URL로 연결
HFNet RSS  →         ↑
```

---

## 🚀 Vercel 무료 배포 (5분)

### 1단계: GitHub에 업로드
1. github.com → New repository → `jp-health-monitor` 생성 (Public)
2. zip 압축 해제 후 파일 전체 업로드 → Commit

### 2단계: Vercel 연결
1. vercel.com → GitHub 로그인
2. Add New Project → 저장소 선택 → **Deploy**
3. URL 생성 완료 → 팀원에게 공유

---

## 📡 RSS 소스 목록 (모두 공식 피드)

| 기관 | RSS URL |
|------|---------|
| 消費者庁 | https://www.caa.go.jp/rss20.xml |
| 厚生労働省（新着） | https://www.mhlw.go.jp/stf/news.rdf |
| 厚生労働省（緊急） | https://www.mhlw.go.jp/stf/kinkyu.rdf |
| 食品安全委員会 | https://www.fsc.go.jp/rss/fsc_rss.rdf |
| 国立健康栄養研究所HFNet | https://hfnet.nibiohn.go.jp/rss.xml |

---

## 📱 PWA 앱으로 설치

**스마트폰**: Safari/Chrome으로 접속 → 공유 → 홈 화면에 추가
**PC**: 주소창 우측 설치 아이콘 클릭

---

## 📁 파일 구조

```
jp-health-monitor/
├── index.html       메인 페이지
├── manifest.json    PWA 설정
├── sw.js            Service Worker
├── vercel.json      Vercel 배포 설정
├── css/style.css    스타일
├── js/app.js        앱 로직 (RSS + Claude API)
└── icons/           PWA 아이콘
```
