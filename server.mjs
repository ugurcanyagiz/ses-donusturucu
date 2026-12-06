import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);
const port = Number(process.env.PORT || 3000);
const bind = process.env.HOST || '127.0.0.1';
const maxMp3Bytes = Number(process.env.MAX_MP3_BYTES || Infinity);
const html = await readFile(new URL('./index.html', import.meta.url));
const qualities = new Set(['128', '192', '320']);
const hosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']);
const policy = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
let active = false;

function videoId(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return null;
    let id;
    if (url.hostname === 'youtu.be') id = /^\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    if (hosts.has(url.hostname)) {
      id = url.pathname === '/watch'
        ? url.searchParams.get('v')
        : /^\/(?:shorts|live)\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id ?? '') ? id : null;
  } catch {
    return null;
  }
}

function reply(res, status, error) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error }));
}

async function convert(req, res) {
  if (req.headers['sec-fetch-site'] === 'cross-site') return reply(res, 403, 'Bu istek kabul edilmedi.');
  if (req.headers['content-type'] !== 'application/json') return reply(res, 415, 'JSON isteği gerekli.');
  let form;
  try {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      bytes += chunk.length;
      if (bytes > 4096) {
        res.setHeader('Connection', 'close');
        return reply(res, 413, 'Bağlantı çok uzun.');
      }
      chunks.push(chunk);
    }
    form = JSON.parse(Buffer.concat(chunks));
  } catch {
    return reply(res, 400, 'İstek okunamadı.');
  }

  const id = videoId(form?.url);
  if (!id || !qualities.has(form?.quality)) return reply(res, 400, 'Geçerli bir YouTube video bağlantısı ve ses kalitesi seç.');
  if (active) return reply(res, 429, 'Bir dönüşüm sürüyor. Biraz sonra tekrar dene.');
  active = true;

  const controller = new AbortController();
  function cancel() {
    if (!res.writableFinished) controller.abort();
  }
  res.once('close', cancel);
  let folder;
  try {
    folder = await mkdtemp(join(tmpdir(), 'ses-donusturucu-'));
    const maxDuration = Number.isFinite(maxMp3Bytes)
      ? Math.min(1800, Math.floor((maxMp3Bytes - 4096) * 8 / (Number(form.quality) * 1000)))
      : 1800;
    const args = [
      '--ignore-config', '--no-playlist', '--no-progress', '--no-warnings',
      '--socket-timeout', '12', '--retries', '1', '--fragment-retries', '1',
      '--js-runtimes', 'node',
      '--match-filter', '!is_live & duration <= ' + maxDuration,
      '--max-filesize', '80M', '-f', 'bestaudio',
      '--extract-audio', '--audio-format', 'mp3', '--audio-quality', form.quality + 'K',
      '--no-mtime', '--restrict-filenames', '--trim-filenames', '100',
      '-o', join(folder, '%(title)s.%(ext)s'),
      '--', 'https://www.youtube.com/watch?v=' + id,
    ];
    await run(process.env.YT_DLP_BIN || 'yt-dlp', args, {
      signal: controller.signal, timeout: 180_000, windowsHide: true, maxBuffer: 1024 * 1024,
    });
    const file = (await readdir(folder)).find(name => name.endsWith('.mp3'));
    if (!file) {
      const constraint = maxDuration < 1800
        ? 'Bu kalitede en fazla ' + maxDuration + ' saniyelik video indirilebilir. Daha düşük kalite ya da daha kısa video seç.'
        : 'En fazla 30 dakikalık videolar dönüştürülebilir.';
      return reply(res, 422, 'Video dönüştürülemedi. ' + constraint + ' Canlı yayınlar ve aşırı büyük kaynak dosyalar desteklenmez.');
    }
    const filePath = join(folder, file);
    const { size } = await stat(filePath);
    if (size > maxMp3Bytes) return reply(res, 413, 'MP3 dosyası bu sunucu için çok büyük. Daha düşük ses kalitesi ya da daha kısa bir video seç.');
    if (size === 0) return reply(res, 502, 'YouTube’dan oynatılabilir ses alınamadı.');
    const filename = basename(file).replace(/[^a-zA-Z0-9._-]/g, '_');
    res.writeHead(200, {
      'Content-Type': 'audio/mpeg',
      'Content-Length': size,
      'Content-Disposition': 'attachment; filename="' + filename + '"',
    });
    await pipeline(createReadStream(filePath), res);
  } catch (error) {
    if (res.destroyed) return;
    if (res.headersSent) return res.destroy();
    if (error.code === 'ENOENT') return reply(res, 503, 'Sunucuda yt-dlp bulunamadı.');
    if (error.killed) return reply(res, 504, 'Dönüşüm zaman aşımına uğradı.');
    if (/ffmpeg|ffprobe/i.test(error.stderr ?? '')) return reply(res, 503, 'Sunucuda FFmpeg veya FFprobe çalıştırılamadı.');
    const details = error.stderr ?? '';
    if (/not a bot|automated traffic|unusual traffic/i.test(details)) {
      console.warn('YouTube requested sign-in from the hosting network.');
      return reply(res, 502, 'YouTube, Vercel sunucusunun video erişimini engelledi. Bu bağlantıdan MP3 alınamadı.');
    }
    if (/private video|login required|sign in to confirm|members.only|age.restricted/i.test(details)) {
      return reply(res, 422, 'Bu video hesapla giriş veya özel erişim gerektiriyor.');
    }
    if (/video unavailable|has been removed|does not exist/i.test(details)) {
      return reply(res, 422, 'YouTube videosu kullanılamıyor. Bağlantıyı kontrol et.');
    }
    return reply(res, 502, 'YouTube’dan video alınamadı. Biraz sonra tekrar dene.');
  } finally {
    res.removeListener('close', cancel);
    active = false;
    if (folder) await rm(folder, { recursive: true, force: true }).catch(error => console.error('Temporary file cleanup:', error.code));
  }
}

const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if ((req.method === 'GET' || req.method === 'HEAD') && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': policy });
    return res.end(req.method === 'HEAD' ? undefined : html);
  }
  if (req.method === 'POST' && req.url === '/api/convert') return convert(req, res);
  reply(res, 404, 'Sayfa bulunamadı.');
});

server.listen(port, bind, () => console.log('Ses Dönüştürücü: http://' + bind + ':' + port));
