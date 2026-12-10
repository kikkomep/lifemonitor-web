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

import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
  AfterViewChecked,
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  effect,
  inject,
  Input,
  OnInit,
} from '@angular/core';
import Stepper from 'bs-stepper';
import { ActiveToast, ToastrService } from 'ngx-toastr';
import { Subscription } from 'rxjs';
import { UrlValue } from 'src/app/models/common.models';
import { Job } from 'src/app/models/job.model';
import { Registry, RegistryWorkflow } from 'src/app/models/registry.models';
import { WorkflowVersion } from 'src/app/models/_workflow.model';
import { Logger, LoggerManager } from 'src/app/utils/logging';
import { AppService } from 'src/app/utils/services/app.service';
import {
  Config,
  WorkflowUploaderService,
} from 'src/app/utils/services/workflow-uploader.service';
import { WorkflowStatsStore } from 'src/app/utils/services/workflows-stats.store';
import { WorkflowStore } from 'src/app/utils/services/workflows.store';
import { WorkflowsStore } from 'src/app/store/workflow.store';
import { v4 as uuidv4 } from 'uuid';

declare var $: any;

interface RegistrationError {
  code: number;
  title: string;
  message: string;
}

@Component({
  selector: 'app-workflow-uploader',
  templateUrl: './workflow-uploader.component.html',
  styleUrls: ['./workflow-uploader.component.scss'],
  standalone: false,
})
export class WorkflowUploaderComponent
  implements OnInit, AfterViewChecked, AfterViewInit {
  @Input() title = 'Register Workflow';
  @Input() iconClass = 'fas fa-cogs';
  @Input() iconClassSize = 'fa-7x';
  @Input() iconImage = null;
  @Input() iconImageSize = '120';
  @Input() question = 'Are you sure?';
  @Input() description = 'Would you like to confirm?';
  @Input() confirmText = 'Register';
  @Input() cancelText = 'Cancel';
  @Input() onConfirm = null;

  private stepper: Stepper;
  private _processing: boolean = false;
  private _registrationError: RegistrationError = null;

  name: string = 'uploaderDialog';
  roCrateFile: object;
  roCrateURL: UrlValue;

  _workflowUUID: string = null;
  _workflowName: string = null;
  _workflowVersion: string = null;
  _authorizationHeader: string = null;
  _workflowROCrate: string = null;

  _registries: Registry[];

  private _editUUID: boolean = false;
  private _canEditUUID: boolean = true;
  private _registryWorkflows: RegistryWorkflow[] = [];
  private _selectedRegistry: Registry = null;
  private _selectedRegistryWorkflow: RegistryWorkflow = null;

  // Workflow search properties
  filteredWorkflows: RegistryWorkflow[] = [];
  workflowSearchText: string = '';

  private _toastList: Map<string, ActiveToast<any>[]> = new Map();

  private _lastActiveToast: ActiveToast<any> = null;

  // subscriptions
  private _subscriptions: Subscription[] = [];

  errors: [] = [];

  source: string = 'remoteRoCrate';

  // initialize logger
  private logger: Logger = LoggerManager.create('WorkflowUploaderComponent');

  additionalClass() {
    return this._processing ? 'processing' : '';
  }

  // Inject the new signal store
  private workflowsStore = inject(WorkflowsStore);

  constructor(
    private httpClient: HttpClient,
    private appService: AppService,
    private service: WorkflowUploaderService,
    private cdref: ChangeDetectorRef,
    private toastService: ToastrService,
    private stats: WorkflowStatsStore
  ) {
    // NOTE: Workflow registration status tracking removed.
    // The new signal store (WorkflowsStore) doesn't support real-time registration status tracking.
    // Registration status is now handled by success/error callbacks in the confirm() method.
  }

  ngOnInit(): void {
    $('#' + this.name).on('hide.bs.modal', () => {
      this.logger.debug('hidden');
      // Re-enable body scroll
      document.body.style.overflow = '';
      document.body.style.position = '';
      document.body.style.width = '';
    });
    // Register modal handler
    let s = $('#' + this.name).on('show.bs.modal', () => {
      // Disable body scroll
      document.body.style.overflow = 'hidden';
      document.body.style.position = 'fixed';
      document.body.style.width = '100%';
      // Set defaults
      this.initDefaults();
      // Set actual config
      let config: Config = this.service.getConfig();
      this.title = config.title || this.title;
      this.iconClass = config.iconClass || this.iconClass;
      this.iconClassSize = config.iconClassSize || this.iconClassSize;
      this.iconImage = config.iconImage || this.iconImage;
      this.iconImageSize = config.iconImageSize || this.iconImageSize;
      this.question = config.question || this.question;
      this.description = config.description || this.description;
      this.confirmText = config.confirmText || this.confirmText;
      this.cancelText = config.cancelText || this.cancelText;
      this.onConfirm = config.onConfirm || null;

      // initialise stepper
      if (!this.stepper) {
        this.stepper = new Stepper(document.querySelector('#uploaderStepper'), {
          linear: false,
          animation: true,
        });
      }
      // reset all input
      this._reset();

      // set workflow UUID to register new versions of existing workflows
      this._workflowUUID = config.workflowUUID || uuidv4();
      this._workflowName = config.workflowName || null;
      this._canEditUUID = !config.workflowUUID;
      ///////////////////////////////////////////////////////////////////////////////////////////////////////////
    });

    this._subscriptions.push(
      this.appService.observableRegistries.subscribe((data: Registry[]) => {
        this.updateRegistries(data);
        this.logger.debug('Loaded registries: ', this.registries);
      })
    );

    this._subscriptions.push(
      this.appService.observableRegistry.subscribe((registry: Registry) => {
        this._selectedRegistry = registry;
        this.logger.debug('Loaded registry', this.selectedRegistry);
      })
    );

    this._subscriptions.push(
      this.appService.observableRegistryWorkflow.subscribe(
        (w: RegistryWorkflow) => {
          this._selectedRegistryWorkflow = w;
          this.logger.debug('Loaded registry workflow', w);
          // Set defauls
          this._workflowName = w.name;
          this._workflowVersion = w.latest_version;
        }
      )
    );

    this._subscriptions.push(
      this.appService.observableRegistryWorkflows.subscribe(
        (workflows: RegistryWorkflow[]) => {
          this.updateRegistryWorkflows(workflows);
        }
      )
    );

    let modal = $('#' + this.name);
    modal.on('shown.bs.modal', () => {
      this.logger.debug('shown');
      this.appService.loadRegistries().subscribe((registries: Registry[]) => {
        this.logger.debug('data registries....', registries);
      });
    });

    // Job status updates - enhanced UX with closable notifications
    this.appService.job$.subscribe((job: Job) => {
      this.logger.warn('Check job update', job);
      if (job.type === 'workflow_registration') {
        if (job.status === 'error') {
          // Clear any existing processing notification
          if (this._lastActiveToast) {
            this.toastService.remove(this._lastActiveToast.toastId);
          }
          this.toastService.clear();

          this.toastService.error(
            `<i class="fas fa-exclamation-triangle mr-2"></i> <strong>${job.error.title}</strong><br>${job.error.detail}`,
            `Registration Failed`,
            {
              timeOut: 8000,
              closeButton: true,
              enableHtml: true,
              extendedTimeOut: 3000,
              tapToDismiss: true,
              progressBar: true,
              progressAnimation: 'decreasing',
            }
          );
        } else if (job.status === 'completed') {
          // Clear processing notification when completed
          if (this._lastActiveToast) {
            this.toastService.remove(this._lastActiveToast.toastId);
          }

          // Reload workflows to update the dashboard
          // This is needed for async registrations (like local RO-Crate)
          this.logger.info('Job completed, reloading workflows...');
          this.workflowsStore.reloadWorkflows();
        } else {
          // Processing status update
          const message = `<i class="fas fa-spinner fa-spin mr-2"></i> Processing... ${job.status}`;
          if (this._lastActiveToast) {
            this.toastService.remove(this._lastActiveToast.toastId);
          }
          this._lastActiveToast = this.toastService.info(
            message,
            `${job.data['name'] ?? 'Workflow'} (ver. ${job.data['version']})`,
            {
              timeOut: 60000,
              progressBar: true,
              progressAnimation: 'decreasing',
              closeButton: true,
              enableHtml: true,
              extendedTimeOut: 1000,
              tapToDismiss: true,
            }
          );
        }
      }
    });
  }

  ngOnDestroy() {
    for (let s of this._subscriptions) {
      s.unsubscribe();
    }
    this.toastService.clear();
  }

  ngAfterViewInit(): void {}

  ngAfterViewChecked() {
    this.cdref.detectChanges();
  }

  private initDefaults() {
    this.title = 'Register Workflow';
    this.iconClass = 'fas fa-cloud-upload-alt';
    this.iconClassSize = '';
    this.iconImage = null;
    this.iconImageSize = '120';
    this.question = 'Are you sure?';
    this.description = 'Would you like to confirm?';
    this.confirmText = 'Register';
    this.cancelText = 'Cancel';
    this.onConfirm = null;
  }

  public get workflowUUID(): string {
    return this._workflowUUID;
  }

  public set workflowUUID(value: string) {
    this._workflowUUID = value;
    let valid = this.checkIfValidUUID(value);
    this.logger.debug(
      'Setting workflow UUID: ' + value + ' (valid: ' + valid + ')'
    );
    this._setError('uuid', valid ? null : 'Not valid UUID');
  }

  public canEditUUID(): boolean {
    return this._canEditUUID;
  }

  public enableEditingUUID() {
    this._editUUID = true;
  }

  public get isEditingUUID(): boolean {
    return this._editUUID;
  }

  public get workflowName(): string {
    return this._workflowName;
  }

  public set workflowName(name: string) {
    this._workflowName = name;
    this.logger.debug('Setting workflow name: ', this._workflowName);
  }

  public get workflowVersion(): string {
    return this._workflowVersion;
  }

  public set workflowVersion(value: string) {
    this._workflowVersion = value;
    let valid = this.checkIfValidVersion(value);
    this.logger.debug(
      'Setting workflow version: ' + value + ' (valid: ' + valid + ')'
    );
    this._setError('version', valid ? null : 'Not valid version');
  }

  public get authorizationHeader(): string {
    return this._authorizationHeader;
  }

  public set authorizationHeader(value: string) {
    this._authorizationHeader = value;
  }

  public get workflowROCrate(): string {
    return this._workflowROCrate;
  }

  public show() {
    // Ensure body scroll is disabled
    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.width = '100%';
    $('#' + this.name).modal('show');
  }

  public hide() {
    // Re-enable body scroll
    document.body.style.overflow = '';
    document.body.style.position = '';
    document.body.style.width = '';
    $('#' + this.name).modal('hide');
  }

  public setSource(value: string) {
    this.source = value;
    this.logger.debug('Selected Source: ', this.source);
    if (this.source === 'registry') {
      this.cdref.detectChanges();
      this.updateRegistries(this.registries);
      $('#registrySelector').selectpicker();
      $('#registryWorkflowSelector').prop('disabled', true);
      $('#registryWorkflowSelector').selectpicker();
      $('#registryWorkflowSelector').selectpicker('refresh');
    }
    this.validateWorkflowSource();
    // this.stepper.next();
    this.logger.debug('Current step', this.currentStepIndex);
  }

  public setRoCrateFile() {
    this.logger.debug(document.getElementById('roCrateInputFile')['files']);
    let input = document.getElementById('roCrateInputFile');
    this.roCrateFile = input;
    this.logger.debug('RoCreate file', this.roCrateFile);
    var fReader = new FileReader();
    fReader.readAsDataURL(input['files'][0]);
    fReader.onloadend = (event) => {
      let data: string = event.target.result as string;
      this._workflowROCrate = data.split(',')[1];
      this.logger.debug('Loaded RO-Crate', this._workflowROCrate);
    };
  }

  public updateRoCrateUrl(event: any) {
    let input = document.getElementById('roCrateUrl');
    this.logger.debug('RoCrate Input URL', input);
    this.roCrateURL.url = input['value'];
    if (!this.roCrateURL.isValid) {
      input.classList.add('is-invalid');
    } else {
      input.classList.remove('is-invalid');
    }
    this.validateWorkflowSource();
  }

  public get currentStepIndex(): number {
    return !this.stepper ? -1 : this.stepper['_currentIndex'];
  }

  public previous() {
    this.stepper.previous();
  }

  public next() {
    this.stepper.next();
  }

  public processing(): boolean {
    return this._processing;
  }

  public get registries(): Registry[] {
    return this._registries;
  }

  public get registryWorkflows(): RegistryWorkflow[] {
    return this._registryWorkflows;
  }

  public get selectedRegistry(): Registry {
    return this._selectedRegistry;
  }

  public get selectedRegistryWorkflow(): RegistryWorkflow {
    return this._selectedRegistryWorkflow;
  }

  public patchRegistryName(name: string): string {
    // TODO: remove this when the back-end will support
    // the name/title attribute for registries
    if (name === 'wfhubdev') return 'WorkflowHub (dev)';
    if (name === 'wfhub') return 'WorkflowHub';
    return name;
  }

  private updateRegistries(registries: Registry[]) {
    this._registries = registries;
    // alert("Updating registries");
    try {
      $('#registrySelector')
        .find('option')
        .remove()
        .end()
        .append("<option value=''></option>")
        .val('');
      if (registries) {
        for (let r of registries) {
          this.logger.info('Adding registry option', r);
          $('#registrySelector').append(
            '<option value="' +
              r.uuid +
              '" ' +
              'data-content="' +
              "<span class='larger'>" +
              this.patchRegistryName(r.name) +
              '</span>' +
              "<span class='ml-1 text-muted small'><a href='" +
              r.uri +
              "'>" +
              r.uri +
              '</a></span>' +
              "<div class='mr-4 text-muted'>" +
              "<span class='badge badge-primary mr-1'>LifeMonitor ID</span>" +
              "<span class='small'>" +
              r.uuid +
              '</span>' +
              '</div>">' +
              '</option>'
          );
        }
      }
    } catch (e) {
      this.logger.error('Error updating registries selector', e);
    }
    this.cdref.detectChanges();
    $('#registryWorkflowSelector').selectpicker('refresh');
  }

  public selectRegistry(value: any) {
    this.logger.debug('Selecting registry....', value);
    this.updateRegistryWorkflows([]);
    if (value && value.length > 0) {
      this.appService.selectRegistry(value);
    }
  }

  public selectRegistryWorkflow(workflow_identifier: string) {
    // this.logger.debug('Selecting RegistryWorkflow', workflow_identifier);
    if (workflow_identifier && workflow_identifier.length > 0) {
      this.appService.selectRegistryWorkflow(workflow_identifier);
    } else {
      this._selectedRegistryWorkflow = null;
    }
  }

  public filterWorkflows(searchText: string) {
    this.workflowSearchText = searchText;
    if (!searchText || searchText.trim() === '') {
      this.filteredWorkflows = this._registryWorkflows;
    } else {
      const lowerSearch = searchText.toLowerCase();
      this.filteredWorkflows = this._registryWorkflows.filter((workflow) =>
        workflow.name.toLowerCase().includes(lowerSearch)
      );
    }
    this.logger.debug('Filtered workflows', this.filteredWorkflows.length);
  }

  private updateRegistryWorkflows(data: RegistryWorkflow[]) {
    this._registryWorkflows = data;
    this.filteredWorkflows = data; // Initialize filtered list
    this.workflowSearchText = ''; // Reset search
    this._selectedRegistryWorkflow = null;
    this.logger.info('Updating registry workflows', data);
    // alert("Updating registry workflows");

    this.cdref.detectChanges();
    // clean up options
    $('#registryWorkflowSelector')
      .find('option')
      .remove()
      .end()
      .append("<option value=''></option>")
      .val('');
    // append new options
    if (!this.registryWorkflows || this.registryWorkflows.length === 0) {
      $('#registryWorkflowSelector').prop('disabled', true);
    } else {
      for (let w of this.registryWorkflows) {
        $('#registryWorkflowSelector').append(
          '<option value="' +
            w.identifier +
            '" data-content="' +
            w.name +
            '<div>' +
            "<span class='badge badge-primary mr-1'>" +
            w.registry.type +
            ' ID' +
            '</span>' +
            "<span class='small text-muted'><a href='" +
            w.links['origin'] +
            "'>" +
            w.links['origin'] +
            '</a></span>' +
            '</div>' +
            '"></option>'
        );
      }
      $('#registryWorkflowSelector').prop('disabled', false);
    }
    // force view refresh
    this.cdref.detectChanges();
    $('#registryWorkflowSelector').selectpicker('refresh');
  }

  public confirm() {
    try {
      this.logger.debug('Workflow source: ', this.source);
      let request = null;
      if (this.source === 'remoteRoCrate') {
        request = this.workflowsStore.registerRemoteWorkflowROCrate({
          uuid: this.workflowUUID,
          url: this.roCrateURL.url,
          name: this.workflowName,
          version: this.workflowVersion,
          public: false,
          authorization: this.authorizationHeader,
        });
      } else if (this.source === 'localRoCrate') {
        request = this.workflowsStore.registerLocalWorkflowROCrate({
          uuid: this.workflowUUID,
          rocrate: this.workflowROCrate,
          name: this.workflowName,
          version: this.workflowVersion,
          public: false,
        });

        // request = this.appService.registerWorkflowRoCrate(
        //   this.workflowUUID,
        //   this.workflowVersion,
        //   null,
        //   this.workflowROCrate,
        //   this.workflowName,
        //   false,
        //   this.authorizationHeader
        // );
      } else if (this.source === 'registry') {
        this.logger.debug(
          'Selected registry workflow: ',
          this.selectRegistryWorkflow
        );
        let existingWorkflow = undefined;
        // let existingWorkflow = this.appService.workflow_versions.find(
        //   (w: WorkflowVersion) =>
        //     w.version &&
        //     'links' in w.version &&
        //     'origin' in (w.version['links'] as object) &&
        //     w.version['links']['origin'] ==
        //       this.selectedRegistryWorkflow.links['origin']
        // );
        this.logger.debug(
          'Found registry workflow? => ',
          existingWorkflow !== null,
          existingWorkflow
        );
        if (!existingWorkflow) {
          this.logger.debug(
            'Trying to register the registry workflow',
            this.selectedRegistryWorkflow
          );

          request = this.workflowsStore.registerRegistryWorkflowROCrate({
            workflow: this.selectedRegistryWorkflow,
            version: this.workflowVersion,
            name: this.workflowName,
            public: false,
          });
          // request = this.appService.registerRegistryWorkflow(
          //   this.selectedRegistryWorkflow,
          //   this.workflowVersion,
          //   this.workflowName,
          //   false
          // );
        } else {
          this._registrationError = {
            code: 401,
            title: 'Conflict',
            message:
              `The workflow ${this.selectedRegistryWorkflow.name}` +
              ` (id.${this.selectedRegistryWorkflow.identifier}) already registered`,
          } as RegistrationError;
        }
      }

      if (request) {
        this._processing = true;
        // Clear any existing toasts before starting
        this.toastService.clear();

        // Show processing notification with close button and progress bar
        this._lastActiveToast = this.toastService.info(
          `<i class="fas fa-spinner fa-spin mr-2"></i> Please wait while we register your workflow...`,
          `Registering ${this.workflowName ?? 'Workflow'} (ver. ${
            this.workflowVersion
          })`,
          {
            timeOut: 60000,
            progressBar: true,
            progressAnimation: 'decreasing',
            closeButton: true,
            enableHtml: true,
            extendedTimeOut: 1000,
            tapToDismiss: true,
            disableTimeOut: false,
          }
        );

        request.subscribe(
          (data: any) => {
            this.logger.debug('Workflow registered (from uploader)', data);

            // Clear the processing notification
            if (this._lastActiveToast) {
              this.toastService.remove(this._lastActiveToast.toastId);
            }
            this.toastService.clear();

            // Show success message with close button
            this.toastService.success(
              `<i class="fas fa-check-circle mr-2"></i> Workflow <strong>${
                this.workflowName ?? 'Workflow'
              }</strong> has been registered successfully!`,
              'Registration Complete',
              {
                timeOut: 5000,
                closeButton: true,
                enableHtml: true,
                extendedTimeOut: 2000,
                tapToDismiss: true,
                progressBar: true,
                progressAnimation: 'decreasing',
              }
            );

            // Close dialog immediately (synchronous registration)
            this.hide();
            this._processing = false;
          },
          (err: HttpErrorResponse) => {
            this.logger.error('Error', err);

            // Clear the processing notification
            if (this._lastActiveToast) {
              this.toastService.remove(this._lastActiveToast.toastId);
            }
            this.toastService.clear();

            this._processing = false;

            // Format error message based on backend response
            const errorInfo = this.formatErrorResponse(err);

            // Show error message with close button and longer timeout
            this.toastService.error(
              `<div class="d-flex align-items-start">
                <i class="fas fa-exclamation-triangle mt-1 mr-2" style="color: #dc3545;"></i>
                <div>
                  <strong>${errorInfo.title}</strong><br>
                  <span>${errorInfo.message}</span>
                </div>
              </div>`,
              `Error ${errorInfo.status || ''}`,
              {
                timeOut: 10000,
                closeButton: true,
                enableHtml: true,
                extendedTimeOut: 5000,
                tapToDismiss: true,
                progressBar: true,
                progressAnimation: 'decreasing',
              }
            );
          }
        );
      }
      if (this.onConfirm) {
        this.onConfirm();
      }
    } catch (ex) {
      this.logger.error(ex);
    } finally {
      // this.hide();
    }
  }

  /**
   * Format error response from backend into user-friendly message
   */
  private formatErrorResponse(
    err: HttpErrorResponse
  ): { title: string; message: string; status?: number } {
    // Extract error details from backend response
    const errorBody = err.error;

    // If backend provides structured error response
    if (errorBody) {
      const status = err.status;
      const title = errorBody.title || this.getDefaultErrorTitle(status);
      const detail =
        errorBody.detail || errorBody.message || 'An unexpected error occurred';

      return {
        status,
        title: title,
        message: detail,
      };
    }

    // Fallback for network errors or unexpected responses
    if (err.status === 0) {
      return {
        title: 'Connection Error',
        message:
          'Unable to connect to the server. Please check your internet connection.',
      };
    }

    return {
      status: err.status,
      title: this.getDefaultErrorTitle(err.status),
      message:
        err.message || 'An unexpected error occurred during registration',
    };
  }

  /**
   * Get user-friendly error title based on HTTP status code
   */
  private getDefaultErrorTitle(status: number): string {
    switch (status) {
      case 400:
        return 'Invalid Request';
      case 401:
        return 'Authentication Required';
      case 403:
        return 'Access Denied';
      case 404:
        return 'Not Found';
      case 409:
        return 'Conflict Detected';
      case 422:
        return 'Validation Error';
      case 500:
        return 'Server Error';
      case 502:
        return 'Service Unavailable';
      case 503:
        return 'Service Temporarily Unavailable';
      default:
        return status >= 400 && status < 500 ? 'Client Error' : 'Server Error';
    }
  }

  public validateWorkflowSource(): boolean {
    if (this.source === 'localRoCrate' && this._workflowROCrate) return true;
    else if (
      this.source === 'remoteRoCrate' &&
      this.roCrateURL &&
      this.roCrateURL.isValid
    )
      return true;
    else if (
      this.source === 'registry' &&
      this.selectedRegistry &&
      this.selectedRegistryWorkflow
    )
      return true;
    else return false;
  }

  public validateWorkflowDetails(): boolean {
    if (this.errors.length != 0 || !this.workflowVersion) return false;
    if (this.source === 'localRoCrate' && !this.roCrateFile) return false;
    if (
      this.source === 'remoteRoCrate' &&
      (!this.roCrateURL || !this.roCrateURL.isValid)
    )
      return false;
    if (
      !this.workflowUUID &&
      (this.source === 'localRoCrate' || this.source === 'remoteRoCrate')
    ) {
      return false;
    }
    if (
      this.source === 'registry' &&
      (this.selectedRegistry === null || this.selectedRegistryWorkflow === null)
    )
      return false;
    return true;
  }

  public get registrationError(): RegistrationError {
    return this._registrationError;
  }

  private _setError(name: string, value: string = null) {
    if (value === null) {
      $('#' + name).removeAttr('disabled');
      this.errors[name] = null;
    } else {
      $('#' + name).attr('disabled', true);
      this.errors[name] = value;
    }
  }

  /* Check if string is valid UUID */
  public checkIfValidUUID(uuid: string) {
    const regexExp = /^[0-9a-fA-F]{8}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{12}$/gi;
    return regexExp.test(uuid);
  }

  public checkIfValidVersion(version: string) {
    // const versionExp = /^\d+(\.\d+){0,2}$/;
    const versionExp = /^[0-9a-zA-Z\.\-_]+$/;
    return versionExp.test(version);
  }

  public _reset() {
    this.stepper.reset();
    this.errors = [];
    this.source = 'localRoCrate';
    this.workflowName = null;
    this.workflowUUID = null;
    this.workflowVersion = '1.0';
    this.roCrateFile = null;
    this._canEditUUID = true;
    this._editUUID = false;
    this._workflowROCrate = null;
    this.roCrateURL = new UrlValue(this.httpClient);
    this._registrationError = null;
    // Reset registry selection
    this._selectedRegistry = null;
    this._selectedRegistryWorkflow = null;
    this.filteredWorkflows = [];
    this.workflowSearchText = '';
    $('#roCrateInputFile').val('');
    $('#radioPrimary1').prop('checked', true);
    $('#radioPrimary2').prop('checked', false);
    $('#radioPrimary3').prop('checked', false);
    // reset file selector
    let input = document.getElementById('roCrateUrl');
    if (input) {
      input['value'] = null;
    }
  }

  private _handleError(err: HttpErrorResponse) {
    this.logger.debug('Processing error', err);
    this._registrationError = {
      code: err.status,
      title: err.error.title ?? 'Unknown Error',
      message: err.error.detail ?? 'No additional details provided.',
    } as RegistrationError;
  }
}
