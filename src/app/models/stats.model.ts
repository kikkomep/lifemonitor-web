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

import { Model } from './base.models';
import { TestBuild } from './testBuild.models';

export const AggregatedTestStatus = [
  'all_passing',
  'some_passing',
  'all_failing',
  'unknown',
];

export const AggregatedTestStatusMap = {
  all_failing: ['failing', 'all_failing', 'allfailing'],
  all_passing: ['passing', 'all_passing', 'allpassing'],
  some_passing: ['some_passing', 'somepassing'],
  unknown: ['unavailable', 'unknown'],
};

export const TestStatus = [
  'passed',
  'failed',
  'error',
  'aborted',
  'running',
  'waiting',
  'unavailable',
];

export class Status {
  aggregate_test_status!: string;
  latestBuilds: [] = [];

  constructor(data: Object) {
    Object.assign(this, data);
  }
}

export interface StatsItem {
  uuid: string;
  name: string;
  status: any;
  latestBuilds: any;
  class: string;
  statusIcon: string;
  subscriptions: Array<object>;

  getStatus(): string;
}

export class AggregatedStatusStatsItem extends Model implements StatsItem {
  uuid!: string;
  name!: string;
  status: any;
  latestBuilds: any;
  subscriptions!: Array<object>;

  private static colorMapping: { [key: string]: string } = {
    all_passing: 'var(--test-passed)',
    all_failing: 'var(--test-failed)',
    some_passing: 'var(--test-error)',
    unknown: 'var(--test-aborted)',
  };

  constructor(_rawData: any) {
    super(_rawData);
    this.setNameFromProperty(_rawData, 'name', _rawData['uuid']);
  }

  public update(rawData: any, skip?: string[]) {
    if (rawData) {
      super.update(rawData, skip);
      this.setNameFromProperty(rawData, 'name', rawData['uuid']);
    }
  }

  getStatus(): string {
    return this.aggregatedStatus;
  }

  public get color(): string {
    return this.aggregatedStatus in AggregatedStatusStatsItem.colorMapping
      ? AggregatedStatusStatsItem.colorMapping[this.aggregatedStatus]
      : 'gray';
  }

  public get class(): string {
    if (this.aggregatedStatus == 'all_passing') return 'text-primary';
    if (this.aggregatedStatus == 'some_passing') return 'text-warning';
    if (this.aggregatedStatus == 'all_failing') return 'text-danger';
    return 'text-gray';
  }

  public get statusIcon(): string {
    if (!this) return '';
    if (this.aggregatedStatus == 'all_passing') return 'fas fa-check-circle';
    if (this.aggregatedStatus == 'some_passing')
      return 'fas fa-exclamation-circle';
    if (this.aggregatedStatus == 'all_failing') return 'fas fa-minus-circle';
    return 'fas fa-question-circle';
  }

  public get aggregatedStatus(): string {
    let status = 'unknown';
    if (this.status != null && this.status !== 'undefined') {
      if ('aggregate_test_status' in this.status) {
        status = this.status['aggregate_test_status'];
      } else if (this.status instanceof Status) {
        let x: Status = this.status as Status;
        status = x.aggregate_test_status;
      } else if (
        this.status instanceof String ||
        typeof this.status === 'string'
      ) {
        status = this.status as string;
      }
    } else if (this['version'] && this['version']['status']) {
      return this['version']['status']['aggregate_test_status'];
    }
    return status == 'unavailable' ? 'unknown' : status;
  }

  public get statusText(): string {
    return this.aggregatedStatus.replace('_', ' ');
  }
}

export class AbstractStats extends Model {
  [key: string]: any;
  private _statuses: Array<string>;

  constructor(statuses: Array<string>, data?: Array<StatsItem>) {
    super();
    this._statuses = statuses;
    this['all'] = [];
    for (let s of statuses) {
      if (!Array.isArray(this[s])) this[s] = [];
    }
    if (data) this.update(data);
  }

  public get statuses(): Array<string> {
    return [...this._statuses];
  }

  public add(item: StatsItem) {
    if (item) {
      this.updateStats([item]);
    }
  }

  public replace(item: StatsItem, newItem: StatsItem | null = null) {
    if (!item) return;
    let index = this['all'].findIndex(
      (o: { uuid: string }) => o.uuid === item.uuid
    );
    if (index !== -1) {
      if (!newItem) {
        this['all'].splice(index, 1);
        if (this[item.getStatus()]) {
          index = this[item.getStatus()].findIndex(
            (o: { uuid: string }) => o.uuid === item.uuid
          );
          if (index !== -1) {
            this[item.getStatus()].splice(index, 1);
          }
        }
      } else {
        this['all'][index] = newItem;
        this.updateStats([...this['all']], true);
      }
    }
  }

