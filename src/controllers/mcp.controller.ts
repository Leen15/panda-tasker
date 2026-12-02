import { All, Controller, Req, Res } from '@nestjs/common';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { McpService } from '../services/mcp.service.js';
import { CurrentActor, type Actor } from '../utils/actor.js';

@Controller('mcp')
export class McpController {
  constructor(private readonly mcp: McpService) {}

  @All()
  async handle(
    @Req() request: Request,
    @Res() response: Response,
    @CurrentActor() actor: Actor
  ): Promise<void> {
    const origin = request.headers.origin;
    const allowedOrigins = (process.env.MCP_ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    if (origin && !allowedOrigins.includes(origin)) {
      response.status(403).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32000, message: 'Origin is not allowed' },
      });
      return;
    }
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      response
        .status(405)
        .json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Method not allowed' } });
      return;
    }
    const server = this.mcp.createServer(actor);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    response.on('close', () => {
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(request, response, request.body);
  }
}
