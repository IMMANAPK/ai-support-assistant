import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class ChatRequestDto {
  @ApiPropertyOptional({ description: 'Existing session id to continue a conversation. Omit to start a new one.' })
  @IsOptional()
  @IsString()
  sessionId?: string;

  @ApiProperty({ description: 'The user question.' })
  @IsString()
  @IsNotEmpty()
  message!: string;
}
