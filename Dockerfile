# For introspection by directories such as Glama (SPEC §14.9): installs the released package from npm and runs the
# server over stdio. It does not build from this repository. Users run the server from npm.
FROM node:22-slim
ARG PRAMAAN_MCP_VERSION=1.0.0-rc.2
RUN npm install -g pramaan-mcp@${PRAMAAN_MCP_VERSION} && npm cache clean --force
# Pramaan reads and writes only the folders it is given: mount one and pass it, e.g. `-v "$PWD:/data" ... --root /data`.
USER node
ENTRYPOINT ["pramaan-mcp"]
