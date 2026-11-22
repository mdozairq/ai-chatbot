import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

export const HttpError = (
  statusCode: number,
  message: string,
): HttpException => {
  return new HttpException(
    {
      status: statusCode,
      error: message,
    },
    statusCode,
  );
};

export const getStatusCode = (exception: unknown): number => {
  return exception instanceof HttpException
    ? exception.getStatus()
    : HttpStatus.INTERNAL_SERVER_ERROR;
};

export const getErrorMessage = (exception: unknown): string => {
  if (!(exception instanceof HttpException)) {
    return 'Internal server error';
  }

  const body = exception.getResponse();
  if (typeof body === 'string') {
    return body;
  }
  if (typeof body === 'object' && body !== null) {
    const record = body as { error?: unknown; message?: unknown };
    if (typeof record.message === 'string' && record.message.length > 0) {
      return record.message;
    }
    if (Array.isArray(record.message) && record.message.length > 0) {
      return record.message.map(String).join(', ');
    }
    if (typeof record.error === 'string') {
      return record.error;
    }
  }
  return 'Internal server error';
};

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const code = getStatusCode(exception);
    const message = getErrorMessage(exception);

    this.logger.error(
      `${request.method} ${request.url} failed with ${code}: ${message}`,
      exception instanceof Error ? exception.stack : undefined,
    );

    response.status(code).json({
      error: true,
      code: code,
      message,
      data: null,
    });
  }
}
