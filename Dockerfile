FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
# FFmpeg لاستوديو المونتاج (fontconfig للنصوص العربية، openssl لشهادة رابط الجوال الآمن)
RUN apk add --no-cache ffmpeg fontconfig openssl
# قراءة PDF وصور الآيفون HEIC (البناء يكمل لو ما نزلت)
RUN apk add --no-cache poppler-utils || echo 'poppler skipped'
RUN apk add --no-cache libheif-tools || echo 'heif skipped'
# تحميل المقاطع من الروابط: نسخة محددة من المصدر الرسمي (البناء يكمل لو ما نزلت)
RUN (apk add --no-cache python3 py3-pip && pip install --no-cache-dir --break-system-packages "yt-dlp[default]==2026.12.12") || echo 'yt-dlp skipped'
# الوصول الخاص من برا البيت (اختياري، والبناء يكمل لو ما نزل)
RUN apk add --no-cache tailscale || echo 'tailscale skipped'
COPY package.json package-lock.json* ./
# محرك الرؤية المحلية: نبقي ملفات المعالج بس (يوفر أكثر من 100 ميجا)
RUN npm install --omit=dev --no-audit --no-fund && (cd node_modules/onnxruntime-web/dist && find . -type f ! -name 'ort.wasm.min.js' ! -name 'ort.wasm.min.mjs' ! -name 'ort-wasm-simd-threaded.wasm' ! -name 'ort-wasm-simd-threaded.mjs' -delete || true)
COPY . .
RUN date -u +%Y-%m-%dT%H:%M:%SZ > /app/.build
EXPOSE 3000
CMD ["node", "server.js"]
