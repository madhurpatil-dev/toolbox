import { Component, OnInit } from '@angular/core';

interface EncodingFormat {
  id: string;
  label: string;
  description: string;
  isBinary: boolean;
}

@Component({
  selector: 'app-encoding-studio',
  templateUrl: './encoding-studio.component.html',
  styleUrls: ['./encoding-studio.component.css'],
  standalone: false,
})
export class EncodingStudioComponent implements OnInit {
  inputText = '';
  outputText = '';
  inputFormat = 'text';
  outputFormat = 'base64';
  isProcessing = false;
  errorMessage = '';
  swapDirection = 'encode'; // 'encode' or 'decode'

  readonly formats: EncodingFormat[] = [
    { id: 'text', label: 'Plain Text', description: 'UTF-8 plain text', isBinary: false },
    { id: 'base64', label: 'Base64', description: 'Standard Base64 encoding', isBinary: true },
    { id: 'base64url', label: 'Base64URL', description: 'URL-safe Base64 (no +, /, =)', isBinary: true },
    { id: 'base32', label: 'Base32', description: 'RFC 4648 Base32 encoding', isBinary: true },
    { id: 'base58', label: 'Base58', description: 'Bitcoin-style Base58 (no 0, O, I, l)', isBinary: true },
    { id: 'hex', label: 'Hexadecimal', description: 'Hex encoding (0-9, a-f)', isBinary: true },
    { id: 'url', label: 'URL Encoding', description: 'Percent-encoding for URLs', isBinary: false },
    { id: 'html', label: 'HTML Entities', description: 'HTML entity encoding', isBinary: false },
    { id: 'jwt', label: 'JWT Decode', description: 'Decode JWT header/payload (no verification)', isBinary: false },
  ];

  ngOnInit(): void {}

  get inputFormatObj(): EncodingFormat {
    return this.formats.find(f => f.id === this.inputFormat) || this.formats[0];
  }

  get outputFormatObj(): EncodingFormat {
    return this.formats.find(f => f.id === this.outputFormat) || this.formats[1];
  }

  get canSwap(): boolean {
    return this.inputFormat !== 'jwt' && this.outputFormat !== 'jwt';
  }

  swapFormats(): void {
    if (!this.canSwap) return;
    const temp = this.inputFormat;
    this.inputFormat = this.outputFormat;
    this.outputFormat = temp;
    this.swapDirection = this.swapDirection === 'encode' ? 'decode' : 'encode';
    this.transform();
  }

  onInputChange(): void {
    this.transform();
  }

  onFormatChange(): void {
    this.transform();
  }

  private transform(): void {
    if (!this.inputText.trim()) {
      this.outputText = '';
      this.errorMessage = '';
      return;
    }

    this.isProcessing = true;
    this.errorMessage = '';

    try {
      // First decode from input format to raw text/bytes
      const decoded = this.decodeFromFormat(this.inputText, this.inputFormat);

      // Then encode to output format
      this.outputText = this.encodeToFormat(decoded, this.outputFormat, this.inputFormat === 'text');
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Transformation failed';
      this.outputText = '';
    } finally {
      this.isProcessing = false;
    }
  }

  private decodeFromFormat(input: string, format: string): Uint8Array | string {
    switch (format) {
      case 'text':
        return input;
      case 'base64':
        return this.base64ToBytes(input);
      case 'base64url':
        return this.base64UrlToBytes(input);
      case 'base32':
        return this.base32ToBytes(input);
      case 'base58':
        return this.base58ToBytes(input);
      case 'hex':
        return this.hexToBytes(input);
      case 'url':
        return decodeURIComponent(input);
      case 'html':
        return this.htmlEntitiesToText(input);
      case 'jwt':
        return this.decodeJwt(input);
      default:
        throw new Error(`Unknown input format: ${format}`);
    }
  }

  private encodeToFormat(data: Uint8Array | string, format: string, inputWasText: boolean): string {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;

    switch (format) {
      case 'text':
        return new TextDecoder().decode(bytes);
      case 'base64':
        return this.bytesToBase64(bytes);
      case 'base64url':
        return this.bytesToBase64Url(bytes);
      case 'base32':
        return this.bytesToBase32(bytes);
      case 'base58':
        return this.bytesToBase58(bytes);
      case 'hex':
        return this.bytesToHex(bytes);
      case 'url':
        return encodeURIComponent(typeof data === 'string' ? data : new TextDecoder().decode(bytes));
      case 'html':
        return this.textToHtmlEntities(typeof data === 'string' ? data : new TextDecoder().decode(bytes));
      case 'jwt':
        throw new Error('JWT is decode-only');
      default:
        throw new Error(`Unknown output format: ${format}`);
    }
  }

