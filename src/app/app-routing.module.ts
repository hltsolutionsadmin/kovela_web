import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { AuthModule } from './modules/auth/auth.module';
import { LayoutRoutingModule } from './modules/layout/layout-routing.module';
import { AuthRoutingModule } from './modules/auth/auth-routing.module';

const routes: Routes = [
  {
    path: '',
    redirectTo: 'auth',
    pathMatch: 'full'
  },
  {
    path: 'auth',
    loadChildren: () => import('./modules/auth/auth-routing.module').then(m => m.AuthRoutingModule)
  },
   {
    path: 'layout',
    loadChildren: () => import('./modules/layout/layout-routing.module').then(m => m.LayoutRoutingModule)
  }
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule { }
