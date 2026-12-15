FROM apify/actor-node:20
COPY package*.json ./
# impit ships its native binary as an optional dependency: do not use --omit=optional
RUN npm install --omit=dev && node -e "require('impit')" && rm -rf ~/.npm
COPY . ./
CMD npm start --silent
