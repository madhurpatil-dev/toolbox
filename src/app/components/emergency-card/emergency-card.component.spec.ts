import '@angular/compiler';
import { describe, expect, it, vi } from 'vitest';
import { EmergencyCardComponent } from './emergency-card.component';
import { EmergencyCardStorageService } from '../../services/emergency-card-storage.service';

describe('EmergencyCardComponent', () => {
  function component(): EmergencyCardComponent {
    return new EmergencyCardComponent(
      {} as EmergencyCardStorageService,
      { markForCheck: vi.fn() } as any,
    );
  }

  it('does not consider an unnamed card ready', () => {
    expect(component().isReady).toBe(false);
  });

  it('creates a QR payload from intentionally shared emergency details', () => {
    const subject = component();
    subject.card.fullName = 'Asha Patel';
    subject.card.bloodGroup = 'O+';
    subject.card.allergies = 'Penicillin';
    subject.card.emergencyName = 'Ravi Patel';
    subject.card.emergencyPhone = '+91 98765 43210';

    expect(subject.isReady).toBe(true);
    expect(subject.qrPayload).toContain('Name: Asha Patel');
    expect(subject.qrPayload).toContain('Allergies: Penicillin');
    expect(subject.qrPayload).toContain('Phone: +91 98765 43210');
    expect(subject.qrPayload).not.toContain('medicalNotes');
  });
});
