const DATE_TOKEN_SOURCE = '(?:\\d{4}年\\d{1,2}月\\d{1,2}日|\\d{4}\\/\\d{1,2}\\/\\d{1,2}|\\d{1,2}月\\d{1,2}日|\\d{1,2}\\/\\d{1,2})';
const NEVER_EXPIRE_DEADLINE = /(?:とみられる|二次情報|正確な締切|締切日.*要確認|詳細締切.*未確認|締切明記なし|チケット販売中|種目により異なる|事前申込不要|開催直前まで|使用日の|使用希望日の|公演日の|利用希望日の|本番\d+週間前|順次開始|随時|通年|記載なし|明記なし|締切設定なし|締切なし|特定の締切|までに実施・終了する事業|までの(?:稽古)?利用)/;
const ROLLING_EXAMPLE_DEADLINE = /(?:ローリング|ほぼ毎月).*(?:例:|例：)/;
const EXPLICIT_DEADLINE_CONTEXT = /締切|必着|消印|期限|エントリー期間|作品受付|申込|(?:応募|募集|申請)(?:期間|受付)|受付期間/g;
const NON_DEADLINE_CONTEXT = /演奏会|本審査|開催期間|開催|公演|上演|審査|受賞発表|結果発表|発表会|発表|実施|大会|フェス|本番|コンサート|採用開始|採用|着任|活動開始|任期|研修|合宿|会期|展示/g;
const ZONED_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
const JAPAN_TIME_ZONE = 'Asia/Tokyo';
const MAX_APPLICATION_PERIOD_MS = 366 * 86400000;
const RANGE_SEPARATOR = /^\s*(?:[（(][月火水木金土日](?:曜日?)?(?:・祝)?[）)]\s*)?(?:(?:\d{1,2}時(?:\d{1,2}分)?|\d{1,2}[:：]\d{2})\s*)?(?:[〜～~]|から)\s*/;

function referenceParts(referenceDate) {
  const match = String(referenceDate).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) throw new TypeError('referenceDate must be YYYY-MM-DD');
  calendarDayOf(referenceDate);
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

// The nearest cue in the same clause distinguishes 公演の応募期間 from 申込対象の公演期間.
function contextBefore(datePrefix) {
  const clause = datePrefix.replace(/[（(]予定[）)]\s*$/, '').split(/[。、（）()]/).at(-1);
  const nearest = (pattern, limit) => {
    const cue = [...clause.matchAll(pattern)].at(-1);
    return cue && clause.length - cue.index - cue[0].length <= limit ? cue.index : -1;
  };
  const application = nearest(EXPLICIT_DEADLINE_CONTEXT, 16);
  const event = nearest(NON_DEADLINE_CONTEXT, 8);
  if (event > application) return 'event';
  return application >= 0 ? 'application' : null;
}

function expiryCandidatesOf(deadline, referenceDate, verified) {
  const { year: referenceYear } = referenceParts(referenceDate);
  const text = String(deadline || '').replace(/令和(\d+)年/g, (_, year) => `${2018 + Number(year)}年`);
  if (NEVER_EXPIRE_DEADLINE.test(text) || ROLLING_EXAMPLE_DEADLINE.test(text)) return [];

  // Legacy month/day strings belong to the listing as verified. Rebuilding in
  // January must not advance a closed round by a year. Preserve winter ranges.
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(verified) ? referenceParts(verified) : null;
  const candidates = [];
  const tokenRe = new RegExp(DATE_TOKEN_SOURCE, 'g');
  let previous;
  let match;
  while ((match = tokenRe.exec(text))) {
    const token = match[0];
    let year = referenceYear;
    let month;
    let day;
    let parts = token.match(/^(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日$/);
    if (parts) {
      year = Number(parts[1] || referenceYear);
      month = Number(parts[2]);
      day = Number(parts[3]);
    } else {
      parts = token.match(/^(?:(\d{4})\/)?(\d{1,2})\/(\d{1,2})$/);
      if (!parts) continue;
      year = Number(parts[1] || referenceYear);
      month = Number(parts[2]);
      day = Number(parts[3]);
    }

    // Inherit only an explicit year. A January verification of "12月〜1月"
    // must anchor the closing day to that January, not to next December.
    const rangeStart = previous?.nextIndex === match.index ? previous : null;
    const base = rangeStart?.explicitYear ? rangeStart : anchor;
    if (!parts[1] && base) {
      year = base.year + (month < base.month ? 1 : 0);
    }
    const time = Date.UTC(year, month - 1, day);
    // Never close a listing on an inferred date if the text contains an impossible date.
    const parsed = new Date(time);
    if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) return [];
    const before = text.slice(Math.max(0, match.index - 24), match.index);
    const after = text.slice(match.index + token.length, match.index + token.length + 24);
    const separator = after.match(RANGE_SEPARATOR);
    const context = rangeStart ? rangeStart.context : contextBefore(before);
    previous = separator && {
      year, month, explicitYear: Boolean(parts[1]), context, nextIndex: tokenRe.lastIndex + separator[0].length,
    };
    let score = 0;
    if (context === 'application') score += 100;
    const closeAt = after.search(/締切|必着|消印|まで/);
    const anotherDateAt = after.search(new RegExp(DATE_TOKEN_SOURCE));
    if (closeAt >= 0 && (anotherDateAt < 0 || closeAt < anotherDateAt)) score += 100;
    if (rangeStart || /〜\s*$/.test(before)) score += 160;
    if (!candidates.length && /^★?(?:受付中|募集中|次回募集)/.test(text)) score += 60;
    if (/^[^。、（）()]{0,6}(?:開催分|実施分|利用分|対象)/.test(after)) score -= 200;
    if (context === 'event') score = -200;
    if (separator) score -= 200;
    candidates.push({ time, score });
  }
  return candidates;
}

