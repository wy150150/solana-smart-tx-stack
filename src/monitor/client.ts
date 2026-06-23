import { createChannel, createClient, Metadata } from 'nice-grpc';
import { credentials } from '@grpc/grpc-js';
import { GeyserClient, GeyserDefinition } from '../proto/geyser';

/**
 * 创建 Yellowstone gRPC 客户端
 * @param url gRPC 节点的 URL (例如 "localhost:10000")
 */
export function createGeyserClient(url: string): GeyserClient {
  // ponytail: 自动判断是否为远程节点或 443 端口，启用 SSL 证书鉴权，保障安全握手
  const isSecure = url.endsWith(':443') || (!url.includes('localhost') && !url.includes('127.0.0.1'));
  const creds = isSecure ? credentials.createSsl() : credentials.createInsecure();
  const channel = createChannel(url, creds);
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
