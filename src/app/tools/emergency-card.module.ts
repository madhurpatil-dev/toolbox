import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { EmergencyCardComponent } from '../components/emergency-card/emergency-card.component';
import { ToolUiModule } from '../tool-ui.module';

@NgModule({
  declarations: [EmergencyCardComponent],
  imports: [CommonModule, FormsModule, ToolUiModule, RouterModule.forChild([{ path: '', component: EmergencyCardComponent }])],
})
export class EmergencyCardModule {}
