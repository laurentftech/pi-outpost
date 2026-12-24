FROM debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c
RUN apt-get update && apt-get install -y --no-install-recommends tinyproxy && rm -rf /var/lib/apt/lists/*
RUN printf '%s\n' 'User tinyproxy' 'Group tinyproxy' 'Port 8888' 'Timeout 120' 'MaxClients 100' 'LogLevel Connect' 'BasicAuth corp s3cr3t' > /etc/tinyproxy/tinyproxy.conf
CMD ["tinyproxy", "-d"]
