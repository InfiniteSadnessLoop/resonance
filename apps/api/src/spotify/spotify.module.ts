import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { SpotifyController } from './spotify.controller';
import { SpotifyService } from './spotify.service';
import { TasteComparisonController } from './taste-comparison.controller';
import { TasteComparisonService } from './taste-comparison.service';
@Module({
  imports: [
    AuthModule,
    PrismaModule,
  ],
  controllers: [SpotifyController, TasteComparisonController],
  providers: [SpotifyService, TasteComparisonService],
})
export class SpotifyModule {}