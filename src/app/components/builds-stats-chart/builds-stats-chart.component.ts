import { Component, Input, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';

export interface BuildItem {
  name: string;
  status: 'passed' | 'failed' | 'error' | 'waiting' | 'running' | 'aborted';
  duration: number; // in seconds
  timestamp: string;
}

export interface BuildStats {
  items: BuildItem[];
  minDuration: number;
  maxDuration: number;
  avgDuration: number;
}

@Component({
  selector: 'app-builds-stats-chart',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './builds-stats-chart.component.html',
  styleUrls: ['./builds-stats-chart.component.scss'],
})
export class BuildsStatsChartComponent implements OnInit {
  @Input() builds: BuildItem[] = [];
  @Input() maxBars: number = 10;
  @Input() showTitle: boolean = true;

  // Colori per status (stessi del componente originale)
  private colorMap: Record<string, string> = {
    passed: '#1f8787',
    error: '#ffc107',
    failed: '#dc3545',
    waiting: '#fd7e14',
    running: '#17a2b8',
    aborted: '#6c757d',
  };

  processedBuilds: BuildItem[] = [];
  stats: { min: number; max: number; avg: number } = { min: 0, max: 0, avg: 0 };

  ngOnInit(): void {
    this.processData();
  }

  ngOnChanges(): void {
    this.processData();
  }

  private processData(): void {
    if (!this.builds || this.builds.length === 0) {
      this.processedBuilds = [];
      return;
    }

    // Prendi solo le ultime N build
    this.processedBuilds = this.builds
      .sort(
        (a, b) =>
          new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      )
      .slice(0, this.maxBars)
      .reverse(); // Mostra dalla più vecchia alla più recente

    // Calcola statistiche
    const durations = this.processedBuilds
      .map((b) => b.duration)
      .filter((d) => d > 0);
    if (durations.length > 0) {
      this.stats.min = Math.min(...durations);
      this.stats.max = Math.max(...durations);
      this.stats.avg = durations.reduce((a, b) => a + b, 0) / durations.length;
    }
  }

  getBarHeight(duration: number): number {
    if (this.stats.max === 0) return 0;
    // Altezza minima 10%, massima 100%
    return Math.max(10, (duration / this.stats.max) * 100);
  }

  getBarColor(status: string): string {
    return this.colorMap[status] || this.colorMap['aborted'];
  }

  formatDuration(seconds: number): string {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;

    if (hours > 0) {
      return `${hours}h ${minutes.toString().padStart(2, '0')}m`;
    } else if (minutes > 0) {
      return `${minutes}m ${secs.toString().padStart(2, '0')}s`;
    } else {
      return `${secs}s`;
    }
  }

  formatTimestamp(timestamp: string): string {
    const date = new Date(timestamp);
    return date.toLocaleDateString('it-IT', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  getTooltip(build: BuildItem): string {
    return `⚙️ Build ${build.name}\nStatus: ${
      build.status
    }\n⏱️ Duration: ${this.formatDuration(
      build.duration
    )}\n📅 Created: ${this.formatTimestamp(build.timestamp)}`;
  }
}
