import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { MeetingPlannerComponent } from '../components/meeting-planner/meeting-planner.component';
import { ToolUiModule } from '../tool-ui.module';

@NgModule({
  declarations: [MeetingPlannerComponent],
  imports: [CommonModule, FormsModule, ReactiveFormsModule, ToolUiModule, RouterModule.forChild([{ path: '', component: MeetingPlannerComponent }])],
})
export class MeetingPlannerModule {}