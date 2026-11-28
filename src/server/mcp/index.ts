import "server-only";

export {
  handleMcpRequest,
  isAllowedOrigin,
  type McpDeps,
  methodNotAllowedResponse,
} from "./handler";
export type { McpPrincipal } from "./kit";
export {
  createRateLimiter,
  MCP_RATE_LIMIT,
  type McpRateLimiter,
  mcpRateLimiter,
} from "./rate-limit";
export { createBindexServer, TOOL_NAMES } from "./server";
