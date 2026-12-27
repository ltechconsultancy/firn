FROM node:22-alpine
WORKDIR /app
COPY server.mjs ./
COPY pub ./pub
RUN mkdir /data && chown node:node /data
ENV PORT=8080 DATA=/data PROXY=1
VOLUME /data
EXPOSE 8080
USER node
HEALTHCHECK --interval=30s --timeout=4s CMD wget -qO- http://127.0.0.1:8080/gezond || exit 1
CMD ["node", "server.mjs"]
