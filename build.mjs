// 文化芸術助成メディア 静的サイトジェネレータ（依存なし・Node ESM）
// data/programs.data.json → 各ページのHTMLを生成する。
// 使い方: node build.mjs
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applicationOpeningSearchTextOf, applicationPeriodOf, deadlineWindowOf } from './lib/deadline-expiry.mjs';
import { discoveryStyle, entryStyle, discoveryBody } from './lib/discovery-guide.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const OUTPUT_ROOT = process.env.BUILD_OUTPUT_DIR ? resolve(process.env.BUILD_OUTPUT_DIR) : ROOT;
const referenceDate = process.env.BUILD_REFERENCE_DATE ? new Date(process.env.BUILD_REFERENCE_DATE) : new Date();
if (Number.isNaN(referenceDate.getTime())) throw new Error('BUILD_REFERENCE_DATE must be a valid date');
const SITE_NAME = '助成ものさし';
const BASE_URL = 'https://joseikin.art-monosashi.com/';
const FORM_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSc1pPGdqvVjMyocYNT7q-4JcVkn-c7c__ef1cveCDZ1Jf6hAQ/viewform'; // ご意見・情報訂正 共通フォーム
const KOUBO_URL = 'https://koubo.art-monosashi.com/'; // 姉妹サイト 身体芸術・公募ものさし
const SAVED_KEY = 'monosashi-grants-saved-v1';
// --- 解析・広告（値を入れて node build.mjs で有効化。空なら読み込まれずバナーも出ない）---
const ANALYTICS_GA4 = '';   // 例: 'G-XXXXXXXXXX'（Google Analytics 4 の測定ID）
const ADSENSE_CLIENT = '';  // 例: 'ca-pub-1234567890123456'（AdSense 承認後のクライアントID）
const CLOUDFLARE_WEB_ANALYTICS_TOKEN = 'f102e40e39e14609b979dfa120e7bb89'; // joseikin.art-monosashi.com（GitHub Pages配信用の手動ビーコン）

// 締切超過の自動降格: ../_maintenance/DEADLINE_AUTO_EXPIRY_SPEC.md
const todayParts = Object.fromEntries(new Intl.DateTimeFormat('en', {
  timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric',
}).formatToParts(referenceDate).filter((part) => part.type !== 'literal').map((part) => [part.type, Number(part.value)]));
const { year: sortYear, month: sortMonth, day: sortDay } = todayParts;
const sortBaseTime = Date.UTC(sortYear, sortMonth - 1, sortDay);
const sortBaseDate = `${sortYear}-${String(sortMonth).padStart(2, '0')}-${String(sortDay).padStart(2, '0')}`;
const SITE_VERSION = `v${sortYear}.${String(sortMonth).padStart(2, '0')}.${String(sortDay).padStart(2, '0')}`;

const programs = JSON.parse(readFileSync(join(ROOT, 'data/programs.data.json'), 'utf8'));
const expiredPrograms = [];
let upcomingCount = 0;
let periodOpenCount = 0;
for (const p of programs) {
  const period = applicationPeriodOf(p, referenceDate.getTime());
  if (period) {
    p.period = period;
    if (period.state === 'closed') {
      p.dlUrgent = false;
      p.dlExpired = true;
      expiredPrograms.push({ item: p, deadlineTime: period.deadlineDay });
    } else {
      p.closesAt = period.closesAt;
      if (period.state === 'open') {
        p.dlUrgent = true;
        periodOpenCount++;
      } else {
        p.opensAt = period.opensAt;
        p.opensLabel = period.opensLabel;
        upcomingCount++;
      }
    }
    continue;
  }
  // Only conditional entries with an explicit final date can expire automatically.
  const partial = p.applicationStatus === 'partial' && (p.applicationDeadlines?.length || p.applicationClosesAt);
  if (!p.dlUrgent && !partial) continue;
  const window = deadlineWindowOf(p, sortBaseDate);
  if (!window) continue;
  if (referenceDate.getTime() < window.closesAt) {
    p.closesAt = window.closesAt;
    continue;
  }
  const deadlineTime = window.deadlineDay;
  if (partial) p.applicationStatus = 'closed';
  p.dlUrgent = false;
  p.dlExpired = true;
  expiredPrograms.push({ item: p, deadlineTime });
}
console.log(`[deadline-expiry] 基準日 ${sortBaseDate}（Asia/Tokyo）`);
console.log(`[deadline-expiry] 受付中→受付終了に自動降格: ${expiredPrograms.length}件`);
for (const { item, deadlineTime } of expiredPrograms) console.log(`  - ${item.id} ${item.name} / 締切 ${new Date(deadlineTime).toISOString().slice(0, 10)}`);
console.log(`[deadline-expiry] 降格後の受付中: ${programs.filter((p) => p.dlUrgent).length}件`);
console.log(`[deadline-expiry] 受付前: ${upcomingCount}件`);
console.log(`[deadline-expiry] 期間によって受付中: ${periodOpenCount}件`);

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const BUILD_SHA_META = process.env.BUILD_SHA ? `<meta name="build-sha" content="${esc(process.env.BUILD_SHA)}">\n` : '';

// ---- 地域バケット ----
// 47都道府県 → ローマ字キー（region文字列に都道府県名が含まれれば自動でその県バケットに振り分け）
const PREF_KEY = {
  '北海道': 'hokkaido', '青森': 'aomori', '岩手': 'iwate', '宮城': 'miyagi', '秋田': 'akita', '山形': 'yamagata', '福島': 'fukushima',
  '茨城': 'ibaraki', '栃木': 'tochigi', '群馬': 'gunma', '埼玉': 'saitama', '千葉': 'chiba', '東京': 'tokyo', '神奈川': 'kanagawa',
  '新潟': 'niigata', '富山': 'toyama', '石川': 'ishikawa', '福井': 'fukui', '山梨': 'yamanashi', '長野': 'nagano', '岐阜': 'gifu', '静岡': 'shizuoka', '愛知': 'aichi',
  '三重': 'mie', '滋賀': 'shiga', '京都': 'kyoto', '大阪': 'osaka', '兵庫': 'hyogo', '奈良': 'nara', '和歌山': 'wakayama',
  '鳥取': 'tottori', '島根': 'shimane', '岡山': 'okayama', '広島': 'hiroshima', '山口': 'yamaguchi',
  '徳島': 'tokushima', '香川': 'kagawa', '愛媛': 'ehime', '高知': 'kochi',
  '福岡': 'fukuoka', '佐賀': 'saga', '長崎': 'nagasaki', '熊本': 'kumamoto', '大分': 'oita', '宮崎': 'miyazaki', '鹿児島': 'kagoshima', '沖縄': 'okinawa',
};
const PREF_ORDER = Object.keys(PREF_KEY); // 東京→京都の順序で、東京都に含まれる「京都」の誤マッチを回避
function bucketOf(region) {
  if (region.includes('東京以外')) return { key: 'national', label: '全国' };
  if (region.includes('全国')) return { key: 'national', label: '全国' };
  for (const s of PREF_ORDER) if (region.includes(s)) return { key: PREF_KEY[s], label: s };
  if (region.includes('関西')) return { key: 'osaka', label: '大阪' };
  return { key: 'national', label: '全国' };
}
const activeBucketKeys = new Set(programs.map((p) => bucketOf(p.region).key));
const BUCKETS = [{ key: 'national', label: '全国' }, ...PREF_ORDER.filter((s) => activeBucketKeys.has(PREF_KEY[s])).map((s) => ({ key: PREF_KEY[s], label: s }))];
// ---- ジャンル ----
const GENRES = [
  { key: 'butai', tag: '舞台', label: '舞台芸術（演劇・舞踊・サーカス）', hero: '演劇・舞踊・ダンス・サーカス' },
  { key: 'ongaku', tag: '音楽', label: '音楽', hero: 'クラシック・現代音楽・邦楽・オペラ・合唱・吹奏楽' },
  { key: 'bijutsu', tag: '美術', label: '美術・現代アート', hero: '絵画・彫刻・現代アート・メディアアート・写真・工芸・展覧会' },
  { key: 'eizo', tag: '映像', label: '映像・映画', hero: '映画・ドキュメンタリー・アニメーション・実験映像・メディア芸術' },
  { key: 'bungei', tag: '文芸・伝統芸能', label: '文芸・伝統芸能ほか', hero: '文芸・出版・伝統芸能・工芸・地域文化' },
];
const genresOf = (p) => (Array.isArray(p.genres) && p.genres.length ? p.genres : ['舞台']);
const COMING = [];
const openPrograms = programs.filter((p) => p.dlUrgent);
const partialPrograms = programs.filter((p) => p.applicationStatus === 'partial');
const otherPrograms = programs.filter((p) => !p.dlUrgent && p.applicationStatus !== 'partial');

