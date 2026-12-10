import { Injectable } from '@angular/core';

import {
  HttpEvent,
  HttpHandler,
  HttpInterceptor,
  HttpRequest,
} from '@angular/common/http';
import { Observable, switchMap, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { AuthService } from '../services/auth.service';
import { LoggerManager } from '../logging';
import { Token } from '../services/auth.interface';
import { InputDialogService } from '../services/input-dialog.service';
import { Router } from '@angular/router';
import { ToastrService } from 'ngx-toastr';

interface StoredTokens {
  accessToken?: {
    expiry?: number;
    value: string;
  };
  refreshToken?: string;
  user?: unknown;
  scopes?: string[];
}

@Injectable()
export class HttpAuthInterceptor implements HttpInterceptor {
  private readonly storageKey = 'auth';

  private logger = LoggerManager.create('HttpAuthInterceptor');

  constructor(
    private readonly authService: AuthService,
    private readonly toastr: ToastrService,
    private readonly router: Router,
    private readonly inputDialogService: InputDialogService
  ) {}

  intercept(
    req: HttpRequest<unknown>,
    next: HttpHandler
  ): Observable<HttpEvent<unknown>> {
    const token = this.getStoredToken();

    // Check if token exists and has the expected structure
    if (!token || !token.token || !token.token.value) {
      this.logger.warn(
        'No valid token found, proceeding without authentication'
      );
      return next.handle(req);
    }

    const accessToken = token.token.value;

    // Log the current request
    this.logger.debug(`Intercepting request to ${req.url}`);

    if (!accessToken) {
      this.logger.warn(
        'No access token found, proceeding without authentication'
      );
      return next.handle(req);
    }

    if (this.isTokenExpired(accessToken)) {
      this.logger.warn('Access token expired, attempting to refresh');
      const refreshToken = token.refreshToken;
      if (!refreshToken) {
        this.logger.warn(
          'No refresh token found, clearing storage and proceeding without authentication'
        );
        // notify the user
        this.toastr?.error('Session expired', '', { timeOut: 4000 });
        this.logger.debug('Logout from app routing module');
        this.inputDialogService.show({
          question: 'Session Expired',
          description: 'You need to login again to continue',
          confirmText: 'Login',
          iconClass: 'fas fa-user-clock',
          enableCancel: true,
          onConfirm: () => {
            this.logger.debug('Trying to reauthenticate user');
            this.router.navigateByUrl('/logout?callback=&next=/login');
          },
          onCancel: () => {
            this.authService.logout(false, false);
          },
        });

        return next.handle(req);
      }

      // return this.authService.refreshToken(refreshToken).pipe(
      //   switchMap((newTokens) => {
      //     this.setStoredTokens(newTokens);
      //     const authReq = req.clone({
      //       setHeaders: { Authorization: `Bearer ${newTokens.accessToken}` },
      //     });
      //     return next.handle(authReq);
      //   }),
      //   catchError((err) => {
      //     this.clearStorage();
      //     return throwError(() => err);
      //   })
      // );
    }

    const authReq = req.clone({
      setHeaders: { Authorization: `Bearer ${accessToken}` },
    });
    return next.handle(authReq);
  }

  private getStoredToken(): Token {
    // const raw = localStorage.getItem(this.storageKey);
    // return raw ? (JSON.parse(raw) as StoredTokens) : {};
    return this.authService.getToken();
  }

  private setStoredToken(tokens: Token): void {
    localStorage.setItem(this.storageKey, JSON.stringify(tokens));
  }

  private clearStorage(): void {
    localStorage.removeItem(this.storageKey);
  }

  private isTokenExpired(token: string): boolean {
    // const payload = this.decodePayload(token);
    const payload = this.authService.getToken();
    if (!payload?.token.expiry) {
      return true;
    }
    this.logger.warn(`Token expiration time: ${payload.token.expiry}`);
    const now = Math.floor(Date.now() / 1000);
    const expiry =
      typeof payload.token.expiry === 'string'
        ? Math.floor(Date.parse(payload.token.expiry) / 1000)
        : payload.token.expiry;
    return expiry <= now;
  }

  private decodePayload(token: string): { exp?: number } | null {
    try {
      const [, payload] = token.split('.');
      const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
      return JSON.parse(json) as { exp?: number };
    } catch {
      return null;
    }
  }
}
