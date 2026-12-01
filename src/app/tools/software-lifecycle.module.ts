import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { RouterModule } from '@angular/router';
import { SoftwareLifecycleComponent } from '../components/software-lifecycle/software-lifecycle.component';

@NgModule({
  declarations: [SoftwareLifecycleComponent],
  imports: [
    CommonModule,
    RouterModule.forChild([
      { path: '', component: SoftwareLifecycleComponent },
      { path: ':product', component: SoftwareLifecycleComponent },
    ]),
  ],
})
export class SoftwareLifecycleModule {}
