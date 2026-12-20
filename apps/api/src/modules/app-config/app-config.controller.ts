import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { buildAppConfig } from './app-config';

@ApiTags('App')
@Controller('app')
export class AppConfigController {
  /** Pública: la app la consulta al abrir. `?platform=android&version=2.0.1`. */
  @Get('config')
  @Header('Cache-Control', 'public, max-age=300')
  config(@Query('platform') platform?: string, @Query('version') version?: string) {
    return buildAppConfig({ platform, version });
  }
}
