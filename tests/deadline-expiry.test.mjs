import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { applicationPeriodOf, deadlineWindowOf, expiredDeadlineTimeOf } from '../lib/deadline-expiry.mjs';

const REFERENCE_DATE = '2026-10-01';

test('募集期間の末尾に年がなければ直前の開始日に基づき、再生成しても動かさない', () => {
  const spring = { deadline: '次回募集2027年4月1日〜5月31日必着', verified: '2026-03-15' };
  assert.equal(expiredDeadlineTimeOf(spring, '2027-05-31'), null);
  assert.equal(expiredDeadlineTimeOf(spring, '2027-06-01'), Date.UTC(2027, 4, 31));
  for (const deadline of ['2026年12月15日〜1月12日必着', '令和8年12月15日 ～ 1月12日必着',
    '2026/12/15~1/12必着', '2026年12月15日（火）から1月12日必着']) {
    assert.equal(deadlineWindowOf({ deadline }, '2026-12-20').deadlineDay, Date.UTC(2027, 0, 12));
    assert.equal(expiredDeadlineTimeOf({ deadline }, '2028-01-01'), Date.UTC(2027, 0, 12));
  }
  const unrelated = { deadline: '公演2028年4月1日、締切5月31日', verified: '2026-03-15' };
  assert.equal(deadlineWindowOf(unrelated, '2026-11-01').deadlineDay, Date.UTC(2026, 4, 31));
  assert.equal(deadlineWindowOf({ deadline: '2027年3月1日～12月26日利用分' }, REFERENCE_DATE), null);
});

test('年のない冬の募集は確認月が1月でも翌年へ繰り延べない', () => {
  for (const verified of ['2026-12-20', '2027-01-05']) {
    const item = { deadline: '12月15日〜1月12日必着', verified };
    assert.equal(expiredDeadlineTimeOf(item, '2027-01-12'), null);
    assert.equal(expiredDeadlineTimeOf(item, '2027-01-13'), Date.UTC(2027, 0, 12));
  }
});

test('開始の曜日や時刻があっても年を引き継ぐ', () => {
  for (const time of ['（火曜日）', ' 10時', '（火）10:00', '10時30分']) {
    const item = { deadline: '2026年12月15日' + time + '〜1月12日必着' };
    assert.equal(expiredDeadlineTimeOf(item, '2026-12-21'), null);
    assert.equal(expiredDeadlineTimeOf(item, '2028-01-05'), Date.UTC(2027, 0, 12));
  }
});

test('開催や公演の期間は、最終日も応募締切にしない', () => {
  for (const event of ['開催期間2026年8月11日～2026年8月31日', '公演2026年8月11日〜8月31日', '展示2026/08/11~08/31']) {
    assert.equal(deadlineWindowOf({ deadline: event }, REFERENCE_DATE), null);
    const item = { deadline: '応募締切2026年6月1日。' + event };
    assert.equal(expiredDeadlineTimeOf(item, '2026-06-02'), Date.UTC(2026, 5, 1));
  }
});

test('期間の直前が募集・応募なら締切を使い、公演予定なら使わない', () => {
  const range = '2026年4月1日～6月30日';
  for (const context of ['公演の応募期間は', '公演助成の募集期間', '展示の応募受付', '公演の申請期間']) {
    const item = { deadline: context + range + '必着' };
    assert.equal(expiredDeadlineTimeOf(item, '2026-06-30'), null);
    assert.equal(expiredDeadlineTimeOf(item, '2026-07-01'), Date.UTC(2026, 5, 30));
  }
  for (const context of ['公演期間（予定）', '申込対象の開催期間', '募集対象の公演期間(予定)']) {
    assert.equal(deadlineWindowOf({ deadline: context + range }, REFERENCE_DATE), null);
  }
});

test('存在しない日を翌月へ繰り越して終了扱いにしない', () => {
  for (const deadline of ['締切2027年2月29日', '締切2026/04/31', '2027年1月5日〜2月29日必着']) {
    assert.equal(deadlineWindowOf({ deadline }, REFERENCE_DATE), null);
  }
  assert.equal(expiredDeadlineTimeOf({ deadline: '締切2028年2月29日' }, '2028-03-01'), Date.UTC(2028, 1, 29));
  for (const item of [{ applicationDeadlines: ['2027-02-29'] }, { applicationClosesAt: '2027-02-29T12:00Z' }]) {
    assert.throws(() => deadlineWindowOf(item, REFERENCE_DATE), /calendar date/);
  }
});

