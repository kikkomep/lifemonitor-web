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

import {
  Component,
  computed,
  EventEmitter,
  OnInit,
  Output,
  ViewChild,
} from '@angular/core';
import { UntypedFormControl, UntypedFormGroup } from '@angular/forms';
import { AppService } from 'src/app/utils/services/app.service';

import { UserDropdownMenuComponent } from './user-dropdown-menu/user-dropdown-menu.component';
import { Router } from '@angular/router';
import { AppConfigService } from 'src/app/utils/services/config.service';
import { AppxService } from 'src/app/utils/services/appx.service';
import { UserContextService } from 'src/app/utils/services/userctx.service';

@Component({
  selector: 'app-header',
  templateUrl: './header.component.html',
  styleUrls: ['./header.component.scss'],
  standalone: false,
})
export class HeaderComponent implements OnInit {
  @ViewChild('userDropdownMenu') dropdownMenu: UserDropdownMenuComponent;
  @Output() toggleMenuSidebar: EventEmitter<any> = new EventEmitter<any>();

  public searchForm: UntypedFormGroup;

  // Computed selectors for user and maintenance mode
  readonly isUserLogged$ = computed(() => this.userCtx.isUserLogged());
  // readonly maintenanceMode$ = this.appConfig.maintenanceMode$();

  constructor(
    private router: Router,
    private appService: AppService,
    private appConfig: AppConfigService,
    private appxService: AppxService,
    private userCtx: UserContextService
  ) {}

  ngOnInit() {
    this.searchForm = new UntypedFormGroup({
      search: new UntypedFormControl(null),
    });
  }

  public get maintenanceMode(): boolean {
    return this.appConfig.maintenanceMode;
  }

  public get isUserLogged(): boolean {
    return this.appService.isUserLogged();
  }

  public openUserProfile() {
    this.dropdownMenu.openProfile();
  }

  public logout() {
    this.router.navigateByUrl('/logout');
  }
}
