FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
# FFmpeg لاستوديو المونتاج (fontconfig للنصوص العربية، openssl لشهادة رابط الجوال الآمن)
RUN apk add --no-cache ffmpeg fontconfig openssl
# الوصول الخاص من برا البيت (اختياري، والبناء يكمل لو ما نزل)
RUN apk add --no-cache tailscale || echo 'tailscale skipped'
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund
COPY . .
RUN date -u +%Y-%m-%dT%H:%M:%SZ > /app/.build
EXPOSE 3000
CMD ["node", "server.js"]
