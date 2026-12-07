import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class StatsChatDto {
  @IsOptional()
  @IsUUID()
  threadId?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(1_500)
  message!: string;
}
