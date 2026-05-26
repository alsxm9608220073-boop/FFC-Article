/* ──────────────────────────────────────────
   JP Health Food Monitor — app.js
   실제 RSS 피드 파싱 + Claude API 요약 방식
   URL 날조 문제 완전 해결
────────────────────────────────────────── */

/* ── RSS 소스 정의 (실제 공식 피드 URL) ── */
const RSS_SOURCES = [
  {
    id: 'caa',
    name: '消費者庁',
    type: 'gov',
    // rss2json 프록시로 CORS 우회
    feedUrl: 'https://www.caa.go.jp/rss20.xml',
    color: 'blue',
    keywords: ['機能性','健康食品','食品表示','届出','トクホ','特定保健用']
  },
  {
    id: 'mhlw',
    name: '厚生労働省',
    type: 'gov',
    feedUrl: 'https://www.mhlw.go.jp/stf/news.rdf',
    color: 'blue',
    keywords: ['健康食品','食品','回収','自主回収','サプリ','栄養']
  },
  {
    id: 'mhlw_kinkyu',
    name: '厚生労働省（緊急）',
    type: 'recall',
    feedUrl: 'https://www.mhlw.go.jp/stf/kinkyu.rdf',
    color: 'red',
    keywords: ['健康食品','食品','回収','医薬品成分']
  },
  {
    id: 'fsc',
    name: '食品安全委員会',
    type: 'gov',
    feedUrl: 'https://www.fsc.go.jp/rss/fsc_rss.rdf',
    color: 'blue',
    keywords: ['健康食品','サプリ','食品添加物','成分','評価']
  },
  {
    id: 'nibiohn',
    name: 'HFNet（国立健康栄養研究所）',
    type: 'industry',
    feedUrl: 'https://hfnet.nibiohn.go.jp/rss.xml',
    color: 'green',
    keywords: []  // HFNet は健康食品専門なのでフィルタ不要
  }
];

// rss2json.com — 공개 RSS→JSON 변환 프록시 (CORS 없이 브라우저에서 RSS 읽기)
const RSS2JSON = 'https://api.rss2json.com/v1/api.json?rss_url=';

/* ── STATE ── */
let allArticles = [];
let currentSource = 'all';
let currentCat = 'all';
let deferredInstall = null;

/* ── INIT ── */
document.addEventListener('DOMContentLoaded', () => {
  buildTabs();
  loadCached();
  registerSW();
  setupInstallPrompt();
  document.getElementById('btnScan').addEventListener('click', runScan);
  document.getElementById('btnRefresh').addEventListener('click', runScan);
});

function registerSW() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

/* ── TABS ── */
const SOURCE_TABS = [
  { id: 'all', label: 'すべて' },
  { id: 'caa', label: '消費者庁' },
  { id: 'mhlw', label: '厚生労働省' },
  { id: 'mhlw_kinkyu', label: '緊急情報' },
  { id: 'fsc', label: '食品安全委員会' },
  { id: 'nibiohn', label: 'HFNet' },
];
const CAT_TABS = [
  { id: 'all', label: 'すべて' },
  { id: 'recall', label: '⚠ 回収・緊急' },
  { id: 'food', label: '食品・表示' },
  { id: 'func', label: '機能性食品' },
  { id: 'other', label: 'その他' },
];

function buildTabs() {
  document.getElementById('sourceTabs').innerHTML = SOURCE_TABS.map(s =>
    `<button class="tab${s.id==='all'?' active':''}" onclick="setSource(this,'${s.id}')">${s.label}</button>`
  ).join('');
  document.getElementById('catTabs').innerHTML = CAT_TABS.map(c =>
    `<button class="cat-btn${c.id==='all'?' active':''}" onclick="setCat(this,'${c.id}')">${c.label}</button>`
  ).join('');
}

function setSource(el, id) {
  currentSource = id;
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  renderArticles();
}
function setCat(el, id) {
  currentCat = id;
  document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('active'));
  el.classList.add('active');
  renderArticles();
}

