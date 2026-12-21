import json
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from anonymize import anonymize_appts  # noqa: E402

# 公開ページなので、顧客の実名と詳しい住所は必ず外してから埋め込む
_raw_appts = json.loads(Path("work/closer-fair/appts_export.json").read_text(encoding="utf-8"))
appts_json = json.dumps(anonymize_appts(_raw_appts), ensure_ascii=False, indent=2)

# 12/1〜12/8 単独（担当のみ）と同行（同行のみ）＋代表直決 実測集計
dec_summary = {
    "label": "2026年12月（12/1〜12/8 単独＝担当のみ ／ 同行＝同行のみ 分離）",
    "total": 28,
    "exec": 13,
    "revisit": 15,
    "stop": 0,
    "other": 0,
    "by_rep": [
        {"rep": "【単独】長谷川光（代表直決含む）", "total": 4, "exec": 4, "revisit": 0, "stop": 0, "other": 0},
        {"rep": "【単独】坂本", "total": 2, "exec": 2, "revisit": 0, "stop": 0, "other": 0},
        {"rep": "【単独】武田", "total": 1, "exec": 1, "revisit": 0, "stop": 0, "other": 0},
        {"rep": "【単独】菊池", "total": 2, "exec": 0, "revisit": 2, "stop": 0, "other": 0},
        {"rep": "【同行】上田", "total": 9, "exec": 3, "revisit": 6, "stop": 0, "other": 0},
        {"rep": "【同行】武田", "total": 6, "exec": 1, "revisit": 5, "stop": 0, "other": 0},
        {"rep": "【同行】小林", "total": 3, "exec": 1, "revisit": 2, "stop": 0, "other": 0},
        {"rep": "【同行】長谷川光", "total": 1, "exec": 1, "revisit": 0, "stop": 0, "other": 0},
    ],
}

# 通期・第7期実績（第7期売上シート決済29＋私募債15＋進行20＋商談報告）
all_summary = {
    "label": "通期・第7期実績（第7期決済29＋私募債15＋シート進行20＋商談報告）",
    "total": 248,
    "exec": 98,
    "revisit": 133,
    "stop": 17,
    "other": 0,
    "by_rep": [
        {"rep": "【第7期決済】坂本（進行4件別）", "total": 14, "exec": 10, "revisit": 4, "stop": 0, "other": 0},
        {"rep": "【第7期決済】菊池（進行4件別）", "total": 11, "exec": 7, "revisit": 4, "stop": 0, "other": 0},
        {"rep": "【第7期決済】酒井（進行1件別）", "total": 6, "exec": 5, "revisit": 1, "stop": 0, "other": 0},
        {"rep": "【第7期決済】犬塚（進行5件別）", "total": 9, "exec": 4, "revisit": 5, "stop": 0, "other": 0},
        {"rep": "【第7期決済】小林（進行1件別）", "total": 3, "exec": 2, "revisit": 1, "stop": 0, "other": 0},
        {"rep": "【第7期決済＋直決】長谷川光（私募債含む）", "total": 19, "exec": 13, "revisit": 6, "stop": 0, "other": 0},
        {"rep": "【同行クロージャー】武田（90日14/19・関与68）", "total": 68, "exec": 17, "revisit": 45, "stop": 6, "other": 0},
        {"rep": "【同行クロージャー】上田（進行3件・関与62）", "total": 62, "exec": 11, "revisit": 46, "stop": 5, "other": 0},
        {"rep": "【通期商談】私募債（利益表計上分）", "total": 15, "exec": 15, "revisit": 0, "stop": 0, "other": 0},
    ],
}

