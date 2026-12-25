import {
  ArgumentsHost, Body, Catch, Controller, ExceptionFilter, Get, Headers, HttpCode, HttpException,
  INestApplication, Module, Param, ParseUUIDPipe, Post, Res, UseGuards, ValidationPipe
} from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { JwtModule } from '@nestjs/jwt';
import { ApiBearerAuth, ApiCreatedResponse, ApiExtension, ApiHeader, ApiOkResponse, ApiTags, DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'node:crypto';
import { collectDefaultMetrics, Histogram } from 'prom-client';
import { AccessGuard, ActorsService, Identity, Limit, ownRider, Principal, Public, Roles } from './auth';
import { ApiError, Cache, Database, log, settings } from './common';
import { ActorsInput, AdminInput, LocationInput, OrderInput, OrderResponse, PaymentInput, StatusInput, SupportInput } from './contracts';
import { DispatchService } from './dispatch';
import { LocationsService } from './locations';
import { orderResponse, OrdersService } from './orders';
import { PaymentsService, PaymentSignature } from './payments';
import { SupportService } from './support';
import { TrackingService } from './tracking';
import { AiProvider, aiConfig } from './ai-provider';
import { ActorsResponse, errorSchema, OffersResponse, PaymentReceipt, RiderLocationResponse, SupportReply, trackingEvents, trackingStream } from './api-docs';
import { OpsController } from './ops-controller';
import { count } from './operations';

collectDefaultMetrics();
const durations = new Histogram({
  name: 'tomato_http_request_duration_seconds',
  help: 'API request latency in seconds',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.01, 0.025, 0.05, 0.1, 0.2, 0.5, 1, 2, 5]
});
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
  @ApiCreatedResponse({ type: OrderResponse, description: 'A new PLACED order.' })
  @ApiOkResponse({ type: OrderResponse, description: 'Existing order on an idempotent retry.' })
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
  @Limit('track', 90)
  @ApiOkResponse({ description: 'Connect using the Authorization bearer header.', content: { 'text/event-stream': { schema: trackingStream } } })
  @ApiExtension('x-sse-events', trackingEvents)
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
  @ApiOkResponse({ type: RiderLocationResponse })
  update(@Identity() actor: Principal, @Param('id', uuid) id: string, @Body() point: LocationInput) {
    ownRider(actor, id);
    return this.locations.ping(id, point);
  }

  @Get('offers')
  @Roles('rider')
  @Limit('offers', 300)
  @ApiOkResponse({ type: OffersResponse })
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
  @Limit('eval', 12)
  @ApiTags('Evaluation')
  @ApiCreatedResponse({ type: ActorsResponse })
  evaluate(@Body() input: ActorsInput) {
    return this.actors.createForEvaluation(input);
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
  @ApiOkResponse({ type: PaymentReceipt })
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
  @ApiOkResponse({ type: SupportReply })
  ask(@Identity() actor: Principal, @Body() input: SupportInput) {
    return this.support.ask(actor, input);
  }
}

@Catch()
class Errors implements ExceptionFilter {
  constructor(private readonly cache: Cache) {}

  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();
    const requestId = response.getHeader('X-Request-Id');
    if (response.headersSent) {
      response.end();
      return;
    }
    const parserType = error instanceof Error && 'type' in error ? error.type : undefined;
    const databaseCode = error instanceof Prisma.PrismaClientKnownRequestError ? error.code
      : error instanceof Prisma.PrismaClientInitializationError ? error.errorCode : undefined;
    const databaseUnavailable = databaseCode !== undefined
      && ['P1001', 'P1002', 'P1017', 'P2024', 'P2028', 'P2034'].includes(databaseCode);
    const status = error instanceof HttpException ? error.getStatus() : databaseUnavailable ? 503
      : parserType === 'entity.too.large' ? 413
      : parserType === 'entity.parse.failed' || parserType === 'request.size.invalid' ? 400
      : parserType === 'charset.unsupported' || parserType === 'encoding.unsupported' ? 415 : 500;
    const code = error instanceof ApiError ? error.code : databaseUnavailable ? 'DATABASE_UNAVAILABLE'
      : ({ 400: 'INVALID_INPUT', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'NOT_FOUND',
        413: 'BODY_TOO_LARGE', 415: 'UNSUPPORTED_MEDIA_TYPE' })[status] ?? 'INTERNAL_ERROR';
    const message = databaseUnavailable ? 'Database temporarily unavailable'
      : error instanceof HttpException && status < 500 ? error.message
      : status === 413 ? 'Request body exceeds 32 KiB' : 'Request could not be completed';
    if (error instanceof ApiError && error.retryAfter) response.setHeader('Retry-After', error.retryAfter);
    if (databaseUnavailable) response.setHeader('Retry-After', '1');
    if (request.method === 'POST' && request.path === '/api/payments/webhook') count(this.cache, 'payment_failures');
    if (status >= 500) log.error({ error: error instanceof Error ? error.name : 'unknown', databaseCode, requestId }, 'Request failed');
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
  controllers: [OrdersController, RidersController, AccessController, PaymentController, SupportController, OpsController],
  providers: [Database, Cache, ActorsService, OrdersService, DispatchService, LocationsService, PaymentsService,
    PaymentSignature, TrackingService, SupportService, AiProvider, { provide: APP_GUARD, useClass: AccessGuard }]
})
class AppModule {}

export async function createApp(): Promise<INestApplication> {
  aiConfig();
  const config = settings();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true, logger: false });
  app.set('trust proxy', config.proxyHops);
  if (config.corsOrigins.length) app.enableCors({ origin: config.corsOrigins, methods: ['GET', 'POST'] });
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
  app.useBodyParser('json', { limit: '32kb' });
  app.useBodyParser('urlencoded', { limit: '32kb', extended: false });
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  app.useGlobalFilters(new Errors(app.get(Cache)));
  const doc = new DocumentBuilder().setTitle('Tomato Live API').setVersion('1.0').addBearerAuth()
    .addGlobalResponse(...[
      [400, 'Invalid input'], [401, 'Missing or invalid credentials'], [403, 'Role forbidden'],
      [404, 'Resource not found'], [409, 'State or request conflict'], [413, 'Body too large'], [415, 'Unsupported media type'],
      [429, 'Rate limit exceeded'], [503, 'Service unavailable']
    ].map(([status, description]) => ({ status: Number(status), description: String(description), schema: errorSchema })))
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, doc), { jsonDocumentUrl: '/openapi.json' });
  return app;
}
