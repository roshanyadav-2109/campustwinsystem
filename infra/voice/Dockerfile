FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip poppler-utils ca-certificates && rm -rf /var/lib/apt/lists/* && pip3 install --no-cache-dir --break-system-packages --only-binary :all: onnxruntime sentencepiece numpy pillow && npm install -g @openai/codex@0.180.0 && mkdir -p /work /home/node/.codex && chown node /work /home/node/.codex
WORKDIR /app
COPY . /app
USER node
CMD ["sh","/app/start.sh"]