/* ── CACHE ── */
function loadCached() {
  try {
    const raw = localStorage.getItem('jp_health_v3');
    const ts = localStorage.getItem('jp_health_ts');
    if (raw) {
      allArticles = JSON.parse(raw);
      updateStats();
      renderArticles();
      if (ts) {
        const d = new Date(ts);
        document.getElementById('lastUpdated').textContent =
          '最終更新: ' + d.toLocaleString('ja-JP', {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
      }
    }
  } catch(e) {}
}

function saveCache() {
  try {
    localStorage.setItem('jp_health_v3', JSON.stringify(allArticles));
    localStorage.setItem('jp_health_ts', new Date().toISOString());
  } catch(e) {}
}

/* ── MAIN SCAN ── */
async function runScan() {
  const btn = document.getElementById('btnScan');
  btn.disabled = true;
  btn.innerHTML = '<span class="spin">↻</span> 取得中...';
  showLoading();

  try {
    // 1) 각 RSS 피드에서 실제 기사 수집
    const rawItems = await fetchAllFeeds();

    if (rawItems.length === 0) {
      showToast('⚠ RSSの取得に失敗しました。ネットワークをご確認ください。');
      btn.disabled = false;
      btn.innerHTML = '⟳ <span>最新情報を取得</span>';
      return;
    }

    // 2) Claude API로 각 기사를 분류·요약
    const articles = await classifyWithClaude(rawItems);

    allArticles = articles;
    saveCache();
    updateStats();
    renderArticles();

    const now = new Date();
    document.getElementById('lastUpdated').textContent =
      '最終更新: ' + now.toLocaleString('ja-JP', {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
    showToast('✓ ' + articles.length + '件の記事を取得しました（実際のRSSデータ）');

  } catch(err) {
    console.error(err);
    showToast('エラーが発生しました: ' + err.message);
  }

  btn.disabled = false;
  btn.innerHTML = '⟳ <span>最新情報を取得</span>';
}

/* ── FETCH ALL RSS FEEDS ── */
async function fetchAllFeeds() {
  const results = [];

  await Promise.allSettled(
    RSS_SOURCES.map(async (src) => {
      try {
        const url = RSS2JSON + encodeURIComponent(src.feedUrl) + '&count=30';
        const res = await fetch(url);
        if (!res.ok) return;
        const data = await res.json();
        if (data.status !== 'ok' || !data.items) return;

        for (const item of data.items) {
          const title = item.title || '';
          const link = item.link || item.guid || '';
          const pubDate = item.pubDate || '';
          const description = stripHtml(item.description || item.content || '');

          // 키워드 필터 (키워드가 있는 소스는 관련 기사만)
          if (src.keywords.length > 0) {
            const text = (title + description).toLowerCase();
            const match = src.keywords.some(k => text.includes(k));
            if (!match) continue;
          }

          // 중복 제거
          if (results.some(r => r.url === link)) continue;

          results.push({
            sourceId: src.id,
            sourceName: src.name,
            sourceType: src.type,
            title: title.trim(),
            description: description.slice(0, 400),
            url: link,          // ← 실제 URL (RSS에서 직접)
            pubDate: pubDate,
            isNew: isRecent(pubDate, 7)
          });
        }
      } catch(e) {
        console.warn('Feed fetch failed:', src.id, e);
      }
    })
  );

  // 날짜 정렬 (최신순)
  results.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
  return results.slice(0, 40); // 최대 40건
}

function stripHtml(html) {
  return html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

function isRecent(dateStr, days) {
  if (!dateStr) return false;
  const d = new Date(dateStr);
  if (isNaN(d)) return false;
  return (Date.now() - d.getTime()) < days * 86400 * 1000;
}

/* ── CLAUDE: 분류 + 요약 ── */
async function classifyWithClaude(items) {
  // 한 번에 보내기엔 너무 많으므로 배치로 나눔
  const BATCH = 10;
  const batches = [];
  for (let i = 0; i < items.length; i += BATCH) {
    batches.push(items.slice(i, i + BATCH));
  }

  const classified = [];

  for (const batch of batches) {
    const inputJson = batch.map((item, i) => ({
      idx: i,
      title: item.title,
      description: item.description.slice(0, 200),
      sourceId: item.sourceId
    }));

    const prompt = `以下は日本の行政機関・研究機関のRSSから取得した実際の記事リストです。
各記事を分析し、健康機能食品業界の実務担当者向けに簡潔な要約と分類を返してください。

入力JSON:
${JSON.stringify(inputJson, null, 2)}

各記事について以下のフィールドを含むJSON配列を返してください：
[
  {
    "idx": 元のidx番号,
    "summary": "2〜3文の実務向け要約。健康食品・規制との関連を具体的に説明。関連薄い場合はその旨を記載。",
    "tag": "recall（回収・緊急）| func（機能性食品・届出）| food（食品安全・表示）| other（その他）のいずれか",
    "importance": "high | medium | low"
  }
]

JSONのみ返してください。マークダウンや説明文は不要です。`;

    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'claude-sonnet-4-20250514',
          max_tokens: 1000,
          messages: [{ role: 'user', content: prompt }]
        })
      });
      const data = await res.json();
      const text = (data.content?.find(b => b.type === 'text')?.text || '').replace(/```json|```/g, '').trim();
      const s = text.indexOf('['), e = text.lastIndexOf(']');
      const analyzed = s !== -1 ? JSON.parse(text.slice(s, e+1)) : [];

      for (const item of batch) {
        const analysis = analyzed.find(a => a.idx === batch.indexOf(item));
        classified.push({
          ...item,
          summary: analysis?.summary || item.description.slice(0, 150) + '...',
          tag: analysis?.tag || 'other',
          importance: analysis?.importance || 'medium',
          date: formatDate(item.pubDate)
        });
      }
    } catch(e) {
      // Claude 실패 시 원본 description 사용
      for (const item of batch) {
        classified.push({
          ...item,
          summary: item.description.slice(0, 200) || item.title,
          tag: item.sourceType === 'recall' ? 'recall' : 'other',
          importance: 'medium',
          date: formatDate(item.pubDate)
        });
      }
    }
  }

  return classified;
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d)) return dateStr;
  return d.toLocaleDateString('ja-JP', {year:'numeric', month:'2-digit', day:'2-digit'}).replace(/\//g, '-');
}

