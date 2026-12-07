import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsString, Matches } from 'class-validator';
import type { Request } from 'express';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { TasteQueryDto } from './spotify.dto';
import { TasteComparisonService } from './taste-comparison.service';

class CreateTasteComparisonInviteDto extends TasteQueryDto {
  @IsString()
  @Matches(/^[a-zA-Z0-9_-]{3,30}$/)
  recipientUsername!: string;
}

type AuthRequest = Request & { user: { id: string } };

@Controller('spotify/comparison/invites')
@UseGuards(JwtAuthGuard)
export class TasteComparisonController {
  constructor(private readonly comparison: TasteComparisonService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Req() req: AuthRequest) {
    return this.comparison.listInvites(req.user.id);
  }

  @Get(':id/result')
  @Header('Cache-Control', 'no-store')
  getResult(@Req() req: AuthRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.comparison.getResult(req.user.id, id);
  }

  @Post()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  create(@Req() req: AuthRequest, @Body() dto: CreateTasteComparisonInviteDto) {
    return this.comparison.createInvite(
      req.user.id,
      dto.recipientUsername,
      dto.timeRange,
    );
  }

  @Post(':id/accept')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  accept(@Req() req: AuthRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.comparison.acceptInvite(req.user.id, id);
  }
}
