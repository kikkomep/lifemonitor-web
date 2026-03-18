/*
Copyright (c) 2020-2024 CRS4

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

import { BehaviorSubject, from, Observable, of } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Logger, LoggerManager } from '../logging';

export class AppConfigLoader {
  private config: any = { ...environment };

  private subject: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(
    false
  );

  // initialize logger
  private logger: Logger = LoggerManager.create('AppConfigService');

  constructor() {}

  public onLoad: Observable<boolean> = this.subject.asObservable();

  public loadConfig(): Observable<object> {
    if (!('configFile' in environment)) {
      return of(this.config);
    }

    console.warn('Trying to load configuration from server...');

    const configUrl = environment['configFile'];
    console.warn('Loading configuration from:', configUrl);

    return from(
      fetch(configUrl)
        .then((response) => {
          // Check if response is OK
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
          }

          // Check Content-Type header
          const contentType = response.headers.get('content-type');
          this.logger.debug('Response Content-Type:', contentType);

          // If content-type is HTML, the server is returning the SPA page instead of JSON
          if (contentType && contentType.includes('text/html')) {
            throw new Error(
              `Server returned HTML instead of JSON. ` +
                `The web server may be misconfigured to serve the SPA fallback for asset paths. ` +
                `Ensure '${configUrl}' is excluded from SPA routing.`
            );
          }

          // Clone the response so we can check the text first
          return response
            .clone()
            .text()
            .then((text) => {
              // Check if response starts with HTML tags
              if (
                text.trim().startsWith('<!DOCTYPE') ||
                text.trim().startsWith('<html')
              ) {
                throw new Error(
                  `Server returned HTML page instead of JSON config. ` +
                    `URL: ${configUrl}. ` +
                    `This usually happens when the web server is configured to serve ` +
                    `index.html for all routes (SPA fallback). ` +
                    `Fix: Configure your server to serve /assets/ directory as static files ` +
                    `before the SPA fallback rule.`
                );
              }

              // Try to parse as JSON
              try {
                return JSON.parse(text);
              } catch (parseError) {
                throw new Error(
                  `Invalid JSON in config file. ` +
                    `URL: ${configUrl}. ` +
                    `Error: ${parseError.message}. ` +
                    `First 200 chars: ${text.substring(0, 200)}`
                );
              }
            });
        })
        .then((data) => {
          this.config = Object.assign({}, environment, data);
          this.logger.info(
            'Configuration successfully loaded from ' + configUrl,
            this.config
          );
          if (environment.production) {
            LoggerManager.setProductionMode();
          } else {
            LoggerManager.setDevelopmentMode();
          }

          this.subject.next(true);
          return this.config;
        })
        .catch((error) => {
          this.logger.error(
            'Failed to load configuration from ' + configUrl,
            error.message
          );
          this.logger.warn('Using default environment configuration');
          this.subject.next(false);
          return this.config;
        })
    );
  }

  public getConfig() {
    return this.config;
  }

  public get clientId(): string {
    return this.config['clientId'];
  }

  public get productionMode(): boolean {
    return this.config['production'];
  }

  public get developmentMode(): boolean {
    return !this.config['production'];
  }

  public get maintenanceMode(): boolean {
    try {
      return this.config['maintenanceMode'];
    } catch (e) {
      this.logger.error('Unable to load configuration from server', e);
      return false;
    }
  }

  public get maintenanceMessage(): string {
    return this.config['maintenanceMessage'];
  }

  public get apiBaseUrl(): string {
    return this.config['apiBaseUrl'];
  }

  public get socketBaseUrl(): string {
    return this.config['socketBaseUrl'];
  }
}
