import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, CurrentUser } from '../auth/auth.decorators';
import type { PublicUser } from '../auth/auth.service';
import { StatsChatDto } from './dto';
import { StatsChatService } from './stats-chat.service';
import { StatsService } from './stats.service';

@Controller('stats')
export class StatsController {
  constructor(
    private readonly stats: StatsService,
    private readonly statsChat: StatsChatService,
  ) {}

  @Get()
  getStats() {
    return this.stats.getStats();
  }

  @Get('chats')
  @UseGuards(AuthGuard)
  listChats(@CurrentUser() user: PublicUser) {
    return this.statsChat.listThreads(user);
  }

  @Get('chats/:id')
  @UseGuards(AuthGuard)
  getChat(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: PublicUser,
  ) {
    return this.statsChat.getThread(id, user);
  }

  @Delete('chats/:id')
  @UseGuards(AuthGuard)
  deleteChat(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: PublicUser,
  ) {
    return this.statsChat.deleteThread(id, user);
  }

  @Post('chats/:id/retry')
  @UseGuards(AuthGuard)
  retryChat(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: PublicUser,
  ) {
    return this.statsChat.retryThread(id, user);
  }

  @Post('chats/:id/cancel')
  @UseGuards(AuthGuard)
  cancelChat(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: PublicUser,
  ) {
    return this.statsChat.cancelThread(id, user);
  }

  @Post('chat')
  @UseGuards(AuthGuard)
  chat(@Body() dto: StatsChatDto, @CurrentUser() user: PublicUser) {
    return this.statsChat.ask(dto, user);
  }
}
