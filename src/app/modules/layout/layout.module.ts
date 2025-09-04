import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';

import { LayoutRoutingModule } from './layout-routing.module';
import { LayoutComponent } from './components/layout/layout.component';
import { DashoardComponent } from './components/dashoard/dashoard.component';
import { FaceCheckComponent } from './components/face-check/face-check.component';
import { FormsModule } from '@angular/forms';
import { RouterOutlet } from '@angular/router';
import { CalenderComponent } from './components/calender/calender.component';


@NgModule({
  declarations: [
    LayoutComponent,
    DashoardComponent,
    FaceCheckComponent,
    CalenderComponent
  ],
  imports: [
    CommonModule,
    LayoutRoutingModule,
    FormsModule,
    RouterOutlet
  ]
})
export class LayoutModule { }
