import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import QRCode from 'qrcode';
import { EmergencyCardData, EmergencyCardStorageService } from '../../services/emergency-card-storage.service';

const EMPTY_CARD: EmergencyCardData = {
  fullName: '', bloodGroup: '', allergies: '', medications: '', medicalNotes: '',
  emergencyName: '', emergencyPhone: '', emergencyEmail: '',
};

@Component({
  selector: 'app-emergency-card',
  templateUrl: './emergency-card.component.html',
  styleUrls: ['./emergency-card.component.css'],
  standalone: false,
})
export class EmergencyCardComponent implements OnInit {
  card: EmergencyCardData = { ...EMPTY_CARD };
  passphrase = '';
  qrDataUrl = '';
  status = '';
  error = '';
  isWorking = false;
  hasSavedCard = false;

  constructor(
    private readonly storage: EmergencyCardStorageService,
    private readonly cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    try {
      this.hasSavedCard = this.storage.hasSavedCard();
    } catch {
      this.error = 'Local storage is unavailable. You can still create and download a card.';
    }
  }

  get isReady(): boolean {
    return Boolean(this.card.fullName.trim());
  }

  get qrPayload(): string {
    const lines = [
      'EMERGENCY CARD',
      `Name: ${this.card.fullName.trim()}`,
      this.card.bloodGroup.trim() ? `Blood group: ${this.card.bloodGroup.trim()}` : '',
      this.card.allergies.trim() ? `Allergies: ${this.card.allergies.trim()}` : '',
      this.card.medications.trim() ? `Medications: ${this.card.medications.trim()}` : '',
      this.card.emergencyName.trim() ? `Emergency contact: ${this.card.emergencyName.trim()}` : '',
      this.card.emergencyPhone.trim() ? `Phone: ${this.card.emergencyPhone.trim()}` : '',
    ].filter(Boolean);
    return lines.join('\n');
  }

  async generateQr(): Promise<void> {
    this.clearMessages();
    if (!this.validate()) return;
    this.isWorking = true;
    try {
      this.qrDataUrl = await QRCode.toDataURL(this.qrPayload, {
        width: 420, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#172033', light: '#ffffff' },
      });
      this.status = 'QR code generated. Anyone who scans it can read the included information.';
    } catch {
      this.error = 'The QR code could not be generated. Reduce the amount of text and try again.';
    } finally {
      this.isWorking = false;
      this.cdr.markForCheck();
    }
  }

  async saveEncrypted(): Promise<void> {
    this.clearMessages();
    if (!this.validate() || !this.validatePassphrase()) return;
    this.isWorking = true;
    try {
      await this.storage.save(this.card, this.passphrase);
      this.hasSavedCard = true;
      this.status = 'Your card has been encrypted and saved only in this browser.';
      this.passphrase = '';
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Could not save your encrypted card.';
    } finally {
      this.isWorking = false;
      this.cdr.markForCheck();
    }
  }

  async unlockSavedCard(): Promise<void> {
    this.clearMessages();
    if (!this.passphrase) {
      this.error = 'Enter the passphrase used to save your card.';
      return;
    }
    this.isWorking = true;
    try {
      const card = await this.storage.load(this.passphrase);
      if (!card) {
        this.error = 'No encrypted card is saved on this device.';
      } else {
        this.card = card;
        this.passphrase = '';
        this.status = 'Saved emergency card unlocked.';
      }
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Could not unlock the saved card.';
    } finally {
      this.isWorking = false;
      this.cdr.markForCheck();
    }
  }

  clearSavedCard(): void {
    try {
      this.storage.remove();
      this.hasSavedCard = false;
      this.status = 'The encrypted card was removed from this browser.';
    } catch {
      this.error = 'Could not remove the saved card.';
    }
  }

  printCard(): void {
    this.clearMessages();
    if (!this.validate()) return;
    window.print();
  }

  downloadQr(): void {
    if (!this.qrDataUrl) return;
    const link = document.createElement('a');
    link.href = this.qrDataUrl;
    link.download = 'emergency-card-qr.png';
    link.click();
  }

  reset(): void {
    this.card = { ...EMPTY_CARD };
    this.qrDataUrl = '';
    this.passphrase = '';
    this.clearMessages();
  }

  private validate(): boolean {
    if (!this.card.fullName.trim()) {
      this.error = 'Enter the card holder’s name to create an emergency card.';
      return false;
    }
    if (this.card.emergencyEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.card.emergencyEmail)) {
      this.error = 'Enter a valid emergency contact email address.';
      return false;
    }
    return true;
  }

  private validatePassphrase(): boolean {
    if (this.passphrase.length < 12) {
      this.error = 'Use a passphrase with at least 12 characters to encrypt the saved card.';
      return false;
    }
    return true;
  }

  private clearMessages(): void {
    this.status = '';
    this.error = '';
  }
}
