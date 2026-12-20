// Build the public guide from reviewed editorial content.
export const discoveryStyle = `
.discover-intro{max-width:70ch}
.discover-topics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,235px),1fr));gap:8px;margin:20px 0 28px}
.discover-topics a{display:flex;align-items:center;min-height:44px;padding:8px 12px;background:#eef6ef;color:#22593f;border-radius:8px;text-decoration:underline;text-underline-offset:.16em}
.discover-topics a:hover,.discover-topics a:focus-visible{background:#fff;outline:2px solid #22593f;outline-offset:2px}
.discover-topic{scroll-margin-top:98px;margin-block:28px}
.discover-topic:target h2{color:#22593f}
.discover-offer{margin-block:12px}
.discover-offer h3{margin:.3em 0;font-size:17px;line-height:1.5}
.discover-state{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;color:#22593f;font-size:14px;font-weight:650}
.discover-state span{background:#fff3df;color:#884916;border-radius:4px;padding:2px 6px}
.discover-offer p{margin:8px 0}
.discover-sources{display:flex;flex-wrap:wrap;gap:4px 16px}
.discover-sources a{display:inline-flex;align-items:center;min-height:44px;text-decoration:underline;text-underline-offset:.16em}
`;

export const entryStyle = `
.discover-entry{display:inline-flex;align-items:center;min-height:44px;margin:0 0 12px 10px;text-decoration:underline;text-underline-offset:.16em}
.discover-home{display:inline-flex;align-items:center;min-height:44px;font-weight:700;text-decoration:underline;text-underline-offset:.16em}
`;

export function discoveryBody({guide,programs,now,escape}) {
  const known = new Set(programs.map(program => program.id));
  const sections = guide.topics.map(topic => {
    if (!/^[a-z][a-z0-9-]*$/.test(topic.id)) throw new Error('Invalid discovery topic anchor');
    const cards = topic.cards.map(card => renderOffer(card, known, now, escape));
    return `<section class="discover-topic" id="${topic.id}" aria-labelledby="${topic.id}-title"><h2 id="${topic.id}-title">${escape(topic.title)}</h2>${cards.join('\n')}</section>`;
  });
  const anchors = guide.topics.map(topic => `<a href="#${topic.id}">${escape(topic.title)}</a>`);
  return `
<h1>活動から支援を探す</h1>
<p class="lede discover-intro">近い活動を選ぶと、地域・教育・福祉の助成や、出版・上演の機会も探せます。</p>
<nav class="discover-topics" aria-label="活動の目的">${anchors.join('\n')}</nav>
${sections.join('\n')}
<p class="note">公式資料の確認日 ${escape(guide.checkedOn)}。最新の条件や申請方法は各主催者の要項を確認してください。</p>
<p><a class="cta" href="grants.html">助成の全掲載一覧を見る →</a></p>`;
}
function renderOffer(card, known, now, escape) {
  const close = card.end ? Date.parse(card.end) : null;
  const start = card.start ? Date.parse(card.start) : null;
  if ((card.end && !Number.isFinite(close)) || (card.start && !Number.isFinite(start))) throw new Error('Invalid discovery period');
  if (new URL(card.url).protocol !== 'https:') throw new Error('Discovery source must be HTTPS');
  const reviewAfter = card.reviewAfter ? Date.parse(card.reviewAfter) : null;
  if (card.reviewAfter && !Number.isFinite(reviewAfter)) throw new Error('Invalid discovery review date');
  const status = reviewAfter !== null ? now < reviewAfter ? '' : card.changeLabel :
    close === null ? '' : now >= close ? '受付終了' : start !== null && now < start ? '次回予定' : '受付中';
  const displayStatus = status || (reviewAfter !== null ? '日程は予定' : '');
  const transitionAt = close ?? reviewAfter;
  const changedStatus = close !== null ? '受付終了' : escape(card.changeLabel);
  const cutoff = transitionAt !== null && now < transitionAt ? ` data-closes-at="${transitionAt}" data-ended-text="${changedStatus}"` : '';
  const detail = known.has(card.programId)
    ? `<a href="grants/${escape(card.programId)}.html">掲載情報</a>`
    : '';
  return `<article class="card discover-offer">
<div class="discover-state">${escape(card.kind)}${displayStatus ? `<span${cutoff}>${displayStatus}</span>` : ''}</div>
<h3>${escape(card.name)}</h3>
${card.date ? `<p class="note">${escape(card.date)}</p>` : ''}
<p>${escape(card.reason)}</p>
<p><strong>応募前の確認</strong>　${escape(card.check)}</p>
<div class="discover-sources"><a href="${escape(card.url)}" target="_blank" rel="noopener noreferrer" aria-label="${escape(card.name)}の公式資料">公式資料 ↗</a>${detail}</div>
</article>`;
}
