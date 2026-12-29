// check.html の判定ロジックのスモークテスト（node:vm でスクリプトを実行し、代表シナリオを検証）
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
const ROOT = dirname(fileURLToPath(import.meta.url));
const site = process.argv[2] ? resolve(process.argv[2]) : ROOT;
const html = readFileSync(join(site, 'check.html'), 'utf8');
const source = JSON.parse(readFileSync(join(ROOT, 'data/programs.data.json'), 'utf8'));

// メインスクリプト（tracking系を除く）を抽出
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).filter((s) => !s.includes('__SITE_TRACKING'));
const code = scripts.join('\n') + '\nglobalThis.__test = { get ALL_PROGRAMS() { return ALL_PROGRAMS; }, PROGRAMS, programsReady, assess, genericRulesFor, readProfile, run, state };';

// 最小限のDOMスタブ
const el = () => {
  const attributes = new Map();
  return {
    innerHTML: '', textContent: '', value: '', disabled: true, classList: { toggle() {}, add() {}, remove() {} }, dataset: {}, onclick: null,
    listeners: new Map(),
    insertAdjacentHTML(position, html) { this.innerHTML += html; },
    replaceChildren(...options) { this.options = options; },
    addEventListener(type, listener) { this.listeners.set(type, listener); },
    setAttribute(name, value) { attributes.set(name, value); },
    getAttribute(name) { return attributes.get(name) ?? null; },
    focus() { this.focused = true; }, scrollIntoView() {},
  };
};
async function startChecker(fetch) {
  const elements = new Map();
  const getElementById = id => {
    if (!elements.has(id)) elements.set(id, el());
    return elements.get(id);
  };
  const sandbox = {
    document: { getElementById, querySelectorAll: () => [], querySelector: () => el(), addEventListener() {} },
    window: { scrollTo() {}, addEventListener() {}, dispatchEvent() {}, innerWidth: 1024 },
    fetch,
    AbortController, Event, setTimeout, clearTimeout,
    Option: function Option(label, value) { this.text = label; this.value = value; },
    console: { warn() {} },
  };
  vm.runInNewContext(code, sandbox);
  await sandbox.__test.programsReady;
  sandbox.__test.getElementById = getElementById;
  return sandbox.__test;
}

const deliveredById = new Map();
const { ALL_PROGRAMS, PROGRAMS, assess, genericRulesFor, readProfile, run, state, getElementById } = await startChecker(async url => ({
  ok: true,
  json() {
    const records = JSON.parse(readFileSync(join(site, url), 'utf8'));
    for (const record of records) deliveredById.set(record.id, record);
    return records;
  },
}));
const profile = (over = {}) => ({
  applicantKind: 'organization', legalForm: 'voluntary_association', foundedYear: 2021,
  age: 34, worksCreated: 5, prefecture: '東京都', city: '', genres: ['演劇'],
  paidPerfs3yr: 2, yearsActive: 4, activityType: 'self_produced_performance',
  venuePref: '東京都', doubleFunding: 'no', ...over,
});

let fail = 0;
const t = (name, cond) => { if (cond) console.log('  ✓ ' + name); else { console.error('  ✗ ' + name); fail++; } };

console.log('1. 全件ロード');
const sourceIds = new Set(source.map(p => p.id));
t('すべての掲載IDを重複なく判定対象にする', ALL_PROGRAMS.length === source.length &&
  new Set(ALL_PROGRAMS.map(p => p.id)).size === sourceIds.size && ALL_PROGRAMS.every(p => sourceIds.has(p.id)));
t('最終確認日は YYYY-MM-DD 形式', source.every((p) => !p.verified || /^\d{4}-\d{2}-\d{2}$/.test(p.verified)));
t('最終確認済み案件には確認元がある', source.every((p) => !p.verified || Boolean(p.verificationSource)));
const byId = new Map(ALL_PROGRAMS.map(p => [p.id, p]));
t('個別ルールを保持する', PROGRAMS.every(p => !sourceIds.has(p.id) || byId.get(p.id)?.rules === p.rules));
t('個別ルールの制度にも配信データの締切を使う', PROGRAMS.every(p =>
  !sourceIds.has(p.id) || byId.get(p.id)?.deadline === deliveredById.get(p.id)?.deadline));
