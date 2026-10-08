/*
Copyright (c) 2020-2026 CRS4

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, Injector } from '@angular/core';
import { ToastrService } from 'ngx-toastr';
import { BehaviorSubject } from 'rxjs';
import { Logger, LoggerManager } from '../logging';
import { AppConfigService } from './config.service';
import { InputDialogService } from './input-dialog.service';

@Injectable({
  providedIn: 'root',
})
export class BackendStatusService {
  private readonly logger: Logger = LoggerManager.create(
    'BackendStatusService'
  );
  private readonly unavailableSubject = new BehaviorSubject<boolean>(false);
  private dialogShown = false;

  public readonly unavailable$ = this.unavailableSubject.asObservable();

  constructor(
    private readonly configService: AppConfigService,
    private readonly inputDialogService: InputDialogService,
    private readonly injector: Injector
  ) {}

  public get isUnavailable(): boolean {
    return this.unavailableSubject.value;
  }

  public isBackendRequest(url: string): boolean {
    if (!url || url.startsWith('/assets/') || url.startsWith('assets/')) {
      return false;
    }
    const apiBaseUrl = this.configService.apiBaseUrl;
    if (apiBaseUrl && url.startsWith(apiBaseUrl)) {
      return true;
    }
    return url.startsWith('/api/') || url === '/api';
  }

  public isUnreachableError(error: HttpErrorResponse): boolean {
    return (
      error.status === 0 ||
      error.status === 502 ||
      error.status === 503 ||
      error.status === 504
    );
  }

  public markUnavailable(error?: HttpErrorResponse): void {
    if (!this.isUnavailable) {
      this.logger.warn(
        'Backend marked unavailable; blocking further backend requests',
        error?.status
      );
      this.unavailableSubject.next(true);
    }

    if (!this.dialogShown) {
      this.dialogShown = true;
      this.inputDialogService.show({
        title: 'Server Unavailable',
        iconClass: 'fas fa-exclamation-triangle text-warning',
        iconClassSize: 'fa-3x',
        question: 'Unable to contact<br>the LifeMonitor server',
        description:
          'The server is currently unreachable.<br>Please check your connection or try again in a moment.',
        confirmText: 'Retry Connection',
        enableCancel: false,
        enableClose: false,
        onConfirm: () => {
          this.retryConnection();
        },
      });
    }
  }

  public retryConnection(): void {
    this.reset();
    const base = (this.configService.apiBaseUrl || '/api').replace(/\/+$/, '');
    const healthUrl = `${base}/health`;
    const http = this.injector.get(HttpClient);
    const toastr = this.injector.get(ToastrService);

    http.get(healthUrl, { responseType: 'text' }).subscribe({
      next: () => {
        this.logger.info('Backend connection restored');
        toastr?.success('Connection to the LifeMonitor server restored');
        window.location.reload();
      },
      error: (err: HttpErrorResponse) => {
        this.logger.warn('Retry connection failed', err?.status);
        if (!this.isUnavailable && this.isUnreachableError(err)) {
          this.markUnavailable(err);
        }
      },
    });
  }

  public reset(): void {
    this.logger.info('Resetting backend availability status');
    this.dialogShown = false;
    this.unavailableSubject.next(false);
  }
}