const SEARCH_CSS = `
.searchbox{background:#fff;border:1px solid var(--line);border-radius:14px;padding:15px 16px;margin:16px 0;box-shadow:var(--shadow)}
.searchbox label{display:block;font-size:13px;font-weight:700;margin-bottom:7px}
.searchline{display:flex;gap:8px}
.searchline input{min-width:0;flex:1;border:1px solid #cfd2de;border-radius:10px;padding:11px 12px;font:inherit;color:var(--ink);background:#fff}
.searchline input:focus{outline:3px solid var(--accent-soft);border-color:var(--accent)}
.searchline button{border:0;border-radius:10px;padding:0 17px;background:var(--accent);color:#fff;font:inherit;font-weight:700;cursor:pointer}
.search-help,.search-status{font-size:12px;color:var(--sub);margin:7px 0 0}
.search-status{font-weight:600;color:var(--accent)}
.search-empty{background:#fff;border:1px dashed var(--line);border-radius:12px;padding:18px;margin:14px 0;color:var(--sub)}
.search-group[hidden],.gitem-wrap[hidden],.search-empty[hidden]{display:none!important}
@media(max-width:480px){.searchline{align-items:stretch}.searchline button{padding:0 14px}}`;

const HOME_CSS = `
.home-hero{display:grid;grid-template-columns:minmax(0,1fr) 188px;grid-template-rows:auto auto auto;align-items:center;column-gap:24px;min-height:190px;padding:4px 4px 8px 0}
.home-site-name{grid-column:1;grid-row:1;align-self:end;display:flex;align-items:center;gap:9px;margin:4px 0 0;color:var(--accent);font-size:17px;font-weight:800;letter-spacing:.045em}
.home-site-name::before{content:"";width:25px;height:3px;border-radius:2px;background:var(--accent);flex:0 0 auto}
.home-hero h1{grid-column:1;grid-row:2;align-self:end;font-size:clamp(25px,3.4vw,32px);line-height:1.45;letter-spacing:-.015em;margin:3px 0 5px}
.home-hero .home-lede{grid-column:1;grid-row:3;align-self:start;max-width:650px}
.home-mascot{grid-column:2;grid-row:1/4;justify-self:end;width:188px;aspect-ratio:1;display:grid;place-items:center;margin:-4px 0 -8px}
.home-mascot img{display:block;width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 8px 12px rgba(28,28,34,.09))}
.home-stat{display:grid;grid-template-columns:repeat(3,minmax(100px,1fr)) minmax(220px,1.55fr);gap:10px;align-items:stretch}
.home-stat>div{display:flex;flex-direction:column;justify-content:center}
.home-stat .stat-sister{display:flex;flex-direction:column;justify-content:center;background:var(--sister-bg);border:2px solid #9fb1f3;border-radius:10px;padding:9px 13px;color:var(--sister);box-shadow:0 2px 0 rgba(51,85,224,.12),var(--shadow);line-height:1.45;transition:border-color .16s ease,transform .16s ease,box-shadow .16s ease}
.home-stat .stat-sister:hover{border-color:var(--sister);box-shadow:0 3px 0 rgba(51,85,224,.18),var(--shadow);transform:translateY(-1px);text-decoration:none}
.stat-sister-kicker{font-size:11px;font-weight:700;letter-spacing:.06em}
.stat-sister-name{font-size:13px;font-weight:800}
@media(max-width:640px){
  .home-hero{grid-template-columns:minmax(0,1fr) 108px;grid-template-rows:auto auto auto;column-gap:8px;min-height:0;padding:2px 0 7px}
  .home-site-name{grid-column:1/3;grid-row:1;font-size:14px;gap:7px;margin-top:4px}
  .home-site-name::before{width:18px;height:2px}
  .home-hero h1{grid-column:1;grid-row:2;font-size:22px;line-height:1.48;margin:3px 0 4px}
  .home-hero .home-lede{grid-column:1/3;grid-row:3;margin-top:3px}
  .home-mascot{grid-column:2;grid-row:2;width:108px;margin:-4px 0 -5px}
  .home-stat{grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
  .home-stat>div{padding:9px 7px;text-align:center}
  .home-stat .n{font-size:20px}
  .home-stat .l{white-space:nowrap}
  .home-stat .stat-sister{grid-column:1/-1;display:grid;grid-template-columns:auto 1fr;align-items:center;gap:10px;padding:10px 12px}
  .home-stat .stat-sister-name{text-align:right}
}
@media(max-width:380px){.home-hero{grid-template-columns:minmax(0,1fr) 92px}.home-hero h1{font-size:20px}.home-mascot{width:92px}}`;