if (site !== ROOT) {
  t('公開データに全制度の受付状態を含む', ALL_PROGRAMS.every(p => Boolean(p.statusLabel)));
  const buildDay = readFileSync(join(site, 'index.html'), 'utf8').match(/v(\d{4}\.\d{2}\.\d{2})/)[1].replaceAll('.', '-');
  t('一部受付と期限経過後の表示が一致する', source.filter(p => p.applicationStatus === 'partial').every(p => {
    const ended = p.applicationDeadlines?.length && p.applicationDeadlines.every(date => date < buildDay);
    return byId.get(p.id)?.statusLabel === (ended ? '受付終了（締切日経過）' : '一部受付');
  }));
}
const unavailable = await startChecker(async () => ({ ok: false, status: 404 }));
t('制度データが取得できない場合は内蔵の個別ルールだけで判定できる',
  unavailable.ALL_PROGRAMS === unavailable.PROGRAMS);

console.log('2. 全制度×代表プロファイルでエラーなく判定できる');
const profiles = [profile(), profile({ applicantKind: 'individual', genres: ['美術'] }), profile({ prefecture: '三重県', city: '津市', genres: ['文芸・伝統芸能'] }), profile({ prefecture: '愛媛県', city: '松山市', genres: ['音楽', '映像'] })];
let crashed = 0;
for (const pf of profiles) for (const pr of ALL_PROGRAMS) {
  try { const a = assess(pr, pf); if (!['eligible', 'needs_check', 'ineligible'].includes(a.verdict)) crashed++; }
  catch { crashed++; }
}
t(`${ALL_PROGRAMS.length}件×${profiles.length}プロファイル=全${ALL_PROGRAMS.length * profiles.length}判定がエラーゼロ`, crashed === 0);

console.log('3. 地域マッチング（汎用エンジン）');
const himeji = ALL_PROGRAMS.find((p) => p.id === 'himeji_bunka_katsudo');
t('姫路市民→姫路市制度は不一致にならない', assess(himeji, profile({ prefecture: '兵庫県', city: '姫路市', applicantKind: 'individual' })).verdict !== 'ineligible');
t('東京都民→姫路市制度は不一致', assess(himeji, profile()).verdict === 'ineligible');
t('兵庫県民(市未入力)→姫路市制度は要確認どまり', assess(himeji, profile({ prefecture: '兵庫県' })).verdict !== 'ineligible');

console.log('4. 誤FAIL対策（団体要件の扱い）');
const yokkaichi = ALL_PROGRAMS.find((p) => p.id === 'yokkaichi_shimin_bunka'); // 「個人不可」明記 → FAILでよい
const a1 = assess(yokkaichi, profile({ prefecture: '三重県', city: '四日市市', applicantKind: 'individual' }));
t('「個人不可」明記の制度は個人にFAIL', a1.verdict === 'ineligible');
const kashihara = ALL_PROGRAMS.find((p) => p.id === 'kashihara_shimin_katsudo'); // 「5人以上…個人不可」明記 → FAILが正しい
const a2 = assess(kashihara, profile({ prefecture: '奈良県', city: '橿原市', applicantKind: 'individual' }));
t('「個人不可」明記（橿原市）も個人にFAIL', a2.verdict === 'ineligible');
const synth = { rules: genericRulesFor({ region: '全国', genres: ['舞台'], conditions: ['5人以上の団体で構成されることが望ましい'] }) };
const a3 = assess(synth, profile({ applicantKind: 'individual' }));
t('人数要件のみ（個人不可の明記なし）は個人にFAILせず要確認', a3.verdict !== 'ineligible');
const kyoto = ALL_PROGRAMS.find((p) => p.id === 'kyoto_shorei'); // 「個人（1名）またはグループ（2名以上）」→ 個人OK明記
const a4 = assess(kyoto, profile({ prefecture: '京都府', city: '京都市', applicantKind: 'individual' }));
t('個人OK明記＋人数表記あり（京都市）は個人にFAILしない', a4.verdict !== 'ineligible');
t('個人OK明記の制度に「団体要件の可能性」を出さない', !a4.results.some((r) => /団体要件の可能性/.test(r.txt)));

