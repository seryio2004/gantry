FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html impresion.html lab.html vuelo.html vite.config.js ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv libosmesa6 libgl1 libegl1 libxrender1 libpango-1.0-0 libpangoft2-1.0-0 libharfbuzz-subset0 fonts-inter calculix-ccx && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY calculo/requirements.txt ./calculo/
RUN python3 -m venv /opt/calculo && /opt/calculo/bin/pip install --no-cache-dir -r calculo/requirements.txt
RUN /opt/calculo/bin/pip install --no-cache-dir pybullet==3.2.7 "pillow>=10,<12"
RUN /opt/calculo/bin/pip install --no-cache-dir aerosandbox==4.6.2 jsbsim==1.3.3
COPY calculo ./calculo
RUN /opt/calculo/bin/python calculo/comprobar.py
COPY --from=build /app/dist ./dist
COPY skills ./skills
COPY docs/engineering.md ./docs/engineering.md
COPY *.mjs AGENTES.md ./
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.mjs"]