// ---- 共通レイアウト ----
function layout({ title, desc, rel, body, active, extraCss = '' }) {
  const nav = [
    ['', 'ホーム', 'home'],
    ['grants.html', '助成金を探す', 'grants'],
    ['calendar.html', '締切カレンダー', 'calendar'],
    ['check.html', '適格性チェック', 'check'],
    ['saved.html', 'あとで見る <span class="saved-count" aria-label="保存件数">0</span>', 'saved'],
    ['about.html', 'このサイトについて', 'about'],
  ].map(([href, label, key]) =>
    `<a href="${rel + href || './'}"${key === active ? ' class="on"' : ''}>${label}</a>`
  ).join('');
  return `<!DOCTYPE html>
<html lang="ja">
<head>
${BUILD_SHA_META}<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${CLOUDFLARE_WEB_ANALYTICS_TOKEN}"}'></script>
<style>
:root{--bg:#f2f3f7;--card:#fff;--ink:#1c1c22;--sub:#6a6d7a;--line:#e4e5ec;--accent:#2f6f4e;
--accent-soft:#e8f2ec;--accent-line:#c9ded1;--sister:#3355e0;--sister-bg:#eef3ff;
--ok:#167c4e;--ok-bg:#e6f5ee;--chk:#966319;--chk-bg:#fbf3e2;--dl:#b5511f;--dl-bg:#fff4f0;
--shadow:0 1px 3px rgba(20,20,40,.06),0 8px 24px rgba(20,20,40,.05)}
*{box-sizing:border-box}
html{scrollbar-gutter:stable}
body{margin:0;background:var(--bg);color:var(--ink);line-height:1.7;font-size:15px;
font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Noto Sans JP",sans-serif}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
.skip-link{position:fixed;z-index:11;top:10px;left:14px;transform:translateY(-200%);padding:6px 10px;border-radius:8px;background:var(--card);color:var(--accent);font-size:13.5px;text-decoration:none}
.skip-link:focus{transform:none;outline:3px solid var(--accent);outline-offset:2px}
#main-content{scroll-margin-top:65px}
@media(min-width:360px) and (max-width:900px){
  .skip-link{left:auto;right:calc(12px + 44px + 8px)}
  .skip-link:focus+.nav .site-version{visibility:hidden}
}
@media(max-width:359px), (min-width:901px) and (max-width:1120px){
  .skip-link:focus+.nav .brand{opacity:0;pointer-events:none}
}
@media(max-width:359px){#main-content{scroll-margin-top:111px}}
.nav{background:#fff;border-bottom:1px solid var(--line);position:sticky;top:0;z-index:10}
.nav-in{max-width:900px;margin:0 auto;display:flex;gap:4px;align-items:center;padding:10px 14px}
.brand{font-weight:800;font-size:17px;margin-right:10px;color:var(--ink);flex:0 0 auto;letter-spacing:.015em}
.nav-links{display:flex;align-items:center;gap:4px;flex:1;min-width:0;flex-wrap:nowrap}
.menu-toggle{display:none;width:44px;height:44px;border:1px solid var(--line);border-radius:10px;background:#fff;color:var(--ink);padding:0;align-items:center;justify-content:center;flex-direction:column;gap:4px;cursor:pointer}
.menu-toggle .bar{display:block;width:20px;height:2px;border-radius:2px;background:currentColor;transition:transform .18s ease,opacity .18s ease}
.menu-toggle[aria-expanded="true"] .bar:nth-child(1){transform:translateY(6px) rotate(45deg)}
.menu-toggle[aria-expanded="true"] .bar:nth-child(2){opacity:0}
.menu-toggle[aria-expanded="true"] .bar:nth-child(3){transform:translateY(-6px) rotate(-45deg)}
.menu-toggle:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.nav a{padding:6px 10px;border-radius:8px;font-size:13.5px;color:var(--sub);white-space:nowrap}
.nav a.on{background:var(--accent-soft);color:var(--accent)}
@media(max-width:900px){
  .nav-in{padding:7px 12px;gap:8px;flex-wrap:wrap}
  .brand{margin-right:auto;max-width:calc(100% - 56px);font-size:15px;line-height:1.4}
  .menu-toggle{display:flex;flex:0 0 44px}
  .nav-links{display:none;flex:0 0 100%;width:100%;flex-direction:column;align-items:stretch;gap:2px;padding:8px 0 3px;border-top:1px solid var(--line)}
  .nav-links.is-open{display:flex}
  .nav .nav-links a{display:block;width:100%;padding:11px 12px;font-size:14px}
}
@media(prefers-reduced-motion:reduce){.menu-toggle .bar,.home-stat .stat-sister{transition:none}.home-stat .stat-sister:hover{transform:none}}
main{max-width:900px;margin:0 auto;padding:18px 14px 60px}
h1{font-size:22px;margin:6px 0 6px}h2{font-size:17px;margin:26px 0 12px}
.lede{color:var(--sub);margin:0 0 6px}
.site-notice{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 10px;margin:0 0 18px;padding:9px 14px;border:1px solid var(--accent-line);border-left:4px solid var(--accent);border-radius:11px;background:var(--accent-soft);color:var(--sub);font-size:12.5px;line-height:1.55}
.site-notice__label{color:var(--accent);font-size:11px;font-weight:800;letter-spacing:.08em;flex:0 0 auto}
.site-notice a{color:var(--accent);font-weight:700;text-decoration-thickness:1.5px;text-underline-offset:2px;white-space:nowrap}
.site-version{color:var(--sub);font-size:11px;font-weight:600;margin-left:8px;opacity:.75}
@media(max-width:640px){.site-notice{padding:9px 12px;font-size:12px}}
.card{background:var(--card);border-radius:14px;box-shadow:var(--shadow);padding:16px 18px;margin:12px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.tile{background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px;display:block}
.tile b{font-size:15px}.tile .c{color:var(--sub);font-size:12px}
.stat{display:flex;gap:14px;flex-wrap:wrap;margin:10px 0}
.stat>div{background:#fff;border-radius:10px;padding:10px 14px;box-shadow:var(--shadow)}
.stat .n{font-size:22px;font-weight:700}.stat .l{font-size:12px;color:var(--sub)}
.gitem{display:block;background:#fff;border:1px solid var(--line);border-radius:12px;padding:13px 15px;margin:9px 0}
.gitem:hover{border-color:var(--accent);text-decoration:none}
.gitem .t{font-weight:600;color:var(--ink)}
.gitem .m{color:var(--sub);font-size:12.5px;margin-top:2px}
.gitem-wrap{position:relative;margin:9px 0}
.gitem-wrap .gitem{margin:0;padding-right:58px;min-height:62px}
.save-toggle{min-width:44px;height:44px;border:1px solid var(--accent-line);border-radius:10px;background:#fff;color:var(--accent);font:inherit;font-weight:800;cursor:pointer;line-height:1}
.save-toggle:hover{background:var(--accent-soft)}
.save-toggle:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.save-toggle[aria-pressed="true"]{background:var(--accent);border-color:var(--accent);color:#fff}
.save-toggle:disabled{opacity:.45;cursor:not-allowed}
.save-card{position:absolute;top:8px;right:8px;z-index:1;font-size:21px}
.save-inline{width:auto;padding:0 15px;margin:10px 0 2px;line-height:1.4}
.saved-count{display:inline-grid;place-items:center;min-width:19px;height:19px;margin-left:3px;padding:0 5px;border-radius:10px;background:var(--accent-soft);color:var(--accent);font-size:11px;font-weight:800;vertical-align:middle}
.nav a.on .saved-count{background:#fff}
.saved-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:16px}
.saved-card{display:flex;flex-direction:column;background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px;box-shadow:var(--shadow)}
.saved-card h2{font-size:15px;margin:0 0 4px;line-height:1.55}
.saved-card .saved-meta{font-size:12.5px;color:var(--sub);margin:0 0 10px}
.saved-card .saved-fields{display:grid;grid-template-columns:78px 1fr;gap:5px 9px;margin:0 0 14px;font-size:13px}
.saved-card .saved-fields dt{color:var(--sub)}
.saved-card .saved-fields dd{margin:0}
.saved-actions{display:flex;gap:8px;align-items:center;margin-top:auto}
.saved-actions a{flex:1;text-align:center;padding:8px 10px;border-radius:9px;background:var(--accent-soft);font-size:13px;font-weight:700}
.saved-actions .save-toggle{flex:0 0 44px;padding:0}
.saved-tools{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:14px 0}
.quiet-button{min-height:42px;border:1px solid var(--line);border-radius:10px;background:#fff;color:var(--sub);font:inherit;padding:8px 13px;cursor:pointer}
.quiet-button:hover{border-color:var(--accent);color:var(--accent)}
.saved-empty{background:#fff;border:1px dashed var(--line);border-radius:14px;padding:24px 18px;text-align:center;color:var(--sub)}
@media(max-width:640px){.saved-grid{grid-template-columns:1fr}}
.tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.tag{font-size:11.5px;background:#f4f5fa;color:var(--sub);border-radius:6px;padding:3px 8px}
.tag.cash{background:var(--accent-soft);color:var(--accent);font-weight:600}
.tag.dl{background:var(--dl-bg);color:var(--dl);font-weight:600}
.tag.soon{background:var(--sister-bg);color:var(--sister);font-weight:600}
.cta{display:inline-block;background:var(--accent);color:#fff;padding:11px 18px;border-radius:11px;font-weight:700}
.cta:hover{text-decoration:none;opacity:.94}
.kv{margin:10px 0}.kv .k{font-size:12px;color:var(--sub)}.kv .v{font-size:15px}
ul.cond{margin:8px 0 0;padding-left:0;list-style:none}
ul.cond li{padding:7px 0;border-top:1px dashed var(--line);font-size:14px}
ul.cond li:first-child{border-top:none}
.qbox{background:var(--chk-bg);border-radius:10px;padding:12px;margin-top:12px;font-size:13px;color:var(--chk)}
.note{color:var(--sub);font-size:13px;margin-top:8px}
.src{margin-top:12px;font-size:13px}
.verified{color:var(--sub);font-size:12px;margin-top:6px}
.verified.fresh{display:inline-block;background:#f0f8f2;border:1px solid #b9dcc2;border-radius:7px;color:#2c6840;padding:6px 9px;font-weight:650}
.discl{font-size:12px;color:var(--sub);background:#fff;border:1px dashed var(--line);border-radius:10px;padding:11px 13px;margin:16px 0}
footer{border-top:1px solid var(--line);background:#fff;margin-top:30px}
.series{border-top:1px solid var(--line);background:var(--card)}
.series-in{max-width:900px;margin:0 auto;padding:20px 14px 2px}
.series-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;margin:0 0 10px}
.series-title{font-size:13px;font-weight:800;color:var(--ink);letter-spacing:.04em}
.series-lede{font-size:12px;color:var(--sub)}
.series-list{list-style:none;display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0;padding:0}
.series-card{display:flex;flex-direction:column;gap:3px;height:100%;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);text-decoration:none}
a.series-card:hover{border-color:var(--accent);background:#fff;text-decoration:none}
.series-card.is-current{border-style:dashed;background:transparent}
.series-name{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:800;line-height:1.35}
a.series-card .series-name{color:var(--accent)}
.series-arrow{font-size:11px}
.series-here{font-size:10px;font-weight:700;color:var(--sub);border:1px solid var(--line);border-radius:999px;padding:1px 6px;background:#fff}
.series-desc{font-size:11px;line-height:1.5;color:var(--sub)}
.series-abroad{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;margin:10px 0 0;font-size:11px;line-height:1.5;color:var(--sub)}
.series-abroad a{font-weight:700;color:var(--accent)}
@media(max-width:720px){.series-list{grid-template-columns:1fr}.series-in{padding:16px 14px 2px}}
.foot-in{max-width:900px;margin:0 auto;padding:18px 14px;font-size:12px;color:var(--sub)}
.foot-in a{color:var(--sub)}
.hidden{display:none}
.tabs{display:flex;gap:6px;background:#fff;border:1px solid var(--line);border-radius:12px;padding:5px;margin:8px 0 6px}
.tab{flex:1;padding:10px 6px;border:none;background:transparent;border-radius:9px;font-size:13.5px;font-weight:600;color:var(--sub);cursor:pointer;font-family:inherit}
.tab.on{background:var(--accent);color:#fff}
.tabpane{padding:6px 0 2px}
.regionbar{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 12px}
.prefgroup{margin:12px 0}
.prefgroup .gh{font-size:12px;color:var(--sub);margin:0 0 6px}
.prefs{display:flex;flex-wrap:wrap;gap:7px}
.pref{font-size:13px;border:1px solid var(--line);border-radius:8px;padding:6px 11px;background:#fafafb;color:#b4b6c0}
a.pref{color:var(--accent);border-color:var(--accent-line);background:var(--accent-soft);font-weight:600}
a.pref:hover{text-decoration:none;border-color:var(--accent)}
${extraCss}
</style>
<script>window.__SITE_TRACKING={ga4:${JSON.stringify(ANALYTICS_GA4)},adsClient:${JSON.stringify(ADSENSE_CLIENT)},privacyUrl:${JSON.stringify(rel + 'privacy.html')}};</script>
<script src="${rel}assets/tracking.js" defer></script>
</head>
<body>
<a class="skip-link" href="#main-content" tabindex="0">本文へ移動</a>
<div class="nav"><div class="nav-in"><span class="brand">${SITE_NAME}</span><span class="site-version" aria-hidden="true">${SITE_VERSION}</span><button class="menu-toggle" type="button" aria-expanded="false" aria-controls="site-menu" aria-label="メニューを開く"><span class="bar"></span><span class="bar"></span><span class="bar"></span></button><div class="nav-links" id="site-menu">${nav}</div></div></div>
<script>
(()=>{const button=document.querySelector('.menu-toggle');const menu=document.getElementById('site-menu');if(!button||!menu)return;const close=(focus=false)=>{button.setAttribute('aria-expanded','false');button.setAttribute('aria-label','メニューを開く');menu.classList.remove('is-open');if(focus)button.focus()};button.addEventListener('click',()=>{const open=button.getAttribute('aria-expanded')==='true';if(open){close()}else{button.setAttribute('aria-expanded','true');button.setAttribute('aria-label','メニューを閉じる');menu.classList.add('is-open')}});document.addEventListener('keydown',event=>{if(event.key==='Escape'&&button.getAttribute('aria-expanded')==='true')close(true)});window.addEventListener('resize',()=>{if(window.innerWidth>900)close()})})();
</script>
<script>
(()=>{const key=${JSON.stringify(SAVED_KEY)};let available=true;
const read=()=>{try{const value=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(value)?value.map(String):[]}catch(error){available=false;return[]}};
const write=(ids)=>{try{localStorage.setItem(key,JSON.stringify(Array.from(new Set(ids.map(String)))))}catch(error){available=false}sync()};
const sync=()=>{const ids=read();document.querySelectorAll('.saved-count').forEach((node)=>{node.textContent=String(ids.length)});document.querySelectorAll('[data-save-id]').forEach((button)=>{const saved=ids.includes(String(button.dataset.saveId));const name=button.dataset.saveName||'この項目';button.disabled=!available;button.setAttribute('aria-pressed',String(saved));button.setAttribute('aria-label',saved?name+'をあとで見るから外す':name+'をあとで見るに追加');button.textContent=button.classList.contains('save-inline')?(saved?'★ 保存済み':'☆ あとで見る'):(saved?'★':'☆')})};
const toggle=(id)=>{const ids=read();const value=String(id);write(ids.includes(value)?ids.filter((x)=>x!==value):[...ids,value]);window.dispatchEvent(new CustomEvent('monosashi:saved'))};
document.addEventListener('click',(event)=>{const button=event.target.closest('[data-save-id]');if(!button||button.disabled)return;event.preventDefault();toggle(button.dataset.saveId)});
window.addEventListener('storage',(event)=>{if(event.key===key)sync()});window.addEventListener('monosashi:saved',sync);window.MonosashiSaved={get:read,set:write,toggle,sync};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',sync);else sync()})();
</script>
<main id="main-content" tabindex="-1">
<aside class="site-notice" aria-label="掲載情報について"><span class="site-notice__label">BETA</span><span>掲載情報は一次情報をもとに収集・整理した参考情報です（<a href="${rel}about.html" tabindex="0">詳細</a>）。訂正・ご要望は<a href="${FORM_URL}" target="_blank" rel="noopener">フォーム</a>へ。</span></aside>
${body}
</main>
<footer><nav class="series" aria-label="ものさしシリーズ">
<div class="series-in">
<p class="series-head"><span class="series-title">ものさしシリーズ</span><span class="series-lede">名前や印象ではなく、条件と根拠で比べる。</span></p>
<ul class="series-list">
<li><a class="series-card" href="${KOUBO_URL}" target="_blank" rel="noopener"><span class="series-name">身体芸術・公募ものさし<span class="series-arrow" aria-hidden="true">↗</span></span><span class="series-desc">出演・出展・滞在制作の公募を、お金の向きつきで探す</span></a></li>
<li><span class="series-card is-current" aria-current="page"><span class="series-name">助成ものさし<span class="series-here">表示中</span></span><span class="series-desc">文化芸術の助成金を、対象・締切の根拠つきで探す</span></span></li>
<li><a class="series-card" href="https://venue.art-monosashi.com/" target="_blank" rel="noopener"><span class="series-name">会場ものさし<span class="series-arrow" aria-hidden="true">↗</span></span><span class="series-desc">全国のイベント会場を、面積・客席・料金で見比べる</span></a></li>
</ul>
<p class="series-abroad"><a href="https://mesure.art-monosashi.com/" target="_blank" rel="noopener">MESURE（海外版）<span class="series-arrow" aria-hidden="true">↗</span></a><span>カナダ・米国の公募と助成を扱う姉妹サイト。仏語主表示（英語・日本語に切替可）。</span></p>
</div>
</nav>
<div class="foot-in">
<!-- ad-slot: フッター広告（AdSense審査後に有効化） -->
掲載情報の更新には時間差があります。締切・条件は変動するため、最終判断は各助成元の最新の募集要項でご確認ください。<br>
<a href="${rel}about.html">このサイトについて</a> ・ <a href="${rel}saved.html">あとで見る</a> ・ <a href="${rel}privacy.html">プライバシー</a> ・ <a href="${rel}disclaimer.html">免責事項・情報訂正</a>
</div></footer>${body.includes('data-closes-at=') ? `
<script src="${rel}assets/deadline-display.js?v=3"></script>` : ''}
</body>
</html>`;
}

