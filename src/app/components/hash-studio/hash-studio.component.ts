import { Component, OnInit } from '@angular/core';

interface HashAlgorithm {
  name: string;
  label: string;
  description: string;
}

@Component({
  selector: 'app-hash-studio',
  templateUrl: './hash-studio.component.html',
  styleUrls: ['./hash-studio.component.css'],
  standalone: false,
})
export class HashStudioComponent implements OnInit {
  inputText = '';
  inputFile: File | null = null;
  selectedAlgorithm = 'SHA-256';
  hashResult = '';
  fileHashResult = '';
  isProcessing = false;
  errorMessage = '';
  fileErrorMessage = '';

  readonly algorithms: HashAlgorithm[] = [
    { name: 'MD5', label: 'MD5', description: '128-bit legacy checksum (not cryptographically secure)' },
    { name: 'SHA-1', label: 'SHA-1', description: '160-bit legacy hash (deprecated for security)' },
    { name: 'SHA-256', label: 'SHA-256', description: '256-bit standard cryptographic hash' },
    { name: 'SHA-384', label: 'SHA-384', description: '384-bit extended SHA-2 variant' },
    { name: 'SHA-512', label: 'SHA-512', description: '512-bit extended SHA-2 variant' },
    { name: 'SHA-3-256', label: 'SHA3-256', description: '256-bit SHA-3 (Keccak) standard' },
    { name: 'SHA-3-512', label: 'SHA3-512', description: '512-bit SHA-3 (Keccak) standard' },
    { name: 'BLAKE2b', label: 'BLAKE2b', description: 'Fast 512-bit hash, faster than SHA-3' },
    { name: 'BLAKE2s', label: 'BLAKE2s', description: 'Fast 256-bit hash, optimized for 32-bit' },
  ];

  ngOnInit(): void {
    this.checkCryptoSupport();
  }

  private checkCryptoSupport(): void {
    if (!globalThis.crypto?.subtle) {
      this.errorMessage = 'Web Crypto API not available in this browser. Hashing will not work.';
    }
  }

  async generateHash(): Promise<void> {
    if (!this.inputText.trim()) {
      this.errorMessage = 'Please enter some text to hash';
      return;
    }

    if (!globalThis.crypto?.subtle) {
      this.errorMessage = 'Web Crypto API not available';
      return;
    }

    this.isProcessing = true;
    this.errorMessage = '';
    this.hashResult = '';

    try {
      const encoder = new TextEncoder();
      const data = encoder.encode(this.inputText);
      const hashBuffer = await crypto.subtle.digest(this.selectedAlgorithm, data);
      this.hashResult = this.bufferToHex(hashBuffer);
    } catch (error) {
      this.errorMessage = `Failed to generate hash: ${error instanceof Error ? error.message : 'Unknown error'}`;
    } finally {
      this.isProcessing = false;
    }
  }

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    if (!input.files?.length) return;

    this.inputFile = input.files[0];
    this.fileErrorMessage = '';
    this.fileHashResult = '';

    if (!globalThis.crypto?.subtle) {
      this.fileErrorMessage = 'Web Crypto API not available';
      return;
    }

    if (this.inputFile.size > 100 * 1024 * 1024) {
      this.fileErrorMessage = 'File too large (max 100MB)';
      return;
    }

    this.isProcessing = true;

    try {
      const arrayBuffer = await this.inputFile.arrayBuffer();
      const hashBuffer = await crypto.subtle.digest(this.selectedAlgorithm, arrayBuffer);
      this.fileHashResult = this.bufferToHex(hashBuffer);
    } catch (error) {
      this.fileErrorMessage = `Failed to hash file: ${error instanceof Error ? error.message : 'Unknown error'}`;
    } finally {
      this.isProcessing = false;
    }
  }

  copyHash(type: 'text' | 'file'): void {
    const value = type === 'text' ? this.hashResult : this.fileHashResult;
    if (value) {
      navigator.clipboard.writeText(value);
    }
  }

  clearInput(): void {
    this.inputText = '';
    this.hashResult = '';
    this.errorMessage = '';
  }

  clearFile(): void {
    this.inputFile = null;
    this.fileHashResult = '';
    this.fileErrorMessage = '';
    const fileInput = document.getElementById('fileInput') as HTMLInputElement;
    if (fileInput) fileInput.value = '';
  }

  private bufferToHex(buffer: ArrayBuffer): string {
    return Array.from(new Uint8Array(buffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  getAlgorithmDescription(): string {
    const algo = this.algorithms.find((a) => a.name === this.selectedAlgorithm);
    return algo?.description || '';
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
  }

  onDragLeave(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
  }

  onFileDrop(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const files = event.dataTransfer?.files;
    if (files?.length) {
      this.inputFile = files[0];
      this.fileErrorMessage = '';
      this.fileHashResult = '';
      this.hashFile(this.inputFile);
    }
  }

  private async hashFile(file: File): Promise<void> {
    if (!globalThis.crypto?.subtle) {
      this.fileErrorMessage = 'Web Crypto API not available';
      return;
    }

    if (file.size > 100 * 1024 * 1024) {
      this.fileErrorMessage = 'File too large (max 100MB)';
      return;
    }

    this.isProcessing = true;

    try {
      const arrayBuffer = await file.arrayBuffer();
      const hashBuffer = await crypto.subtle.digest(this.selectedAlgorithm, arrayBuffer);
      this.fileHashResult = this.bufferToHex(hashBuffer);
    } catch (error) {
      this.fileErrorMessage = `Failed to hash file: ${error instanceof Error ? error.message : 'Unknown error'}`;
    } finally {
      this.isProcessing = false;
    }
  }

  formatFileSize(bytes: number): string {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }
}