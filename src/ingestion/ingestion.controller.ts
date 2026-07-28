import * as fs from 'fs/promises';
import * as path from 'path';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { ApiConsumes, ApiOperation, ApiBody } from '@nestjs/swagger';
import { v4 as uuidv4 } from 'uuid';
import { IngestUrlDto } from 'src/common/dto/ingest.dto';
import { AppConfig } from 'src/config/configuration.type';
import { IngestionService } from './ingestion.service';

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.csv']);

@Controller('ingest')
export class IngestionController {
  private readonly rawUploadDir: string;

  constructor(
    private readonly ingestionService: IngestionService,
    configService: ConfigService<AppConfig, true>,
  ) {
    this.rawUploadDir = configService.get('storage', { infer: true }).rawUploadDir;
  }

  @Post('file')
  @ApiOperation({ summary: 'Upload a PDF, DOCX, or CSV file to chunk, embed, and index.' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file'))
  async ingestFile(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('No file uploaded (expected multipart field "file").');

    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      throw new BadRequestException(`Unsupported file type "${ext}". Supported: .pdf, .docx, .csv`);
    }

    await fs.mkdir(this.rawUploadDir, { recursive: true });
    const storedPath = path.join(this.rawUploadDir, `${uuidv4()}-${file.originalname}`);
    await fs.writeFile(storedPath, file.buffer);

    try {
      return await this.ingestionService.ingestFile(storedPath, file.originalname);
    } catch (err) {
      throw new BadRequestException(`Could not read "${file.originalname}": ${errorMessage(err)}`);
    }
  }

  @Post('url')
  @ApiOperation({ summary: 'Fetch a web page to chunk, embed, and index.' })
  async ingestUrl(@Body() dto: IngestUrlDto) {
    try {
      return await this.ingestionService.ingestUrl(dto.url);
    } catch (err) {
      throw new BadRequestException(`Could not fetch "${dto.url}": ${errorMessage(err)}`);
    }
  }

  @Get('sources')
  @ApiOperation({ summary: 'List every distinct source currently in the knowledge base, most recent first.' })
  listSources() {
    return { sources: this.ingestionService.listSources() };
  }

  @Delete()
  @ApiOperation({
    summary: 'Clear the entire knowledge base (all ingested chunks). Does not delete uploaded files on disk.',
  })
  clear() {
    this.ingestionService.clearAll();
    return { cleared: true };
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