// 受付状態を締切テキストから機械判定（不確実なものは「要確認」に倒す）
function recruitStatus(p, expired = p.dlExpired) {
  const t = p.deadline || '';
  if (expired) return { label: p.period?.timed || p.applicationClosesAt ? '受付終了（締切時刻経過）' : '受付終了（締切日経過）', cls: '' };
  if (p.opensLabel) return { label: `${p.opensLabel}から受付`, cls: 'soon' };
  if (p.applicationStatus === 'partial') return { label: '一部受付', cls: 'ok' };
  if (p.applicationStatus === 'closed') return { label: '受付終了', cls: '' };
  if (p.dlUrgent) return { label: '受付中', cls: 'ok' };
  if (/締切済み|締め?切(り)?済|終了|募集は終了/.test(t)) return { label: '募集期間外（次回情報は未確認）', cls: '' };
  return { label: '募集時期は要確認', cls: '' };
}
function statusTags(p) {
  const t = [];
  const st = recruitStatus(p);
  const tagClass = st.cls === 'soon' ? ' soon' : st.cls === 'ok' ? ' dl' : '';
  t.push(`<span class="tag${tagClass}"${expiryAttrs(p, recruitStatus(p, true).label, '受付中')}>${st.label}</span>`);
  if (p.dlUrgent || p.opensLabel) t.push(`<span class="tag ${p.opensLabel ? 'soon' : 'dl'}"${expiryAttrs(p, displayDeadline(p, true))}>締切: ${esc(displayDeadline(p))}</span>`);
  else t.push(`<span class="tag">${esc(displayDeadline(p))}</span>`);
  t.push(`<span class="tag">${esc(p.amount)}</span>`);
  t.push(`<span class="tag cash">支給: ${esc(p.cashflow)}</span>`);
  return t.join('');
}
function displayDeadline(p, expired = p.dlExpired) {
  if (!expired) return p.deadline;
  return String(p.deadline).replace(/（\s*(?:受付中|募集中)\s*）\s*$/, '').trim();
}
function searchTextOf(p) {
  return [p.name, p.funder, p.region, p.deadline, p.amount, p.payment, p.cashflow, p.note,
    ...(p.conditions || []), ...genresOf(p), ...applicationOpeningSearchTextOf(p)].filter(Boolean).join(' ');
}
function expiryAttrs(item, endedText, openText) {
  if (!item.closesAt) return '';
  const replacement = endedText === undefined ? '' : ` data-ended-text="${esc(endedText)}"`;
  const opening = item.opensAt === undefined ? '' : ` data-opens-at="${item.opensAt}"`;
  const openingText = opening && openText !== undefined ? ` data-open-text="${esc(openText)}"` : '';
  return ` data-closes-at="${item.closesAt}"${replacement}${opening}${openingText}`;
}

function openCards(items, rel, limit = Infinity) {
  const cards = items.map((item, i) => gitem(item, rel, false, i >= limit)).join('');
  return `<div data-open-list${Number.isFinite(limit) ? ` data-limit="${limit}"` : ''}>${cards}</div>
<p class="note" data-empty-open${items.length ? ' hidden' : ''}>現在受付中の制度はありません。</p>`;
}

function gitem(p, rel, searchable = false, hidden = false) {
  return `<div class="gitem-wrap"${expiryAttrs(p)}${hidden ? ' hidden' : ''}${searchable ? ` data-search="${esc(searchTextOf(p))}"` : ''}><a class="gitem" href="${rel}grants/${p.id}.html">
<div class="t">${esc(p.name)}</div>
<div class="m">${esc(p.funder)} ・ ${esc(p.region)}</div>
<div class="tags">${statusTags(p)}</div></a>
<button class="save-toggle save-card" type="button" data-save-id="${esc(p.id)}" data-save-name="${esc(p.name)}" aria-pressed="false">☆</button></div>`;
}

