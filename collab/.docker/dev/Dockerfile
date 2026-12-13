FROM node:26-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e
WORKDIR /app/collab
COPY collab/package*.json ./

RUN npm ci

# Node runs the TypeScript sources directly (type stripping) and restarts on changes.
CMD ["npm", "run", "dev"]
