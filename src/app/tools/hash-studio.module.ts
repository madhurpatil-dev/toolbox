import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { HashStudioComponent } from '../components/hash-studio/hash-studio.component';
import { ToolUiModule } from '../tool-ui.module';

@NgModule({
  declarations: [HashStudioComponent],
  imports: [CommonModule, FormsModule, ToolUiModule, RouterModule.forChild([{ path: '', component: HashStudioComponent }])],
})
export class HashStudioModule {}