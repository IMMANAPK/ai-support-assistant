import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsUrl } from 'class-validator';

export class IngestUrlDto {
  @ApiProperty({ description: 'Web page URL to fetch, chunk, embed, and index.' })
  @IsNotEmpty()
  @IsUrl({ require_protocol: true })
  url!: string;
}
