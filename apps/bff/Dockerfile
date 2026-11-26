FROM node:22-alpine AS base
WORKDIR /app

FROM base AS development
COPY package.json ./
RUN npm install
COPY . .
EXPOSE 3001
CMD ["npm", "run", "start:dev"]

FROM base AS builder
COPY package.json ./
RUN npm install
COPY . .
RUN npm run build

FROM base AS production
ENV NODE_ENV=production
COPY package.json ./
RUN npm install --omit=dev
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/db-init ./db-init
EXPOSE 3001
USER node
CMD ["node", "dist/main.js"]
