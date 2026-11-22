import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Request, Response as ExpressResponse } from 'express';
import { Observable } from 'rxjs';
import { map, tap } from 'rxjs/operators';

export interface Response<T> {
  data: T;
  error: boolean;
  statusCode: number;
  message: string;
}

@Injectable()
export class GlobalResponseInterceptor<T>
  implements NestInterceptor<T, Response<T>>
{
  private readonly logger = new Logger(GlobalResponseInterceptor.name);

  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<Response<T>> {
    const http = context.switchToHttp();
    const response = http.getResponse<ExpressResponse>();
    const request = http.getRequest<Request>();

    return next.handle().pipe(
      map((data) => {
        const statusCode = response.statusCode;
        let message = 'Request succeeded.';
        if (statusCode === 200) {
          message = 'The request has been succeeded.';
        } else if (statusCode === 201) {
          message = 'Request succeeded and resource has been created.';
        }
        return {
          data,
          error: false,
          statusCode,
          message,
        };
      }),
      tap((body) => {
        this.logger.log(
          `${request.method} ${request.url} -> ${body.statusCode}`,
        );
      }),
    );
  }
}
