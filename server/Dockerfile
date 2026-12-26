# Mango Server in a container. Build it from the repository's root:
#
#   docker build -f server/Dockerfile -t mango-server .
#   docker run -d --name mango-server --restart unless-stopped --stop-timeout 40 \
#     -p 443:443 -p 41337:41337/tcp -p 41337:41337/udp -v mango-server:/var/lib/mango-server \
#     -e MANGO_SERVER_PUBLIC_URL=https://mango.example.com mango-server
#   docker exec mango-server mango-server setup-code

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
RUN cd server && MANGO_SERVER_REQUIRE_DASHBOARD=1 cargo build --release --locked

FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates openssh-client \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --user-group --uid 990 --home-dir /var/lib/mango-server --shell /usr/sbin/nologin mango-server \
 && install -d -m 700 -o mango-server -g mango-server /var/lib/mango-server
COPY --from=build /src/server/target/release/mango-server /usr/local/bin/mango-server
VOLUME /var/lib/mango-server
EXPOSE 443 41337/tcp 41337/udp
USER mango-server
CMD ["mango-server", "serve"]
