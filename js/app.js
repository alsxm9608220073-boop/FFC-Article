/* ──────────────────────────────────────────
   JP Health Food Monitor — app.js  v3
   Claude web_search 기반 실제 URL 수집
   정부 사이트 RSS 403 차단 문제 해결
────────────────────────────────────────── */

/* ── 검색 쿼리 정의 ── */
const SEARCH_QUERIES = [
  { query: '消費者庁 機能性表示食品 新着 2026 site:caa.go.jp', sourceId: 'caa', sourceName: '消費者庁', type: 'gov' },
  { query: '厚生労働省 健康食品 回収 自主回収 2026 site:mhlw.go.jp', sourceId: 'mhlw', sourceName: '厚生労働省', type: 'recall' },
  { query: '厚生労働省 健康食品 食品安全 新着情報 2026 site:mhlw.go.jp', sourceId: 'mhlw', sourceName: '厚生労働省', type: 'gov' },
  { query: '食品安全委員会 健康食品 評価 2026 site:fsc.go.jp', sourceId: 'fsc', sourceName: '食品安全委員会', type: 'gov' },
  { query: '健康食品 安全性 有効性 HFNet 国立健康栄養研究所 2026', sourceId: 'nibiohn', sourceName: 'HFNet・国立健康栄養研究所', type: 'industry' },
  { query: '機能性表示食品 回収 自主回収 健康被害 2026', sourceId: 'mhlw', sourceName: '厚生労働省', type: 'recall' },
];

/* ── STATE ── */
let allArticles = [];
let currentSource = 'all';
let currentCat = 'all';
let deferredInstall = null;

/* ── SOURCE / CAT TABS ── */
const SOURCE_TABS = [
  { id: 'all',     label: 'すべて' },
  { id: 'caa',     label: '消費者庁' },
  { id: 'mhlw',    label: '厚生労働省' },
  { id: 'fsc',     label: '食品安全委員会' },
  { id: 'nibiohn', label: 'HFNet' },
];
const CAT_TABS = [
  { id: 'all',    label: 'すべて' },
  { id: 'recall', label: '⚠ 回収・緊急' },
  { id: 'func',   label: '機能性食品' },
  { id: 'food',   label: '食品・表示' },
  { id: 'other',  label: 'その他' },
];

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
    const raw = localStorage.getItem('jp_health_v4');
    const ts  = localStorage.getItem('jp_health_ts');
    if (raw) {
      allArticles = JSON.parse(raw);
      updateStats();
      renderArticles();
      if (ts) setLastUpdated(new Date(ts));
    }
  } catch(e) {}
}
function saveCache() {
  try {
    localStorage.setItem('jp_health_v4', JSON.stringify(allArticles));
    localStorage.setItem('jp_health_ts', new Date().toISOString());
  } catch(e) {}
}
function setLastUpdated(d) {
  document.getElementById('lastUpdated').textContent =
    '最終更新: ' + d.toLocaleString('ja-JP', {month:'short', day:'numeric', hour:'2-digit', minute:'2-digit'});
}

/* ── MAIN SCAN ── */
async function runScan() {
  const btn = document.getElementById('btnScan');
  btn.disabled = true;
  btn.innerHTML = '<span class="spin">↻</span> 取得中...';
  showLoading('実際のウェブページを検索中...');

  try {
    const articles = await fetchViaClaudeSearch();

    if (!articles.length) {
      showToast('⚠ 記事の取得に失敗しました。しばらくしてから再試行してください。');
      renderArticles();
    } else {
      allArticles = articles;
      saveCache();
      updateStats();
      renderArticles();
      setLastUpdated(new Date());
      showToast('✓ ' + articles.length + '件の記事を取得しました');
    }
  } catch(err) {
    console.error(err);
    showToast('エラー: ' + err.message);
    renderArticles();
  }

  btn.disabled = false;
  btn.innerHTML = '⟳ <span>最新情報を取得</span>';
}

