# The development container (used by .devcontainer/devcontainer.json): the whole toolchain lives
# here, so the host machine only needs Docker.
# Node 24 is the current LTS line; the image already ships git and npm.
FROM node:24-bookworm

# The workspace is mounted from the host, so git sees a different owner. Trust it.
RUN git config --system --add safe.directory '*'

# node_modules lives in a Docker volume (see devcontainer.json), not on the host disk.
# Docker seeds an empty volume from this folder, ownership included, so npm can write to it.
RUN mkdir -p /workspaces/metro-game/node_modules && chown node:node /workspaces/metro-game/node_modules

USER node
