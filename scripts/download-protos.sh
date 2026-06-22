#!/usr/bin/env bash
set -euo pipefail

# 创建 proto 存放目录
mkdir -p proto
mkdir -p src/proto

echo "Downloading geyser.proto..."
curl -sSfL "https://ghproxy.net/https://raw.githubusercontent.com/rpcpool/yellowstone-grpc/master/yellowstone-grpc-proto/proto/geyser.proto" -o proto/geyser.proto

echo "Downloading solana-storage.proto..."
curl -sSfL "https://ghproxy.net/https://raw.githubusercontent.com/rpcpool/yellowstone-grpc/master/yellowstone-grpc-proto/proto/solana-storage.proto" -o proto/solana-storage.proto

echo "Proto files downloaded successfully."
