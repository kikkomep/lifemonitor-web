// core/user-context.service.ts

import { computed, effect, Injectable, signal } from '@angular/core';
import { AuthService } from './auth.service';
import { User } from 'src/app/models/user.modes';
import { Logger, LoggerManager } from '../logging';
import { AppConfigService } from './config.service';
import { catchError, map, Observable, switchMap, tap, throwError } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class UserContextService {
  // initialize logger
  private logger: Logger = LoggerManager.create('UserContextService');

  // Internal signal to track initialization state
  private _initialized = signal<boolean>(false);

  // Selector to check if the user context is initialized
  readonly isInitialized = computed(() => this._initialized());

  // Internal signal to hold the current user
  private _user = signal<User | null>(null);

  // Selector to get the current user ID
  readonly userId = computed(() => this._user()?.id ?? null);

  // Selector to check if a user is logged in
  readonly isUserLogged = computed(() => this._user() !== null);

  // Selector to get the current user object
  readonly user = computed(() => this._user());

  // Selector to get the authentication token
  readonly token = computed(() => (this._user() ? this.auth.getToken() : null));

  // Constructor
  constructor(
    private auth: AuthService,
    private configService: AppConfigService
  ) {
    // this.configService.onLoad.subscribe((loaded) => {
    //   if (loaded) {
    //     this.logger.warn('AppConfigService loaded, checking auth status...');
    //     this.auth.checkIsUserLogged().then((logged) => {
    //       this.logger.warn('Auth status checked.');
    //       if (logged) {
    //         this.logger.warn(
    //           'User is logged in.',
    //           this.auth.getCurrentUser()
    //         );
    //       } else {
    //         this.logger.warn(
    //           'User is not logged in.',
    //           this.auth.getCurrentUser()
    //         );
    //       }
    //     });
    //   }
    // });
  }

  public init(): void {
    this.logger.debug('Initializing UserContextService...');
    this.auth.init().subscribe({
      next: (res) => {
        this.logger.debug('AuthService initialized.', res);
        this.logger.debug('Current user:', this._user());
      },
      error: (err) => {
        this.logger.debug('Error initializing AuthService.', err);
      },
    });
  }

  public initSubscription(): Observable<User | null> {
    this.logger.debug('Initializing UserContextService...');
    return this.auth.init().pipe(
      tap((res) => {
        this.logger.debug('AuthService initialized.', res);
        this.logger.debug('Current user:', this.auth.getCurrentUser());
      }),
      switchMap((res) => {
        return this.auth.getCurrentUser$().pipe(
          map((user) => {
            this.logger.debug('User fetched:', user);
            if (user) {
              this.logger.debug('User is logged in.', user);
              this._user.set(new User(user));
              this._initialized.set(true);
            } else {
              this.logger.debug('User is not logged in.', user);
              this._user.set(null);
              this._initialized.set(true);
            }
            return user;
          })
        );
      }),
      catchError((err) => {
        this.logger.error('Error initializing AuthService.', err);
        return throwError(() => err);
      })
    );
  }
}
