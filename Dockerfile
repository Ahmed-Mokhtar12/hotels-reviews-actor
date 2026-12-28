FROM apify/actor-node:22
COPY package*.json ./
# Exactly the versions in package-lock.json, the ones the tests ran with.
# impit ships its native binary as an optional dependency: do not use --omit=optional
RUN npm ci --omit=dev && node -e "require('impit')" && rm -rf ~/.npm
COPY . ./
# Node may use 60% of the run's memory, so it cleans up in time instead of being killed by the platform.
CMD ["sh", "-c", "exec node --max-old-space-size=$(( ${ACTOR_MEMORY_MBYTES:-1024} * 6 / 10 )) src/main.js"]
