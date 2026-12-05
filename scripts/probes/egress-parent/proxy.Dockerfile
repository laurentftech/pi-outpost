FROM debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e
RUN apt-get update && apt-get install -y --no-install-recommends tinyproxy && rm -rf /var/lib/apt/lists/*
RUN printf '%s\n' 'User tinyproxy' 'Group tinyproxy' 'Port 8888' 'Timeout 120' 'MaxClients 100' 'LogLevel Connect' 'BasicAuth corp s3cr3t' > /etc/tinyproxy/tinyproxy.conf
CMD ["tinyproxy", "-d"]
