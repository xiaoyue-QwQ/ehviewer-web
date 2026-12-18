# EhViewer Web —— 云上常驻部署（VPS / Zeabur / Railway / Render / Fly.io 等均可使用）
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=8788 \
    DATA_DIR=/data

WORKDIR /app

# 仅安装运行时依赖（undici）
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server ./server
COPY public ./public

# Cookie 罐持久化目录（挂卷到 /data 即可保留登录态）
RUN mkdir -p /data && chown -R node:node /data /app
USER node
VOLUME ["/data"]
EXPOSE 8788

HEALTHCHECK --interval=30s --timeout=5s --start-period=8s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8788)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/server.mjs"]
