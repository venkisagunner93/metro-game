# Getting started

How to play the game locally, deploy it, and set up a machine to work on it. Only Docker is needed on the host.

## Run the game

With Docker running:

```sh
docker compose -f docker/compose.yaml up --build -d   # build the image and start the server
open http://localhost:8080                            # play
docker compose -f docker/compose.yaml down            # stop it
```

The image builds only if typecheck, lint and tests pass. It contains just the built static files,
served by unprivileged nginx on port 8080 (set `GAME_PORT` to use another host port). It's deployable
anywhere that runs a container: `docker build -f docker/Dockerfile -t metro-game .` then `docker run -p 8080:8080 metro-game`.
`/healthz` answers `ok` for load-balancer health checks.

## Set up for development

The toolchain runs inside a dev container, so the host machine needs only Docker and VS Code.

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) or [OrbStack](https://orbstack.dev/).
2. Install the VS Code extension **Dev Containers** (`ms-vscode-remote.remote-containers`).
3. Open this folder in VS Code and choose **Reopen in Container**. The first build installs dependencies.

The everyday commands and the tests are in [Development and tests](development.md).

## Where the Docker files are

Everything Docker lives in `docker/`:

| File | What it is |
|---|---|
| `docker/compose.yaml` | Runs the game (`docker compose -f docker/compose.yaml …`) |
| `docker/Dockerfile` | The production image: checks, builds, then serves with nginx |
| `docker/Dockerfile.dockerignore` | What stays out of the production build |
| `docker/nginx/` | nginx settings and security headers for the production image |
| `docker/dev.Dockerfile` | The development container's image |

The one exception is `.devcontainer/devcontainer.json`, which VS Code only looks for in that folder;
it points at `docker/dev.Dockerfile`.

[← Documentation index](README.md)
