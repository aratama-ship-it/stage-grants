import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(TEST_DIR, '..');
const SNAPSHOT_PATH = join(TEST_DIR, 'golden-build.sha256.json');
const REFERENCE_DATE = '2026-10-01T03:00:00+09:00';

function htmlFilesUnder(dir) {
  const files = [];
  const visit = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) visit(path);
      else if (entry.isFile() && entry.name.endsWith('.html')) files.push(path);
    }
  };
  visit(dir);
  return files.sort();
}

function buildSnapshot(outputDir) {
  const files = Object.fromEntries(htmlFilesUnder(outputDir).map((path) => [
    relative(outputDir, path).split('\\').join('/'),
    createHash('sha256').update(readFileSync(path)).digest('hex'),
  ]));
  return { referenceDate: REFERENCE_DATE, htmlCount: Object.keys(files).length, files };
}

test('固定基準日の生成HTMLがgolden snapshotと一致する', () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'stage-grants-golden-'));
  const outputDir = join(tempRoot, 'site');
  try {
    const result = spawnSync(process.execPath, ['build.mjs'], {
      cwd: ROOT,
      encoding: 'utf8',
      env: {
        ...process.env,
        BUILD_OUTPUT_DIR: outputDir,
        BUILD_REFERENCE_DATE: REFERENCE_DATE,
        BUILD_SHA: '',
      },
    });
    assert.equal(result.status, 0, `build failed\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`);

    for (const path of htmlFilesUnder(outputDir)) {
      const html = readFileSync(path, 'utf8');
      assert.match(html, /<body>\s*<a class="skip-link" href="#main-content" tabindex="0">本文へ移動<\/a>/, path);
      assert.equal(html.match(/href="#main-content"/g)?.length, 1, path);
      assert.equal(html.match(/id="main-content"/g)?.length, 1, path);
      assert.match(html, /<main id="main-content" tabindex="-1">/, path);
      if (relative(outputDir, path) !== 'check.html') {
        assert.match(html, /<aside class="site-notice"[^>]*>.*?<a href="[^"]*about\.html" tabindex="0">詳細<\/a>/, path);
      }
    }

    const entries = JSON.parse(readFileSync(join(ROOT, 'data', 'programs.data.json'), 'utf8'));
    const diagnosis = JSON.parse(readFileSync(join(outputDir, 'data', 'programs.data.json'), 'utf8'));
    for (const entry of entries.filter(e => e.srcLabel)) {
      const detail = readFileSync(join(outputDir, 'grants', entry.id + '.html'), 'utf8');
      assert.equal(new URL(entry.src).protocol, 'https:', entry.id);
      assert.ok(detail.includes(entry.srcLabel.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')), entry.id);
      assert.equal(diagnosis.find(e => e.id === entry.id)?.srcLabel, entry.srcLabel, entry.id);
    }

    const actual = buildSnapshot(outputDir);
    // 更新手順: UPDATE_GOLDEN_BUILD_SNAPSHOT=1 node --test tests/golden-build.test.mjs
    if (process.env.UPDATE_GOLDEN_BUILD_SNAPSHOT === '1') {
      writeFileSync(SNAPSHOT_PATH, `${JSON.stringify(actual, null, 2)}\n`);
    }
    const expected = JSON.parse(readFileSync(SNAPSHOT_PATH, 'utf8'));
    assert.deepEqual(actual, expected);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('BUILD_SHA指定時は全生成HTMLにbuild-sha metaを埋め込む', () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'stage-grants-build-sha-'));
  const outputDir = join(tempRoot, 'site');
  const buildSha = 'test-build-sha';
  try {
    const result = spawnSync(process.execPath, ['build.mjs'], {
      cwd: ROOT,
      encoding: 'utf8',
      env: {
        ...process.env,
        BUILD_OUTPUT_DIR: outputDir,
        BUILD_REFERENCE_DATE: REFERENCE_DATE,
        BUILD_SHA: buildSha,
      },
    });
    assert.equal(result.status, 0, `build failed\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`);

    const htmlFiles = htmlFilesUnder(outputDir);
    assert.ok(htmlFiles.length > 0);
    for (const path of htmlFiles) {
      assert.match(readFileSync(path, 'utf8'), new RegExp(`<meta name="build-sha" content="${buildSha}">`));
    }
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('検索用URLとサイトマップ、終了後の候補が受付一覧と一致する', () => {
  const output = mkdtempSync(join(tmpdir(), 'grants-search-'));
  try {
    const built = spawnSync(process.execPath, ['build.mjs'], {
      cwd: ROOT, encoding: 'utf8',
      env: { ...process.env, BUILD_OUTPUT_DIR: output, BUILD_REFERENCE_DATE: '2026-12-20T12:00:00+09:00' },
    });
    assert.equal(built.status, 0, built.stderr);
    const base = `https://${readFileSync(join(ROOT, 'CNAME'), 'utf8').trim()}/`;
    const sitemap = readFileSync(join(output, 'sitemap.xml'), 'utf8');
    const urls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]);
    const remaining = new Set(urls);
    assert.equal(remaining.size, urls.length);
    const calendar = readFileSync(join(output, 'calendar.html'), 'utf8');
    const titles = new Set();
    for (const path of htmlFilesUnder(output)) {
      const file = relative(output, path).split('\\').join('/');
      const html = readFileSync(path, 'utf8');
      const url = base + (file === 'index.html' ? '' : file);
      assert.ok(remaining.delete(url), url);
      const expectedTags = file === 'index.html' ? 1 : 0;
      const head = html.split('</head>')[0];
      for (const name of ['google-site-verification', 'msvalidate.01']) {
        const tag = `<meta name="${name}" content="`;
        assert.equal(html.split(tag).length - 1, expectedTags, file);
        assert.equal(head.includes(tag), expectedTags === 1, file);
      }
      assert.equal(html.match(/<link rel="canonical"/g)?.length, 1, file);
      assert.ok(html.includes(`<link rel="canonical" href="${url}">`), file);
      assert.ok(html.includes(`<meta property="og:url" content="${url}">`), file);
      const title = html.match(/<title>(.*?)<\/title>/)?.[1];
      assert.ok(title && !titles.has(title) && html.includes(`property="og:title" content="${title}"`), file);
      titles.add(title);
      const section = html.match(/<section class="card alternatives"([^>]*)>([\s\S]*?)<\/section>/);
      if (!section) continue;
      assert.ok(section[2].includes('href="../calendar.html"'));
      const start = Number(section[1].match(/data-closes-at="(\d+)"/)?.[1] || 0);
      assert.equal(section[1].includes(' hidden'), start > 0, file);
      const links = [...section[2].matchAll(/data-choice href="([^"]+)" data-closes-at="(\d+)"/g)];
      assert.ok(links.length <= 3);
      assert.equal(new Set(links.map(m => m[1])).size, links.length);
      for (const [, name, end] of links) {
        assert.notEqual('grants/' + name, file);
        const anchor = `<a class="gitem" href="grants/${name}">`;
        const card = calendar.split(anchor)[1]?.split('</a>')[0];
        const cutoff = card?.match(/data-closes-at="(\d+)"[^>]*>受付中<\/span>/)?.[1];
        assert.ok(start < Number(end) && Number(end) <= Number(cutoff), file + ' -> ' + name);
      }
    }
    assert.equal(remaining.size, 0);
  } finally {
    rmSync(output, {recursive:true, force:true});
  }
});
