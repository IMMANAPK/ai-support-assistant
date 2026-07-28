import { Body, Controller, Get, Param, Post, Res } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import type { Response } from 'express';
import { ChatRequestDto } from 'src/common/dto/chat.dto';
import { ConversationService } from 'src/conversation/conversation.service';
import { RagService } from './rag.service';

@Controller('chat')
export class ChatController {
  constructor(
    private readonly ragService: RagService,
    private readonly conversation: ConversationService,
  ) {}

  @Post('session')
  @ApiOperation({ summary: 'Start a new conversation session.' })
  createSession() {
    return { sessionId: this.conversation.createSession() };
  }

  @Post()
  @ApiOperation({
    summary:
      'Ask a question. Streams the answer as Server-Sent Events (event: token, then event: done with citations).',
  })
  async chat(@Body() dto: ChatRequestDto, @Res() res: Response) {
    const sessionId = dto.sessionId ?? this.conversation.createSession();

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    try {
      for await (const event of this.ragService.answerStream(sessionId, dto.message)) {
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      res.write(`event: error\ndata: ${JSON.stringify({ message })}\n\n`);
    } finally {
      res.end();
    }
  }

  @Get(':sessionId/history')
  @ApiOperation({ summary: 'Get the full message history for a session.' })
  getHistory(@Param('sessionId') sessionId: string) {
    return { sessionId, messages: this.conversation.getFullHistory(sessionId) };
  }
}