  public remove(item: StatsItem) {
    this.replace(item);
  }

  public updateStats(data: Array<StatsItem>, removeExisting: boolean = false) {
    if (!data) return;
    if (removeExisting) this.clear();

    this['all'].push(...data);
    for (let s of this._statuses) {
      if (s === 'all') continue;
      this[s].push(...data.filter((item: StatsItem) => item.getStatus() === s));
    }

    // map status 'not_available' to 'unknown'
    if (this._statuses.indexOf('unknown') != -1) {
      let s: string = 'not_available';
      this['unknown'].push(
        ...data.filter((item: StatsItem) => item.getStatus() === s)
      );
    }

    // notify updates
    this.notifyChanges();
  }

  public getStatsLength(items: StatsItem[], filter: string): number {
    if (!items) return 0;
    if (filter && filter !== '______ALL_____') {
      items = items.filter(
        (v) =>
          v.name.toLowerCase().indexOf(filter.toLowerCase()) >= 0 ||
          v.uuid.toLowerCase().indexOf(filter.toLowerCase()) >= 0
      );
    }
    return items.length;
  }

  public clear(): void {
    for (let k of this._statuses) {
      this[k].length = 0;
    }
  }
}

export class AggregatedStatusStats {
  all_passing: number = 0;
  some_passing: number = 0;
  all_failing: number = 0;
  unknown: number = 0;

  constructor(data: Record<string, any>) {
    if (data) {
      this.all_passing = data['all_passing'] || 0;
      this.some_passing = data['some_passing'] || 0;
      this.all_failing = data['all_failing'] || 0;
      this.unknown = data['not_available'] || 0;
    }
  }

  get all(): number {
    return (
      this.all_passing + this.some_passing + this.all_failing + this.unknown
    );
  }
}

//export class AggregatedStatusStats extends AbstractStats {
export class AggregatedStatusStatsCollection extends AbstractStats {
  all: AggregatedStatusStatsItem[] = [];
  all_passing: AggregatedStatusStatsItem[] = [];
  some_passing: AggregatedStatusStatsItem[] = [];
  all_failing: AggregatedStatusStatsItem[] = [];
  unknown: AggregatedStatusStatsItem[] = [];

  constructor(private items?: AggregatedStatusStatsItem[]) {
    super(AggregatedTestStatus, items);
  }
}

export class StatusStatsItem extends Model implements StatsItem {
  uuid!: string;
  name!: string;
  status: any;
  latestBuilds: TestBuild[] = [];
  timestamp: number;
  duration!: number;
  subscriptions: Array<object> = [];

  constructor(_rawData: any) {
    super(_rawData);
    this.timestamp = parseInt(_rawData['timestamp']);
  }

  getStatus(): string {
    return this.status;
  }

  public get color(): string {
    return 'var(--test-' + this.getStatus() + ')';
  }

  public get class(): string {
    if (['all_passing', 'passed'].includes(this.getStatus()))
      return 'text-test-passed align-middle';
    if (['some_passing', 'error'].includes(this.getStatus()))
      return 'text-test-error align-middle';
    if (['all_failing', 'failed'].includes(this.getStatus()))
      return 'text-test-failed align-middle';
    if (['waiting'].includes(this.getStatus()))
      return 'text-test-waiting align-middle';
    if (['aborted'].includes(this.getStatus()))
      return 'text-test-aborted align-middle';
    if (['running'].includes(this.getStatus()))
      return 'text-test-running align-middle';
    return 'text-gray align-middle';
  }

  public get statusIcon(): string {
    if (!this) return '';
    if (['all_passing', 'passed'].includes(this.getStatus()))
      return 'fas fa-check-circle';
    if (['some_passing', 'error'].includes(this.getStatus()))
      return 'fas fa-exclamation-circle';
    if (['all_failing', 'failed'].includes(this.getStatus()))
      return 'fas fa-minus-circle';
    if (['waiting'].includes(this.getStatus())) return 'fas fa-pause-circle';
    if (['aborted'].includes(this.getStatus())) return 'fas fa-ban';
    if (['running'].includes(this.getStatus())) return 'fas fa-sync';
    return 'fas fa-question-circle';
  }

  public get statusText(): string {
    return this.getStatus()?.replace('_', ' ');
  }
}

export class InstanceStats extends AbstractStats {
  all: StatusStatsItem[] = [];
  passed: StatusStatsItem[] = [];
  failed: StatusStatsItem[] = [];
  error: StatusStatsItem[] = [];
  aborted: StatusStatsItem[] = [];
  running: StatusStatsItem[] = [];
  waiting: StatusStatsItem[] = [];
  unavailable: StatusStatsItem[] = [];

  constructor(private items?: StatusStatsItem[]) {
    super(TestStatus, items);
  }
}