function searchForm({ action = 'grants.html', live = false } = {}) {
  return `<form class="searchbox"${live ? ' id="grant-search"' : ''} action="${action}" method="get" role="search">
<label for="grant-q${live ? '-live' : ''}">制度名・地域・ジャンル・応募条件からフリーワード検索</label>
<div class="searchline"><input id="grant-q${live ? '-live' : ''}" name="q" type="search" autocomplete="off" placeholder="例：兵庫 舞台 個人" aria-describedby="grant-search-help${live ? '-live' : ''}"><button type="submit">探す</button></div>
<p class="search-help" id="grant-search-help${live ? '-live' : ''}">スペースで区切ると、すべての言葉を含む助成に絞れます。</p>
${live ? '<p class="search-status" id="grant-search-status" aria-live="polite"></p>' : ''}
</form>`;
}

const WRITTEN_PAGES = [];
function write(rel, html) {
  // canonical / OGP を自動注入（title・descriptionは生成済みHTMLから抽出）
  const url = BASE_URL + rel.replace(/^index\.html$/, '');
  const title = (html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || SITE_NAME;
  const desc = (html.match(/<meta name="description" content="([\s\S]*?)">/) || [])[1] || '';
  // 検索サービスの所有権確認用。各サイトのトップにだけ掲載する。
  const verification = rel === 'index.html' ? `<meta name="google-site-verification" content="PlBuSP2JDArKLIrXIVIBEsnER4HpfACs1kgpcWQDSr8" />
<meta name="msvalidate.01" content="AC786AFD96B4F441586E0E6A756D9F95" />
` : '';
  const head = `${verification}<link rel="canonical" href="${url}">
<link rel="icon" type="image/png" href="${BASE_URL}assets/mascot-grants.png">
<link rel="apple-touch-icon" href="${BASE_URL}assets/mascot-grants.png">
<meta property="og:site_name" content="${esc(SITE_NAME)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:locale" content="ja_JP">
<meta property="og:image" content="${BASE_URL}assets/og-card.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="助成ものさし — あなたの時間を、もっと芸術へ。">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${BASE_URL}assets/og-card.png">`;
  html = html.replace(/(<meta name="description" content="[\s\S]*?">)/, (meta) => `${meta}\n${head}`);
  WRITTEN_PAGES.push(rel);
  const abs = join(OUTPUT_ROOT, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, html);
}

// ---- トップ ----
{
  const featuredCount = Math.min(12, openPrograms.length);
  const genreTiles = GENRES.map((g) => {
    const n = programs.filter((p) => genresOf(p).includes(g.tag)).length;
    return `<a class="tile" href="genres/${g.key}.html"><b>${g.label}</b><div class="c">${n}制度・公開中</div></a>`;
  }).join('') + COMING.map((n) => `<div class="tile" style="opacity:.55"><b>${n}</b><div class="c">近日追加</div></div>`).join('');

  // 地域: 全国＋47都道府県＋海外（制度がある県は自動でリンク有効化、無い県はグレー）
  const CHIHO = [
    ['北海道・東北', ['北海道', '青森', '岩手', '宮城', '秋田', '山形', '福島']],
    ['関東', ['茨城', '栃木', '群馬', '埼玉', '千葉', '東京', '神奈川']],
    ['中部', ['新潟', '富山', '石川', '福井', '山梨', '長野', '岐阜', '静岡', '愛知']],
    ['近畿', ['三重', '滋賀', '京都', '大阪', '兵庫', '奈良', '和歌山']],
    ['中国', ['鳥取', '島根', '岡山', '広島', '山口']],
    ['四国', ['徳島', '香川', '愛媛', '高知']],
    ['九州・沖縄', ['福岡', '佐賀', '長崎', '熊本', '大分', '宮崎', '鹿児島', '沖縄']],
  ];
  const prefChip = (name) => activeBucketKeys.has(PREF_KEY[name])
    ? `<a class="pref" href="regions/${PREF_KEY[name]}.html">${name}</a>`
    : `<span class="pref" title="準備中">${name}</span>`;
  const nationalN = programs.filter((p) => bucketOf(p.region).key === 'national').length;
  const regionPane = `
<div class="regionbar"><a class="pref" href="regions/national.html" style="font-size:14px;padding:9px 16px">全国（${nationalN}制度）</a></div>
<p class="note" style="margin:0 0 6px">都道府県から探す（全47都道府県に対応。制度は順次拡充します。海外は準備中）</p>
${CHIHO.map(([label, prefs]) => `<div class="prefgroup"><div class="gh">${label}</div><div class="prefs">${prefs.map(prefChip).join('')}</div></div>`).join('')}
<div class="prefgroup"><div class="gh">海外</div><div class="prefs"><span class="pref" title="準備中">海外（準備中）</span></div></div>`;

  const deadlinePane = `
<p class="note" style="margin:2px 0 12px">締切・募集状況から探す。日付つきの月別カレンダーは今後拡充します。</p>
<div class="regionbar">
<a class="pref" href="calendar.html" style="font-size:14px;padding:9px 16px">いま受付中（<span data-count="open">${openPrograms.length}</span>件）</a>
<a class="pref" href="calendar.html#partial" style="font-size:14px;padding:9px 16px">一部受付（<span data-count="partial">${partialPrograms.length}</span>件）</a>
<a class="pref" href="calendar.html#past" style="font-size:14px;padding:9px 16px">募集終了・次回待ち（<span data-count="past">${otherPrograms.length}</span>件）</a>
</div>
<p><a class="cta" href="calendar.html">締切カレンダー・募集状況の一覧を見る →</a></p>`;

  const body = `
<div class="home-hero">
<p class="home-site-name">${SITE_NAME}</p>
<h1>あなたの時間を、もっと芸術へ。</h1>
<p class="lede home-lede">締切・助成額・「いつ入金されるか（支給時期）」・応募条件をまとめて確認。舞台芸術・音楽・美術・映像・文芸/伝統芸能の${programs.length}制度を収録（無料）。</p>
<div class="home-mascot"><img src="assets/mascot-grants.png" width="512" height="512" alt="芽を育てるものさしのキャラクター" fetchpriority="high" decoding="async"></div>
</div>
<div class="stat home-stat">
<div><div class="n">${programs.length}</div><div class="l">収録制度</div></div>
<div><div class="n"><span data-count="open">${openPrograms.length}</span></div><div class="l">受付中</div></div>
<div><div class="n">5</div><div class="l">ジャンル</div></div>
<a class="stat-sister" href="${KOUBO_URL}" target="_blank" rel="noopener"><span class="stat-sister-kicker">姉妹サイト</span><span class="stat-sister-name">身体芸術・公募ものさしへ →</span></a>
</div>
${searchForm()}
<p><a class="discover-home" href="discover.html">活動から支援を探す →</a></p>
<p><a class="cta" href="check.html">適格性チェックを試す →</a></p>

<div class="tabs" role="tablist">
<button class="tab on" data-tab="genre" role="tab">ジャンルから探す</button>
<button class="tab" data-tab="region" role="tab">地域から探す</button>
<button class="tab" data-tab="deadline" role="tab">締切から探す</button>
</div>
<div class="tabpane" id="tab-genre"><div class="tiles">${genreTiles}</div></div>
<div class="tabpane hidden" id="tab-region">${regionPane}</div>
<div class="tabpane hidden" id="tab-deadline">${deadlinePane}</div>

<h2>受付中の助成（<span data-count="featured">${featuredCount}</span>件を掲載）</h2>
${openPrograms.length > featuredCount ? '<p data-more-open class="note" style="margin-top:-7px">トップでは受付中の助成を一部掲載しています。</p>' : ''}
${openCards(openPrograms, '', 12)}
${openPrograms.length > featuredCount ? `<p data-more-open><a class="cta" href="calendar.html">受付中の助成をすべて見る（<span data-count="open">${openPrograms.length}</span>件）→</a></p>` : ''}
<h2>一部受付（<span data-count="partial">${partialPrograms.length}</span>件）</h2>
<div data-partial-list>${partialPrograms.map((p) => gitem(p, '')).join('')}</div>

<div class="discl">これは開発中のプロトタイプです。適格性の判定は募集要項の明示条件のみに基づく機械的なもので、採択可能性を示すものではありません。</div>
<script>
document.querySelectorAll('.tab').forEach(function(b){b.onclick=function(){
document.querySelectorAll('.tab').forEach(function(x){x.classList.remove('on');});
document.querySelectorAll('.tabpane').forEach(function(x){x.classList.add('hidden');});
b.classList.add('on');
document.getElementById('tab-'+b.dataset.tab).classList.remove('hidden');
};});
</script>`;
  write('index.html', layout({ title: `${SITE_NAME}｜文化芸術の助成金を根拠つきで探す`, desc: `文化芸術・クリエイターの助成金を、締切・助成額・支給時期・応募条件つきで探せる無料サイト。舞台芸術・音楽・美術・映像・文芸/伝統芸能の${programs.length}制度を収録。`, rel: '', active: 'home', body, extraCss: SEARCH_CSS + HOME_CSS + entryStyle }));
}

// ---- 制度一覧 ----
{
  let body = `<h1>助成金を探す（${programs.length}制度）</h1>
<p class="lede">地域別に全制度を掲載。各制度ページで締切・助成額・支給時期・応募条件・出典を確認できます。</p>
${searchForm({ live: true })}
<div class="search-empty" id="grant-search-empty" hidden>該当する助成がありません。地域名・ジャンル・条件など、言葉を短くしてお試しください。</div>`;
  for (const b of BUCKETS) {
    const list = programs.filter((p) => bucketOf(p.region).key === b.key);
    if (!list.length) continue;
    body += `<section class="search-group"><h2>${b.label}（${list.length}）</h2>${list.map((p) => gitem(p, '', true)).join('')}</section>`;
  }
  body += `<script>
(function(){
var form=document.getElementById('grant-search');
var input=document.getElementById('grant-q-live');
var status=document.getElementById('grant-search-status');
var empty=document.getElementById('grant-search-empty');
var items=Array.prototype.slice.call(document.querySelectorAll('.search-group .gitem-wrap'));
var groups=Array.prototype.slice.call(document.querySelectorAll('.search-group'));
function norm(s){return String(s||'').normalize('NFKC').toLowerCase().trim();}
function apply(){
  var terms=norm(input.value).split(/\\s+/).filter(Boolean);
  var shown=0;
  items.forEach(function(item){
    var hay=norm(item.getAttribute('data-search'));
    var match=terms.every(function(term){return hay.indexOf(term)!==-1;});
    item.hidden=!match;if(match)shown++;
  });
  groups.forEach(function(group){group.hidden=!group.querySelector('.gitem-wrap:not([hidden])');});
  empty.hidden=shown!==0;
  status.textContent=terms.length ? shown+'件見つかりました' : '${programs.length}件すべて表示しています';
}
var initial=new URLSearchParams(location.search).get('q')||'';
input.value=initial;
input.addEventListener('input',apply);
form.addEventListener('submit',function(e){
  e.preventDefault();
  var url=new URL(location.href);var q=input.value.trim();
  if(q)url.searchParams.set('q',q);else url.searchParams.delete('q');
  history.replaceState(null,'',url.pathname+url.search+url.hash);apply();
});
apply();
})();
</script>`;
  write('grants.html', layout({ title: `文化芸術の助成金一覧（${programs.length}制度）｜${SITE_NAME}`, desc: `文化芸術の助成金${programs.length}制度を地域別に一覧。締切・助成額・支給時期・応募条件つき。`, rel: '', active: 'grants', body, extraCss: SEARCH_CSS }));
}

// ---- 締切カレンダー ----
{
  const body = `<h1>締切カレンダー・募集状況</h1>
<p class="lede">「いま受付中」と「募集終了・次回の目安」を一覧。日付つきの月別カレンダーは今後拡充します。</p>
<h2>いま受付中（<span data-count="open">${openPrograms.length}</span>）</h2>
${openCards(openPrograms, '')}
<h2 id="partial">一部受付（<span data-count="partial">${partialPrograms.length}</span>）</h2>
<div data-partial-list>${partialPrograms.map((p) => gitem(p, '')).join('')}</div>
<h2 id="past">現在は募集終了・次回待ち（<span data-count="past">${otherPrograms.length}</span>）</h2>
<div data-past-list>${otherPrograms.map((p) => gitem(p, '')).join('')}</div>`;
  write('calendar.html', layout({ title: `文化芸術の助成金｜締切カレンダー｜${SITE_NAME}`, desc: `文化芸術助成の受付中・募集終了・次回の目安を一覧。`, rel: '', active: 'calendar', body }));
}

// ---- 地域別ページ ----
for (const b of BUCKETS) {
  const list = programs.filter((p) => bucketOf(p.region).key === b.key);
  const open = list.filter((p) => p.dlUrgent);
  const body = `<h1>${b.label}の文化芸術 助成金（${list.length}制度）</h1>
<p class="lede">${b.label}で応募できる舞台芸術系の助成金。締切・助成額・支給時期・応募条件つき。</p>
${open.length ? `<h2>いま受付中（<span data-count="open">${open.length}</span>）</h2>${openCards(open, '../')}` : ''}
<h2>制度一覧</h2>
${list.map((p) => gitem(p, '../')).join('')}
<p class="note"><a href="../grants.html">← 全地域の一覧に戻る</a></p>`;
  write(`regions/${b.key}.html`, layout({ title: `${b.label}の文化芸術 助成金一覧｜${SITE_NAME}`, desc: `${b.label}で応募できる文化芸術・舞台芸術の助成金${list.length}制度。締切・助成額・支給時期つき。`, rel: '../', active: 'grants', body }));
}

// ---- ジャンル別ページ ----
for (const g of GENRES) {
  const list = programs.filter((p) => genresOf(p).includes(g.tag));
  if (!list.length) continue;
  const open = list.filter((p) => p.dlUrgent);
  const otherGenres = GENRES.filter((x) => x.key !== g.key).map((x) => `<a href="${x.key}.html">${x.label}</a>`).join(' ・ ');
  const body = `<h1>${g.label}の助成金（${list.length}制度）</h1>
<p class="lede">${g.hero}の制作者・団体・フリー制作者が応募できる助成金を、全国＋東京・大阪・名古屋で掲載。締切・助成額・支給時期・応募条件つき。</p>
<p class="note">ほかのジャンル: ${otherGenres}（美術・映像などは順次追加）</p>
${open.length ? `<h2>いま受付中（<span data-count="open">${open.length}</span>）</h2>${openCards(open, '../')}` : ''}
<h2>制度一覧</h2>
${list.map((p) => gitem(p, '../')).join('')}`;
  write(`genres/${g.key}.html`, layout({ title: `${g.label}の助成金一覧（${list.length}制度）｜${SITE_NAME}`, desc: `${g.hero}の助成金${list.length}制度。締切・助成額・支給時期・応募条件つき。`, rel: '../', active: 'grants', body }));
}

// ---- 制度別ページ ----
const ALTERNATIVE_CSS = `
.alternatives h2{margin:0}
.alternatives a{display:flex;flex-direction:column;justify-content:center;min-height:44px;text-decoration:underline;text-underline-offset:3px;overflow-wrap:anywhere}
.alternatives [data-choice]{padding:8px 0;border-bottom:1px solid var(--line);text-decoration:none}
.alternatives strong{text-decoration:underline;text-underline-offset:3px}
.alternatives small{font-size:13px;color:var(--sub)}
.alternatives [hidden],.alternatives[hidden]{display:none}`;

// Use the same status and deadline as the listing. A broad genre tag alone
// does not make an out-of-area grant suitable for a local project.
function alternatives(p) {
  if (!p.closesAt && !/^(受付終了|募集期間外)/.test(recruitStatus(p).label)) return '';
  const area = bucketOf(p.region);
  const choices = [];
  for (const q of openPrograms) {
    if (p.id === q.id || q.applicationStatus || !(q.closesAt > (p.closesAt || referenceDate.getTime()))) continue;
    if (/予算の範囲内|先着|定員|要確認/.test(q.deadline)) continue;
    const common = (p.genres || []).filter(tag => q.genres?.includes(tag));
    if (!common.length) continue;
    const local = area.key !== 'national' && p.region.startsWith(area.label)
      && q.region.startsWith(area.label) && (p.region.startsWith(q.region) || q.region.startsWith(p.region));
    const nationwide = q.region === '全国' && p.genres.length <= 2 && common.includes(q.genres[0]);
    if (!local && !nationwide) continue;
    choices.push({item:q, until:q.closesAt, rank:(local ? 10 : 0) + common.length,
      reason:[q.region, common.join('・'), q.amount].join(' ／ '),
      scope:nationwide ? q.conditions.find(c => !/^(個人・団体いずれも応募可|ジャンル不問)。?$/.test(c)) : ''});
  }
  const rows = choices.sort((a,b) => b.rank - a.rank || a.item.closesAt - b.item.closesAt)
    .slice(0,3).map(({item,until,reason,scope}) => `<a data-choice href="${esc(item.id)}.html" data-closes-at="${until}">
<strong>${esc(item.name)}</strong>
<small>${esc(reason)}</small>${scope ? `<small>${esc(scope)}</small>` : ''}
<small>${esc(displayDeadline(item))}</small></a>`).join('');
  return `<section class="card alternatives" data-alternatives data-nosnippet${expiryAttrs(p)}${p.closesAt ? ' hidden' : ''}>
${rows ? `<h2>同じ分野で受付中の助成</h2>${rows}` : ''}
<a href="../calendar.html">受付中の助成を一覧で見る</a>
</section>`;
}


for (const p of programs) {
  const panel = alternatives(p);
  const related = programs.filter((q) => q.funder === p.funder && q.id !== p.id).slice(0, 5);
  const genreLinks = genresOf(p).map((tag) => {
    const g = GENRES.find((x) => x.tag === tag);
    return g ? `<a href="../genres/${g.key}.html">${g.label}</a>` : esc(tag);
  }).join(' ・ ');
  const body = `<p class="note"><a href="../grants.html">助成金一覧</a> ／ <a href="../regions/${bucketOf(p.region).key}.html">${esc(bucketOf(p.region).label)}</a> ／ ${genreLinks}</p>
<h1>${esc(p.name)}</h1>
<p class="lede">${esc(p.funder)} ・ ${esc(p.region)}</p>
<div class="tags">${statusTags(p)}</div>
<button class="save-toggle save-inline" type="button" data-save-id="${esc(p.id)}" data-save-name="${esc(p.name)}" aria-pressed="false">☆ あとで見る</button>
<a class="discover-entry" href="../discover.html">活動から別の支援を探す →</a>
${panel}
<div class="card">
<div class="kv"><div class="k">受付状態</div><div class="v"${expiryAttrs(p, recruitStatus(p, true).label, '受付中')}>${recruitStatus(p).label}</div></div>
<div class="kv"><div class="k">受付状況・締切</div><div class="v"${expiryAttrs(p, displayDeadline(p, true))}>${esc(displayDeadline(p))}</div></div>
<div class="kv"><div class="k">助成額</div><div class="v">${esc(p.amount)}</div></div>
<div class="kv"><div class="k">支給時期（キャッシュフロー）</div><div class="v">${esc(p.cashflow)}<br><span class="note">${esc(p.payment)}</span></div></div>
<div class="kv"><div class="k">主な応募条件</div><ul class="cond">${p.conditions.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>
${p.note ? `<p class="note">ℹ️ ${esc(p.note)}</p>` : ''}
${p.funderQ ? `<div class="qbox"><b>助成元への確認事項</b><br>${esc(p.funderQ)}</div>` : ''}
<div class="src">📄 出典: <a href="${esc(p.src)}" target="_blank" rel="noopener">${esc(p.srcLabel || p.funder + ' 公式ページ')}</a></div>
${(p.relatedSources || []).map((source) => `<p class="note"><a href="${esc(source.url)}" target="_blank" rel="noopener">${esc(source.label)}</a></p>`).join('')}
${p.verified ? `<p class="verified fresh">✓ 最終確認：${esc(p.verified)}（${esc(p.verificationSource || '主催者公式ページ')}）</p>` : ''}
<p class="verified">掲載情報は更新のタイミングにより、最新の募集状況と異なる場合があります。応募前に必ず公式の最新要項をご確認ください。</p>
</div>
<p><a class="cta" href="../check.html">自分の条件で助成金を探す →</a></p>
<!-- ad-slot: 記事内広告。ADSENSE_CLIENT 設定時に自動広告で配信（同意後のみ） -->
${related.length ? `<h2>同じ助成元の他の制度</h2>${related.map((q) => gitem(q, '../')).join('')}` : ''}
<div class="discl">判定・掲載情報は募集要項の明示内容に基づく参考情報で、採択可能性や最終的な適格性を保証するものではありません。応募前に必ず公式の最新要項をご確認ください。</div>`;
  write(`grants/${p.id}.html`, layout({ title: `${p.name}｜応募条件・助成額・締切｜${SITE_NAME}`, desc: `${p.funder}「${p.name}」の募集情報。${p.region}。${p.amount}。支給時期・締切・応募条件と公式の出典を掲載しています。`, rel: '../', active: 'grants', body, extraCss: entryStyle + (panel ? ALTERNATIVE_CSS : '') }));
}

// ---- 活動から支援を探す ----
{
  const guide = JSON.parse(readFileSync(join(ROOT, 'data/discovery-topics.json'), 'utf8'));
  const body = discoveryBody({guide, programs, now: referenceDate.getTime(), escape: esc});
  write('discover.html', layout({
    title: '活動から支援を探す｜助成ものさし',
    desc: '公演、映画、写真集、子どもの創作など、活動の目的から助成や支援を探せます。公式資料と応募前に確かめたい条件を案内します。',
    rel: '', body, extraCss: discoveryStyle,
  }));
}

// ---- あとで見る・比較 ----
{
  const savedData = JSON.stringify(programs.map((p) => ({
    id: String(p.id), name: p.name, funder: p.funder, region: p.region,
    deadline: p.dlExpired ? '受付終了 ／ ' + displayDeadline(p) : p.deadline,
    closesAt: p.closesAt, opensAt: p.opensAt, opensLabel: p.opensLabel, amount: p.amount, cashflow: p.cashflow,
  }))).replace(/</g, '\\u003c');
  const body = `<h1>あとで見る・比較</h1>
<p class="lede">気になる助成を一時保存し、締切・助成額・支給時期を横に並べて比べられます。</p>
<div class="discl">保存先はこの端末のブラウザ内だけです。内容は本サイトのサーバーへ送信されません。ブラウザのサイトデータを削除すると保存も消えます。</div>
<div class="saved-tools"><p class="note" id="saved-summary" aria-live="polite">保存した助成を読み込んでいます。</p><button class="quiet-button" id="saved-clear" type="button">すべて外す</button></div>
<div class="saved-empty" id="saved-empty" hidden>まだ保存した助成はありません。<br><a href="grants.html">助成金一覧</a>の☆を押すと、ここで比較できます。</div>
<div class="saved-grid" id="saved-list"></div>
<script type="application/json" id="saved-data">${savedData}</script>
<script>
(()=>{const records=JSON.parse(document.getElementById('saved-data').textContent);const byId=new Map(records.map((item)=>[String(item.id),item]));const list=document.getElementById('saved-list');const empty=document.getElementById('saved-empty');const summary=document.getElementById('saved-summary');const clear=document.getElementById('saved-clear');
const escapeHtml=(value)=>String(value??'').replace(/[&<>\"]/g,(char)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[char]));
function deadlineAttrs(item){
  if (item.closesAt === undefined) return '';
  const deadline = escapeHtml(item.deadline);
  const opening = item.opensAt === undefined ? '' : ' data-opens-at="'+item.opensAt+'" data-open-text="'+deadline+'"';
  return ' data-closes-at="'+item.closesAt+'" data-ended-text="受付終了 ／ '+deadline+'"'+opening;
}
function render(){const ids=window.MonosashiSaved.get();const items=ids.map((id)=>byId.get(String(id))).filter(Boolean);summary.textContent=items.length?items.length+'件を保存しています':'保存は0件です';empty.hidden=items.length!==0;clear.hidden=items.length===0;list.innerHTML=items.map((item)=>'<article class="saved-card"><h2><a href="grants/'+escapeHtml(item.id)+'.html">'+escapeHtml(item.name)+'</a></h2><p class="saved-meta">'+escapeHtml(item.funder)+' ・ '+escapeHtml(item.region)+'</p><dl class="saved-fields"><dt>締切</dt><dd'+deadlineAttrs(item)+'>'+escapeHtml(item.opensLabel ? item.opensLabel+'から受付 ／ '+item.deadline : item.deadline)+'</dd><dt>助成額</dt><dd>'+escapeHtml(item.amount)+'</dd><dt>支給時期</dt><dd>'+escapeHtml(item.cashflow)+'</dd></dl><div class="saved-actions"><a href="grants/'+escapeHtml(item.id)+'.html">詳細を見る</a><button class="save-toggle" type="button" data-save-id="'+escapeHtml(item.id)+'" data-save-name="'+escapeHtml(item.name)+'" aria-pressed="true">★</button></div></article>').join('');window.MonosashiSaved.sync();window.dispatchEvent(new Event('monosashi:deadlines'))}
clear.addEventListener('click',()=>{window.MonosashiSaved.set([]);window.dispatchEvent(new CustomEvent('monosashi:saved'))});window.addEventListener('monosashi:saved',render);render()})();
</script>`;
  write('saved.html', layout({ title: `あとで見る・比較｜${SITE_NAME}`, desc: `気になる文化芸術助成を端末内に保存し、締切・助成額・支給時期を比較できます。`, rel: '', active: 'saved', body }));
}

// ---- ポリシー系 ----
write('about.html', layout({
  title: `このサイトについて｜${SITE_NAME}`, desc: `${SITE_NAME}の目的・情報源・更新方針。`, rel: '', active: 'about',
  body: `<h1>このサイトについて</h1>
<div class="card">
<section class="mission" aria-labelledby="mission-heading">
<h2 id="mission-heading">あなたの時間を、もっと芸術へ。</h2>
<p>作品をつくること。稽古を重ねること。人と出会い、観客へ届けること。文化芸術に関わる人の時間と力が、できるだけそうした営みに使われてほしい——それが、このプロジェクトで最も大切にしている思いです。</p>
<p>一方で、助成金を探し、長い募集要項を読み、自分が対象かを確かめ、締切・必要書類・支給時期を整理する作業には、多くの時間と体力が必要です。創作を支えるはずの制度を利用するために、創作へ向ける力が削られてしまう。助成ものさしは、その負担を少しでも小さくするために生まれました。</p>
<p>申請そのものをなくすことはできません。それでも、散らばった条件と根拠を見つけやすくし、「探す・比べる・確かめる」時間を短くすることはできます。事務作業に費やす時間を減らし、あなたの時間と力を、もっと芸術へ戻すことを目指しています。</p>
</section>
<h2>助成ものさしについて</h2>
<p>${SITE_NAME}は、文化芸術・クリエイターのための助成金・補助金を、締切・助成額・「いつ入金されるか（支給時期）」・応募条件つきで探せる無料サイトです。舞台芸術・音楽・美術・映像・文芸/伝統芸能の5ジャンル、全国＋47都道府県・市区町村の${programs.length}制度を収録しています。</p>
<p>名前の「ものさし」には、自分の活動と募集条件を照らし合わせて「応募できるか（合うか）」を測るための道具でありたい、という思いを込めています。採択を約束するのではなく、根拠となる条文とともに判断材料をお渡しします。</p>
<h2>特徴</h2>
<ul>
<li>単なる一覧ではなく、応募条件を根拠つきで示し、適格性チェック機能で「自分が合うか」を確認できます。</li>
<li>舞台芸術の資金繰りに直結する「支給時期（前払い／概算払い／精算払い）」を第一級の情報として掲載しています。</li>
<li>各制度に出典（公式ページ）を明記し、募集要項の条件を整理しています。</li>
</ul>
<h2>情報源と更新</h2>
<p>掲載情報は各助成元の公式サイト・募集要項をもとに収集・整理しています。制度は毎年変わり、更新には時間差があります。応募前には必ず各助成元の最新要項をご確認ください。</p>
<p>掲載内容の誤り・更新のご連絡は <a href="disclaimer.html">情報訂正の窓口</a> へ。</p>
</div>`,
  extraCss: `.mission{background:var(--accent-soft);border-left:4px solid var(--accent);border-radius:12px;padding:16px 18px;margin:0 0 24px}
.mission h2{margin:0 0 8px;font-size:20px;line-height:1.5;color:var(--accent)}
.mission p{margin:9px 0}`,
}));

write('privacy.html', layout({
  title: `プライバシーポリシー｜${SITE_NAME}`, desc: `${SITE_NAME}のプライバシーポリシー。`, rel: '', active: 'about',
  body: `<h1>プライバシーポリシー</h1>
<div class="card">
<h2>アクセス解析・Cookie</h2>
<p>当サイトでは、ページの改善のために <a href="https://www.cloudflare.com/web-analytics/">Cloudflare Web Analytics</a> を利用しています。閲覧されたページ、参照元のサイト、端末の種類、読み込み時間などを集計します。この計測にはCookieを使いません。</p>
${ANALYTICS_GA4 || ADSENSE_CLIENT ? `<p>Google Analyticsや広告のスクリプトは、初回の同意画面で「同意する」を選んだ場合にのみ読み込みます。同意の選択はブラウザに保存され、サイトデータを削除すると取り消せます。</p>` : '<p>現在、Google Analyticsと広告配信は利用していません。</p>'}
<h2>広告について</h2>
<p>本サイトは運営費のためにディスプレイ広告（Google AdSense 等）を掲載する場合があります。広告の配信にはCookie等が利用され、同意画面で同意した場合にのみ読み込まれます。広告の内容・配信は配信事業者により行われ、助成情報の掲載内容や適格性の判定結果・並び順に影響することはありません。（本サイトでは商用サービスへのアフィリエイト送客は行いません。）</p>
<h2>適格性チェックの入力内容について</h2>
<p>適格性チェックツールに入力いただいた条件（拠点・分野・実績など）は、<strong>お使いのブラウザ内でのみ処理され、本サイトのサーバーや第三者に送信されることはありません</strong>。ページを閉じると入力内容は破棄されます。</p>
<h2>「あとで見る」の保存内容について</h2>
<p>「あとで見る」で選んだ制度の識別情報は、お使いのブラウザのlocalStorageにのみ保存され、本サイトのサーバーや第三者には送信されません。ブラウザのサイトデータを削除すると保存内容も消去されます。</p>
<h2>個人情報</h2>
<p>本サイトはお問い合わせ等でいただいた個人情報を、対応の目的以外に利用しません。第三者への提供は法令に基づく場合を除き行いません。</p>
<p>お問い合わせ・訂正のご連絡は <a href="disclaimer.html">情報訂正の窓口</a> へ。</p>
</div>`,
}));

write('disclaimer.html', layout({
  title: `免責事項・情報訂正の窓口｜${SITE_NAME}`, desc: `${SITE_NAME}の免責事項と情報訂正の連絡先。`, rel: '', active: 'about',
  body: `<h1>免責事項・情報訂正の窓口</h1>
<div class="card">
<h2>免責</h2>
<p>本サイトの掲載情報および適格性チェックの結果は、募集要項の明示内容に基づく参考情報です。「適格」ではなく「条件上、該当の可能性がある」ことを示すもので、採択可能性・最終的な適格性を保証しません。応募の最終判断は必ず各助成元の最新の募集要項でご確認ください。締切・金額・条件は変動します。</p>
<h2>情報訂正の窓口</h2>
<p>掲載内容の誤り・古い情報にお気づきの場合、また掲載制度に関するご連絡、ご要望・ご意見は下記フォームへお寄せください。確認のうえ速やかに修正します。</p>
<p><a class="cta" href="${FORM_URL}" target="_blank" rel="noopener">ご意見・情報訂正フォームを開く →</a></p>
<p class="note">匿名で送信できます。返信をご希望の場合のみ、フォーム内でメールアドレスをご記入ください。入力内容は運営者のみが確認します。</p>
<h2>更新履歴</h2>
<ul>
<li>2026-07-18: ${programs.length}制度に拡充（全国47都道府県の主要市区町村まで収録）。適格性チェックを全5ジャンル・全制度対応に拡張。</li>
<li>2026-07-17: サイト公開。全国＋東京・大阪・名古屋の46制度でスタートし、同日中に155制度・全47都道府県対応まで拡充。</li>
</ul>
</div>`,
}));

// 公開用の判定データは一覧と同じ締切判定を使う。開発時の原本はそのまま残す。
if (OUTPUT_ROOT !== ROOT) {
  const checkPage = readFileSync(join(ROOT, 'check.html'), 'utf8');
  const publishedPrograms = programs.map((p) => ({
    id: p.id,
    name: p.name,
    funder: p.funder,
    region: p.region,
    deadline: displayDeadline(p),
    dlUrgent: p.dlUrgent,
    closesAt: p.closesAt,
    opensAt: p.opensAt,
    statusLabel: recruitStatus(p).label,
    endedLabel: p.closesAt ? recruitStatus(p, true).label : undefined,
    amount: p.amount,
    payment: p.payment,
    cashflow: p.cashflow,
    src: p.src,
    srcLabel: p.srcLabel,
    note: p.note,
    funderQ: p.funderQ,
    verified: p.verified,
    verificationSource: p.verificationSource,
    genres: p.genres,
    conditions: p.conditions,
  }));
  mkdirSync(join(OUTPUT_ROOT, 'data'), { recursive: true });
  writeFileSync(join(OUTPUT_ROOT, 'data/programs.data.json'), JSON.stringify(publishedPrograms));
  writeFileSync(join(OUTPUT_ROOT, 'check.html'), checkPage.replace('<head>\n', () => '<head>\n' + BUILD_SHA_META));
}

// ---- sitemap.xml / robots.txt ----
{
  const staticPages = ['check.html'];
  const pages = [...WRITTEN_PAGES, ...staticPages];
  // 出典の確認日とページの変更日は異なるため、lastmod は付けない。
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map((rel) => {
    const canonical = readFileSync(join(OUTPUT_ROOT, rel), 'utf8').match(/<link rel="canonical" href="([^"]+)">/)?.[1];
    if (canonical !== BASE_URL + rel.replace(/^index\.html$/, '')) throw new Error(`Wrong canonical: ${rel}`);
    return `<url><loc>${canonical}</loc></url>`;
  }).join('\n')}
</urlset>`;
  writeFileSync(join(OUTPUT_ROOT, 'sitemap.xml'), sitemap);
  writeFileSync(join(OUTPUT_ROOT, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${BASE_URL}sitemap.xml\n`);
}

console.log(`Generated: index, grants, calendar, ${BUCKETS.length} regions, ${GENRES.length} genres, ${programs.length} grant pages, 3 policy pages, sitemap(${WRITTEN_PAGES.length + 1} urls), robots.txt.`);