test('締切の瞬間が同じなら、時差表記によらず募集地の最終日と比較する', () => {
  const item = { applicationDeadlines: ['2026-11-30', '2026-12-01'] };
  const utc = { ...item, applicationClosesAt: '2026-11-30T23:00Z' };
  const jst = { ...item, applicationClosesAt: '2026-12-01T08:00+09:00' };
  assert.deepEqual(deadlineWindowOf(utc, REFERENCE_DATE), deadlineWindowOf(jst, REFERENCE_DATE));
  assert.equal(deadlineWindowOf(utc, REFERENCE_DATE).deadlineDay, Date.UTC(2026, 11, 1));
  const ny = { ...jst, applicationTimeZone: 'America/New_York' };
  assert.throws(() => deadlineWindowOf(ny, REFERENCE_DATE), /precedes/);
  const closes = '2027-07-01T03:59Z';
  const listing = { applicationTimeZone: 'America/New_York', applicationPeriods: [{ opens: '2027-06-30', closes }] };
  const period = applicationPeriodOf(listing, Date.parse(closes));
  assert.equal(period.deadlineDay, Date.UTC(2027, 5, 30));
  assert.equal(period.state, 'closed');
});

test('公式の申込期限を優先し、最後の期限の翌日に終了する', () => {
  const item = { deadline: '対象公演は2027年3月25日まで', applicationDeadlines: ['2026-11-26', '2027-01-14'] };
  assert.equal(expiredDeadlineTimeOf(item, '2027-01-14'), null);
  assert.equal(expiredDeadlineTimeOf(item, '2027-01-15'), Date.UTC(2027, 0, 14));
});

test('締切の表示を切り替える瞬間を日本時間で求める', () => {
  const item = { applicationDeadlines: ['2026-11-30', '2026-12-01'] };
  assert.equal(deadlineWindowOf(item, REFERENCE_DATE).closesAt, Date.parse('2026-12-02T00:00:00+09:00'));
  const noon = { ...item, applicationClosesAt: '2026-12-01T12:00:00+09:00' };
  assert.equal(deadlineWindowOf(noon, REFERENCE_DATE).closesAt, Date.parse(noon.applicationClosesAt));
  assert.equal(deadlineWindowOf({ deadline: '随時募集' }, REFERENCE_DATE), null);
});

test('明示された過去の締切を降格対象にする', () => {
  const actual = expiredDeadlineTimeOf({ deadline: '★受付中（応募締切2026年9月20日）' }, REFERENCE_DATE);
  assert.equal(actual, Date.UTC(2026, 8, 20));
});

test('有効な未来の締切候補があれば降格しない', () => {
  const actual = expiredDeadlineTimeOf({ deadline: '★受付中（一次締切2026年9月20日、最終締切2027年4月1日）' }, REFERENCE_DATE);
  assert.equal(actual, null);
});

test('未来の公演日は過去の締切による降格を妨げない', () => {
  const actual = expiredDeadlineTimeOf({ deadline: '★受付中（2026年9月20日必着。公演2027年4月1日）' }, REFERENCE_DATE);
  assert.equal(actual, Date.UTC(2026, 8, 20));
});

test('募集開始日だけの範囲表記を締切とみなさない', () => {
  const actual = expiredDeadlineTimeOf({ deadline: '★受付中（2026年6月15日〜定員になり次第締切）' }, REFERENCE_DATE);
  assert.equal(actual, null);
});

test('随時募集は日付があっても降格しない', () => {
  const actual = expiredDeadlineTimeOf({ deadline: '★随時参加可（月1回開催、直近は2026年8月15日）' }, REFERENCE_DATE);
  assert.equal(actual, null);
});

const NON_DEADLINE_CONTEXTS = [
  '採用開始', '採用', '着任', '活動開始', '任期', '研修', '合宿',
  '会期', '開催期間', '展示', '発表会', '受賞発表', '結果発表',
];

for (const context of NON_DEADLINE_CONTEXTS) {
  test(`${context}の未来日が過去の締切による降格を妨げない`, () => {
    const actual = expiredDeadlineTimeOf(
      { deadline: `★受付中（応募締切2026年9月20日。${context}2027年4月1日）` },
      REFERENCE_DATE,
    );
    assert.equal(actual, Date.UTC(2026, 8, 20));
  });

  test(`${context}を含んでも明示された未来の応募締切があれば降格しない`, () => {
    const actual = expiredDeadlineTimeOf(
      { deadline: `★受付中（応募締切2026年9月20日。${context}後の応募締切2027年4月1日）` },
      REFERENCE_DATE,
    );
    assert.equal(actual, null);
  });
}