  // Base64
  private bytesToBase64(bytes: Uint8Array): string {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  private base64ToBytes(base64: string): Uint8Array {
    const binary = atob(base64.replace(/[^A-Za-z0-9+/=]/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  // Base64URL
  private bytesToBase64Url(bytes: Uint8Array): string {
    return this.bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  }

  private base64UrlToBytes(base64url: string): Uint8Array {
    let base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
    switch (base64.length % 4) {
      case 2: base64 += '=='; break;
      case 3: base64 += '='; break;
    }
    return this.base64ToBytes(base64);
  }

  // Base32 (RFC 4648)
  private readonly base32Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  private readonly base32Lookup: Record<string, number> = {};

  private bytesToBase32(bytes: Uint8Array): string {
    let bits = 0;
    let value = 0;
    let output = '';

    for (const byte of bytes) {
      value = (value << 8) | byte;
      bits += 8;
      while (bits >= 5) {
        output += this.base32Alphabet[(value >> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) {
      output += this.base32Alphabet[(value << (5 - bits)) & 31];
    }
    // Add padding
    while (output.length % 8 !== 0) {
      output += '=';
    }
    return output;
  }

  private base32ToBytes(base32: string): Uint8Array {
    const clean = base32.replace(/=/g, '').toUpperCase();
    let bits = 0;
    let value = 0;
    const output: number[] = [];

    for (const char of clean) {
      const val = this.base32Alphabet.indexOf(char);
      if (val === -1) throw new Error(`Invalid Base32 character: ${char}`);
      value = (value << 5) | val;
      bits += 5;
      if (bits >= 8) {
        output.push((value >> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    return new Uint8Array(output);
  }

  // Base58 (Bitcoin alphabet)
  private readonly base58Alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  private readonly base58Lookup: Record<string, number> = {};

  private bytesToBase58(bytes: Uint8Array): string {
    // Count leading zeros
    let zeros = 0;
    while (zeros < bytes.length && bytes[zeros] === 0) zeros++;

    // Convert to big integer
    let num = 0n;
    for (const byte of bytes) {
      num = (num << 8n) | BigInt(byte);
    }

    // Convert to base58
    let result = '';
    while (num > 0n) {
      const mod = num % 58n;
      result = this.base58Alphabet[Number(mod)] + result;
      num = num / 58n;
    }

    // Add leading 1s for each leading zero byte
    return '1'.repeat(zeros) + result;
  }

  private base58ToBytes(base58: string): Uint8Array {
    // Count leading 1s
    let zeros = 0;
    while (zeros < base58.length && base58[zeros] === '1') zeros++;

    // Convert from base58
    let num = 0n;
    for (const char of base58) {
      const val = this.base58Alphabet.indexOf(char);
      if (val === -1) throw new Error(`Invalid Base58 character: ${char}`);
      num = num * 58n + BigInt(val);
    }

    // Convert to bytes
    const bytes: number[] = [];
    while (num > 0n) {
      bytes.unshift(Number(num & 255n));
      num = num >> 8n;
    }

    // Add leading zeros
    return new Uint8Array([...new Array(zeros).fill(0), ...bytes]);
  }

  // Hex
  private bytesToHex(bytes: Uint8Array): string {
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  private hexToBytes(hex: string): Uint8Array {
    const clean = hex.replace(/[^0-9a-fA-F]/g, '');
    if (clean.length % 2 !== 0) throw new Error('Invalid hex length');
    const bytes = new Uint8Array(clean.length / 2);
    for (let i = 0; i < clean.length; i += 2) {
      bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16);
    }
    return bytes;
  }

  // HTML Entities
  private textToHtmlEntities(text: string): string {
    return text.replace(/[&<>"']/g, (char) => {
      const entities: Record<string, string> = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      };
      return entities[char] || char;
    });
  }

  private htmlEntitiesToText(html: string): string {
    return html
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, ' ');
  }

  // JWT Decode
  private decodeJwt(jwt: string): string {
    const parts = jwt.split('.');
    if (parts.length !== 3) throw new Error('Invalid JWT format (expected 3 parts)');

    const header = this.base64UrlToBytes(parts[0]);
    const payload = this.base64UrlToBytes(parts[1]);

    let result = '=== JWT Header ===\n';
    try {
      result += JSON.stringify(JSON.parse(new TextDecoder().decode(header)), null, 2);
    } catch {
      result += new TextDecoder().decode(header);
    }

    result += '\n\n=== JWT Payload ===\n';
    try {
      result += JSON.stringify(JSON.parse(new TextDecoder().decode(payload)), null, 2);
    } catch {
      result += new TextDecoder().decode(payload);
    }

    result += '\n\n⚠️ Signature NOT verified. This is decode-only.';
    return result;
  }

  copyOutput(): void {
    if (this.outputText) {
      navigator.clipboard.writeText(this.outputText);
    }
  }

  clearInput(): void {
    this.inputText = '';
    this.outputText = '';
    this.errorMessage = '';
  }

  downloadOutput(): void {
    if (!this.outputText) return;
    const blob = new Blob([this.outputText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `encoded.${this.outputFormat}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }
}