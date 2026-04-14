import { Component, Input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { BuildsStatsChartComponent, BuildItem } from '../builds-stats-chart';

export interface SuiteStats {
  passing: number;
  somePassing: number;
  failing: number;
  unknown: number;
  total: number;
  passingPercent: number;
  somePassingPercent: number;
  failingPercent: number;
  unknownPercent: number;
}

@Component({
  selector: 'app-workflow-version-suite-stats',
  standalone: true,
  imports: [CommonModule, BuildsStatsChartComponent],
  templateUrl: './workflow-version-suite-stats.component.html',
  styleUrls: ['./workflow-version-suite-stats.component.scss'],
})
export class WorkflowVersionSuiteStatsComponent {
  @Input() workflow: any;
  @Input() initiallyCollapsed = true;

  // Stato collassamento
  isCollapsed = signal<boolean>(true);

  ngOnInit(): void {
    this.isCollapsed.set(this.initiallyCollapsed);
  }

  // Toggle collassamento
  toggle(): void {
    this.isCollapsed.update((current) => !current);
  }

  // Calcola statistiche
  getStats(): SuiteStats {
    const status = this.workflow?.status || {};
    const aggregatedStatus = status.aggregate_test_status;
    const suites = status.test_suites || this.workflow?.test_suites || [];
    const totalSuites = suites.length || 1;

    let passing = 0;
    let somePassing = 0;
    let failing = 0;
    let unknown = 0;

    if (aggregatedStatus) {
      switch (aggregatedStatus) {
        case 'all_passing':
        case 'passing':
        case 'passed':
          passing = totalSuites;
          break;
        case 'all_failing':
        case 'failing':
        case 'failed':
          failing = totalSuites;
          break;
        case 'some_passing':
        case 'partial':
          somePassing = totalSuites;
          break;
        case 'not_available':
        case 'unknown':
        default:
          unknown = totalSuites;
      }
    } else {
      unknown = totalSuites;
    }

    const total = passing + somePassing + failing + unknown || 1;

    return {
      passing,
      somePassing,
      failing,
      unknown,
      total,
      passingPercent: Math.round((passing / total) * 100),
      somePassingPercent: Math.round((somePassing / total) * 100),
      failingPercent: Math.round((failing / total) * 100),
      unknownPercent: Math.round((unknown / total) * 100),
    };
  }

  // Ottieni colore per status
  getStatusColor(
    type: 'passing' | 'somePassing' | 'failing' | 'unknown'
  ): string {
    switch (type) {
      case 'passing':
        return '#28a745';
      case 'somePassing':
        return '#ffc107';
      case 'failing':
        return '#dc3545';
      case 'unknown':
        return '#6c757d';
      default:
        return '#6c757d';
    }
  }

  // Ottieni icona per stato collassato
  getToggleIcon(): string {
    return this.isCollapsed() ? '▶' : '▼';
  }

  // Ottieni builds per il grafico (tutte)
  getBuilds(): BuildItem[] {
    const status = this.workflow?.status || {};
    const builds = status.builds || this.workflow?.latest_builds || [];

    if (!Array.isArray(builds)) return [];

    return builds.map((build: any) => ({
      name: build.name || build.id || 'Unknown',
      status: build.status?.toLowerCase() || 'aborted',
      duration: build.duration || 0,
      timestamp: build.timestamp || build.created || new Date().toISOString(),
    }));
  }

  // Ottieni SOLO la build più recente
  getLatestBuild(): BuildItem | null {
    const status = this.workflow?.status || {};
    const builds =
      status.builds ||
      this.workflow?.latest_builds ||
      (this.workflow?.suites?.[0] ? this.workflow.suites[0].latest_builds : []);

    if (!Array.isArray(builds) || builds.length === 0) return null;

    // Ordina per timestamp decrescente e prendi la prima
    const sortedBuilds = [...builds].sort((a: any, b: any) => {
      const dateA = new Date(a.timestamp || a.created || 0).getTime();
      const dateB = new Date(b.timestamp || b.created || 0).getTime();
      return dateB - dateA;
    });

    const latest = sortedBuilds[0];
    return {
      name: latest.name || latest.id || 'Latest',
      status: latest.status?.toLowerCase() || 'aborted',
      duration: latest.duration || 0,
      timestamp: latest.timestamp || latest.created || new Date().toISOString(),
    };
  }
}