members_data = [
    {"name": "武田", "role": "CMO", "week_cnt": 7, "case": "4/5 (80%)", "deal": "19/73 (26%)", "assist": "17/68", "apo": "対象外"},
    {"name": "菊池", "role": "係長代理", "week_cnt": 5, "case": "12/18 (67%)", "deal": "12/25 (48%)", "assist": "0/0", "apo": "0/3 (残3)"},
    {"name": "坂本", "role": "係長代理", "week_cnt": 4, "case": "23/51 (45%)", "deal": "9/39 (23%)", "assist": "0/2", "apo": "1/3 (残2)"},
    {"name": "小林", "role": "係長代理", "week_cnt": 3, "case": "5/13 (38%)", "deal": "6/25 (24%)", "assist": "3/8", "apo": "0/3 (残3)"},
    {"name": "上田", "role": "課長", "week_cnt": 3, "case": "11/25 (44%)", "deal": "8/62 (13%)", "assist": "7/61", "apo": "0/1 (残1)"},
]
members_line = "const MEMBERS = " + json.dumps(members_data, ensure_ascii=False) + ";"
daily_line = "const DAILY_ROLES = {};"

html = f"""<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate">
<title>同行者選定 &amp; 商談進捗システム｜Martial Arts</title>
<style>
  :root {{
    --bg: #f4f6f9; --surface: #ffffff; --surface-2: #f8fafc; --border: #e2e8f0;
    --text: #0f172a; --muted: #64748b; --accent: #2563eb; --accent-soft: #eff6ff;
    --exec: #059669; --exec-bg: #ecfdf5;
    --revisit: #d97706; --revisit-bg: #fffbeb;
    --stop: #dc2626; --stop-bg: #fef2f2;
    --other: #64748b; --other-bg: #f1f5f9;
    --takeda: #dc2626; --takeda-bg: #fef2f2;
    --kikuchi: #2563eb; --kikuchi-bg: #eff6ff;
    --sakamoto: #059669; --sakamoto-bg: #ecfdf5;
    --ueda: #7c3aed; --ueda-bg: #f5f3ff;
    --kobayashi: #d97706; --kobayashi-bg: #fffbeb;
    --shadow: 0 2px 10px rgba(15, 23, 42, 0.06);
  }}
  * {{ box-sizing: border-box; -webkit-tap-highlight-color: transparent; }}
  body {{
    margin: 0; padding: 0; background: var(--bg); color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Hiragino Kaku Gothic ProN", sans-serif;
    line-height: 1.5; overflow-x: hidden;
  }}
  header {{
    background: linear-gradient(135deg, #0f172a 0%, #1e3a5f 100%);
    color: #fff; padding: 14px 16px 12px; position: sticky; top: 0; z-index: 30;
    box-shadow: 0 2px 12px rgba(0,0,0,0.18);
  }}
  .head-row {{ display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }}
  .head-title {{ font-size: 17px; font-weight: 800; }}
  .head-badge {{
    font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 999px;
    background: rgba(16, 185, 129, 0.2); color: #6ee7b7; border: 1px solid rgba(110, 231, 183, 0.4);
  }}
  .head-sub {{ font-size: 11px; color: #cbd5e1; margin-top: 2px; }}
  .tabs {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-top: 10px; }}
  .tab-btn {{
    border: 0; border-radius: 10px; padding: 8px 4px; font-size: 11.5px; font-weight: 700;
    cursor: pointer; background: rgba(255,255,255,0.12); color: #e2e8f0; transition: all .15s;
  }}
  .tab-btn.active {{ background: #fff; color: #0f172a; }}
  main {{ max-width: 960px; margin: 0 auto; padding: 12px 12px 48px; }}
  .panel {{ display: none; }}
  .panel.active {{ display: block; }}
  .card {{
    background: var(--surface); border: 1px solid var(--border);
    border-radius: 14px; padding: 14px; margin-bottom: 12px; box-shadow: var(--shadow);
  }}
  .period-switch {{ display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: wrap; }}
  .chip {{
    border: 1px solid var(--border); background: var(--surface); color: var(--text);
    border-radius: 999px; padding: 6px 13px; font-size: 12px; font-weight: 700; cursor: pointer;
  }}
  .chip.active {{ background: var(--accent); color: #fff; border-color: var(--accent); }}
  .kpi-grid {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 10px 0; }}
  @media (max-width: 600px) {{ .kpi-grid {{ grid-template-columns: repeat(2, 1fr); }} }}
  .kpi-box {{
    border-radius: 12px; padding: 12px 10px; text-align: center; border: 1px solid var(--border);
  }}
  .kpi-total {{ background: var(--surface-2); }}
  .kpi-exec {{ background: var(--exec-bg); color: var(--exec); border-color: #a7f3d0; }}
  .kpi-revisit {{ background: var(--revisit-bg); color: var(--revisit); border-color: #fde68a; }}
  .kpi-stop {{ background: var(--stop-bg); color: var(--stop); border-color: #fecaca; }}
  .kpi-lbl {{ font-size: 11.5px; font-weight: 800; opacity: 0.9; }}
  .kpi-num {{ font-size: 26px; font-weight: 900; line-height: 1.15; margin-top: 2px; }}
  .kpi-pct {{ font-size: 11px; font-weight: 700; margin-top: 2px; }}
  .stack-bar {{
    height: 18px; border-radius: 999px; overflow: hidden; display: flex;
    background: var(--other-bg); margin: 10px 0 6px; border: 1px solid var(--border);
  }}
  .seg-exec {{ background: var(--exec); }}
  .seg-revisit {{ background: var(--revisit); }}
  .seg-stop {{ background: var(--stop); }}
  .seg-other {{ background: var(--other); }}
  .rep-table {{ width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 8px; }}
  .rep-table th, .rep-table td {{ padding: 8px 6px; border-bottom: 1px solid var(--border); text-align: center; }}
  .rep-table th {{ font-size: 11px; color: var(--muted); font-weight: 800; }}
  .rep-table td:first-child, .rep-table th:first-child {{ text-align: left; font-weight: 800; }}
  .pill {{ display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11.5px; font-weight: 800; }}
  .summary-strip {{ display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; margin-bottom: 12px; }}
  .sum-box {{
    background: var(--surface); border: 1px solid var(--border);
    border-radius: 10px; padding: 8px 4px; text-align: center; box-shadow: var(--shadow);
  }}
  .sum-name {{ font-size: 11px; font-weight: 700; color: var(--muted); }}
  .sum-cnt {{ font-size: 18px; font-weight: 800; }}
  .pick-hero {{
    display: flex; align-items: center; justify-content: space-between;
    padding: 10px 12px; border-radius: 12px; margin: 8px 0;
  }}
  .badge-takeda {{ background: var(--takeda-bg); color: var(--takeda); }}
  .badge-kikuchi {{ background: var(--kikuchi-bg); color: var(--kikuchi); }}
  .badge-sakamoto {{ background: var(--sakamoto-bg); color: var(--sakamoto); }}
  .badge-ueda {{ background: var(--ueda-bg); color: var(--ueda); }}
  .badge-kobayashi {{ background: var(--kobayashi-bg); color: var(--kobayashi); }}
  .btn {{
    border: 0; border-radius: 10px; padding: 10px 14px; font-size: 13px; font-weight: 800;
    cursor: pointer; background: var(--accent); color: #fff;
  }}
  input[type=url] {{
    width: 100%; padding: 10px 12px; border: 1px solid var(--border);
    border-radius: 10px; font-size: 13px; margin: 6px 0 10px;
  }}
  .small-muted {{ font-size: 11.5px; color: var(--muted); }}
</style>
</head>
<body>
<header>
  <div class="head-row">
    <div class="head-title">同行者選定 &amp; 商談進捗システム</div>
    <span class="head-badge">🟢 AI非依存・独立稼働</span>
  </div>
  <div class="head-sub" id="syncStatus">GitHub Pages ＋ GAS 構成｜オフライン内蔵データ表示中</div>
  <div class="tabs">
    <button class="tab-btn active" onclick="switchTab('outcome', this)">📊 商談結果</button>
    <button class="tab-btn" onclick="switchTab('appts', this)">📅 今週の分担</button>
    <button class="tab-btn" onclick="switchTab('members', this)">👥 5名比較</button>
    <button class="tab-btn" onclick="switchTab('sync', this)">⚙️ GAS同期</button>
  </div>
</header>

<main>
  <section id="panel-outcome" class="panel active">
    <div class="period-switch">
      <button class="chip active" id="btnDec" onclick="setPeriod('dec')">12月実績（26本）</button>
      <button class="chip" id="btnAll" onclick="setPeriod('all')">通期実績（219本）</button>
    </div>
    <div class="card" id="outcomeSummaryCard"></div>
    <div class="card" id="outcomeRepCard"></div>
  </section>

  <section id="panel-appts" class="panel">
    <div class="summary-strip" id="summaryStrip"></div>
    <div class="period-switch" id="dayFilters"></div>
    <div id="apptList"></div>
  </section>

  <section id="panel-members" class="panel">
    <div id="memberList"></div>
  </section>

  <section id="panel-sync" class="panel">
    <div class="card">
      <h3 style="margin:0 0 6px;">🔄 GAS 自動データ連携（ピクル不要）</h3>
      <p class="small-muted">Google Apps Script の WebアプリURLを設定すると、開くたびに Googleカレンダー・Slack #03_商談報告・Google Maps の最新データを AI を介さずに直接取得して画面を更新します。</p>
      <label class="small-muted">GAS Web App URL（<code>?mode=json</code> 対応）</label>
      <input type="url" id="gasUrlInput" placeholder="https://script.google.com/macros/s/xxxxx/exec">
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button class="btn" onclick="saveAndFetchGas()">保存して今すぐ同期</button>
        <button class="chip" onclick="clearGasUrl()">URLをクリア</button>
      </div>
      <p class="small-muted" id="gasSyncLog" style="margin-top:10px;"></p>
    </div>
  </section>
</main>

<script>
const OUTCOME_DATA = {{
  dec: {json.dumps(dec_summary, ensure_ascii=False)},
  all: {json.dumps(all_summary, ensure_ascii=False)}
}};
const APPTS = {appts_json};
{members_line}
{daily_line}

let currentPeriod = 'dec';
let currentDay = 'ALL';

function switchTab(id, btn) {{
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('panel-' + id).classList.add('active');
  btn.classList.add('active');
}}

function setPeriod(p) {{
  currentPeriod = p;
  document.getElementById('btnDec').classList.toggle('active', p === 'dec');
  document.getElementById('btnAll').classList.toggle('active', p === 'all');
  renderOutcome();
}}

function pct(n, t) {{ return t > 0 ? ((n / t) * 100).toFixed(1) + '%' : '0.0%'; }}

// GAS から来た文字列（担当名・ラベル）を HTML に入れる前に無害化する
function esc(v) {{
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}}[c]));
}}

// 受け付けるのは Google Apps Script の Web アプリ URL だけ（?api= に他のサイトを入れられないように）
function isGasUrl(u) {{
  return /^https:\\/\\/script\\.google\\.com\\/macros\\/s\\/[A-Za-z0-9_-]+\\/exec(\\?.*)?$/.test(String(u || ''));
}}

function renderOutcome() {{
  const d = OUTCOME_DATA[currentPeriod];
  const t = d.total || 0;
  const wExec = t ? (d.exec / t * 100) : 0;
  const wRev = t ? (d.revisit / t * 100) : 0;
  const wStop = t ? (d.stop / t * 100) : 0;
  const wOth = t ? ((d.other || 0) / t * 100) : 0;

  document.getElementById('outcomeSummaryCard').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
      <strong style="font-size:15px;">📊 ${{esc(d.label)}}</strong>
      <span class="small-muted">何本中・実行・再訪・打ち切り</span>
    </div>
    <div class="kpi-grid">
      <div class="kpi-box kpi-total">
        <div class="kpi-lbl">全体商談数</div>
        <div class="kpi-num">${{t}}<span style="font-size:14px;">本中</span></div>
        <div class="kpi-pct">100.0%</div>
      </div>
      <div class="kpi-box kpi-exec">
        <div class="kpi-lbl">✅ 実行（成約・申込）</div>
        <div class="kpi-num">${{d.exec}}<span style="font-size:14px;">本</span></div>
        <div class="kpi-pct">${{pct(d.exec, t)}}</div>
      </div>
      <div class="kpi-box kpi-revisit">
        <div class="kpi-lbl">🔄 再訪（追客・検討）</div>
        <div class="kpi-num">${{d.revisit}}<span style="font-size:14px;">本</span></div>
        <div class="kpi-pct">${{pct(d.revisit, t)}}</div>
      </div>
      <div class="kpi-box kpi-stop">
        <div class="kpi-lbl">🛑 打ち切り（失注）</div>
        <div class="kpi-num">${{d.stop}}<span style="font-size:14px;">本</span></div>
        <div class="kpi-pct">${{pct(d.stop, t)}}</div>
      </div>
    </div>
    <div class="stack-bar" title="実行 / 再訪 / 打ち切り / その他">
      <div class="seg-exec" style="width:${{wExec}}%"></div>
      <div class="seg-revisit" style="width:${{wRev}}%"></div>
      <div class="seg-stop" style="width:${{wStop}}%"></div>
      <div class="seg-other" style="width:${{wOth}}%"></div>
    </div>
    <div class="small-muted">緑: 実行 ${{d.exec}}本 / 黄: 再訪 ${{d.revisit}}本 / 赤: 打ち切り ${{d.stop}}本${{d.other ? ' / 他: ' + d.other + '本' : ''}}</div>
  `;

  const rows = d.by_rep.map(r => `
    <tr>
      <td>${{esc(r.rep)}}</td>
      <td><strong>${{r.total}}本中</strong></td>
      <td><span class="pill" style="background:var(--exec-bg);color:var(--exec);">${{r.exec}}本</span></td>
      <td><span class="pill" style="background:var(--revisit-bg);color:var(--revisit);">${{r.revisit}}本</span></td>
      <td><span class="pill" style="background:var(--stop-bg);color:var(--stop);">${{r.stop}}本</span></td>
      <td>${{pct(r.exec, r.total)}}</td>
    </tr>
  `).join('');

  document.getElementById('outcomeRepCard').innerHTML = `
    <strong style="font-size:14px;">👤 担当者別（何本中・実行・再訪・打ち切り）</strong>
    <table class="rep-table">
      <thead><tr><th>担当</th><th>全体</th><th>実行</th><th>再訪</th><th>打ち切り</th><th>実行率</th></tr></thead>
      <tbody>${{rows}}</tbody>
    </table>
  `;
}}

function badgeClass(name) {{
  return {{'武田':'badge-takeda','菊池':'badge-kikuchi','坂本':'badge-sakamoto','上田':'badge-ueda','小林':'badge-kobayashi'}}[name] || '';
}}

function renderAppts() {{
  const counts = {{'武田':0,'菊池':0,'坂本':0,'小林':0,'上田':0}};
  APPTS.forEach(a => {{ if (counts[a.pick] !== undefined) counts[a.pick]++; }});
  document.getElementById('summaryStrip').innerHTML = Object.entries(counts).map(([k,v]) =>
    `<div class="sum-box"><div class="sum-name">${{k}}</div><div class="sum-cnt">${{v}}件</div></div>`
  ).join('');

  const days = ['ALL', ...new Set(APPTS.map(a => a.day))];
  document.getElementById('dayFilters').innerHTML = days.map(d =>
    `<button class="chip ${{currentDay===d?'active':''}}" onclick="currentDay='${{d}}';renderAppts()">${{d==='ALL'?'全日程('+APPTS.length+')':d}}</button>`
  ).join('');

  const list = currentDay === 'ALL' ? APPTS : APPTS.filter(a => a.day === currentDay);
  document.getElementById('apptList').innerHTML = list.map(a => `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:12px;font-weight:800;color:var(--accent);">${{a.dt}}｜${{a.kind}}</span>
        <span class="small-muted">担当: ${{a.rep}}</span>
      </div>
      <div style="font-size:16px;font-weight:800;margin:3px 0;">${{a.cust}} 様</div>
      <div class="small-muted">📍 ${{a.addr}}（${{a.move}}）</div>
      <div class="pick-hero ${{badgeClass(a.pick)}}">
        <div><div style="font-size:11px;font-weight:800;">指名同行者</div><div style="font-size:20px;font-weight:900;">${{a.pick}}</div></div>
        <div style="font-size:20px;font-weight:900;">${{a.score}}点</div>
      </div>
      <div style="font-size:12px;">${{a.reason}}</div>
    </div>
  `).join('');
}}

function renderMembers() {{
  document.getElementById('memberList').innerHTML = MEMBERS.map(m => `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong style="font-size:16px;">${{m.name}}（${{m.role}}）</strong>
        <span class="pill ${{badgeClass(m.name)}}">今週 ${{m.week_cnt}}件同行</span>
      </div>
      <div class="small-muted" style="margin-top:6px;">
        通期: ${{m.case}} ｜ 関与商談: ${{m.deal}} ｜ 同行: ${{m.assist}} ｜ 12月アポ: ${{m.apo}}
      </div>
    </div>
  `).join('');
}}

async function fetchFromGas(url) {{
  if (!url) return;
  const log = document.getElementById('gasSyncLog');
  if (!isGasUrl(url)) {{
    log.textContent = '⚠️ GAS の Web アプリ URL（https://script.google.com/macros/s/…/exec）だけ使えます';
    return;
  }}
  log.textContent = '同期中...';
  try {{
    const sep = url.includes('?') ? '&' : '?';
    const res = await fetch(url + sep + 'mode=json');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (data && data.ok && data.outcome_summary) {{
      const s = data.outcome_summary;
      OUTCOME_DATA.dec.total = s.total;
      OUTCOME_DATA.dec.exec = s.exec;
      OUTCOME_DATA.dec.revisit = s.revisit;
      OUTCOME_DATA.dec.stop = s.stop;
      OUTCOME_DATA.dec.other = s.other || 0;
      OUTCOME_DATA.dec.label = '最新GAS取得（#03_商談報告 直近' + (Number(s.days) || 30) + '日）'
        + (s.no_result ? '｜結果欄が空 ' + Number(s.no_result) + '本はその他に計上' : '')
        + (s.warning ? '｜⚠️ 取得が途中で停止: ' + s.warning : '');
      OUTCOME_DATA.dec.by_rep = Object.entries(s.by_rep || {{}}).map(([rep, v]) => ({{ rep, ...v }}));
      renderOutcome();
      document.getElementById('syncStatus').textContent = 'GAS連携稼働中｜最終更新: ' + data.updated_at;
      log.textContent = '✅ 同期完了: ' + data.updated_at
        + (data.calendar_ok === false ? '（⚠️ カレンダーを開けませんでした）' : '');
    }} else {{
      log.textContent = '⚠️ 応答形式が一致しませんでした';
    }}
  }} catch (err) {{
    log.textContent = '⚠️ 通信エラー（内蔵データで表示継続中）: ' + err.message;
  }}
}}

function saveAndFetchGas() {{
  const u = document.getElementById('gasUrlInput').value.trim();
  if (u && isGasUrl(u)) localStorage.setItem('closer_gas_url', u);
  fetchFromGas(u);
}}

function clearGasUrl() {{
  localStorage.removeItem('closer_gas_url');
  document.getElementById('gasUrlInput').value = '';
  document.getElementById('gasSyncLog').textContent = 'URLをクリアしました（内蔵データ表示）';
}}

(function init() {{
  renderOutcome();
  renderAppts();
  renderMembers();
  const params = new URLSearchParams(location.search);
  const saved = params.get('api') || localStorage.getItem('closer_gas_url') || '';
  if (saved) {{
    document.getElementById('gasUrlInput').value = saved;
    fetchFromGas(saved);
  }}
}})();
</script>
</body>
</html>
"""

out_path = Path("work/ma-furikomi/closer/index.html")
out_path.write_text(html, encoding="utf-8")
print("Generated:", out_path, len(html), "bytes")
