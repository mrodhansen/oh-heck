import { Module } from '@nestjs/common';
import { AnalyticsDbService } from './analytics-db';
import { StatsChatService } from './stats-chat.service';
import { StatsController } from './stats.controller';
import { StatsService } from './stats.service';

@Module({
  controllers: [StatsController],
  providers: [StatsService, AnalyticsDbService, StatsChatService],
  exports: [StatsService],
})
export class StatsModule {}
