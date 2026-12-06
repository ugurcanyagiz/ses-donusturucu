# Ses Dönüştürücü

YouTube video bağlantısından MP3 hazırlayan Türkçe web uygulaması. Tek video bağlantıları, Shorts ve YouTube Music bağlantıları desteklenir. Ses çıkışı için 128, 192 veya 320 kbps seçilebilir. Yalnızca indirme ve dönüştürme iznin olan videoları kullan. [YouTube Hizmet Şartları](https://www.youtube.com/t/terms)

## Yerelde çalıştırma

1. Node.js 22 veya üstünü, Python 3.11 veya üstünü ve FFmpeg'i kur. Hem ffmpeg hem ffprobe PATH üzerinde olmalı.
2. Güncel yt-dlp ve YouTube desteğini kur: `python -m pip install -U "yt-dlp[default]"`. `yt-dlp --version` komutunun çalıştığını doğrula.
3. Depo klasöründe `node server.mjs` komutunu çalıştır ve [http://127.0.0.1:3000](http://127.0.0.1:3000) adresini aç.

Uygulama bir seferde tek dönüşüm yapar ve 30 dakikaya kadar olan tamamlanmış videoları kabul eder. Dönüşüm dosyaları geçici bir klasöre yazılır ve işlem sonunda silinir.

## Barındırma

GitHub Pages statik dosya barındırır. Bu uygulamanın YouTube bağlantısını işlemesi için internete çıkabilen bir Node.js sunucusu, güncel yt-dlp ve FFmpeg gerekir. Yerelde varsayılan ayar `HOST=127.0.0.1` ve `PORT=3000` değerlerini kullanır. Bir sunucuda platformun portunu ve bağlanma adresini ortam değişkenleriyle belirle. Halka açık bir kurulumda HTTPS, erişim kontrolü ve istek kotasını barındırma katmanında yapılandır. YouTube bazı barındırma ağlarından gelen istekleri reddedebilir.

### Vercel

Kök dizindeki Dockerfile, Vercel Container Runtime için Node.js, yt-dlp ve FFmpeg'i birlikte kurar. Vercel yanıt sınırı nedeniyle bu kurulum en fazla 4,4 MB MP3 döndürür. Boyut sınırı aşılırsa daha düşük kalite veya daha kısa bir video seçilebilir.
