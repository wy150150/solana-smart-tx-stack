import { createChannel, createClient, Metadata } from 'nice-grpc';
import { GeyserClient, GeyserDefinition } from '../proto/geyser';

/**
 * 创建 Yellowstone gRPC 客户端
 * @param url gRPC 节点的 URL (例如 "localhost:10000")
 */
export function createGeyserClient(url: string): GeyserClient {
  // ponytail: 使用 nice-grpc 纯 JS 通道建立，消除 C++ 原生模块编译依赖
  const channel = createChannel(url);
  return createClient(GeyserDefinition, channel);
}

/**
 * 构造包含 x-token 验证头的 nice-grpc Metadata
 * @param token 黄石 gRPC 的鉴权 Token
 */
export function getAuthMetadata(token?: string): Metadata {
  const metadata = new Metadata();
  if (token) {
    metadata.set('x-token', token);
  }
  return metadata;
}
