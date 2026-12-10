import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { Logger, LoggerManager } from '../logging';

@Injectable({ providedIn: 'root' })
export class SseService {
  // Map to hold active EventSource connections
  private sources = new Map<string, EventSource>();
  // initialize logger
  private logger: Logger = LoggerManager.create('SseService');

  /**
   * Returns an Observable that connects to the given SSE URL with retry logic.
   * @param url The SSE endpoint URL.
   * @param id A unique identifier for the connection.
   * @param maxRetries Maximum number of retry attempts on failure.
   * @param initialBackoffMs Initial backoff time in milliseconds for retries.
   */
  connect<T>(
    url: string,
    id: string,
    maxRetries = 5,
    initialBackoffMs = 1000
  ): Observable<T> {
    // We cannot have two connections with the same id
    if (this.sources.has(id)) {
      throw new Error(`SSE connection with id ${id} already exists`);
    }
    // We cannot have two connections to the same URL with different ids
    for (const [existingId, source] of this.sources.entries()) {
      if (source.url === url) {
        throw new Error(
          `SSE connection to URL ${url} already exists with id ${existingId}`
        );
      }
    }
    // Create and return the Observable
    return new Observable<T>((subscriber) => {
      let retries = 0;
      let source: EventSource | null = null;
      let retryTimeout: ReturnType<typeof setTimeout> | null = null;

      // Cleanup function to close the connection and clear timeouts
      const cleanup = () => {
        if (retryTimeout) {
          clearTimeout(retryTimeout);
          retryTimeout = null;
        }
        if (source) {
          source.close();
          this.sources.delete(id);
          source = null;
        }
      };

      // Function to establish the SSE connection
      const connectSource = () => {
        try {
          source = new EventSource(url);
          this.sources.set(id, source);

          source.onmessage = (event) => {
            retries = 0; // Reset retries on successful message
            try {
              const data: T = JSON.parse(event.data);
              subscriber.next(data);
            } catch (error) {
              subscriber.error(new Error(`Failed to parse SSE data: ${error}`));
              cleanup();
            }
          };
          // Handle errors and implement retry logic
          source.onerror = (error) => {
            cleanup();

            if (retries < maxRetries) {
              retries++;
              const delayMs = initialBackoffMs * Math.pow(2, retries - 1); // exponential backoff
              retryTimeout = setTimeout(connectSource, delayMs);
            } else {
              subscriber.error(
                new Error(`SSE connection failed after ${maxRetries} retries`)
              );
            }
          };
          // Initial open event
          source.onopen = () => {
            retries = 0; // Reset retries on successful connection
            this.logger.debug(`SSE connection to ${url} opened`);
          };
        } catch (error) {
          subscriber.error(new Error(`Failed to create EventSource: ${error}`));
          cleanup();
        }
      };
      // Initial connection attempt
      connectSource();
      // Teardown logic
      return cleanup;
    });
  }

  disconnect(id: string): boolean {
    const source = this.sources.get(id);
    if (source) {
      try {
        source.close();
        this.sources.delete(id);
      } catch (error) {
        this.logger.error(`Error closing SSE connection ${id}:`, error);
      }
      return true;
    }
    return false;
  }
}
