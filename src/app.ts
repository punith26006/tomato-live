import {
  ArgumentsHost, Body, Catch, Controller, ExceptionFilter, Get, Header, Headers, HttpCode, HttpException,
  INestApplication, Module, Param, ParseUUIDPipe, Post, Res, UseGuards, ValidationPipe
} from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ApiBearerAuth, ApiHeader, ApiOkResponse, ApiTags, DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'node:crypto';
import { collectDefaultMetrics, Gauge, Histogram, register } from 'prom-client';
import { AccessGuard, ActorsService, Identity, Limit, ownRider, Principal, Public, Roles } from './auth';
import { ApiError, Cache, Database, log, settings } from './common';
import { ActorsInput, AdminInput, Coordinates, OrderInput, OrderResponse, PaymentInput, StatusInput, SupportInput } from './contracts';
import { DispatchService } from './dispatch';
import { LocationsService } from './locations';
import { orderResponse, OrdersService } from './orders';
import { PaymentsService, PaymentSignature } from './payments';
import { SupportService } from './support';
import { TrackingService } from './tracking';

collectDefaultMetrics();
const durations = new Histogram({
  name: 'tomato_http_request_duration_seconds',
  help: 'API request latency in seconds',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.01, 0.025, 0.05, 0.1, 0.2, 0.5, 1, 2, 5]
});
const backlog = new Gauge({ name: 'tomato_outbox_backlog', help: 'Number of due, unprocessed events' });
const uuid = new ParseUUIDPipe({ version: '4' });

@Controller('api/orders')
@ApiTags('Orders')
@ApiBearerAuth()
class OrdersController {
  constructor(private readonly orders: OrdersService, private readonly tracking: TrackingService) {}

  @Post()
  @Roles('customer')
  @Limit('orders', 300)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOkResponse({ type: OrderResponse, description: 'Existing order on an idempotent retry. New orders return 201.' })
  async create(@Identity() actor: Principal, @Headers('idempotency-key') key: string | undefined,
    @Body() input: OrderInput, @Res({ passthrough: true }) response: Response) {
    const { created, order } = await this.orders.create(actor, key, input);
    response.status(created ? 201 : 200);
    return order;
  }

  @Get(':id')
  @ApiOkResponse({ type: OrderResponse })
  async read(@Identity() actor: Principal, @Param('id', uuid) id: string) {
    return orderResponse(await this.orders.visible(id, actor));
  }

  @Post(':id/status')
  @HttpCode(200)
  @ApiOkResponse({ type: OrderResponse })
  change(@Identity() actor: Principal, @Param('id', uuid) id: string, @Body() input: StatusInput) {
    return this.orders.setStatus(id, actor, input.status);
  }

  @Get(':id/track')
  @Roles('customer', 'admin')
  @ApiOkResponse({ description: 'text/event-stream. Connect using the Authorization bearer header.' })
  stream(@Identity() actor: Principal, @Param('id', uuid) id: string, @Res() response: Response) {
    return this.tracking.connect(id, actor, response);
  }
}

@Controller('api/riders/:id')
@ApiTags('Riders')
@ApiBearerAuth()
class RidersController {
  constructor(private readonly locations: LocationsService, private readonly dispatch: DispatchService) {}

  @Post('location')
  @Roles('rider')
  @Limit('location', 120)
  @HttpCode(200)
  update(@Identity() actor: Principal, @Param('id', uuid) id: string, @Body() point: Coordinates) {
    ownRider(actor, id);
    return this.locations.ping(id, point);
  }

  @Get('offers')
  @Roles('rider')
  list(@Identity() actor: Principal, @Param('id', uuid) id: string) {
    ownRider(actor, id);
    return this.dispatch.list(id);
  }

  @Post('offers/:offerId/accept')
  @Roles('rider')
  @Limit('accept', 240)
  @HttpCode(200)
  @ApiOkResponse({ type: OrderResponse })
  accept(@Identity() actor: Principal, @Param('id', uuid) id: string, @Param('offerId', uuid) offerId: string) {
    ownRider(actor, id);
    return this.dispatch.accept(id, offerId);
  }
}

@Controller('api')
class AccessController {
  constructor(private readonly actors: ActorsService) {}

  @Post('eval/actors')
  @Public()
  @ApiTags('Evaluation')
  evaluate(@Body() input: ActorsInput) {
    if (!settings().evalEnabled) throw new ApiError(404, 'NOT_FOUND', 'Route not enabled');
    return this.actors.create(input);
  }

