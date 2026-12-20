import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {discoveryBody} from '../lib/discovery-guide.mjs';

const guide = JSON.parse(readFileSync(new URL('../data/discovery-topics.json', import.meta.url), 'utf8'));
const programs = JSON.parse(readFileSync(new URL('../data/programs.data.json', import.meta.url), 'utf8'));
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const render = date => discoveryBody({guide, programs, now: Date.parse(date), escape});
const section = (html, id) => html.split('id="' + id + '"')[1].split('</section>')[0];

test('活動別の入口から公式資料と応募前の確認にたどれる', () => {
  const html = render('2026-12-20T17:00:00+09:00');
  assert.equal(new Set(guide.topics.map(t => t.id)).size, guide.topics.length);
  assert.equal(guide.topics.length, 12);
  for (const topic of guide.topics) {
    assert.ok(html.includes('href="#' + topic.id + '"'));
    assert.ok(section(html, topic.id).includes('応募前の確認'));
    assert.equal(section(html, topic.id).match(/target="_blank" rel="noopener noreferrer"/g).length, topic.cards.length);
    for (const card of topic.cards) {
      assert.equal(new URL(card.url).protocol, 'https:');
      if (card.programId) assert.ok(programs.some(p => p.id === card.programId), card.programId);
    }
  }
  assert.doesNotMatch(html, /<form|<textarea|試作|非公開/);
});

test('公式の予定と締切を受付中の案内と区別する', () => {
  assert.match(section(render('2027-06-23T16:59:59+09:00'),'free'), /受付中/);
  assert.match(section(render('2027-06-23T17:00:00+09:00'),'free'), /受付終了/);
  assert.match(section(render('2027-05-06T09:59:59+09:00'),'free'), /次回予定/);
  assert.match(section(render('2027-01-12T00:00:00+09:00'),'shortfilm'), /受付終了/);
  assert.doesNotMatch(section(render('2026-12-20T12:00:00+09:00'),'dance'), /受付中/);
  assert.match(section(render('2026-12-20T12:00:00+09:00'),'photobook'), /出版賞/);
  assert.match(section(render('2027-06-01T00:00:00+09:00'),'documentary'), /募集日程を公式確認/);
});
