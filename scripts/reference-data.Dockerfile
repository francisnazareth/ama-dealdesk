FROM node:22-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server/treaty-reference-data.mjs ./server/
COPY scripts/import-treaty-reference-data.mjs ./scripts/
COPY appsettings/reference-seed-migrations.v2026.11.json ./appsettings/
COPY contracts/ ./contracts/
COPY exposure-reconstruction-data-seed/ ./exposure-reconstruction-data-seed/
COPY technical-pricing-seed/ ./technical-pricing-seed/
COPY terms-drafting-seed/ ./terms-drafting-seed/
COPY model-governance-seed/ ./model-governance-seed/
COPY sample-documents/agravis/agravis-seed-data/ ./sample-documents/agravis/agravis-seed-data/
COPY sample-documents/nordmarsch-inputs/nordmarsch-seed-data/ ./sample-documents/nordmarsch-inputs/nordmarsch-seed-data/

RUN node scripts/import-treaty-reference-data.mjs --migrate-seeds --dry-run
USER node
CMD ["node", "scripts/import-treaty-reference-data.mjs", "--migrate-seeds", "--verify"]
