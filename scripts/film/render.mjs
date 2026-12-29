#!/usr/bin/env node
// Puts the film together from what record.mjs wrote: draws every frame with compose.html
// in a headless browser, then encodes them.
//
//   node scripts/film/render.mjs --in DIR [--out film.mp4] [--at 1.5,7,12] [--workers 5]
//
// --at writes single frames (DIR/at-<second>.jpg) instead of the film, to look before rendering.
// Encoder options come from FILM_ENCODER (ffmpeg arguments), default libx264.
// The drawn frames stay in DIR/out/. The README animation is the middle of the film (from the
// first board scene to the end of the phone scene, without the title and end cards):
//
//   ffmpeg -framerate 60 -start_number 180 -i DIR/out/%05d.jpg -vf \
//     "trim=end_frame=1452,setpts=PTS/1.25,fps=10,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=80:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" \
//     docs/images/film.gif

import { execFileSync, fork } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const dir = path.resolve(arg('in'));
const FPS = 60;
const SECONDS = 30;

async function draw(frames, name) {
  const film = JSON.parse(fs.readFileSync(path.join(dir, 'film.json'), 'utf8'));
  const browser = await chromium.launch({ channel: 'chrome', args: ['--allow-file-access-from-files'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('pageerror', (error) => console.error('page error:', error.message));
  await page.goto(pathToFileURL(path.join(here, 'compose.html')).href);
  await page.evaluate(([data, where]) => window.init(data, where), [film, pathToFileURL(dir).href]);
  await page.evaluate(() => document.fonts.ready);
  for (const frame of frames) {
    await page.evaluate((t) => window.setTime(t), frame / FPS);
    await page.screenshot({ path: name(frame), type: 'jpeg', quality: 96 });
  }
  await browser.close();
}

if (process.env.FILM_PART) {
  const [part, parts] = process.env.FILM_PART.split('/').map(Number);
  const frames = [];
  for (let f = part; f < SECONDS * FPS; f += parts) frames.push(f);
  await draw(frames, (f) => path.join(dir, 'out', `${String(f).padStart(5, '0')}.jpg`));
} else if (arg('at')) {
  const seconds = arg('at').split(',').map(Number);
  await draw(seconds.map((s) => Math.round(s * FPS)), (f) => path.join(dir, `at-${(f / FPS).toFixed(2)}.jpg`));
} else {
  const workers = Number(arg('workers', 5));
  fs.rmSync(path.join(dir, 'out'), { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'out'));
  await Promise.all(
    Array.from({ length: workers }, (_, i) =>
      new Promise((resolve, reject) => {
        const child = fork(fileURLToPath(import.meta.url), process.argv.slice(2), { env: { ...process.env, FILM_PART: `${i}/${workers}` } });
        child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`worker ${i} exited with ${code}`))));
      })
    )
  );
  const target = path.resolve(arg('out', path.join(dir, 'film.mp4')));
  const encoder = process.env.FILM_ENCODER?.split(' ') ?? ['-c:v', 'libx264', '-crf', '17', '-pix_fmt', 'yuv420p'];
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', path.join(dir, 'out', '%05d.jpg'), ...encoder, '-movflags', '+faststart', target]);
  console.log(target);
}