/* ── STATS ── */
function updateStats() {
  document.getElementById('statTotal').textContent = allArticles.length || '—';
  document.getElementById('statGov').textContent = allArticles.filter(a => a.sourceType === 'gov').length || '—';
  document.getElementById('statMedia').textContent = allArticles.filter(a => a.tag === 'func').length || '—';
  document.getElementById('statRecall').textContent = allArticles.filter(a => a.tag === 'recall' || a.sourceType === 'recall').length || '—';
}

/* ── RENDER ── */
function renderArticles() {
  const container = document.getElementById('articlesList');
  const counter = document.getElementById('articleCount');

  let filtered = allArticles;
  if (currentSource !== 'all') filtered = filtered.filter(a => a.sourceId === currentSource);
  if (currentCat !== 'all') filtered = filtered.filter(a => a.tag === currentCat);
  counter.textContent = filtered.length + '件';

  if (!filtered.length) {
    if (allArticles.length === 0) {
      container.innerHTML = `<div class="empty-state">
        <div class="empty-icon">📡</div>
        <div>「最新情報を取得」を押して<br>実際のRSSから情報を取得します</div>
      </div>`;
    } else {
      container.innerHTML = `<div class="empty-state">
        <div class="empty-icon">🔍</div>
        <div>このフィルターに該当する記事がありません</div>
      </div>`;
    }
    return;
  }

  const typeColorMap = { gov: 'c-blue', recall: 'c-red', industry: 'c-green' };
  const tagLabelMap = { recall: '⚠ 回収・緊急', func: '機能性食品', food: '食品・表示', other: 'その他' };
  const tagClassMap = { recall: 'tag-recall', func: 'tag-gov', food: 'tag-news', other: 'tag-industry' };
  const typeLabel = { gov: '行政機関', recall: '緊急情報', industry: '研究機関' };
  const typeLabelClass = { gov: 'tag-gov', recall: 'tag-recall', industry: 'tag-news' };

  container.innerHTML = filtered.map((a, i) => `
    <article class="article-card ${typeColorMap[a.sourceType] || 'c-blue'}" style="animation-delay:${i*35}ms">
      <div class="card-header">
        <div class="card-tags">
          <span class="tag ${typeLabelClass[a.sourceType] || 'tag-gov'}">${typeLabel[a.sourceType] || '行政機関'}</span>
          <span class="tag ${tagClassMap[a.tag] || 'tag-industry'}">${tagLabelMap[a.tag] || 'その他'}</span>
          ${a.isNew ? '<span class="new-pill">NEW</span>' : ''}
        </div>
        <span class="card-date">${a.date || ''}</span>
      </div>
      <h2 class="card-title">${esc(a.title)}</h2>
      <p class="card-summary">${esc(a.summary)}</p>
      <div class="card-footer">
        <span class="source-label">${esc(a.sourceName)}</span>
        <div class="card-actions">
          <a class="btn-sm" href="${esc(a.url)}" target="_blank" rel="noopener">
            元記事を開く ↗
          </a>
        </div>
      </div>
    </article>
  `).join('');
}

function esc(s) {
  return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function showLoading() {
  document.getElementById('articlesList').innerHTML = `
    <div class="loading-state">
      <div style="font-size:28px;animation:spin 1s linear infinite;display:inline-block;">↻</div>
      <div>RSSから実際の記事を取得中...<br><span style="color:var(--text3);font-size:11px;">消費者庁・厚生労働省・食品安全委員会・HFNet</span></div>
    </div>`;
}

/* ── TOAST ── */
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3500);
}

/* ── PWA INSTALL ── */
function setupInstallPrompt() {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstall = e;
    const banner = document.getElementById('installBanner');
    if (banner) banner.classList.add('show');
  });
}
function installApp() {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  deferredInstall.userChoice.then(() => {
    deferredInstall = null;
    document.getElementById('installBanner').classList.remove('show');
  });
}
function dismissInstall() {
  document.getElementById('installBanner').classList.remove('show');
}