// Date-only deadlines last until midnight in the stated local zone (Japan by default).
function endOfDay(day, timeZone) {
  const midnight = day + 86400000;
  if (!timeZone) return midnight - 9 * 3600000;
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: 'numeric', day: 'numeric',
    hourCycle: 'h23', hour: 'numeric', minute: 'numeric',
  });
  let instant = midnight;
  // Re-evaluate the offset at the target midnight, including daylight saving changes.
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(format.formatToParts(instant).map(t => [t.type, Number(t.value)]));
    const delta = midnight - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    if (!delta) return instant;
    instant += delta;
  }
  throw new TypeError('Invalid local deadline midnight');
}

function calendarDayOf(value) {
  const day = Date.parse(value);
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== value) {
    throw new TypeError('invalid calendar date');
  }
  return day;
}

function zonedTimeOf(value, label, timeZone) {
  if (!ZONED_TIME.test(value)) throw new TypeError(`${label} requires an ISO timestamp with a timezone`);
  const instant = Date.parse(value);
  if (!Number.isFinite(instant)) throw new TypeError(`invalid ${label} timestamp`);
  calendarDayOf(value.slice(0, 10));
  // The timestamp determines the instant. The listing's zone determines the calendar day.
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone: timeZone || JAPAN_TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric',
  });
  const { year, month, day } = Object.fromEntries(
    format.formatToParts(instant).map(part => [part.type, Number(part.value)]),
  );
  return { instant, day: Date.UTC(year, month - 1, day) };
}

function openingLabelOf(value, timeZone, includeTime = true) {
  if (!value.includes('T')) {
    const [, month, day] = value.split('-').map(Number);
    return `${month}月${day}日`;
  }

  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone: timeZone || JAPAN_TIME_ZONE, month: 'numeric', day: 'numeric',
    hourCycle: 'h23', hour: 'numeric', minute: 'numeric',
  });
  const { month, day, hour, minute } = Object.fromEntries(
    format.formatToParts(Date.parse(value)).map(part => [part.type, Number(part.value)]),
  );
  const date = `${month}月${day}日`;
  if (!includeTime) return date;
  const local = format.resolvedOptions().timeZone === JAPAN_TIME_ZONE ? '' : '（現地時間）';
  return `${date}${hour}時${minute ? `${minute}分` : ''}${local}`;
}

// Build search text from every opening in an already validated listing.
export function applicationOpeningSearchTextOf(item) {
  return (item.applicationPeriods || []).map(({ opens }) =>
    `${openingLabelOf(opens, item.applicationTimeZone, false)}から受付`);
}

