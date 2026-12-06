FROM node:24-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates ffmpeg python3-venv \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/yt-dlp \
    && /opt/yt-dlp/bin/pip install --no-cache-dir 'yt-dlp[default]'

ENV HOST=0.0.0.0 PORT=3000 MAX_MP3_BYTES=4400000
ENV PATH="/opt/yt-dlp/bin:${PATH}"
RUN yt-dlp --version && ffmpeg -version && ffprobe -version

WORKDIR /app
COPY --chown=node:node server.mjs index.html ./
USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
