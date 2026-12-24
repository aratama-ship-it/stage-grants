import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = 'grants';
const dataFile = 'data/programs.data.json';
const single = 'test-period-single';
const double = 'test-period-double';
const timed = 'test-period-timed';
const cases = [
  ['2027-01-03T00:00', [[single, 'upcoming', '1月4日'], [double, 'upcoming', '1月4日'], [timed, 'upcoming', '1月4日15時']]],
  ['2027-01-04T14:59', [[single, 'open'], [double, 'open'], [timed, 'upcoming', '1月4日15時']]],
  ['2027-01-04T15:00', [[single, 'open'], [double, 'open'], [timed, 'open']]],
  ['2027-01-05T14:59', [[single, 'closed'], [double, 'upcoming', '1月6日'], [timed, 'open']]],
  ['2027-01-05T15:00', [[single, 'closed'], [double, 'upcoming', '1月6日'], [timed, 'closed']]],
  ['2027-01-06T00:00', [[single, 'closed'], [double, 'open'], [timed, 'closed']]],
  ['2027-01-07T00:00', [[single, 'closed'], [double, 'closed'], [timed, 'closed']]],
];

function periodListing(template, id, name, deadline, applicationPeriods) {
  const item = { ...template, id, name, deadline, applicationPeriods };
  for (const key of [
    'applicationDeadlines', 'applicationClosesAt', 'applicationStatus', 'applicationTimeZone',
    'dlUrgent', 'dlOpen', 'deadlineVerified',
  ]) delete item[key];
  return item;
}

function periodListings(template) {
  const first = { opens: '2027-01-04', closes: '2027-01-04' };
  return [
    periodListing(template, single, '試験用助成（1期間）', '2027年1月4日', [first]),
    periodListing({ ...template, region: '兵庫県神戸市' }, double, '試験用助成（2期間）', '2027年1月4日・1月6日', [
      first, { opens: '2027-01-06', closes: '2027-01-06' },
    ]),
    periodListing(template, timed, '試験用助成（時刻つき）', '2027年1月5日15時', [
      { opens: '2027-01-03T20:00:00-10:00', closes: '2027-01-05T15:00:00+09:00' },
    ]),
  ];
}

