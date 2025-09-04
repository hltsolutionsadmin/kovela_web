import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { LayoutComponent } from './components/layout/layout.component';
import { FaceCheckComponent } from './components/face-check/face-check.component';
import { DashoardComponent } from './components/dashoard/dashoard.component';
import { CalenderComponent } from './components/calender/calender.component';

const routes: Routes = [
  {
      path: '',
      redirectTo: 'layoutHome',
      pathMatch: 'full',
    },
    {
      path: 'layoutHome',
      component: LayoutComponent,
      children: [
        { path: '', component: DashoardComponent },
        { path: 'face-check', component: FaceCheckComponent },
         { path: 'calender', component: CalenderComponent }
      ]
    },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class LayoutRoutingModule { }
