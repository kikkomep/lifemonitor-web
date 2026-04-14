import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

export interface LatestBuildInfo {
  name: string;
  status: string;
  duration: number;
  timestamp: string;
  errorMessage?: string;
}

@Component({
  selector: 'app-latest-build-stats',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './latest-build-stats.component.html',
  styleUrls: ['./latest-build-stats.component.scss'],
})
export class LatestBuildStatsComponent {
  @Input() workflow: any;

  getLatestBuild(): LatestBuildInfo | null {
    const status = this.workflow?.status || {};
    const builds = status.builds || this.workflow?.latest_builds || [];

    if (!Array.isArray(builds) || builds.length === 0) {
      return null;
    }

    // Trova la build più recente
    const latestBuild = builds.sort(
      (a: any, b: any) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    )[0];

    if (!latestBuild) return null;

    return {
      name: latestBuild.name || latestBuild.id || 'Unknown',
      status: latestBuild.status || 'unknown',
      duration: latestBuild.duration || 0,
      timestamp:
        latestBuild.timestamp ||
        latestBuild.created ||
        new Date().toISOString(),
      errorMessage: latestBuild.error_message || latestBuild.error || undefined,
    };
  }

  getStatusColor(status: string): string {
    const colorMap: Record<string, string> = {
      passed: '#28a745',
      failed: '#dc3545',
      error: '#ffc107',
      running: '#17a2b8',
      waiting: '#fd7e14',
      aborted: '#6c757d',
      unknown: '#6c757d',
    };
    return colorMap[status.toLowerCase()] || colorMap['unknown'];
  }

  getStatusIcon(status: string): string {
    const iconMap: Record<string, string> = {
      passed: '✓',
      failed: '✕',
      error: '⚠',
      running: '⟳',
      waiting: '⏳',
      aborted: '⊘',
      unknown: '?',
    };
    return iconMap[status.toLowerCase()] || iconMap['unknown'];
  }

  formatDuration(seconds: number): string {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;

    if (hours > 0) {
      return `${hours}h ${minutes
        .toString()
        .padStart(2, '0')}m ${secs.toString().padStart(2, '0')}s`;
    } else if (minutes > 0) {
      return `${minutes}m ${secs.toString().padStart(2, '0')}s`;
    } else {
      return `${secs}s`;
    }
  }

  formatTimestamp(timestamp: string): string {
    const date = new Date(timestamp);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) {
      return 'Just now';
    } else if (diffMins < 60) {
      return `${diffMins} minute${diffMins > 1 ? 's' : ''} ago`;
    } else if (diffHours < 24) {
      return `${diffHours} hour${diffHours > 1 ? 's' : ''} ago`;
    } else if (diffDays < 7) {
      return `${diffDays} day${diffDays > 1 ? 's' : ''} ago`;
    } else {
      return date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  }
}