function readRecords(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function copyBuildInputs(project) {
  for (const entry of ['build.mjs', 'lib', 'data', 'check.html']) {
    cpSync(join(root, entry), join(project, entry), { recursive: true });
  }
  const file = join(project, dataFile);
  // Use a real listing as the template and publish only the fixed test listings.
  const listings = periodListings(readRecords(file)[0]);
  writeFileSync(file, JSON.stringify(listings));
  return new Map(listings.map((item) => [item.id, item]));
}

function searchMetadata(output) {
  const files = readdirSync(output, { recursive: true }).filter((path) => path.endsWith('.html')).sort();
  const tags = /<title>[^<]*<\/title>|<meta (?:name="description"|property="og:[^"]*")[^>]*>|<link rel="canonical"[^>]*>/g;
  return Object.fromEntries(files.map((path) => [
    path, readFileSync(join(output, path), 'utf8').split('</head>')[0].match(tags),
  ]));
}

function calendarRows(calendar, list) {
  const section = list === 'open'
    ? calendar.split('<div data-open-list')[1].split('<p class="note" data-empty-open')[0]
    : calendar.split('<div data-past-list>')[1].split('</main>')[0];
  const link = new RegExp(`<a class="gitem" href="${directory}/([^"]+)\\.html">([\\s\\S]*?)</a>`, 'g');
  const rows = [...section.matchAll(link)];
  const count = Number(calendar.match(new RegExp(`data-count="${list}">(\\d+)<`))[1]);
  assert.equal(count, rows.length, list);
  const byId = new Map(rows.map(([, id, card]) => [id, card]));
  assert.equal(byId.size, rows.length, list);
  return byId;
}

function checkTags(html, state, label, endedLabel) {
  if (state === 'upcoming') {
    assert.match(html, new RegExp(`class="tag soon"[^>]+data-opens-at="\\d+"[^>]+data-open-text="受付中">${label}から受付</span>`));
    assert.match(html, /class="tag soon"[^>]+data-opens-at="\d+">締切: /);
  } else if (state === 'open') {
    assert.match(html, /class="tag dl"[^>]+data-closes-at="\d+"[^>]*>受付中<\/span>/);
    assert.match(html, /class="tag dl"[^>]+>締切: /);
  } else {
    assert.ok(html.includes(`<span class="tag">${endedLabel}</span>`));
    assert.doesNotMatch(html, /class="tag (soon|dl)"/);
  }
}

test('受付前・受付中・終了の札とカレンダーの所属・件数を確認し、検索向け情報とsitemapを保つ', () => {
  const temp = mkdtempSync(join(tmpdir(), 'grants-period-build-'));
  try {
    const project = join(temp, 'stage-grants-site');
    const fixtures = copyBuildInputs(project);
    let baseline;
    for (const [index, [date, listings]] of cases.entries()) {
      const output = join(temp, 'output-' + index);
      const result = spawnSync(process.execPath, ['build.mjs'], {
        cwd: project,
        encoding: 'utf8',
        env: { ...process.env, BUILD_OUTPUT_DIR: output, BUILD_REFERENCE_DATE: date + ':00+09:00', BUILD_SHA: '' },
      });
      assert.equal(result.status, 0, result.stderr);
      const upcomingCount = listings.filter(([, state]) => state === 'upcoming').length;
      const openCount = listings.filter(([, state]) => state === 'open').length;
      assert.ok(result.stdout.includes(`[deadline-expiry] 受付前: ${upcomingCount}件`), date);
      assert.ok(result.stdout.includes(`[deadline-expiry] 期間によって受付中: ${openCount}件`), date);
      const calendar = readFileSync(join(output, 'calendar.html'), 'utf8');
      const open = calendarRows(calendar, 'open');
      const past = calendarRows(calendar, 'past');
      assert.equal(open.size, openCount, date);
      assert.equal(past.size, fixtures.size - openCount, date);
      const metadata = searchMetadata(output);
      const sitemap = readFileSync(join(output, 'sitemap.xml'), 'utf8');
      baseline ??= { metadata, sitemap };
      assert.deepEqual(metadata, baseline.metadata, date);
      assert.equal(sitemap, baseline.sitemap, date);
      const listingHtml = readFileSync(join(output, directory + '.html'), 'utf8');
      const searchCards = new Map([...listingHtml.matchAll(/data-search="([^"]*)"[^>]*><a class="gitem" href="[^/]+\/([^"]+)\.html"/g)]
        .map(([, searchText, id]) => [id, searchText]));
      const searchText = searchCards.get(double);
      assert.match(searchText, /1月4日から受付 1月6日から受付/, date);
      for (const query of ['1月4日', '神戸 1月']) {
        assert.ok(query.split(' ').every(term => searchText.includes(term)), `${date} ${query}`);
      }
      assert.match(searchCards.get(timed), /1月4日から受付/, date);
      assert.doesNotMatch(searchCards.get(timed), /1月3日から受付/, date);

      const published = JSON.parse(readFileSync(join(output, 'data/programs.data.json'), 'utf8'));
      for (const [id, state, label] of listings) {
        const isOpen = state === 'open';
        const context = `${date} ${id}`;
        const endedLabel = id === timed ? '受付終了（締切時刻経過）' : '受付終了（締切日経過）';
        assert.equal(open.has(id), isOpen, context);
        assert.equal(past.has(id), !isOpen, context);
        checkTags((isOpen ? open : past).get(id), state, label, endedLabel);
        const details = readFileSync(join(output, directory, id + '.html'), 'utf8');
        checkTags(details.split('<div class="tags">')[1].split('</div>')[0], state, label, endedLabel);
        const expectedStatus = { upcoming: `${label}から受付`, open: '受付中', closed: endedLabel }[state];
        assert.equal(details.match(/>受付状態<\/div><div class="v"[^>]*>([^<]+)/)?.[1], expectedStatus, context);
        const checkerRecord = published.find((item) => item.id === id);
        assert.equal(checkerRecord.statusLabel, expectedStatus, context);
        assert.equal(checkerRecord.deadline, fixtures.get(id).deadline, context);
        assert.equal(checkerRecord.dlUrgent === true, isOpen, context);
        assert.equal(Number.isFinite(checkerRecord.closesAt), state !== 'closed', context);
        assert.equal(Number.isFinite(checkerRecord.opensAt), state === 'upcoming', context);
      }
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
