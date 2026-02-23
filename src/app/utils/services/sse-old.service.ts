import { Injectable, NgZone } from '@angular/core';
import { Observable } from 'rxjs';
import { Logger, LoggerManager } from '../logging';

@Injectable({ providedIn: 'root' })
export class SseServiceOldVersion {
    private logger: Logger = LoggerManager.create('WorkflowUploaderService');

    private eventSource?: EventSource;

    constructor(private zone: NgZone) { }

    connect(url: string): Observable<any> {
        // alert("SSE Service connected to " + url);
        return new Observable(observer => {
            this.eventSource = new EventSource(url);
            this.eventSource.onmessage = event => {
                console.log("SSE message received", event.data);
                this.zone.run(() => {
                    this.logger.warn("SSE message received", event.data);
                    observer.next(JSON.parse(event.data));
                });
            };

            this.eventSource.onerror = error => {
                this.zone.run(() => observer.error(error));
                this.eventSource?.close();
            };

            return () => this.eventSource?.close();
        });
    }

    close() {
        if (this.eventSource) {
            this.eventSource.close();
            this.eventSource = undefined;
            console.log('SSE closed');
        }
    }

}
