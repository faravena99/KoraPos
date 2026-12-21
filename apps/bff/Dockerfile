FROM node:22.14-alpine AS base
WORKDIR /repo

FROM base AS development
COPY package.json package-lock.json ./
COPY apps/bff/package.json ./apps/bff/
COPY apps/app/package.json ./apps/app/
RUN npm ci --workspace=apps/bff
COPY apps/bff ./apps/bff
WORKDIR /repo/apps/bff
EXPOSE 3001
CMD ["npm", "run", "start:dev"]

FROM base AS builder
COPY package.json package-lock.json ./
COPY apps/bff/package.json ./apps/bff/
COPY apps/app/package.json ./apps/app/
RUN npm ci --workspace=apps/bff
COPY apps/bff ./apps/bff
RUN npm run build --workspace=apps/bff

FROM base AS production
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY apps/bff/package.json ./apps/bff/
COPY apps/app/package.json ./apps/app/
RUN npm ci --omit=dev --workspace=apps/bff && npm cache clean --force
COPY --from=builder /repo/apps/bff/dist ./apps/bff/dist
COPY --from=builder /repo/apps/bff/db-init ./apps/bff/db-init
WORKDIR /repo/apps/bff
EXPOSE 3001
USER node
CMD ["node", "dist/main.js"]
