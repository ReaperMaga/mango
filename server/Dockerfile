# Mango Cloud in a container. Build it from the repository's root:
#
#   docker build -f server/Dockerfile -t mango-cloud .
#   docker run -d --name mango-cloud --restart unless-stopped --stop-timeout 40 \
#     -p 443:443 -p 41337:41337/tcp -p 41337:41337/udp -v mango-cloud:/var/lib/mango-cloud \
#     -e MANGO_CLOUD_PUBLIC_URL=https://mango.example.com mango-cloud
#   docker exec mango-cloud mango-cloud setup-code

FROM node:24-bookworm-slim AS dashboard
WORKDIR /src
RUN npm install -g pnpm@10
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml* .npmrc* ./
# The repository's own postinstall prepares the desktop's app, which is not here.
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY app ./app
COPY server/dashboard ./server/dashboard
RUN pnpm --dir server/dashboard build

FROM rust:1-bookworm AS build
# Fewer at once on a small or busy computer: --build-arg CARGO_BUILD_JOBS=2
ARG CARGO_BUILD_JOBS
WORKDIR /src
COPY claude-plugins ./claude-plugins
COPY crates ./crates
COPY server ./server
COPY --from=dashboard /src/server/dashboard/.output ./server/dashboard/.output
RUN cd server && MANGO_CLOUD_REQUIRE_DASHBOARD=1 cargo build --release --locked

FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates openssh-client \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --user-group --uid 990 --home-dir /var/lib/mango-cloud --shell /usr/sbin/nologin mango-cloud \
 && install -d -m 700 -o mango-cloud -g mango-cloud /var/lib/mango-cloud
COPY --from=build /src/server/target/release/mango-cloud /usr/local/bin/mango-cloud
VOLUME /var/lib/mango-cloud
EXPOSE 443 41337/tcp 41337/udp
USER mango-cloud
CMD ["mango-cloud", "serve"]