  @Post('admin/actors')
  @ApiBearerAuth()
  @ApiTags('Admin')
  @Roles('admin')
  createActors(@Body() input: ActorsInput) {
    return this.actors.create(input);
  }

  @Post('auth/admin')
  @Public()
  @Limit('admin-login', 10)
  @ApiTags('Admin')
  @HttpCode(200)
  adminLogin(@Body() input: AdminInput) {
    return this.actors.adminLogin(input.password);
  }
}

@Controller('api/payments')
@ApiTags('Payments')
class PaymentController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('webhook')
  @Public()
  @UseGuards(PaymentSignature)
  @ApiHeader({ name: 'X-Signature', required: true })
  @HttpCode(200)
  succeeded(@Body() event: PaymentInput) {
    return this.payments.succeeded(event);
  }
}

@Controller('api/support')
@ApiTags('Support')
@ApiBearerAuth()
class SupportController {
  constructor(private readonly support: SupportService) {}

  @Post('ask')
  @Roles('customer', 'admin')
  @Limit('support', 20)
  @HttpCode(200)
  ask(@Identity() actor: Principal, @Body() input: SupportInput) {
    return this.support.ask(actor, input);
  }
}

@Controller()
class HealthController {
  constructor(private readonly db: Database, private readonly cache: Cache) {}

  @Get()
  @Public()
  home() {
    return { service: 'Tomato Live', docs: '/docs', health: '/health/ready' };
  }

  @Get('health/live')
  @Public()
  live() {
    return { status: 'ok' };
  }

  @Get('health/ready')
  @Public()
  async ready() {
    try {
      await Promise.all([this.db.$queryRaw`SELECT 1`, this.cache.ping()]);
      return { status: 'ok', postgres: 'ok', redis: 'ok' };
    } catch {
      throw new ApiError(503, 'DEPENDENCY_UNAVAILABLE', 'PostgreSQL or Redis unavailable');
    }
  }

  @Get('metrics')
  @Public()
  @Header('Content-Type', register.contentType)
  async metrics() {
    const [{ count }] = await this.db.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM "Outbox" WHERE "processedAt" IS NULL AND "dueAt" <= clock_timestamp()
    `;
    backlog.set(count);
    return register.metrics();
  }
}

@Catch()
class Errors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const requestId = response.getHeader('X-Request-Id');
    if (response.headersSent) {
      response.end();
      return;
    }
    const status = error instanceof HttpException ? error.getStatus() : 500;
    const code = error instanceof ApiError ? error.code
      : ({ 400: 'INVALID_INPUT', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 413: 'BODY_TOO_LARGE' })[status] ?? 'INTERNAL_ERROR';
    const message = error instanceof HttpException && status < 500 ? error.message : 'Request could not be completed';
    if (error instanceof ApiError && error.retryAfter) response.setHeader('Retry-After', error.retryAfter);
    if (status >= 500) log.error({ err: error, requestId }, 'Request failed');
    response.status(status).json({ error: { code, message, request_id: requestId } });
  }
}

@Module({
  imports: [JwtModule.registerAsync({
    useFactory: () => ({
      secret: settings().jwtSecret,
      signOptions: { algorithm: 'HS256', issuer: 'tomato-live', audience: 'tomato-api', expiresIn: '24h' },
      verifyOptions: { algorithms: ['HS256'], issuer: 'tomato-live', audience: 'tomato-api' }
    })
  })],
  controllers: [OrdersController, RidersController, AccessController, PaymentController, SupportController, HealthController],
  providers: [Database, Cache, ActorsService, OrdersService, DispatchService, LocationsService, PaymentsService,
    PaymentSignature, TrackingService, SupportService, { provide: APP_GUARD, useClass: AccessGuard }]
})
class AppModule {}

export async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { rawBody: true, logger: false });
  app.use((request: Request, response: Response, next: NextFunction) => {
    const requestId = randomUUID();
    response.setHeader('X-Request-Id', requestId);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const start = durations.startTimer();
    response.once('finish', () => {
      const route = request.route?.path ?? 'unmatched';
      start({ method: request.method, route, status: response.statusCode });
      log.info({ requestId, method: request.method, route, status: response.statusCode }, 'HTTP request');
    });
    next();
  });
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  app.useGlobalFilters(new Errors());
  const doc = new DocumentBuilder().setTitle('Tomato Live API').setVersion('1.0').addBearerAuth().build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, doc), { jsonDocumentUrl: '/openapi.json' });
  return app;
}