test('締切時刻を単独でも扱い、タイムゾーンの欠落・不正日・中間締切を拒否する', () => {
  const stamp = '2027-01-06T12:00:00+09:00';
  assert.equal(deadlineWindowOf({ applicationClosesAt: stamp }, REFERENCE_DATE).closesAt, Date.parse(stamp));
  for (const value of ['2027-01-06T12:00:00', '2027-02-29T17:00+09:00']) {
    assert.throws(() => deadlineWindowOf({ applicationClosesAt: value }, REFERENCE_DATE));
  }
  assert.throws(() => deadlineWindowOf({ applicationClosesAt: stamp, applicationDeadlines: ['2027-01-08'] }, REFERENCE_DATE));
});

test('現地の締切日の翌日0時を夏時間も含めて求める', () => {
  for (const [zone, date, expected] of [
    ['Europe/Rome', '2027-01-11', '2027-01-11T23:00Z'],
    ['America/Chicago', '2027-01-22', '2027-01-23T06:00Z'],
    ['America/New_York', '2027-03-14', '2027-03-15T04:00Z'],
  ]) {
    const item = { applicationTimeZone: zone, applicationDeadlines: [date] };
    assert.equal(deadlineWindowOf(item, REFERENCE_DATE).closesAt, Date.parse(expected));
  }
});

test('事業や利用の最終日を申請期限と誤認しない', () => {
  for (const deadline of ['2027年3月31日までに実施・終了する事業', '2027年1月31日までの稽古利用', '2027年3月31日までの利用']) {
    assert.equal(deadlineWindowOf({ deadline }, REFERENCE_DATE), null);
  }
});

test('年を省略した締切は確認年に固定し、翌年の再生成で再開しない', () => {
  const closed = { deadline: '★受付中（2026年7月13日〜10月31日必着）', verified: '2026-10-01' };
  assert.equal(expiredDeadlineTimeOf(closed, '2027-01-01'), Date.UTC(2026, 9, 31));
  const winter = { deadline: '2026年12月15日〜1月12日必着', verified: '2026-12-14' };
  assert.equal(expiredDeadlineTimeOf(winter, '2027-01-01'), null);
  assert.equal(expiredDeadlineTimeOf(winter, '2027-01-13'), Date.UTC(2027, 0, 12));
});

const january = { opens: '2027-01-08', closes: '2027-02-08' };
const july = { opens: '2027-07-09', closes: '2027-08-09' };
const listing = (applicationPeriods) => ({ id: 'period-fixture', applicationPeriods });

test('日本時間の受付開始と締切を1ミリ秒単位で判定する', () => {
  const opensAt = Date.parse('2027-01-08T00:00:00+09:00');
  const closesAt = Date.parse('2027-02-09T00:00:00+09:00');
  const item = listing([january]);
  const fields = { opensAt, closesAt, deadlineDay: Date.parse(january.closes), opensLabel: '1月8日', timed: false };
  assert.equal(applicationPeriodOf({ id: 'legacy' }, opensAt), null);
  for (const [now, state] of [[opensAt - 1, 'upcoming'], [opensAt, 'open'], [closesAt - 1, 'open'], [closesAt, 'closed']]) {
    assert.deepEqual(applicationPeriodOf(item, now), { state, ...fields });
  }
});

test('時差つきの開始・締切時刻と開始ラベルを保持する', () => {
  const opens = '2027-01-14T15:00:00+09:00';
  const closes = '2027-02-03T15:00:00+09:00';
  const item = listing([{ opens, closes }]);
  const opensAt = Date.parse(opens);
  const closesAt = Date.parse(closes);
  assert.deepEqual(applicationPeriodOf(item, opensAt - 1), {
    state: 'upcoming', opensAt, closesAt, deadlineDay: Date.parse('2027-02-03'), opensLabel: '1月14日15時', timed: true,
  });
  assert.equal(applicationPeriodOf(item, opensAt).state, 'open');
  assert.equal(applicationPeriodOf(item, closesAt - 1).state, 'open');
  assert.equal(applicationPeriodOf(item, closesAt).state, 'closed');
});

test('ロンドンで夏時間をまたぐ日付だけの期間は現地の0時で切り替わる', () => {
  const item = { ...listing([{ opens: '2027-03-28', closes: '2027-03-29' }]), applicationTimeZone: 'Europe/London' };
  const opensAt = Date.parse('2027-03-28T00:00:00Z');
  const closesAt = Date.parse('2027-03-29T23:00:00Z');
  assert.equal(applicationPeriodOf(item, opensAt - 1).state, 'upcoming');
  assert.equal(applicationPeriodOf(item, opensAt).opensAt, opensAt);
  assert.equal(applicationPeriodOf(item, opensAt).opensLabel, '3月28日');
  assert.equal(applicationPeriodOf(item, closesAt - 1).closesAt, closesAt);
  assert.equal(applicationPeriodOf(item, closesAt).state, 'closed');
});