console.log('5. ジャンル判定（未検証の一括タグは美術/映像/文芸をCHECKに倒す）');
const generic5 = ALL_PROGRAMS.find((p) => p.generic && p.genres.length === 5);
const g1 = assess(generic5, profile({ genres: ['美術'], prefecture: '東京都' }));
t('5ジャンル一括タグ制度で美術選択→ジャンル項目がPASSでなくCHECK', g1.results.some((r) => r.result === 'needs_check' && /対象分野/.test(r.txt)));

console.log('6. 個別ルール（手厚い66件）が壊れていない');
const act = ALL_PROGRAMS.find((p) => p.id === 'act_c1');
t('都内団体・演劇→ACT-Iは該当可能性あり', assess(act, profile()).verdict === 'eligible');
t('都外→ACT-Iは不一致', assess(act, profile({ prefecture: '大阪府' })).verdict === 'ineligible');
const pola = ALL_PROGRAMS.find((p) => p.id === 'pola_zaigai');
t('39歳個人・美術→ポーラ在外研修は不一致でない', assess(pola, profile({ applicantKind: 'individual', age: 39, genres: ['美術'] })).verdict !== 'ineligible');
t('45歳個人・美術→ポーラ在外研修は年齢で不一致', assess(pola, profile({ applicantKind: 'individual', age: 45, genres: ['美術'] })).verdict === 'ineligible');

console.log('7. 空欄と入力済みの値を区別する');
const prefecture = getElementById('prefecture');
const prefectureError = getElementById('prefecture-error');
const results = getElementById('results');
run();
t('都道府県が空なら結果を出さず、エラー表示とフォーカス移動を行う',
  !results.innerHTML && prefecture.focused && prefecture.getAttribute('aria-invalid') === 'true' &&
  !prefectureError.hidden && prefectureError.textContent === '都道府県を選んでください');
prefecture.value = '東京都';
prefecture.listeners.get('change')();
t('都道府県を選んだらエラーが消える',
  prefecture.getAttribute('aria-invalid') === 'false' && prefectureError.hidden && !prefectureError.textContent);

const blank = readProfile();
t('都道府県以外が空なら、団体・都道府県を除いて値を補わない',
  blank.applicantKind === 'organization' && blank.prefecture === '東京都' && blank.genres.length === 0 &&
  Object.entries(blank).every(([key, value]) => ['applicantKind', 'prefecture', 'genres'].includes(key) || value === null));
const blankAssessments = ALL_PROGRAMS.map(p => assess(p, blank));
t('都道府県だけでは全制度で該当可能性ありが0件',
  blankAssessments.every(a => a.verdict !== 'eligible'));
t('未入力の欄を読んだルールは全制度で要確認になり、その欄の理由が出る',
  ALL_PROGRAMS.every((program, index) => program.rules.every((rule, ruleIndex) => {
    let readBlank = false;
    const tracked = new Proxy(blank, { get(p, key) {
      if (key !== 'city' && (p[key] === null || key === 'genres')) readBlank = true;
      return p[key];
    } });
    const original = rule(tracked);
    const actual = blankAssessments[index].results[ruleIndex];
    return readBlank ? actual.result === 'needs_check' && /入力すると判定できます|公式の要項で/.test(actual.why)
      : actual.result === original.result;
  })));

run();
const missingSummary = results.innerHTML.match(/<p class="hint">未入力: ([^<]+)<\/p>/)?.[1] ?? '';
t('件数の直後には読まれた未入力欄だけを案内する',
  results.innerHTML.includes('該当可能性あり 0') && /設立年.*活動年数/.test(missingSummary) &&
  !/年齢|作品数|総事業費|区内での公開事業|市区町村/.test(missingSummary));

const missingAge = assess(pola, profile({ applicantKind: 'individual', age: null, genres: ['美術'] }));
t('個人の年齢だけが空なら年齢条件と制度は要確認',
  missingAge.verdict === 'needs_check' && missingAge.results.some(r => r.result === 'needs_check' &&
    r.why === '「年齢」が未入力です。入力すると判定できます') && missingAge.missingFields.join() === 'age');
