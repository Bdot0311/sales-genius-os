# Chromium, its fonts and system libraries come with the Playwright image.
# Keep the tag in step with the playwright version in package.json.
FROM mcr.microsoft.com/playwright:v1.49.1-noble

WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src

# Railway sends SIGTERM on deploy; node receives it directly (no shell wrapper),
# so the supervisor can flush every session before exit.
EXPOSE 8080
CMD ["node", "--import", "tsx", "src/index.ts"]