test('期間の間は次回の開始日を示し、最後の期間の後に終了する', () => {
  const item = listing([january, july]);
  const gap = applicationPeriodOf(item, Date.parse('2027-02-09T00:00:00+09:00'));
  assert.equal(gap.state, 'upcoming');
  assert.equal(gap.opensLabel, '7月9日');
  assert.equal(gap.deadlineDay, Date.parse(july.closes));
  assert.deepEqual(applicationPeriodOf(item, Date.parse('2027-08-10T00:00:00+09:00')), { ...gap, state: 'closed' });
});

test('受付期間がちょうど366日なら有効', () => {
  const item = listing([{ opens: '2027-01-01', closes: '2028-01-01' }]);
  assert.equal(applicationPeriodOf(item, Date.parse('2027-02-01')).state, 'open');
});

test('選ばれない期間も検査し、不正な指定は理由と掲載IDを含むTypeErrorにする', () => {
  const invalid = [
    [listing([]), /nonempty/],
    [listing(null), /nonempty/],
    [listing([january, null]), /opens/],
    [listing([january, { ...july, opens: '2027/07/09' }]), /opens/],
    [listing([january, { ...july, opens: '2027-06-31' }]), /calendar date/],
    [listing([january, { ...july, closes: '2027-08-32T15:00:00+09:00' }]), /closes/],
    [listing([january, { ...july, closes: '2027-08-09T15:00:00' }]), /timezone/],
    [listing([january, { ...july, closes: '2027-08-09T25:00:00Z' }]), /timestamp/],
    [listing([january, { opens: '2027-08-10', closes: '2027-08-09' }]), /open before/],
    [listing([{ opens: '2027-07-09T15:00Z', closes: '2027-07-09T16:00+01:00' }]), /open before/],
    [listing([july, january]), /order/],
    [listing([january, { ...july, opens: '2027-02-08' }]), /overlaps/],
    [listing([january, { opens: '2027-02-09', closes: '2027-02-09' }]), /Combine consecutive periods into one/],
    [listing([january, { opens: '2027-02-08T15:00:00Z', closes: '2027-02-09' }]), /Combine consecutive periods into one/],
    [listing([{ opens: '2027-01-01', closes: '2028-01-02' }]), /exceeds 366 days/],
    [listing([january, { ...july, applicationTimeZone: 'Asia/Tokyo' }]), /unexpected field "applicationTimeZone"/],
    [{ id: 'period-fixture', application_periods: [january] }, /unexpected listing field "application_periods"/],
    [{ ...listing([january]), Application_PeriodStart: '2027-01-01' }, /unexpected listing field "Application_PeriodStart"/],
    [{ ...listing([january]), applicationPeriod: [july] }, /unexpected listing field "applicationPeriod"/],
    ...Object.entries({
      applicationDeadlines: [], applicationClosesAt: '', applicationStatus: 'closed', dlUrgent: true, dlOpen: true,
    }).map(([key, value]) => [{ ...listing([january]), [key]: value }, new RegExp(key)]),
  ];
  for (const [item, reason] of invalid) {
    for (const now of [Date.parse('2027-01-10'), Date.parse('2027-12-01')]) {
      assert.throws(() => applicationPeriodOf(item, now), (error) =>
        error instanceof TypeError && error.message.includes(item.id) && reason.test(error.message));
    }
  }
});

test('開始時刻を掲載のタイムゾーンで表示し、日本以外のときだけ現地時間を添える', () => {
  const now = Date.parse('2027-01-01');
  const closes = '2027-02-08';
  for (const [opens, applicationTimeZone, expected] of [
    ['2027-01-14T06:00:00Z', undefined, '1月14日15時'],
    ['2027-01-14T15:30:00-10:00', undefined, '1月15日10時30分'],
    ['2027-02-01T09:00:00+01:00', 'Europe/Paris', '2月1日9時（現地時間）'],
    ['2027-02-01T07:15:00+09:00', 'Europe/Paris', '1月31日23時15分（現地時間）'],
    ['2027-01-14T15:00:00Z', 'Asia/Tokyo', '1月15日0時'],
  ]) {
    const item = { ...listing([{ opens, closes }]), applicationTimeZone };
    assert.equal(applicationPeriodOf(item, now).opensLabel, expected);
  }
});

test('実データの期間指定がすべて検査を通る', () => {
  const records = JSON.parse(readFileSync(new URL('../data/programs.data.json', import.meta.url), 'utf8'));
  const periods = records.filter((record) => Object.hasOwn(record, 'applicationPeriods'));
  for (const item of periods) assert.ok(applicationPeriodOf(item, Date.parse('2026-12-31')));
});
