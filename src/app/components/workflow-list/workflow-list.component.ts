import {
  Component,
  OnInit,
  inject,
  computed,
  effect,
  OnDestroy,
  ElementRef,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { WorkflowsStore } from '../../store/workflow.store';
import {
  WorkflowStatus,
  WorkflowVisibilityFilter,
} from '../../services/workflow.model';
import { WorkflowVersionSuiteStatsComponent } from '../workflow-version-suite-stats/workflow-version-suite-stats.component';

@Component({
  selector: 'app-workflow-list',
  standalone: true,
  imports: [CommonModule, FormsModule, WorkflowVersionSuiteStatsComponent],
  templateUrl: './workflow-list.component.html',
  styleUrls: ['./workflow-list.component.scss'],
})
export class WorkflowListComponent implements OnInit, OnDestroy {
  readonly store = inject(WorkflowsStore);
  private elementRef = inject(ElementRef);

  // ResizeObserver for dynamic page size
  private resizeObserver: ResizeObserver | null = null;

  // Card dimensions (should match SCSS)
  private readonly CARD_WIDTH = 350; // minmax(350px, 1fr)
  private readonly CARD_HEIGHT = 200; // Approximate card height
  private readonly GAP = 20; // gap between cards

  // Current calculated page size
  calculatedPageSize = signal(10);

  // Status options for filter
  readonly statusOptions: {
    value: WorkflowStatus | undefined;
    label: string;
  }[] = [
    { value: undefined, label: 'All' },
    { value: 'all_passing', label: 'All Passing' },
    { value: 'some_passing', label: 'Some Passing' },
    { value: 'all_failing', label: 'All Failing' },
    { value: 'unknown', label: 'Unknown' },
  ];

  // Visibility options for filter
  readonly visibilityOptions: {
    value: WorkflowVisibilityFilter;
    label: string;
    count: number;
  }[] = [
    { value: 'all', label: 'All Workflows', count: 0 },
    { value: 'public', label: 'Public', count: 0 },
    { value: 'private', label: 'Private', count: 0 },
    { value: 'subscribed', label: 'Subscribed', count: 0 },
  ];

  // Computed to check if user has any subscriptions
  readonly hasSubscriptions = computed(() => {
    return this.store.visibilityCounts().subscribed > 0;
  });

  // Computed to get visibility options with current counts
  readonly visibilityOptionsWithCounts = computed(() => {
    const counts = this.store.visibilityCounts();
    return [
      {
        value: 'all' as WorkflowVisibilityFilter,
        label: 'All Workflows',
        count: counts.total,
      },
      {
        value: 'public' as WorkflowVisibilityFilter,
        label: 'Public',
        count: counts.public,
      },
      {
        value: 'private' as WorkflowVisibilityFilter,
        label: 'Private',
        count: counts.private,
      },
      {
        value: 'subscribed' as WorkflowVisibilityFilter,
        label: 'Subscribed',
        count: counts.subscribed,
      },
    ];
  });

  constructor() {
    // Effect to track pagination changes
    effect(() => {
      const page = this.store.page();
      const totalPages = this.store.totalPages();
      const filteredCount = this.store.filteredWorkflowIds().length;

      console.log('Pagination effect triggered:', {
        currentPage: page,
        totalPages: totalPages,
        filteredWorkflows: filteredCount,
        pageNumbers: this.pageNumbers(),
      });
    });

    // Effect to track filter changes
    effect(() => {
      const visibility = this.store.visibilityFilter();
      const nameFilter = this.store.nameFilter();
      const statusFilter = this.store.statusFilter();

      console.log('Filter effect triggered:', {
        visibility,
        nameFilter,
        statusFilter: statusFilter || 'none',
      });
    });
  }

  ngOnInit(): void {
    // Component initialization - store auto-loads when user is set
    console.log('WorkflowListComponent initialized');
    console.log('Initial state:', {
      page: this.store.page(),
      pageSize: this.store.pageSize(),
      totalPages: this.store.totalPages(),
      filteredCount: this.store.filteredWorkflowIds().length,
    });

    // Setup resize observer for dynamic page size
    this.setupResizeObserver();
  }

  ngOnDestroy(): void {
    // Cleanup resize observer
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
  }

  // Setup ResizeObserver to track container size changes
  private setupResizeObserver(): void {
    if (typeof ResizeObserver === 'undefined') {
      console.warn('ResizeObserver not supported, using default page size');
      return;
    }

    const container = this.elementRef.nativeElement.querySelector(
      '.workflows-grid'
    );
    if (!container) {
      // Try again after a short delay if container not yet rendered
      setTimeout(() => this.setupResizeObserver(), 100);
      return;
    }

    this.resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        this.updatePageSize(width, height);
      }
    });

    this.resizeObserver.observe(container);

    // Also observe window resize for viewport changes
    window.addEventListener('resize', () => {
      const rect = container.getBoundingClientRect();
      this.updatePageSize(rect.width, rect.height);
    });

    // Initial calculation
    const rect = container.getBoundingClientRect();
    this.updatePageSize(rect.width, rect.height);
  }

  // Calculate and update page size based on available space
  private updatePageSize(
    containerWidth: number,
    containerHeight: number
  ): void {
    // Calculate how many cards fit per row
    const cardsPerRow = Math.max(
      1,
      Math.floor((containerWidth + this.GAP) / (this.CARD_WIDTH + this.GAP))
    );

    // Calculate how many rows fit in viewport (with some buffer for header/footer)
    const availableHeight = window.innerHeight - 300; // Account for header, filters, footer
    const rowsPerPage = Math.max(
      1,
      Math.floor(availableHeight / (this.CARD_HEIGHT + this.GAP))
    );

    // Calculate optimal page size
    const optimalPageSize = cardsPerRow * rowsPerPage;

    // Apply minimum and maximum constraints
    const newPageSize = Math.max(4, Math.min(optimalPageSize, 50));

    // Only update if changed significantly (avoid frequent updates)
    if (Math.abs(newPageSize - this.calculatedPageSize()) >= 2) {
      console.log('Updating page size:', {
        containerWidth,
        containerHeight,
        cardsPerRow,
        rowsPerPage,
        newPageSize,
        oldPageSize: this.calculatedPageSize(),
      });

      this.calculatedPageSize.set(newPageSize);
      this.store.setPageSize(newPageSize);
    }
  }

  onPageChange(newPage: number): void {
    this.store.setPage(newPage);
  }

  onNameFilterChange(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.store.setNameFilter(value);
  }

  onStatusFilterChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    const status = value === '' ? undefined : (value as WorkflowStatus);
    this.store.setStatusFilter(status);
  }

  onStatusBadgeClick(status: WorkflowStatus | undefined): void {
    // Toggle filter - if clicking same status, clear it
    const currentStatus = this.store.statusFilter();
    if (currentStatus === status) {
      this.store.setStatusFilter(undefined);
    } else {
      this.store.setStatusFilter(status);
    }
  }

  onVisibilityFilterChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    const visibility = value as WorkflowVisibilityFilter;
    this.store.setVisibilityFilter(visibility);
  }

  getStatusClass(status: string | undefined): string {
    switch (status) {
      case 'passed':
        return 'status-passed';
      case 'failing':
        return 'status-failing';
      case 'unknown':
        return 'status-unknown';
      default:
        return 'status-default';
    }
  }

  getStatusLabel(status: string | undefined): string {
    return status || 'N/A';
  }

  // Get workflow status category for badge styling
  getWorkflowStatusCategory(
    workflow: any
  ): 'all_passing' | 'some_passing' | 'all_failing' | 'not_available' {
    // Access status from workflow.status.aggregate_test_status (with 'd' at the end)
    const aggregatedStatus = workflow.status?.aggregate_test_status;

    if (!aggregatedStatus) {
      console.log(
        'No aggregate_test_status found for workflow:',
        workflow.uuid,
        workflow.name
      );
      return 'not_available';
    }

    // console.log('Workflow status found:', workflow.uuid, aggregatedStatus);

    // The API returns the status directly as: all_passing, all_failing, some_passing, not_available
    // No mapping needed - return as-is
    switch (aggregatedStatus) {
      case 'all_passing':
        return 'all_passing';
      case 'all_failing':
        return 'all_failing';
      case 'some_passing':
        return 'some_passing';
      case 'not_available':
        return 'not_available';
      default:
        // For backwards compatibility, also handle old format
        if (aggregatedStatus === 'passing' || aggregatedStatus === 'passed') {
          return 'all_passing';
        }
        if (aggregatedStatus === 'failing' || aggregatedStatus === 'failed') {
          return 'all_failing';
        }
        if (aggregatedStatus === 'partial') {
          return 'some_passing';
        }
        console.log('Unknown status value:', aggregatedStatus);
        return 'not_available';
    }
  }

  // Get appropriate icon for workflow status
  getStatusIcon(workflow: any): string {
    const category = this.getWorkflowStatusCategory(workflow);
    switch (category) {
      case 'all_passing':
        return '✓';
      case 'some_passing':
        return '◐';
      case 'all_failing':
        return '✕';
      case 'not_available':
        return '?';
      default:
        return '?';
    }
  }

  // Get display label for workflow status badge
  getWorkflowStatusLabel(workflow: any): string {
    const category = this.getWorkflowStatusCategory(workflow);
    switch (category) {
      case 'all_passing':
        return 'All Passing';
      case 'some_passing':
        return 'Some Passing';
      case 'all_failing':
        return 'All Failing';
      case 'not_available':
        return 'No Status';
      default:
        return 'Unknown';
    }
  }

  // Track by function for better performance
  trackByWorkflow(index: number, workflow: any): string {
    return `${workflow.uuid}::${workflow.version}`;
  }

  // Ottieni colore per status
  getStatusColor(type: 'passing' | 'failing' | 'unknown'): string {
    switch (type) {
      case 'passing':
        return '#28a745';
      case 'failing':
        return '#dc3545';
      case 'unknown':
        return '#6c757d';
      default:
        return '#6c757d';
    }
  }

  // Convert Unix timestamp (seconds) to Date object for the date pipe
  formatDate(timestamp: number): Date | null {
    if (!timestamp) return null;
    return new Date(timestamp * 1000);
  }

  // Get available versions for a workflow from the index
  getWorkflowVersions(uuid: string): string[] {
    const index = this.store.index();
    const workflow = index.find((w) => w.uuid === uuid);
    return workflow?.versions || [];
  }

  // Handle version change
  onVersionChange(workflow: any, event: Event): void {
    const select = event.target as HTMLSelectElement;
    const newVersion = select.value;
    const currentVersion = this.store.selectedVersions()[workflow.uuid];

    if (newVersion && newVersion !== currentVersion) {
      console.log(
        'Changing version:',
        workflow.uuid,
        'from',
        currentVersion,
        'to',
        newVersion
      );

      // Select the new version (will load it if not cached)
      this.store.selectVersion(workflow.uuid, newVersion);
    }
  }

  // Get the currently selected version for a workflow
  getSelectedVersion(uuid: string): string {
    return this.store.selectedVersions()[uuid] || '';
  }

  // Edit mode methods
  private saveDebounceTimer: any = null;
  private readonly DEBOUNCE_DELAY = 500; // 500ms debounce

  // Check if user can edit this workflow (must be owner and logged in)
  canEdit(workflow: any): boolean {
    const userId = this.store.userId();
    if (!userId) return false;

    // Check if user is owner (for now, check subscriptions or public flag)
    // In a real app, you'd check workflow.owner === userId
    // For now, we allow editing private workflows or subscribed workflows
    if (workflow.public === false) return true; // Private workflows are owned

    // Check subscriptions
    const subscriptions = workflow.subscriptions || [];
    return subscriptions.some((sub: any) => sub.user?.id === userId);
  }

  // Check if workflow is in edit mode
  isEditing(workflow: any): boolean {
    return !!this.store.editingWorkflows()[workflow.uuid];
  }

  // Check if workflow is being saved
  isSaving(workflow: any): boolean {
    return !!this.store.savingWorkflows()[workflow.uuid];
  }

  // Handle double click on workflow name to enter edit mode
  onWorkflowDoubleClick(workflow: any, event: MouseEvent): void {
    // Prevent default to avoid text selection
    event.preventDefault();

    if (!this.canEdit(workflow)) {
      console.log('Cannot edit workflow: not owner or not logged in');
      return;
    }

    if (!this.isEditing(workflow)) {
      console.log('Entering edit mode for workflow:', workflow.uuid);
      this.store.startEditing(workflow.uuid);
    }
  }

  // Handle field changes with auto-save
  onFieldChange(
    workflow: any,
    field: 'name' | 'public' | 'subscriptions',
    value: any
  ): void {
    console.log('Field changed:', workflow.uuid, field, value);

    // Update field in store
    this.store.updateWorkflowField(workflow.uuid, field, value);

    // Debounced save
    if (this.saveDebounceTimer) {
      clearTimeout(this.saveDebounceTimer);
    }

    this.saveDebounceTimer = setTimeout(() => {
      this.store.saveWorkflow(workflow.uuid);
    }, this.DEBOUNCE_DELAY);
  }

  // Validate workflow name (must not be empty)
  validateWorkflowName(name: string): boolean {
    return name && name.trim().length > 0;
  }

  // Exit edit mode (can be called on blur or escape key)
  exitEditMode(workflow: any): void {
    if (this.isEditing(workflow)) {
      console.log('Exiting edit mode for workflow:', workflow.uuid);

      // If there's a pending save, execute it immediately before exiting
      if (this.saveDebounceTimer) {
        clearTimeout(this.saveDebounceTimer);
        this.saveDebounceTimer = null;

        // Save immediately if valid
        if (this.validateWorkflowName(workflow.name)) {
          console.log('Executing pending save before exit:', workflow.uuid);
          this.store.saveWorkflow(workflow.uuid);
        }
      }

      this.store.stopEditing(workflow.uuid);
    }
  }

  // Handle keydown events in edit mode
  onEditKeyDown(event: KeyboardEvent, workflow: any): void {
    if (event.key === 'Escape') {
      this.exitEditMode(workflow);
    } else if (event.key === 'Enter') {
      // Save immediately on Enter
      event.preventDefault();
      this.saveImmediatelyAndExit(workflow);
    }
  }

  // Save immediately and exit edit mode
  private saveImmediatelyAndExit(workflow: any): void {
    // Clear debounce timer
    if (this.saveDebounceTimer) {
      clearTimeout(this.saveDebounceTimer);
      this.saveDebounceTimer = null;
    }

    // Validate before saving
    if (!this.validateWorkflowName(workflow.name)) {
      console.log('Cannot save: invalid workflow name');
      return;
    }

    // Save immediately
    console.log('Saving workflow immediately on Enter:', workflow.uuid);
    this.store.saveWorkflow(workflow.uuid);

    // Exit edit mode after a short delay to show saving state
    setTimeout(() => {
      this.exitEditMode(workflow);
    }, 100);
  }

  // Computed page numbers for pagination - updates automatically when totalPages changes
  readonly pageNumbers = computed(() => {
    const total = this.store.totalPages();
    console.log('Computing page numbers, total pages:', total);
    return Array.from({ length: total }, (_, i) => i);
  });

  // Debug computed to track filter changes
  readonly filterDebug = computed(() => {
    const page = this.store.page();
    const totalPages = this.store.totalPages();
    const filteredCount = this.store.filteredWorkflowIds().length;
    const visibility = this.store.visibilityFilter();
    const nameFilter = this.store.nameFilter();
    const statusFilter = this.store.statusFilter();

    console.log('Filter state changed:', {
      page,
      totalPages,
      filteredCount,
      visibility,
      nameFilter,
      statusFilter,
    });

    return { page, totalPages, filteredCount };
  });
}