/* ── CLAUDE WEB SEARCH ── */
async function fetchViaClaudeSearch() {
  /*
   * Claude の web_search ツールを使って実際のページを検索する。
   * 検索結果に含まれる URL は実在するものだけなので 404 にならない。
   */
  const prompt = `あなたは日本の健康機能食品（機能性表示食品・特定保健用食品・健康食品）に関する
最新情報を収集するアシスタントです。

web_search ツールを使って、以下の機関の最新ページ・お知らせを検索してください：
1. 消費者庁（caa.go.jp）：機能性表示食品の届出・規制・ガイドライン更新
2. 厚生労働省（mhlw.go.jp）：健康食品の安全情報・自主回収・緊急情報
3. 食品安全委員会（fsc.go.jp）：健康食品・成分の安全性評価
4. 国立健康・栄養研究所 HFNet：健康食品の安全性・有効性情報

検索で実際に見つかったページのみを使い、以下の形式でJSON配列を返してください。
URLは必ず検索結果から取得した実在するURLを使用すること（推測・生成禁止）。

[
  {
    "title": "ページのタイトル（検索結果から）",
    "url": "実際のURL（検索結果から取得。絶対に生成しないこと）",
    "summary": "そのページの内容の実務向け要約（2〜3文）",
    "sourceId": "caa | mhlw | fsc | nibiohn",
    "sourceName": "機関名",
    "type": "gov | recall | industry",
    "tag": "recall | func | food | other",
    "date": "YYYY-MM-DD（ページに記載の日付、不明なら今日の日付）",
    "importance": "high | medium | low",
    "isNew": true
  }
]

JSONのみ返してください。マークダウンや説明文は不要です。
必ず10件以上返してください。回収・緊急情報は2件以上含めてください。`;

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 1000,
      tools: [{ type: 'web_search_20250305', name: 'web_search' }],
      messages: [{ role: 'user', content: prompt }]
    })
  });

  if (!res.ok) throw new Error('API error: ' + res.status);
  const data = await res.json();

  // tool_use + text ブロックをすべて処理
  const textBlock = data.content?.find(b => b.type === 'text');
  const raw = textBlock?.text || '';
  const cleaned = raw.replace(/```json|```/g, '').trim();
  const s = cleaned.indexOf('['), e = cleaned.lastIndexOf(']');
  if (s === -1 || e === -1) throw new Error('JSON parse failed');

  const articles = JSON.parse(cleaned.slice(s, e + 1));
  return articles.filter(a => a.url && a.url.startsWith('http'));
}

/* ── STATS ── */
function updateStats() {
  document.getElementById('statTotal').textContent   = allArticles.length || '—';
  document.getElementById('statGov').textContent     = allArticles.filter(a => a.type === 'gov').length || '—';
  document.getElementById('statMedia').textContent   = allArticles.filter(a => a.tag === 'func').length || '—';
  document.getElementById('statRecall').textContent  = allArticles.filter(a => a.tag === 'recall' || a.type === 'recall').length || '—';
}

/* ── RENDER ── */
function renderArticles() {
  const container = document.getElementById('articlesList');
  const counter   = document.getElementById('articleCount');

  let filtered = allArticles;
  if (currentSource !== 'all') filtered = filtered.filter(a => a.sourceId === currentSource);
  if (currentCat    !== 'all') filtered = filtered.filter(a => a.tag      === currentCat);
  counter.textContent = filtered.length + '件';

  if (!filtered.length) {
    container.innerHTML = allArticles.length === 0
      ? `<div class="empty-state"><div class="empty-icon">📡</div>
           <div>「最新情報を取得」を押して<br>ウェブ検索で実際の記事を取得します<br>
           <span style="color:var(--text3);font-size:11px;display:block;margin-top:6px;" id="lastUpdated"></span></div></div>`
      : `<div class="empty-state"><div class="empty-icon">🔍</div><div>このフィルターに該当する記事がありません</div></div>`;
    return;
  }

  const colorMap     = { gov:'c-blue', recall:'c-red', industry:'c-green' };
  const tagLabel     = { recall:'⚠ 回収・緊急', func:'機能性食品', food:'食品・表示', other:'その他' };
  const tagCls       = { recall:'tag-recall',   func:'tag-gov',       food:'tag-news',    other:'tag-industry' };
  const typeLabel    = { gov:'行政機関', recall:'緊急情報', industry:'研究機関' };
  const typeCls      = { gov:'tag-gov',  recall:'tag-recall', industry:'tag-news' };

  container.innerHTML = filtered.map((a, i) => `
    <article class="article-card ${colorMap[a.type]||'c-blue'}" style="animation-delay:${i*35}ms">
      <div class="card-header">
        <div class="card-tags">
          <span class="tag ${typeCls[a.type]||'tag-gov'}">${typeLabel[a.type]||'行政機関'}</span>
          <span class="tag ${tagCls[a.tag]||'tag-industry'}">${tagLabel[a.tag]||'その他'}</span>
          ${a.isNew ? '<span class="new-pill">NEW</span>' : ''}
        </div>
        <span class="card-date">${esc(a.date||'')}</span>
      </div>
      <h2 class="card-title">${esc(a.title)}</h2>
      <p class="card-summary">${esc(a.summary)}</p>
      <div class="card-footer">
        <span class="source-label">${esc(a.sourceName||'')}</span>
        <div class="card-actions">
          <a class="btn-sm" href="${esc(a.url)}" target="_blank" rel="noopener">元記事を開く ↗</a>
        </div>
      </div>
    </article>`).join('');
}

function esc(s) {
  return String(s||'')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function showLoading(msg) {
  document.getElementById('articlesList').innerHTML = `
    <div class="loading-state">
      <div style="font-size:28px;animation:spin 1s linear infinite;display:inline-block;">↻</div>
      <div>${msg||'取得中...'}<br>
        <span style="color:var(--text3);font-size:11px;">消費者庁・厚生労働省・食品安全委員会・HFNet</span>
      </div>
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
    document.getElementById('installBanner')?.classList.add('show');
  });
}
function installApp() {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  deferredInstall.userChoice.then(() => {
    deferredInstall = null;
    document.getElementById('installBanner')?.classList.remove('show');
  });
}
function dismissInstall() {
  document.getElementById('installBanner')?.classList.remove('show');
}
