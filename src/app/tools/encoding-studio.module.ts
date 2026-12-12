import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { EncodingStudioComponent } from '../components/encoding-studio/encoding-studio.component';
import { ToolUiModule } from '../tool-ui.module';

@NgModule({
  declarations: [EncodingStudioComponent],
  imports: [CommonModule, FormsModule, ToolUiModule, RouterModule.forChild([{ path: '', component: EncodingStudioComponent }])],
})
export class EncodingStudioModule {}