export function applicationPeriodOf(item, now) {
  const invalid = (reason) => new TypeError(`${item.id}: applicationPeriods ${reason}`);
  for (const key of Object.keys(item ?? {})) {
    if (key !== 'applicationPeriods' && key.replaceAll('_', '').toLowerCase().startsWith('applicationperiod')) {
      throw invalid(`unexpected listing field "${key}" (use applicationPeriods)`);
    }
  }
  const periods = item?.applicationPeriods;
  if (periods === undefined) return null;
  if (!Array.isArray(periods) || !periods.length) throw invalid('must be a nonempty array');
  for (const key of ['applicationDeadlines', 'applicationClosesAt', 'applicationStatus']) {
    if (Object.hasOwn(item, key)) throw invalid(`cannot be combined with ${key}`);
  }
  for (const key of ['dlUrgent', 'dlOpen']) {
    if (item[key] === true) throw invalid(`cannot be combined with ${key}: true`);
  }

  function boundaryOf(value, field, index) {
    try {
      if (typeof value !== 'string') throw new TypeError('must be a date or timestamp');
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const day = calendarDayOf(value);
        // Use the same local midnight calculation for the start of the opening day.
        const instant = endOfDay(field === 'opens' ? day - 86400000 : day, item.applicationTimeZone);
        return { instant, day, timed: false };
      }
      return { ...zonedTimeOf(value, field, item.applicationTimeZone), timed: true };
    } catch (error) {
      throw invalid(`[${index}].${field}: ${error.message}`);
    }
  }

  let selected;
  let previous;
  for (const [index, period] of periods.entries()) {
    for (const key of Object.keys(period ?? {})) {
      if (key !== 'opens' && key !== 'closes') {
        throw invalid(`[${index}] unexpected field "${key}" (only opens and closes are allowed)`);
      }
    }
    const opens = boundaryOf(period?.opens, 'opens', index);
    const closes = boundaryOf(period?.closes, 'closes', index);
    if (opens.instant >= closes.instant) throw invalid(`[${index}] must open before it closes`);
    if (closes.instant - opens.instant > MAX_APPLICATION_PERIOD_MS) {
      throw invalid(`[${index}] exceeds 366 days`);
    }
    if (previous && opens.instant < previous.closesAt) {
      throw invalid(`[${index}] is out of order or overlaps the previous period`);
    }
    if (previous && opens.instant === previous.closesAt) {
      throw invalid(`[${index}] starts when the previous period closes. Combine consecutive periods into one`);
    }
    let opensLabel;
    try {
      opensLabel = openingLabelOf(period.opens, item.applicationTimeZone);
    } catch (error) {
      throw invalid(`[${index}].opens: ${error.message}`);
    }
    previous = { opensAt: opens.instant, closesAt: closes.instant, deadlineDay: closes.day, opensLabel, timed: closes.timed };
    if (!selected && closes.instant > now) selected = previous;
  }
  if (!selected) return { state: 'closed', ...previous };
  return { state: now < selected.opensAt ? 'upcoming' : 'open', ...selected };
}

export function deadlineWindowOf(item, referenceDate) {
  // An explicit timestamp must be the last application cutoff, never a preliminary round.
  if (item?.applicationClosesAt) {
    const value = item.applicationClosesAt;
    const { instant: closesAt, day: deadlineDay } = zonedTimeOf(value, 'applicationClosesAt', item.applicationTimeZone);
    if (item.applicationDeadlines?.some(day => calendarDayOf(day) > deadlineDay)) {
      throw new TypeError('applicationClosesAt precedes the final application day');
    }
    return { deadlineDay, closesAt };
  }
  const dates = item?.applicationDeadlines;
  let last;
  let protectedThrough;
  if (dates?.length) {
    last = Math.max(...dates.map(calendarDayOf));
    protectedThrough = last;
  } else {
    const candidates = expiryCandidatesOf(item?.deadline, referenceDate, item?.verified);
    const maxScore = Math.max(...candidates.map((candidate) => candidate.score));
    if (maxScore < 50) return null;
    last = Math.max(...candidates.filter((c) => c.score === maxScore).map((c) => c.time));
    protectedThrough = Math.max(...candidates.filter((c) => c.score >= 0).map((c) => c.time));
  }
  if (!Number.isFinite(protectedThrough)) return null;
  return { deadlineDay: last, closesAt: endOfDay(protectedThrough, item.applicationTimeZone) };
}

export function expiredDeadlineTimeOf(item, referenceDate) {
  const { year, month, day } = referenceParts(referenceDate);
  const now = Date.UTC(year, month - 1, day) - 9 * 3600000;
  const window = deadlineWindowOf(item, referenceDate);
  return window && now >= window.closesAt ? window.deadlineDay : null;
}