t('分野だけが空なら個別ルールと汎用ルールの分野条件は要確認',
  [act, generic5].every(program => assess(program, profile({ genres: [] })).results.some(r =>
    r.result === 'needs_check' && r.why === '「分野」が未入力です。入力すると判定できます')));

getElementById('age').value = '39';
getElementById('worksCreated').value = '5';
const org = readProfile();
const hiddenAge = assess(pola, { ...org, genres: ['美術'] });
t('団体では隠れた年齢と作品数を使わず、年齢条件は公式要項を案内する',
  org.age === null && org.worksCreated === null && !hiddenAge.missingFields.includes('age') &&
  hiddenAge.results.some(r => r.result === 'needs_check' && r.why === '個人の年齢が条件です。公式の要項で確かめてください'));
getElementById('legalForm').value = 'stock_company';
getElementById('foundedYear').value = '2021';
state.applicantKind = 'individual';
const ind = readProfile();
t('個人では隠れた法人格と設立年を使わず、朝日新聞文化財団の非営利条件を通す',
  ind.legalForm === null && ind.foundedYear === null &&
  assess(byId.get('asahi'), ind).results[0].result === 'pass');

const career = byId.get('cln_career');
for (const [input, expected] of [
  ['', 'needs_check'], ['0', 'fail'], ['16', 'fail'], ['17', 'needs_check'],
  ['18', 'pass'], ['38', 'pass'], ['39', 'needs_check'], ['40', 'fail'],
  ['-1', 'needs_check'], ['18.5', 'needs_check'], ['4e1', 'fail'],
]) {
  getElementById('age').value = input;
  const { age, invalidAge } = readProfile();
  const actual = assess(career, profile({ applicantKind: 'individual', city: '名古屋市', age, invalidAge }));
  const rule = actual.results.find(r => r.txt.includes('18〜39歳'));
  t('名古屋のキャリアアップ支援は3月末の年齢から5月28日時点を判定 ' + (input || '未入力'),
    rule?.result === expected && rule.txt.includes('2026年5月28日') &&
    actual.missingFields.includes('age') === (input === '') &&
    (!['-1', '18.5'].includes(input) || rule.why.includes('0以上の整数')) &&
    (expected === 'fail') === (actual.verdict === 'ineligible') &&
    (age !== 0 || rule.why.includes('18歳未満')) &&
    (age !== 17 || rule.why.includes('18歳')) && (age !== 39 || rule.why.includes('40歳')));
}
getElementById('age').value = '39';
t('名古屋の団体は個人の年齢を使わず、構成員と代表者の両条件を確認する',
  assess(career, profile({ city: '名古屋市', age: 16 })).results.some(r =>
    r.result === 'needs_check' && /構成員全員.*39歳以下.*代表.*18歳以上/.test(r.why)));
state.applicantKind = 'organization';

const perf = getElementById('paidPerfs3yr');
perf.value = '0';
const zero = assess(byId.get('kikin_engeki'), { ...profile(), paidPerfs3yr: readProfile().paidPerfs3yr });
t('0回と入力したら公演実績は不一致', zero.verdict === 'ineligible' &&
  zero.results.some(r => r.result === 'fail' && r.why === '実績が0回'));
t('負の数と数字以外は未入力', ['-1', '2回'].every(value => {
  perf.value = value;
  return readProfile().paidPerfs3yr === null;
}));

const wards = [
  ['suginami_wakate', '杉並区'],
  ['suginami_bunka', '杉並区'],
  ['minato_support', '港区'],
];
for (const [id, ward] of wards) {
  const regionRule = values => assess(byId.get(id), profile(values)).results[0];
  const blankCity = regionRule({ city: null });
  t(`${id} の拠点条件は該当区で通過、都内で市区町村が空なら要確認、それ以外は不一致`,
    regionRule({ city: ward }).result === 'pass' &&
    blankCity.result === 'needs_check' && blankCity.why === `東京都内。${ward}かどうか要確認` &&
    regionRule({ city: '新宿区' }).result === 'fail' &&
    regionRule({ prefecture: '神奈川県', city: null }).result === 'fail');
}

if (fail) { console.error(`\nNG: ${fail}件失敗`); process.exit(1); }
console.log('\nOK: 全テスト通過');
