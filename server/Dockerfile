# rohan processing server: Node + Ghostscript + qpdf + LibreOffice (writer, calc, impress, draw) + bsdtar (libarchive-tools).
FROM node:24-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ghostscript qpdf libreoffice-writer libreoffice-calc libreoffice-impress libreoffice-draw \
     libarchive-tools \
     fonts-dejavu fonts-liberation fonts-noto-core \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# The server has no npm dependency: Node runs its TypeScript directly.
COPY server/src ./src
RUN useradd --system --create-home rohan && mkdir -p /tmp/rohan && chown rohan /tmp/rohan
USER rohan
ENV NODE_ENV=production ROHAN_TEMP=/tmp/rohan PORT=3000
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "src/main.ts"]
